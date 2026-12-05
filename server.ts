import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import * as webpush from 'web-push';
import type { PushSubscription } from 'web-push';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// ---------------------------------------------------------------------------
// VAPID Configuration (from process.env, with ephemeral in-memory fallback)
// ---------------------------------------------------------------------------
const envPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
const envPrivateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
const rawSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@hijratulfata.org';
const vapidSubject =
  rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
    ? rawSubject
    : 'mailto:admin@hijratulfata.org';

const vapidConfigured = Boolean(envPublicKey && envPrivateKey);
const vapidKeys = vapidConfigured
  ? { publicKey: envPublicKey, privateKey: envPrivateKey }
  : webpush.generateVAPIDKeys();

webpush.setVapidDetails(vapidSubject, vapidKeys.publicKey, vapidKeys.privateKey);

// ---------------------------------------------------------------------------
// In-Memory Push Subscription Store (auto-prunes expired 404/410 endpoints)
// ---------------------------------------------------------------------------
interface StoredSubscription {
  subscription: PushSubscription;
  createdAt: string;
  label?: string;
}

const MAX_SUBSCRIPTIONS = 5000;
const subscriptions = new Map<string, StoredSubscription>();

// Allowlisted public browser push service host patterns to prevent SSRF
const ALLOWED_PUSH_HOST_PATTERNS: RegExp[] = [
  /^fcm\.googleapis\.com$/i,
  /^android\.googleapis\.com$/i,
  /^updates\.push\.services\.mozilla\.com$/i,
  /^[a-z0-9-]+\.push\.services\.mozilla\.com$/i,
  /^web\.push\.apple\.com$/i,
  /^[a-z0-9-]+\.push\.apple\.com$/i,
  /^[a-z0-9-]+\.notify\.windows\.com$/i,
  /^[a-z0-9-]+\.push\.samsungosp\.com$/i,
];

function isValidPushEndpoint(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > 2048) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || net.isIP(host) !== 0) {
    return false;
  }
  return ALLOWED_PUSH_HOST_PATTERNS.some((pattern) => pattern.test(host));
}

const BASE64URL_RE = /^[A-Za-z0-9_-]{16,256}={0,2}$/;

function parsePushSubscription(body: unknown): PushSubscription | null {
  if (!body || typeof body !== 'object') return null;
  const candidate = body as {
    endpoint?: unknown;
    expirationTime?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  if (typeof candidate.endpoint !== 'string' || !isValidPushEndpoint(candidate.endpoint)) {
    return null;
  }
  if (!candidate.keys || typeof candidate.keys !== 'object') return null;
  const { p256dh, auth } = candidate.keys;
  if (
    typeof p256dh !== 'string' ||
    typeof auth !== 'string' ||
    !BASE64URL_RE.test(p256dh) ||
    !BASE64URL_RE.test(auth)
  ) {
    return null;
  }
  return {
    endpoint: candidate.endpoint,
    keys: { p256dh, auth },
  };
}

function sanitizeSafeRelativeUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/';
  }
  return trimmed.slice(0, 200);
}

// ---------------------------------------------------------------------------
// Server-Side Admin Passcode Auth (for Broadcast Notifications)
// ---------------------------------------------------------------------------
interface HashedPasscode {
  salt: string;
  hash: string;
}

function hashPasscode(passcode: string): HashedPasscode {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPasscode(passcode: string, stored: HashedPasscode): boolean {
  const derived = crypto.scryptSync(passcode, stored.salt, 64);
  const expected = Buffer.from(stored.hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

const envAdminPasscode = process.env.PUSH_ADMIN_PASSCODE?.trim() || '';
const envAdminHash: HashedPasscode | null = envAdminPasscode
  ? hashPasscode(envAdminPasscode)
  : null;
let claimedAdminHash: HashedPasscode | null = null;

function getActiveAdminHash(): HashedPasscode | null {
  // Configured process.env passcode always overrides any claimed fallback hash
  return envAdminHash ?? claimedAdminHash;
}

const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const adminSessions = new Map<string, number>();

function issueAdminToken(): string {
  const now = Date.now();
  for (const [token, expiresAt] of adminSessions.entries()) {
    if (expiresAt <= now) adminSessions.delete(token);
  }
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, now + SESSION_TTL_MS);
  return token;
}

function isValidAdminRequest(req: Request): boolean {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  const expiresAt = adminSessions.get(token);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    adminSessions.delete(token);
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Simple Per-IP Rate Limiter
// ---------------------------------------------------------------------------
function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = req.ip || 'unknown';
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (entry.count >= maxRequests) {
      res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });
      return;
    }
    entry.count += 1;
    next();
  };
}

// ---------------------------------------------------------------------------
// Express App Setup
// ---------------------------------------------------------------------------
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '16kb' }));

const subscribeLimiter = createRateLimiter(30, 60_000);
const testPushLimiter = createRateLimiter(12, 60_000);
const authLimiter = createRateLimiter(15, 60_000);
const broadcastLimiter = createRateLimiter(10, 60_000);

// Public VAPID key & push readiness metadata
app.get('/api/push/public-key', (_req: Request, res: Response) => {
  res.json({
    publicKey: vapidKeys.publicKey,
    vapidConfigured,
    subscriberCount: subscriptions.size,
  });
});

// Save or refresh a browser push subscription
app.post('/api/push/subscribe', subscribeLimiter, (req: Request, res: Response) => {
  const body = req.body as { subscription?: unknown; label?: unknown };
  const parsed = parsePushSubscription(body?.subscription);
  if (!parsed) {
    res.status(400).json({ error: 'Data langganan notifikasi tidak valid.' });
    return;
  }

  if (!subscriptions.has(parsed.endpoint) && subscriptions.size >= MAX_SUBSCRIPTIONS) {
    res.status(503).json({ error: 'Kapasitas perangkat terdaftar telah penuh.' });
    return;
  }

  const label =
    typeof body.label === 'string' ? body.label.trim().slice(0, 60) : undefined;

  subscriptions.set(parsed.endpoint, {
    subscription: parsed,
    createdAt: new Date().toISOString(),
    label,
  });

  res.status(201).json({
    ok: true,
    subscriberCount: subscriptions.size,
  });
});

// Remove a browser push subscription
app.post('/api/push/unsubscribe', subscribeLimiter, (req: Request, res: Response) => {
  const endpoint = (req.body as { endpoint?: unknown })?.endpoint;
  if (typeof endpoint !== 'string' || !isValidPushEndpoint(endpoint)) {
    res.status(400).json({ error: 'Endpoint tidak valid.' });
    return;
  }
  subscriptions.delete(endpoint);
  res.json({
    ok: true,
    subscriberCount: subscriptions.size,
  });
});

// Send a self-test background notification strictly to the caller's own endpoint
app.post('/api/push/test', testPushLimiter, async (req: Request, res: Response) => {
  const body = req.body as { endpoint?: unknown; title?: unknown; message?: unknown };
  if (typeof body?.endpoint !== 'string' || !isValidPushEndpoint(body.endpoint)) {
    res.status(400).json({ error: 'Perangkat belum terdaftar untuk notifikasi.' });
    return;
  }

  const record = subscriptions.get(body.endpoint);
  if (!record) {
    res.status(404).json({ error: 'Langganan perangkat tidak ditemukan. Aktifkan ulang notifikasi.' });
    return;
  }

  const payload = JSON.stringify({
    title: 'Uji Notifikasi SISMA',
    body: 'Notifikasi latar belakang Majlis Hijratulfata aktif di perangkat ini.',
    url: '/',
    tag: 'sisma-test',
  });

  try {
    await webpush.sendNotification(record.subscription, payload);
    res.json({ ok: true });
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number })?.statusCode;
    if (statusCode === 404 || statusCode === 410) {
      subscriptions.delete(body.endpoint);
      res.status(410).json({ error: 'Langganan sudah kedaluwarsa. Silakan aktifkan kembali.' });
      return;
    }
    res.status(502).json({ error: 'Gagal mengirim uji notifikasi ke layanan push browser.' });
  }
});

// Check admin broadcast auth status (whether passcode is configured/claimed & token valid)
app.get('/api/push/admin/status', (req: Request, res: Response) => {
  res.json({
    configured: Boolean(envAdminHash),
    claimed: Boolean(claimedAdminHash),
    needsSetup: getActiveAdminHash() === null,
    authenticated: isValidAdminRequest(req),
    subscriberCount: subscriptions.size,
  });
});

// One-time first-run admin passcode setup (locks automatically once claimed or env is set)
app.post('/api/push/admin/claim', authLimiter, (req: Request, res: Response) => {
  if (getActiveAdminHash() !== null) {
    res.status(409).json({ error: 'Kata sandi admin notifikasi sudah ditetapkan.' });
    return;
  }
  const passcode = (req.body as { passcode?: unknown })?.passcode;
  if (typeof passcode !== 'string' || passcode.trim().length < 6 || passcode.length > 128) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }
  claimedAdminHash = hashPasscode(passcode.trim());
  const token = issueAdminToken();
  res.status(201).json({ ok: true, token });
});

// Verify admin passcode and issue in-memory Bearer token
app.post('/api/push/admin/login', authLimiter, (req: Request, res: Response) => {
  const activeHash = getActiveAdminHash();
  if (!activeHash) {
    res.status(409).json({ error: 'Tetapkan kata sandi admin notifikasi terlebih dahulu.' });
    return;
  }
  const passcode = (req.body as { passcode?: unknown })?.passcode;
  if (typeof passcode !== 'string' || passcode.length === 0 || passcode.length > 128) {
    res.status(400).json({ error: 'Kata sandi wajib diisi.' });
    return;
  }
  if (!verifyPasscode(passcode.trim(), activeHash)) {
    res.status(401).json({ error: 'Kata sandi admin tidak sesuai.' });
    return;
  }
  const token = issueAdminToken();
  res.json({ ok: true, token });
});

// Broadcast background notification to all subscribed devices (Admin only)
app.post('/api/push/broadcast', broadcastLimiter, async (req: Request, res: Response) => {
  if (!isValidAdminRequest(req)) {
    res.status(401).json({ error: 'Akses ditolak. Verifikasi kata sandi admin terlebih dahulu.' });
    return;
  }

  const raw = req.body as { title?: unknown; body?: unknown; url?: unknown };
  const title = typeof raw?.title === 'string' ? raw.title.trim() : '';
  const body = typeof raw?.body === 'string' ? raw.body.trim() : '';
  if (!title || title.length > 100 || !body || body.length > 300) {
    res.status(400).json({
      error: 'Judul (maks. 100 karakter) dan isi pesan (maks. 300 karakter) wajib diisi.',
    });
    return;
  }

  const url = sanitizeSafeRelativeUrl(raw?.url);
  const payload = JSON.stringify({
    title,
    body,
    url,
    tag: `sisma-broadcast-${Date.now()}`,
  });

  const targets = Array.from(subscriptions.entries());
  let sent = 0;
  let failed = 0;
  let removed = 0;

  await Promise.all(
    targets.map(async ([endpoint, record]) => {
      try {
        await webpush.sendNotification(record.subscription, payload);
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          subscriptions.delete(endpoint);
          removed += 1;
        }
      }
    })
  );

  res.json({
    ok: true,
    sent,
    failed,
    removed,
    subscriberCount: subscriptions.size,
  });
});

// ---------------------------------------------------------------------------
// Frontend Serving (Vite middleware in dev, static dist/ in production)
// ---------------------------------------------------------------------------
async function startServer() {
  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build belum tersedia.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SISMA server listening on port ${PORT}`);
  });
}

startServer();
