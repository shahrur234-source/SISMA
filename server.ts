import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type {
  AuthenticationResponseJSON,
  AuthenticatorTransport,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import { createRequire } from 'module';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import * as webpush from 'web-push';
import type { PushSubscription } from 'web-push';
import { WebSocket, WebSocketServer } from 'ws';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverRequire = createRequire(import.meta.url);

interface FirebaseAppletConfigFile {
  projectId?: string;
  apiKey?: string;
  firestoreDatabaseId?: string;
}

const BUNDLED_FIREBASE_APPLET_CONFIG: FirebaseAppletConfigFile = (() => {
  try {
    const loaded = serverRequire('./firebase-applet-config.json') as FirebaseAppletConfigFile;
    if (loaded && typeof loaded === 'object') return loaded;
  } catch {
    // fallback to filesystem lookup below
  }
  const candidates = [
    path.resolve(__dirname, 'firebase-applet-config.json'),
    path.resolve(__dirname, '..', 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const cfgPath of candidates) {
    try {
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfigFile;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // try next path
    }
  }
  return {};
})();

const RAW_PORT = Number(process.env.PORT);
const NGINX_PORT = Number(process.env.NGINX_PORT);
const DEFAULT_APP_PORT = Number(process.env.DEFAULT_APP_PORT) || 3000;
const PORT =
  RAW_PORT && (!NGINX_PORT || RAW_PORT !== NGINX_PORT)
    ? RAW_PORT
    : DEFAULT_APP_PORT;
const IS_PROD = process.env.NODE_ENV === 'production';
const IS_VERCEL = Boolean(process.env.VERCEL);

const PERSISTENT_DATA_DIR = path.resolve(
  process.env.SISMA_DATA_DIR?.trim() || path.join(process.cwd(), '.sisma-data')
);
let hasPersistentServerStorage = false;
if (!IS_VERCEL) {
  try {
    fs.mkdirSync(PERSISTENT_DATA_DIR, { recursive: true, mode: 0o700 });
    const probePath = path.join(PERSISTENT_DATA_DIR, '.write-probe');
    fs.writeFileSync(probePath, '1', { encoding: 'utf8', mode: 0o600 });
    fs.unlinkSync(probePath);
    hasPersistentServerStorage = true;
  } catch {
    hasPersistentServerStorage = false;
  }
}

function resolveServerDataFile(fileName: string): string {
  const tmpPath = path.join(os.tmpdir(), fileName);
  if (!hasPersistentServerStorage) return tmpPath;
  const durablePath = path.join(PERSISTENT_DATA_DIR, fileName);
  try {
    if (!fs.existsSync(durablePath) && fs.existsSync(tmpPath)) {
      fs.copyFileSync(tmpPath, durablePath);
      try {
        fs.chmodSync(durablePath, 0o600);
      } catch {
        // ignore chmod errors
      }
    }
  } catch {
    // ignore migration errors
  }
  return durablePath;
}

// ---------------------------------------------------------------------------
// Upstash Redis / Vercel KV has been disconnected; persistent storage now uses
// Firebase Firestore + server durable storage.
// ---------------------------------------------------------------------------
const KV_ENABLED = false;

async function kvGet<T>(_key: string, _maxAgeMs = 0): Promise<T | null> {
  return null;
}

async function kvSet(_key: string, _value: unknown): Promise<boolean> {
  return true;
}

async function kvSetNx(_key: string, _value: unknown): Promise<boolean> {
  return false;
}

const EPHEMERAL_SIGNING_KEY = crypto.randomBytes(32).toString('hex');
const KV_SESSION_SECRET_KEY = 'sisma:session_secret';
const SESSION_SECRET_FILE = resolveServerDataFile('sisma-session-secret.json');
let kvSessionSecret: string | null = (() => {
  try {
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SESSION_SECRET_FILE, 'utf8')) as {
        secret?: unknown;
      };
      if (typeof parsed?.secret === 'string' && parsed.secret.trim().length >= 32) {
        return parsed.secret.trim();
      }
    }
  } catch {
    // ignore corrupt secret file
  }
  return null;
})();
let sessionSecretSyncedFromKv = false;
const historicalSigningKeys = new Set<string>([EPHEMERAL_SIGNING_KEY]);
if (kvSessionSecret) {
  historicalSigningKeys.add(kvSessionSecret);
}

function saveLocalSessionSecret(secret: string): void {
  try {
    fs.writeFileSync(SESSION_SECRET_FILE, JSON.stringify({ secret }), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // non-fatal
  }
}

function recordSigningKeyCandidate(key?: string | null): void {
  if (typeof key === 'string' && key.trim().length >= 16) {
    historicalSigningKeys.add(key.trim());
  }
}

let sessionSecretSyncInFlight: Promise<void> | null = null;

async function ensureSessionSecretSyncedFromKv(): Promise<void> {
  if (
    process.env.SESSION_SECRET?.trim() ||
    process.env.PUSH_ADMIN_PASSCODE?.trim() ||
    process.env.VAPID_PRIVATE_KEY?.trim() ||
    sessionSecretSyncedFromKv
  ) {
    return;
  }
  if (!KV_ENABLED && (!fcmServiceAccount || isAdminFirestoreTemporarilyUnavailable())) {
    if (hasPersistentServerStorage && !kvSessionSecret) {
      kvSessionSecret = crypto.randomBytes(32).toString('hex');
      recordSigningKeyCandidate(kvSessionSecret);
      saveLocalSessionSecret(kvSessionSecret);
    }
    sessionSecretSyncedFromKv = Boolean(kvSessionSecret);
    return;
  }
  if (sessionSecretSyncInFlight) {
    return sessionSecretSyncInFlight;
  }
  sessionSecretSyncInFlight = (async () => {
    try {
      if (KV_ENABLED) {
        const existing = await kvGet<string>(KV_SESSION_SECRET_KEY);
        if (typeof existing === 'string' && existing.trim().length >= 32) {
          kvSessionSecret = existing.trim();
          recordSigningKeyCandidate(kvSessionSecret);
          saveLocalSessionSecret(kvSessionSecret);
          sessionSecretSyncedFromKv = true;
          return;
        }
        const candidate = kvSessionSecret || crypto.randomBytes(32).toString('hex');
        const created = await kvSetNx(KV_SESSION_SECRET_KEY, candidate);
        if (created) {
          kvSessionSecret = candidate;
          recordSigningKeyCandidate(kvSessionSecret);
          saveLocalSessionSecret(kvSessionSecret);
          sessionSecretSyncedFromKv = true;
          return;
        }
        const converged = await kvGet<string>(KV_SESSION_SECRET_KEY);
        if (typeof converged === 'string' && converged.trim().length >= 32) {
          kvSessionSecret = converged.trim();
          recordSigningKeyCandidate(kvSessionSecret);
          saveLocalSessionSecret(kvSessionSecret);
          sessionSecretSyncedFromKv = true;
        }
        return;
      }

      if (fcmServiceAccount) {
        const remote = await readServerFirestoreNotifBlob<{ secret?: unknown }>(
          'notif_session_secret',
          0
        );
        if (typeof remote?.secret === 'string' && remote.secret.trim().length >= 32) {
          kvSessionSecret = remote.secret.trim();
          recordSigningKeyCandidate(kvSessionSecret);
          saveLocalSessionSecret(kvSessionSecret);
          sessionSecretSyncedFromKv = true;
          return;
        }
        const candidate = kvSessionSecret || crypto.randomBytes(32).toString('hex');
        const createStatus = await createServerFirestoreNotifBlobIfMissing(
          'notif_session_secret',
          { secret: candidate }
        );
        if (createStatus === 'created') {
          kvSessionSecret = candidate;
          recordSigningKeyCandidate(kvSessionSecret);
          saveLocalSessionSecret(kvSessionSecret);
          sessionSecretSyncedFromKv = true;
          return;
        }
        if (createStatus === 'exists') {
          const converged = await readServerFirestoreNotifBlob<{ secret?: unknown }>(
            'notif_session_secret',
            0
          );
          if (typeof converged?.secret === 'string' && converged.secret.trim().length >= 32) {
            kvSessionSecret = converged.secret.trim();
            recordSigningKeyCandidate(kvSessionSecret);
            saveLocalSessionSecret(kvSessionSecret);
            sessionSecretSyncedFromKv = true;
            return;
          }
          const repaired = await writeServerFirestoreNotifBlob('notif_session_secret', {
            secret: candidate,
          });
          if (repaired) {
            kvSessionSecret = candidate;
            recordSigningKeyCandidate(kvSessionSecret);
            saveLocalSessionSecret(kvSessionSecret);
            sessionSecretSyncedFromKv = true;
          }
        }
        if (!kvSessionSecret && hasPersistentServerStorage) {
          kvSessionSecret = candidate;
          recordSigningKeyCandidate(kvSessionSecret);
          saveLocalSessionSecret(kvSessionSecret);
        }
      }
    } catch {
      // Keep current key on transient failure
    } finally {
      sessionSecretSyncInFlight = null;
    }
  })();
  return sessionSecretSyncInFlight;
}

function getStatelessSigningKey(): string {
  const active =
    process.env.SESSION_SECRET?.trim() ||
    process.env.PUSH_ADMIN_PASSCODE?.trim() ||
    process.env.VAPID_PRIVATE_KEY?.trim() ||
    kvSessionSecret ||
    vapidKeys?.privateKey ||
    EPHEMERAL_SIGNING_KEY;
  recordSigningKeyCandidate(active);
  return active;
}

function getCandidateStatelessSigningKeys(): string[] {
  const ordered: string[] = [];
  const add = (val?: string | null) => {
    const trimmed = typeof val === 'string' ? val.trim() : '';
    if (trimmed && !ordered.includes(trimmed)) {
      ordered.push(trimmed);
    }
  };
  add(getStatelessSigningKey());
  add(kvSessionSecret);
  add(vapidKeys?.privateKey);
  for (const prev of historicalSigningKeys) {
    add(prev);
  }
  return ordered;
}

function signStatelessPayload(payload: object, secretOverride?: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secretOverride || getStatelessSigningKey())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyStatelessPayload<T>(token: string, secretOverride?: string): T | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expected = crypto
    .createHmac('sha256', secretOverride || getStatelessSigningKey())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

function verifyStatelessPayloadAnyKey<T>(token: string): T | null {
  for (const key of getCandidateStatelessSigningKeys()) {
    const parsed = verifyStatelessPayload<T>(token, key);
    if (parsed) return parsed;
  }
  return null;
}

// ---------------------------------------------------------------------------
// VAPID Configuration (from process.env, with ephemeral in-memory fallback)
// ---------------------------------------------------------------------------
const stripSurroundingQuotes = (val: string) =>
  val.trim().replace(/^["']+|["']+$/g, '').trim();

const envPublicKey = stripSurroundingQuotes(process.env.VAPID_PUBLIC_KEY || '');
const envPrivateKey = stripSurroundingQuotes(process.env.VAPID_PRIVATE_KEY || '');
const rawSubject =
  stripSurroundingQuotes(process.env.VAPID_SUBJECT || '') || 'mailto:admin@hijratulfata.org';
const vapidSubject =
  rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
    ? rawSubject
    : rawSubject.includes('@')
      ? `mailto:${rawSubject}`
      : 'mailto:admin@hijratulfata.org';

const VAPID_KEYS_FILE = resolveServerDataFile('sisma-vapid-keys.json');
const KV_VAPID_KEYS_KEY = 'sisma:vapid_keys';

interface StoredVapidKeys {
  publicKey: string;
  privateKey: string;
}

let vapidFromEnv = false;
let vapidConfigured = false;
let vapidSyncedFromKv = false;
let vapidSource: 'env' | 'firestore' | 'local' | 'ephemeral' = 'ephemeral';
let vapidKeys: StoredVapidKeys = webpush.generateVAPIDKeys();
let vapidSyncInFlight: Promise<void> | null = null;

function applyVapidDetails(candidate: StoredVapidKeys, subject = vapidSubject): boolean {
  try {
    webpush.setVapidDetails(subject, candidate.publicKey, candidate.privateKey);
    vapidKeys = { publicKey: candidate.publicKey, privateKey: candidate.privateKey };
    return true;
  } catch {
    return false;
  }
}

function applyVapidCandidate(candidate?: Partial<StoredVapidKeys> | null): boolean {
  if (!candidate || typeof candidate.publicKey !== 'string' || typeof candidate.privateKey !== 'string') {
    return false;
  }
  const pair: StoredVapidKeys = {
    publicKey: candidate.publicKey.trim(),
    privateKey: candidate.privateKey.trim(),
  };
  if (!pair.publicKey || !pair.privateKey) return false;
  return (
    applyVapidDetails(pair, vapidSubject) ||
    applyVapidDetails(pair, 'mailto:admin@hijratulfata.org')
  );
}

function saveLocalVapidCache(): void {
  try {
    fs.writeFileSync(VAPID_KEYS_FILE, JSON.stringify(vapidKeys), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal
  }
}

if (envPublicKey && envPrivateKey) {
  if (applyVapidCandidate({ publicKey: envPublicKey, privateKey: envPrivateKey })) {
    vapidFromEnv = true;
    vapidConfigured = true;
    vapidSource = 'env';
  } else {
    console.warn(
      '[SISMA] VAPID env vars tidak valid, beralih ke kunci VAPID persisten (Firestore/lokal).'
    );
  }
}

if (!vapidFromEnv) {
  let loadedFromDisk = false;
  try {
    if (fs.existsSync(VAPID_KEYS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(VAPID_KEYS_FILE, 'utf8')) as Partial<StoredVapidKeys>;
      if (applyVapidCandidate(parsed)) {
        loadedFromDisk = true;
        vapidSource = 'local';
        if (hasPersistentServerStorage) {
          vapidConfigured = true;
        }
      }
    }
  } catch {
    // Ignore corrupt temp VAPID cache
  }
  if (!loadedFromDisk) {
    applyVapidDetails(vapidKeys, vapidSubject) ||
      applyVapidDetails(vapidKeys, 'mailto:admin@hijratulfata.org');
    saveLocalVapidCache();
    if (hasPersistentServerStorage) {
      vapidSource = 'local';
      vapidConfigured = true;
    }
  }
}

let lastVapidSyncFailedAt = 0;

async function ensureVapidKeysSyncedFromKv(): Promise<void> {
  await ensureSessionSecretSyncedFromKv();
  if (vapidFromEnv || vapidSyncedFromKv) return;
  if (!KV_ENABLED && (!fcmServiceAccount || isAdminFirestoreTemporarilyUnavailable())) return;
  if (lastVapidSyncFailedAt > 0 && Date.now() - lastVapidSyncFailedAt < 60_000) return;
  if (vapidSyncInFlight) return vapidSyncInFlight;

  vapidSyncInFlight = (async () => {
    try {
      if (KV_ENABLED) {
        const remote = await kvGet<Partial<StoredVapidKeys>>(KV_VAPID_KEYS_KEY);
        if (applyVapidCandidate(remote)) {
          recordSigningKeyCandidate(vapidKeys.privateKey);
          vapidConfigured = true;
          vapidSyncedFromKv = true;
          saveLocalVapidCache();
          return;
        }
        const created = await kvSetNx(KV_VAPID_KEYS_KEY, vapidKeys);
        if (!created) {
          const converged = await kvGet<Partial<StoredVapidKeys>>(KV_VAPID_KEYS_KEY);
          applyVapidCandidate(converged);
        }
        recordSigningKeyCandidate(vapidKeys.privateKey);
        vapidConfigured = true;
        vapidSyncedFromKv = true;
        saveLocalVapidCache();
        return;
      }

      if (fcmServiceAccount) {
        const remote = await readServerFirestoreNotifBlob<Partial<StoredVapidKeys>>(
          'notif_vapid_keys',
          0
        );
        if (applyVapidCandidate(remote)) {
          recordSigningKeyCandidate(vapidKeys.privateKey);
          vapidConfigured = true;
          vapidSource = 'firestore';
          vapidSyncedFromKv = true;
          saveLocalVapidCache();
          return;
        }

        const createStatus = await createServerFirestoreNotifBlobIfMissing(
          'notif_vapid_keys',
          vapidKeys
        );
        if (createStatus === 'created') {
          recordSigningKeyCandidate(vapidKeys.privateKey);
          vapidConfigured = true;
          vapidSource = 'firestore';
          vapidSyncedFromKv = true;
          saveLocalVapidCache();
          return;
        }
        if (createStatus === 'exists') {
          const converged = await readServerFirestoreNotifBlob<Partial<StoredVapidKeys>>(
            'notif_vapid_keys',
            0
          );
          if (applyVapidCandidate(converged)) {
            recordSigningKeyCandidate(vapidKeys.privateKey);
            vapidConfigured = true;
            vapidSource = 'firestore';
            vapidSyncedFromKv = true;
            saveLocalVapidCache();
            return;
          }
          const repaired = await writeServerFirestoreNotifBlob('notif_vapid_keys', vapidKeys);
          if (repaired) {
            recordSigningKeyCandidate(vapidKeys.privateKey);
            vapidConfigured = true;
            vapidSource = 'firestore';
            vapidSyncedFromKv = true;
            lastVapidSyncFailedAt = 0;
            saveLocalVapidCache();
          } else {
            lastVapidSyncFailedAt = Date.now();
            if (
              !isAdminFirestoreTemporarilyUnavailable() &&
              (!lastNotifFirestoreError || lastNotifFirestoreError.docName !== 'notif_vapid_keys')
            ) {
              recordNotifFirestoreError('notif_vapid_keys', 'Gagal menyimpan perbaikan kunci VAPID');
            }
          }
        } else if (!isAdminFirestoreTemporarilyUnavailable()) {
          // Fallback: use PATCH upsert in case POST ?documentId= is rejected by Firestore edition/IAM
          const upserted = await writeServerFirestoreNotifBlob('notif_vapid_keys', vapidKeys);
          if (upserted) {
            recordSigningKeyCandidate(vapidKeys.privateKey);
            vapidConfigured = true;
            vapidSource = 'firestore';
            vapidSyncedFromKv = true;
            lastVapidSyncFailedAt = 0;
            saveLocalVapidCache();
          } else {
            lastVapidSyncFailedAt = Date.now();
            if (
              !isAdminFirestoreTemporarilyUnavailable() &&
              (!lastNotifFirestoreError || lastNotifFirestoreError.docName !== 'notif_vapid_keys')
            ) {
              recordNotifFirestoreError(
                'notif_vapid_keys',
                'Gagal menyimpan kunci VAPID permanen ke Firestore'
              );
            }
          }
        } else {
          lastVapidSyncFailedAt = Date.now();
        }
      }
    } catch (err: unknown) {
      lastVapidSyncFailedAt = Date.now();
      recordNotifFirestoreError(
        'notif_vapid_keys',
        err instanceof Error ? err.message : 'Koneksi Firestore gagal saat sinkronisasi VAPID'
      );
    } finally {
      vapidSyncInFlight = null;
    }
  })();
  return vapidSyncInFlight;
}

// ---------------------------------------------------------------------------
// In-Memory Push Subscription Store (auto-prunes expired 404/410 endpoints)
// ---------------------------------------------------------------------------
interface StoredSubscription {
  subscription: PushSubscription;
  createdAt: string;
  label?: string;
  email?: string;
  name?: string;
}

const MAX_SUBSCRIPTIONS = 5000;
const PUSH_SUBS_FILE = resolveServerDataFile('sisma-push-subscriptions.json');
const KV_PUSH_SUBS_KEY = 'sisma:push_subscriptions';
const subscriptions = new Map<string, StoredSubscription>();

function loadPushSubscriptionsFromDisk(): void {
  try {
    if (!fs.existsSync(PUSH_SUBS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(PUSH_SUBS_FILE, 'utf8')) as unknown;
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      const rec = item as StoredSubscription;
      if (rec?.subscription?.endpoint && typeof rec.createdAt === 'string') {
        subscriptions.set(rec.subscription.endpoint, rec);
      }
    }
  } catch {
    // Ignore corrupt temp cache
  }
}

async function syncPushSubscriptionsFromKv(maxAgeMs = 45_000): Promise<void> {
  if (KV_ENABLED) {
    const remote = await kvGet<StoredSubscription[]>(KV_PUSH_SUBS_KEY, maxAgeMs);
    if (!Array.isArray(remote)) return;
    subscriptions.clear();
    for (const rec of remote) {
      if (rec?.subscription?.endpoint && typeof rec.createdAt === 'string') {
        subscriptions.set(rec.subscription.endpoint, rec);
      }
    }
    return;
  }
  const fsRemote = await readServerFirestoreNotifBlob<StoredSubscription[]>(
    'notif_push_subscriptions',
    maxAgeMs
  );
  if (Array.isArray(fsRemote)) {
    subscriptions.clear();
    for (const rec of fsRemote) {
      if (rec?.subscription?.endpoint && typeof rec.createdAt === 'string') {
        subscriptions.set(rec.subscription.endpoint, rec);
      }
    }
  }
}

async function persistPushSubscriptions(): Promise<void> {
  const list = Array.from(subscriptions.values());
  try {
    fs.writeFileSync(PUSH_SUBS_FILE, JSON.stringify(list), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal
  }
  await kvSet(KV_PUSH_SUBS_KEY, list);
  if (!KV_ENABLED) {
    await writeServerFirestoreNotifBlob('notif_push_subscriptions', list);
  }
}

loadPushSubscriptionsFromDisk();

// ---------------------------------------------------------------------------
// Native Android / iOS FCM Token Storage & HTTP v1 Delivery
// ---------------------------------------------------------------------------
interface StoredNativePushToken {
  token: string;
  platform: string;
  label?: string;
  email?: string;
  name?: string;
  createdAt: string;
}

interface FcmServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

const NATIVE_PUSH_FILE = resolveServerDataFile('sisma-native-push.json');
const KV_NATIVE_PUSH_KEY = 'sisma:native_push_tokens';
const nativePushTokens = new Map<string, StoredNativePushToken>();

const ALLOWED_FCM_TOKEN_URIS = new Set([
  'https://oauth2.googleapis.com/token',
  'https://accounts.google.com/o/oauth2/token',
]);

function normalizePemPrivateKey(rawKey: string): string {
  let key = stripSurroundingQuotes(rawKey);
  if (!key) return '';
  if (!key.includes('PRIVATE KEY')) {
    try {
      const decoded = Buffer.from(key, 'base64').toString('utf8').trim();
      if (decoded.includes('PRIVATE KEY')) {
        key = decoded;
      }
    } catch {
      // ignore invalid base64
    }
  }
  key = key.replace(/\r\n/g, '\n').replace(/\\+n/g, '\n').trim();
  const pemMatch = key.match(
    /(-----BEGIN [A-Z0-9 ]+-----)([\s\S]+?)(-----END [A-Z0-9 ]+-----)/
  );
  if (pemMatch) {
    const body = pemMatch[2].replace(/\s+/g, '');
    if (body) {
      const lines = body.match(/.{1,64}/g) || [];
      return `${pemMatch[1]}\n${lines.join('\n')}\n${pemMatch[3]}\n`;
    }
  }
  return key;
}

function parseFcmServiceAccount(): FcmServiceAccount | null {
  const rawOriginal = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  const rawEnv = stripSurroundingQuotes(rawOriginal);
  const candidates: string[] = [];
  if (rawOriginal) candidates.push(rawOriginal);
  if (rawEnv && rawEnv !== rawOriginal) candidates.push(rawEnv);

  for (const rawCandidate of [rawEnv, rawOriginal]) {
    if (!rawCandidate) continue;
    if (!rawCandidate.startsWith('{')) {
      try {
        const decoded = Buffer.from(rawCandidate, 'base64').toString('utf8').trim();
        if (decoded.startsWith('{')) {
          candidates.push(decoded);
        }
      } catch {
        // ignore invalid base64
      }
    }
    // Repair literal newlines inside private_key if pasted as multi-line JSON
    const repaired = rawCandidate.replace(
      /("private_key"\s*:\s*")([\s\S]*?)(")/,
      (_m, prefix: string, body: string, suffix: string) =>
        `${prefix}${body.replace(/\r?\n/g, '\\n')}${suffix}`
    );
    if (repaired !== rawCandidate) {
      candidates.push(repaired);
    }
  }

  for (const jsonText of candidates) {
    try {
      let parsedValue: unknown = JSON.parse(jsonText);
      if (typeof parsedValue === 'string') {
        parsedValue = JSON.parse(parsedValue);
      }
      const parsed = parsedValue as Partial<FcmServiceAccount>;
      const normalizedKey =
        typeof parsed?.private_key === 'string'
          ? normalizePemPrivateKey(parsed.private_key)
          : '';
      if (
        typeof parsed?.project_id === 'string' &&
        parsed.project_id.trim() &&
        typeof parsed?.client_email === 'string' &&
        parsed.client_email.trim() &&
        normalizedKey.includes('PRIVATE KEY')
      ) {
        const rawTokenUri =
          typeof parsed.token_uri === 'string' ? parsed.token_uri.trim() : '';
        return {
          project_id: parsed.project_id.trim(),
          client_email: parsed.client_email.trim(),
          private_key: normalizedKey,
          token_uri: ALLOWED_FCM_TOKEN_URIS.has(rawTokenUri)
            ? rawTokenUri
            : 'https://oauth2.googleapis.com/token',
        };
      }
    } catch {
      // ignore malformed service account JSON
    }
  }

  // Fallback to individual environment variables for easy Vercel / cloud configuration
  const projectId = stripSurroundingQuotes(process.env.FIREBASE_PROJECT_ID || '');
  const clientEmail = stripSurroundingQuotes(process.env.FIREBASE_CLIENT_EMAIL || '');
  const privateKey = normalizePemPrivateKey(process.env.FIREBASE_PRIVATE_KEY || '');
  if (projectId && clientEmail && privateKey.includes('PRIVATE KEY')) {
    return {
      project_id: projectId,
      client_email: clientEmail,
      private_key: privateKey,
      token_uri: 'https://oauth2.googleapis.com/token',
    };
  }

  return null;
}

const fcmServiceAccount = parseFcmServiceAccount();
let cachedFcmAccessToken: { token: string; expiresAt: number } | null = null;

async function getFcmAccessToken(sa: FcmServiceAccount): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedFcmAccessToken && cachedFcmAccessToken.expiresAt > now + 60) {
    return cachedFcmAccessToken.token;
  }
  try {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claimSet = Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      })
    ).toString('base64url');
    const unsigned = `${header}.${claimSet}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    const signature = signer.sign(sa.private_key, 'base64url');
    const jwt = `${unsigned}.${signature}`;

    const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json?.access_token) return null;
    cachedFcmAccessToken = {
      token: json.access_token,
      expiresAt: now + (typeof json.expires_in === 'number' ? json.expires_in : 3500),
    };
    return json.access_token;
  } catch {
    return null;
  }
}

function loadNativePushTokensFromDisk(): void {
  try {
    if (!fs.existsSync(NATIVE_PUSH_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(NATIVE_PUSH_FILE, 'utf8')) as unknown;
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      const rec = item as StoredNativePushToken;
      if (rec?.token && typeof rec.createdAt === 'string') {
        nativePushTokens.set(rec.token, rec);
      }
    }
  } catch {
    // ignore corrupt temp cache
  }
}

async function syncNativePushTokensFromKv(maxAgeMs = 45_000): Promise<void> {
  if (KV_ENABLED) {
    const remote = await kvGet<StoredNativePushToken[]>(KV_NATIVE_PUSH_KEY, maxAgeMs);
    if (!Array.isArray(remote)) return;
    nativePushTokens.clear();
    for (const rec of remote) {
      if (rec?.token && typeof rec.createdAt === 'string') {
        nativePushTokens.set(rec.token, rec);
      }
    }
    return;
  }
  const fsRemote = await readServerFirestoreNotifBlob<StoredNativePushToken[]>(
    'notif_native_push',
    maxAgeMs
  );
  if (Array.isArray(fsRemote)) {
    nativePushTokens.clear();
    for (const rec of fsRemote) {
      if (rec?.token && typeof rec.createdAt === 'string') {
        nativePushTokens.set(rec.token, rec);
      }
    }
  }
}

async function persistNativePushTokens(): Promise<void> {
  const list = Array.from(nativePushTokens.values());
  try {
    fs.writeFileSync(NATIVE_PUSH_FILE, JSON.stringify(list), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // non-fatal
  }
  await kvSet(KV_NATIVE_PUSH_KEY, list);
  if (!KV_ENABLED) {
    await writeServerFirestoreNotifBlob('notif_native_push', list);
  }
}

loadNativePushTokensFromDisk();

async function sendNativeFcmBroadcast(
  title: string,
  body: string,
  url: string,
  targetTokens?: string[],
  notificationId?: string,
  extraData?: Record<string, string>
): Promise<{ sent: number; failed: number; removed: number }> {
  const tokensToSend = targetTokens ?? Array.from(nativePushTokens.keys());
  if (!fcmServiceAccount || tokensToSend.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }
  const accessToken = await getFcmAccessToken(fcmServiceAccount);
  if (!accessToken) {
    return { sent: 0, failed: tokensToSend.length, removed: 0 };
  }

  let sent = 0;
  let failed = 0;
  const removedTokens: string[] = [];
  const endpointUrl = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
    fcmServiceAccount.project_id
  )}/messages:send`;

  const cleanUrl = url && url.startsWith('/') && !url.startsWith('//') ? url : '/';
  const dataPayload: Record<string, string> = {
    title: title.slice(0, 120),
    body: body.slice(0, 300),
    url: cleanUrl,
    ...(notificationId ? { notificationId: notificationId.slice(0, 120) } : {}),
    ...(extraData || {}),
  };

  await Promise.all(
    tokensToSend.map(async (deviceToken) => {
      try {
        const storedRecord = nativePushTokens.get(deviceToken);
        const isIos = storedRecord?.platform?.toLowerCase() === 'ios';

        // On Android, send high-priority data-only FCM message so SismaFirebaseMessagingService
        // ALWAYS wakes up (even with screen off, app closed, or logged out), displays the
        // high-priority sisma_channel notification with custom sound, avoids polling duplicates,
        // and immediately reports delivery receipt (/api/push/ack) back to the server.
        const messagePayload = isIos
          ? {
              token: deviceToken,
              notification: { title: dataPayload.title, body: dataPayload.body },
              data: dataPayload,
              apns: {
                headers: { 'apns-priority': '10' },
                payload: { aps: { sound: 'default' } },
              },
            }
          : {
              token: deviceToken,
              data: dataPayload,
              android: {
                priority: 'high',
                ttl: '86400s',
              },
            };

        const res = await fetch(endpointUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ message: messagePayload }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          sent += 1;
        } else {
          let shouldRemove = res.status === 404 || res.status === 410;
          if (!shouldRemove && res.status === 400) {
            try {
              const errText = await res.text();
              if (errText.includes('UNREGISTERED') || errText.includes('INVALID_ARGUMENT')) {
                shouldRemove = true;
              }
            } catch {
              // ignore error body read failure
            }
          }
          if (shouldRemove) {
            nativePushTokens.delete(deviceToken);
            removedTokens.push(deviceToken);
          } else {
            failed += 1;
          }
        }
      } catch {
        failed += 1;
      }
    })
  );

  if (removedTokens.length > 0) {
    await syncNativePushTokensFromKv(0);
    for (const deadToken of removedTokens) {
      nativePushTokens.delete(deadToken);
    }
    await persistNativePushTokens();
  }
  return { sent, failed, removed: removedTokens.length };
}

function isStaleWebPushError(err: unknown): boolean {
  const pushErr = err as { statusCode?: number; body?: unknown; message?: unknown };
  const statusCode = pushErr?.statusCode;
  if (statusCode === 401 || statusCode === 403 || statusCode === 404 || statusCode === 410) {
    return true;
  }
  if (statusCode === 400) {
    const detail = `${typeof pushErr?.body === 'string' ? pushErr.body : ''} ${
      typeof pushErr?.message === 'string' ? pushErr.message : ''
    }`;
    if (/VapidPkHashMismatch|BadJwtToken|InvalidSubscription|NotRegistered|InvalidRegistration/i.test(detail)) {
      return true;
    }
  }
  return false;
}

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

const PUSH_ADMIN_FILE = resolveServerDataFile('sisma-push-admin.json');
const KV_PUSH_ADMIN_KEY = 'sisma:push_admin_hash';

const envAdminPasscode = process.env.PUSH_ADMIN_PASSCODE?.trim() || '';
const envAdminHash: HashedPasscode | null = envAdminPasscode
  ? hashPasscode(envAdminPasscode)
  : null;
let claimedAdminHash: HashedPasscode | null = null;

function loadClaimedAdminHashFromDisk(): void {
  try {
    if (!fs.existsSync(PUSH_ADMIN_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(PUSH_ADMIN_FILE, 'utf8')) as Partial<HashedPasscode>;
    if (typeof raw?.salt === 'string' && typeof raw?.hash === 'string') {
      claimedAdminHash = { salt: raw.salt, hash: raw.hash };
    }
  } catch {
    // Ignore corrupt temp file
  }
}

async function syncClaimedAdminHashFromKv(maxAgeMs = 60_000): Promise<void> {
  if (envAdminHash) return;
  if (KV_ENABLED) {
    const remote = await kvGet<HashedPasscode>(KV_PUSH_ADMIN_KEY, maxAgeMs);
    if (remote && typeof remote.salt === 'string' && typeof remote.hash === 'string') {
      claimedAdminHash = remote;
    }
    return;
  }
  const fsRemote = await readServerFirestoreNotifBlob<HashedPasscode>(
    'notif_push_admin_hash',
    maxAgeMs
  );
  if (fsRemote && typeof fsRemote.salt === 'string' && typeof fsRemote.hash === 'string') {
    claimedAdminHash = fsRemote;
  }
}

async function persistClaimedAdminHash(hash: HashedPasscode): Promise<boolean> {
  let savedDisk = false;
  try {
    fs.writeFileSync(PUSH_ADMIN_FILE, JSON.stringify(hash), {
      encoding: 'utf8',
      mode: 0o600,
    });
    savedDisk = hasPersistentServerStorage;
  } catch {
    // Non-fatal
  }
  const kvOk = await kvSet(KV_PUSH_ADMIN_KEY, hash);
  if (!KV_ENABLED) {
    const fsOk = await writeServerFirestoreNotifBlob('notif_push_admin_hash', hash);
    return fsOk || savedDisk;
  }
  return kvOk || savedDisk;
}

loadClaimedAdminHashFromDisk();

function getActiveAdminHash(): HashedPasscode | null {
  // Configured process.env passcode always overrides any claimed fallback hash
  return envAdminHash ?? claimedAdminHash;
}

// ---------------------------------------------------------------------------
// Server-Side App Administrator Login Verification (scrypt + HMAC Bearer)
// ---------------------------------------------------------------------------
const DEFAULT_APP_ADMIN_EMAIL = 'admin@gmail.com';
const DEFAULT_APP_ADMIN_HASH: HashedPasscode = {
  salt: '69c71ee555d684c1cf4ec2b8ad7c580b',
  hash: 'cc425dbee57e231a817f29da28dea37e346212489974ba64e94262ed3392a07120d16d100cadd4835c3c2da1fac123f172c4253a6758cfa289bdbae7b8d4d106',
};

const envAppAdminEmail = (process.env.ADMIN_EMAIL || DEFAULT_APP_ADMIN_EMAIL)
  .trim()
  .toLowerCase();
const envAppAdminPassword = process.env.ADMIN_PASSWORD?.trim() || '';
const activeAppAdminHash: HashedPasscode = envAppAdminPassword
  ? hashPasscode(envAppAdminPassword)
  : DEFAULT_APP_ADMIN_HASH;

const APP_ADMIN_EMAIL_FILE = resolveServerDataFile('sisma-app-admin-email.json');
const KV_APP_ADMIN_EMAIL_KEY = 'sisma:app_admin_email';
let customAppAdminEmail: string | null = null;
let lastAppAdminEmailSyncAt = 0;

function loadAppAdminEmailFromDisk(): void {
  try {
    if (!fs.existsSync(APP_ADMIN_EMAIL_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(APP_ADMIN_EMAIL_FILE, 'utf8')) as {
      email?: unknown;
    };
    if (typeof raw?.email === 'string') {
      const clean = raw.email.trim().toLowerCase();
      if (clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
        customAppAdminEmail = clean;
      }
    }
  } catch {
    // Ignore corrupt temp cache
  }
}

loadAppAdminEmailFromDisk();

async function syncAppAdminEmailFromStorage(maxAgeMs = 15_000): Promise<void> {
  if (maxAgeMs > 0 && lastAppAdminEmailSyncAt > 0 && Date.now() - lastAppAdminEmailSyncAt < maxAgeMs) {
    return;
  }
  try {
    if (KV_ENABLED) {
      const remote = await kvGet<{ email?: unknown }>(KV_APP_ADMIN_EMAIL_KEY, maxAgeMs);
      lastAppAdminEmailSyncAt = Date.now();
      if (typeof remote?.email === 'string') {
        const clean = remote.email.trim().toLowerCase();
        if (clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
          customAppAdminEmail = clean;
        }
      }
      return;
    }
    if (fcmServiceAccount) {
      const remote = await readServerFirestoreNotifBlob<{ email?: unknown }>(
        'notif_app_admin_email',
        maxAgeMs
      );
      lastAppAdminEmailSyncAt = Date.now();
      if (typeof remote?.email === 'string') {
        const clean = remote.email.trim().toLowerCase();
        if (clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
          customAppAdminEmail = clean;
        }
      }
    }
  } catch {
    // Non-fatal storage sync
  }
}

async function persistAppAdminEmail(email: string): Promise<boolean> {
  const clean = email.trim().toLowerCase();
  if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return false;
  const payload = { email: clean, updatedAt: new Date().toISOString() };
  try {
    fs.writeFileSync(APP_ADMIN_EMAIL_FILE, JSON.stringify(payload), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal disk write
  }
  lastAppAdminEmailSyncAt = Date.now();
  if (KV_ENABLED) {
    return kvSet(KV_APP_ADMIN_EMAIL_KEY, payload);
  }
  if (fcmServiceAccount) {
    await writeServerFirestoreNotifBlob('notif_app_admin_email', payload);
  }
  return true;
}

function getEffectiveAppAdminEmail(): string {
  if (customAppAdminEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customAppAdminEmail)) {
    return customAppAdminEmail;
  }
  const savedOrgEmail =
    typeof sharedState?.data?.organization?.adminEmail === 'string'
      ? sharedState.data.organization.adminEmail.trim().toLowerCase()
      : '';
  if (savedOrgEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(savedOrgEmail)) {
    const sharedMembers = Array.isArray(sharedState?.data?.members)
      ? (sharedState!.data.members as Array<Record<string, unknown>>)
      : [];
    const belongsToMember = sharedMembers.some(
      (m) => typeof m?.email === 'string' && m.email.trim().toLowerCase() === savedOrgEmail
    );
    if (!belongsToMember && !memberCredentials.has(savedOrgEmail)) {
      return savedOrgEmail;
    }
  }
  return envAppAdminEmail;
}

// Deterministic token namespace so tokens remain valid across server restarts & serverless cold starts
function getAppAdminTokenNamespace(): string {
  return envAppAdminPassword
    ? crypto.createHash('sha256').update(envAppAdminPassword).digest('hex')
    : DEFAULT_APP_ADMIN_HASH.hash;
}

const APP_ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const SESSION_COOKIE_NAME = 'sisma_session';

function isHttpsRequest(req: Request): boolean {
  const protoHeader = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const originHeader = String(req.headers.origin || '').toLowerCase();
  return req.secure || protoHeader.includes('https') || originHeader.startsWith('https://');
}

function getCookieValue(req: Request, name: string): string | null {
  const rawCookie = req.headers.cookie;
  if (!rawCookie || typeof rawCookie !== 'string') return null;
  const parts = rawCookie.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return part.slice(eqIdx + 1).trim();
      }
    }
  }
  return null;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(APP_ADMIN_SESSION_TTL_MS / 1000);
  const encoded = encodeURIComponent(token);
  const attrs = isHttpsRequest(req)
    ? `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`
    : `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
  res.append('Set-Cookie', `${SESSION_COOKIE_NAME}=${encoded}; ${attrs}`);
}

function clearSessionCookie(req: Request, res: Response): void {
  const attrs = isHttpsRequest(req)
    ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
  res.append('Set-Cookie', `${SESSION_COOKIE_NAME}=; ${attrs}`);
}

function isSameOriginBrowserRequest(req: Request): boolean {
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!expectedHost) return false;
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
  const candidate = origin || referer;
  if (!candidate) {
    return req.headers['x-requested-with'] === 'XMLHttpRequest';
  }
  try {
    const parsed = new URL(candidate);
    return parsed.host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

function extractRequestAuthToken(req: Request, allowCookie = true): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  if (!allowCookie) return null;
  const cookieToken = getCookieValue(req, SESSION_COOKIE_NAME);
  if (!cookieToken) return null;
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && !isSameOriginBrowserRequest(req)) {
    return null;
  }
  return cookieToken;
}

function issueAppAdminSessionToken(email: string): string {
  const expiresAt = Date.now() + APP_ADMIN_SESSION_TTL_MS;
  return signStatelessPayload(
    {
      role: 'administrator',
      email: email.trim().toLowerCase(),
      exp: expiresAt,
      jti: crypto.randomBytes(12).toString('hex'),
    },
    `${getStatelessSigningKey()}:${getAppAdminTokenNamespace()}`
  );
}

const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const adminSessions = new Map<string, number>();

function getAdminTokenSecret(): string {
  const active = getActiveAdminHash();
  return `${getStatelessSigningKey()}:${active?.hash || 'none'}`;
}

function issueAdminToken(): string {
  const now = Date.now();
  for (const [token, expiresAt] of adminSessions.entries()) {
    if (expiresAt <= now) adminSessions.delete(token);
  }
  const expiresAt = now + SESSION_TTL_MS;
  const token = signStatelessPayload(
    { role: 'push-admin', exp: expiresAt, jti: crypto.randomBytes(12).toString('hex') },
    getAdminTokenSecret()
  );
  adminSessions.set(token, expiresAt);
  return token;
}

function verifyAppAdminSessionPayload(
  token: string
): { role?: string; email?: string; exp?: number } | null {
  const signingKeys = getCandidateStatelessSigningKeys();
  const ns = getAppAdminTokenNamespace();
  for (const key of signingKeys) {
    const primary = verifyStatelessPayload<{ role?: string; email?: string; exp?: number }>(
      token,
      `${key}:${ns}`
    );
    if (primary && primary.role === 'administrator' && typeof primary.exp === 'number' && primary.exp > Date.now()) {
      return primary;
    }
    const legacy = verifyStatelessPayload<{ role?: string; email?: string; exp?: number }>(
      token,
      `${key}:${activeAppAdminHash.hash}`
    );
    if (legacy && legacy.role === 'administrator' && typeof legacy.exp === 'number' && legacy.exp > Date.now()) {
      return legacy;
    }
  }
  return null;
}

function isValidAppAdminSessionToken(token: string): boolean {
  return verifyAppAdminSessionPayload(token) !== null;
}

interface ManagerTokenPayload {
  role?: string;
  email?: string;
  memberId?: string;
  name?: string;
  position?: string;
  exp?: number;
}

function issueManagerSessionToken(
  email: string,
  meta?: { memberId?: string; name?: string; position?: string }
): string {
  const expiresAt = Date.now() + APP_ADMIN_SESSION_TTL_MS;
  return signStatelessPayload(
    {
      role: 'manager',
      email: email.trim().toLowerCase(),
      ...(meta?.memberId ? { memberId: meta.memberId.trim() } : {}),
      ...(meta?.name ? { name: meta.name.trim() } : {}),
      ...(meta?.position ? { position: meta.position.trim() } : {}),
      exp: expiresAt,
      jti: crypto.randomBytes(12).toString('hex'),
    },
    `${getStatelessSigningKey()}:manager:${getAppAdminTokenNamespace()}`
  );
}

function verifyManagerSessionPayload(token: string): ManagerTokenPayload | null {
  const signingKeys = getCandidateStatelessSigningKeys();
  const ns = getAppAdminTokenNamespace();
  for (const key of signingKeys) {
    const primary = verifyStatelessPayload<ManagerTokenPayload>(
      token,
      `${key}:manager:${ns}`
    );
    if (
      primary &&
      primary.role === 'manager' &&
      typeof primary.email === 'string' &&
      typeof primary.exp === 'number' &&
      primary.exp > Date.now()
    ) {
      return primary;
    }
    const legacy = verifyStatelessPayload<ManagerTokenPayload>(
      token,
      `${key}:manager:${activeAppAdminHash.hash}`
    );
    if (
      legacy &&
      legacy.role === 'manager' &&
      typeof legacy.email === 'string' &&
      typeof legacy.exp === 'number' &&
      legacy.exp > Date.now()
    ) {
      return legacy;
    }
  }
  return null;
}

function isValidManagerSessionToken(token: string): boolean {
  return verifyManagerSessionPayload(token) !== null;
}

// ---------------------------------------------------------------------------
// Member / Manager Visit Token & Access Log Store (Login + App Visit Tracker)
// ---------------------------------------------------------------------------
const VISIT_COOKIE_NAME = 'sisma_visit_token';
const VISIT_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

interface MemberVisitTokenPayload {
  kind?: string;
  email?: string;
  name?: string;
  exp?: number;
}

function issueMemberVisitToken(email: string, name?: string): string {
  const normEmail = email.trim().toLowerCase();
  const expiresAt = Date.now() + VISIT_TOKEN_TTL_MS;
  return signStatelessPayload(
    {
      kind: 'sisma-visit',
      email: normEmail,
      ...(name && name.trim() ? { name: name.trim().slice(0, 120) } : {}),
      exp: expiresAt,
      jti: crypto.randomBytes(8).toString('hex'),
    },
    `${getStatelessSigningKey()}:visit:${getAppAdminTokenNamespace()}`
  );
}

function verifyMemberVisitToken(token: string): MemberVisitTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  const signingKeys = getCandidateStatelessSigningKeys();
  const ns = getAppAdminTokenNamespace();
  for (const key of signingKeys) {
    const parsed = verifyStatelessPayload<MemberVisitTokenPayload>(
      trimmed,
      `${key}:visit:${ns}`
    );
    if (
      parsed &&
      parsed.kind === 'sisma-visit' &&
      typeof parsed.email === 'string' &&
      parsed.email.includes('@') &&
      typeof parsed.exp === 'number' &&
      parsed.exp > Date.now()
    ) {
      return parsed;
    }
  }
  return null;
}

function setMemberVisitCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(VISIT_TOKEN_TTL_MS / 1000);
  const encoded = encodeURIComponent(token);
  const attrs = isHttpsRequest(req)
    ? `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`
    : `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
  res.append('Set-Cookie', `${VISIT_COOKIE_NAME}=${encoded}; ${attrs}`);
}

function clearMemberVisitCookie(req: Request, res: Response): void {
  const attrs = isHttpsRequest(req)
    ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
  res.append('Set-Cookie', `${VISIT_COOKIE_NAME}=; ${attrs}`);
}

type AccessLogEventType = 'MASUK' | 'KELUAR' | 'KUNJUNGAN' | 'AKTIVITAS' | 'KEAMANAN';
type AccessLogMethod =
  | 'Password'
  | 'Google'
  | 'Sidik Jari'
  | 'Registrasi'
  | 'Sesi Aktif'
  | 'Logout'
  | 'Ganti Email'
  | 'Reset Password'
  | 'Tambah Data'
  | 'Ubah Data'
  | 'Hapus Data'
  | 'Setujui'
  | 'Tolak'
  | 'Upload Dokumen'
  | 'Pengumuman'
  | 'Backup'
  | 'Restore'
  | 'Buka Menu'
  | 'Sistem';
type AccessLogPlatform = 'Web Browser' | 'PWA Mobile' | 'Android APK';
type AccessLogAccountType = 'pengurus' | 'anggota';

interface AccessLogEntry {
  id: string;
  userName: string;
  userEmail: string;
  userRole: string;
  accountType: AccessLogAccountType;
  eventType: AccessLogEventType;
  method: AccessLogMethod;
  platform: AccessLogPlatform;
  deviceLabel: string;
  timestamp: string;
  module?: string;
  summary?: string;
  targetName?: string;
}

const ACCESS_LOGS_FILE = resolveServerDataFile('sisma-access-logs.json');
const ACCESS_LOGS_TMP_FILE = `${ACCESS_LOGS_FILE}.tmp`;
const KV_ACCESS_LOGS_KEY = 'sisma:access_logs';
let accessLogs: AccessLogEntry[] = [];
let lastAccessLogsFirestoreSyncAt = 0;
let lastAccessLogsArchiveSyncAt = 0;
let accessLogsPersistInFlight = false;
let accessLogsPersistQueued = false;
let accessLogsPersistPromise: Promise<void> | null = null;

function mergeAccessLogArrays(
  currentList: AccessLogEntry[],
  incomingList: AccessLogEntry[]
): AccessLogEntry[] {
  const byId = new Map<string, AccessLogEntry>();
  for (const item of currentList) {
    if (item?.id && !byId.has(item.id)) byId.set(item.id, item);
  }
  for (const item of incomingList) {
    if (item?.id && !byId.has(item.id)) byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort(
    (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
  );
}

function sanitizeAccessLogEntry(raw: unknown): AccessLogEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<AccessLogEntry>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.timestamp !== 'string' || !r.timestamp.trim()) return null;
  const validEventTypes: AccessLogEventType[] = [
    'MASUK',
    'KELUAR',
    'KUNJUNGAN',
    'AKTIVITAS',
    'KEAMANAN',
  ];
  const eventType: AccessLogEventType = validEventTypes.includes(r.eventType as AccessLogEventType)
    ? (r.eventType as AccessLogEventType)
    : 'MASUK';
  const validMethods: AccessLogMethod[] = [
    'Password',
    'Google',
    'Sidik Jari',
    'Registrasi',
    'Sesi Aktif',
    'Logout',
    'Ganti Email',
    'Reset Password',
    'Tambah Data',
    'Ubah Data',
    'Hapus Data',
    'Setujui',
    'Tolak',
    'Upload Dokumen',
    'Pengumuman',
    'Backup',
    'Restore',
    'Buka Menu',
    'Sistem',
  ];
  const method: AccessLogMethod = validMethods.includes(r.method as AccessLogMethod)
    ? (r.method as AccessLogMethod)
    : eventType === 'KUNJUNGAN'
      ? 'Sesi Aktif'
      : eventType === 'KELUAR'
        ? 'Logout'
        : eventType === 'AKTIVITAS'
          ? 'Ubah Data'
          : 'Password';
  const validPlatforms: AccessLogPlatform[] = ['Web Browser', 'PWA Mobile', 'Android APK'];
  const platform: AccessLogPlatform = validPlatforms.includes(r.platform as AccessLogPlatform)
    ? (r.platform as AccessLogPlatform)
    : 'Web Browser';
  const accountType: AccessLogAccountType = r.accountType === 'pengurus' ? 'pengurus' : 'anggota';
  const mod =
    typeof r.module === 'string' && r.module.trim() ? r.module.trim().slice(0, 80) : undefined;
  const sum =
    typeof r.summary === 'string' && r.summary.trim() ? r.summary.trim().slice(0, 400) : undefined;
  const tgt =
    typeof r.targetName === 'string' && r.targetName.trim()
      ? r.targetName.trim().slice(0, 160)
      : undefined;
  return {
    id: r.id.trim().slice(0, 80),
    userName:
      typeof r.userName === 'string' && r.userName.trim()
        ? r.userName.trim().slice(0, 120)
        : 'Anggota',
    userEmail:
      typeof r.userEmail === 'string' ? r.userEmail.trim().toLowerCase().slice(0, 160) : '',
    userRole:
      typeof r.userRole === 'string' && r.userRole.trim()
        ? r.userRole.trim().slice(0, 100)
        : 'Anggota Majlis',
    accountType,
    eventType,
    method,
    platform,
    deviceLabel:
      typeof r.deviceLabel === 'string' && r.deviceLabel.trim()
        ? r.deviceLabel.trim().slice(0, 64)
        : 'Perangkat Web',
    timestamp: r.timestamp.trim().slice(0, 64),
    ...(mod ? { module: mod } : {}),
    ...(sum ? { summary: sum } : {}),
    ...(tgt ? { targetName: tgt } : {}),
  };
}

function loadAccessLogsFromDisk(): void {
  try {
    if (!fs.existsSync(ACCESS_LOGS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(ACCESS_LOGS_FILE, 'utf8')) as unknown;
    if (!Array.isArray(raw)) return;
    accessLogs = raw
      .map(sanitizeAccessLogEntry)
      .filter((x): x is AccessLogEntry => x !== null)
      .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));
  } catch {
    // Ignore corrupt temp cache
  }
}

loadAccessLogsFromDisk();

async function persistAccessLogEntryToFirestoreCollection(entry: AccessLogEntry): Promise<void> {
  if (!fcmServiceAccount || !entry?.id) return;
  const docId = entry.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  if (!docId) return;
  const nowIso = new Date().toISOString();
  const fields: Record<string, { stringValue?: string; timestampValue?: string }> = {
    id: { stringValue: docId },
    userName: { stringValue: (entry.userName || 'Pengguna SISMA').slice(0, 120) },
    userEmail: { stringValue: (entry.userEmail || '').slice(0, 160) },
    userRole: { stringValue: (entry.userRole || 'Anggota').slice(0, 100) },
    accountType: { stringValue: entry.accountType === 'pengurus' ? 'pengurus' : 'anggota' },
    eventType: { stringValue: entry.eventType },
    method: { stringValue: (entry.method || 'Sesi Aktif').slice(0, 48) },
    platform: { stringValue: entry.platform },
    deviceLabel: { stringValue: (entry.deviceLabel || 'Perangkat').slice(0, 64) },
    timestamp: { stringValue: (entry.timestamp || nowIso).slice(0, 64) },
    ownerUid: { stringValue: 'server_admin' },
    createdAt: { timestampValue: nowIso },
    updatedAt: { timestampValue: nowIso },
  };
  if (entry.module) fields.module = { stringValue: entry.module.slice(0, 80) };
  if (entry.summary) fields.summary = { stringValue: entry.summary.slice(0, 400) };
  if (entry.targetName) fields.targetName = { stringValue: entry.targetName.slice(0, 160) };
  let lastStatus: number | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      // Create-only (POST with documentId) so existing immutable logs are never overwritten or deleted.
      const { res } = await fetchAdminFirestore(
        `documents/access_logs?documentId=${encodeURIComponent(docId)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields }),
          timeoutMs: 4500,
        }
      );
      if (!res) {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 350));
          continue;
        }
        break;
      }
      lastStatus = res.status;
      if (res.ok || res.status === 409) {
        return;
      }
      const isTransient =
        res.status === 429 ||
        res.status === 500 ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504;
      if (isTransient && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        continue;
      }
      break;
    } catch {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        continue;
      }
      break;
    }
  }
  if (!isAdminFirestoreTemporarilyUnavailable()) {
    console.warn(
      `[SISMA] Arsip access_logs gagal ditulis (${docId}, HTTP ${lastStatus ?? 'network'}).`
    );
  }
}

function parseFirestoreAccessLogDoc(doc: {
  name?: string;
  fields?: Record<string, { stringValue?: string }>;
}): AccessLogEntry | null {
  const f = doc?.fields;
  if (!f) return null;
  const fallbackId =
    typeof doc.name === 'string' ? doc.name.split('/').filter(Boolean).pop() || '' : '';
  return sanitizeAccessLogEntry({
    id: f.id?.stringValue || fallbackId,
    userName: f.userName?.stringValue || '',
    userEmail: f.userEmail?.stringValue || '',
    userRole: f.userRole?.stringValue || '',
    accountType: f.accountType?.stringValue || 'anggota',
    eventType: f.eventType?.stringValue || 'KUNJUNGAN',
    method: f.method?.stringValue || 'Sesi Aktif',
    platform: f.platform?.stringValue || 'Web Browser',
    deviceLabel: f.deviceLabel?.stringValue || 'Perangkat Web',
    timestamp: f.timestamp?.stringValue || '',
    module: f.module?.stringValue,
    summary: f.summary?.stringValue,
    targetName: f.targetName?.stringValue,
  });
}

async function syncAccessLogsFromFirestoreArchive(force = false): Promise<void> {
  if (!fcmServiceAccount) return;
  if (!force && lastAccessLogsArchiveSyncAt > 0 && Date.now() - lastAccessLogsArchiveSyncAt < 60_000) {
    return;
  }
  try {
    const collected: AccessLogEntry[] = [];
    const MAX_ARCHIVE_PAGES = 4; // Cap at 1,200 newest entries to protect Firestore free-tier read quota
    let pageToken = '';
    let useOrderBy = true;
    for (let page = 0; page < MAX_ARCHIVE_PAGES; page += 1) {
      const baseQs = useOrderBy ? 'pageSize=300&orderBy=createdAt%20desc' : 'pageSize=300';
      const qs = pageToken
        ? `${baseQs}&pageToken=${encodeURIComponent(pageToken)}`
        : baseQs;
      const { res } = await fetchAdminFirestore(`documents/access_logs?${qs}`, {
        timeoutMs: 5000,
      });
      if ((!res || !res.ok) && useOrderBy && page === 0 && res?.status === 400) {
        // Fallback if legacy documents lack createdAt or composite ordering fails
        useOrderBy = false;
        page -= 1;
        continue;
      }
      if (!res || !res.ok) break;
      const json = (await res.json()) as {
        documents?: Array<{
          name?: string;
          fields?: Record<string, { stringValue?: string }>;
        }>;
        nextPageToken?: string;
      };
      for (const doc of json.documents || []) {
        const parsed = parseFirestoreAccessLogDoc(doc);
        if (parsed) collected.push(parsed);
      }
      if (!json.nextPageToken) break;
      pageToken = json.nextPageToken;
    }
    lastAccessLogsArchiveSyncAt = Date.now();
    if (collected.length > 0) {
      accessLogs = mergeAccessLogArrays(accessLogs, collected);
    }
  } catch {
    // Non-fatal archive read
  }
}

async function syncAccessLogsFromStorage(maxAgeMs = 15_000): Promise<void> {
  if (KV_ENABLED) {
    const remote = await kvGet<unknown[]>(KV_ACCESS_LOGS_KEY, maxAgeMs);
    if (Array.isArray(remote)) {
      const parsed = remote
        .map(sanitizeAccessLogEntry)
        .filter((x): x is AccessLogEntry => x !== null);
      accessLogs = mergeAccessLogArrays(accessLogs, parsed);
    }
    return;
  }
  if (!fcmServiceAccount) return;
  if (maxAgeMs > 0 && lastAccessLogsFirestoreSyncAt > 0 && Date.now() - lastAccessLogsFirestoreSyncAt < maxAgeMs) {
    return;
  }
  try {
    const { res } = await fetchAdminFirestore('documents/server_auth_credentials/access_logs', {
      timeoutMs: 4000,
    });
    if (!res) return;
    lastAccessLogsFirestoreSyncAt = Date.now();
    if (res.ok) {
      const docJson = (await res.json()) as {
        fields?: { payload?: { stringValue?: string } };
      };
      const rawStr = docJson?.fields?.payload?.stringValue;
      if (rawStr) {
        const remote = JSON.parse(rawStr) as unknown;
        if (Array.isArray(remote)) {
          const parsed = remote
            .map(sanitizeAccessLogEntry)
            .filter((x): x is AccessLogEntry => x !== null);
          accessLogs = mergeAccessLogArrays(accessLogs, parsed);
        }
      }
    }
  } catch {
    // Non-fatal Firestore read
  }
  await syncAccessLogsFromFirestoreArchive(false);
}

async function persistAccessLogs(): Promise<void> {
  if (accessLogsPersistInFlight && accessLogsPersistPromise) {
    accessLogsPersistQueued = true;
    await accessLogsPersistPromise;
    return;
  }
  accessLogsPersistInFlight = true;
  accessLogsPersistPromise = (async () => {
    try {
      do {
        accessLogsPersistQueued = false;
      const snapshot = accessLogs;
      try {
        // Atomic write so crashes never truncate or corrupt the full permanent log file
        fs.writeFileSync(ACCESS_LOGS_TMP_FILE, JSON.stringify(snapshot), {
          encoding: 'utf8',
          mode: 0o600,
        });
        fs.renameSync(ACCESS_LOGS_TMP_FILE, ACCESS_LOGS_FILE);
      } catch {
        // Fallback direct write if rename is unsupported on filesystem
        try {
          fs.writeFileSync(ACCESS_LOGS_FILE, JSON.stringify(snapshot), {
            encoding: 'utf8',
            mode: 0o600,
          });
        } catch {
          // Non-fatal disk cache failure
        }
      }
      if (KV_ENABLED) {
        await kvSet(KV_ACCESS_LOGS_KEY, snapshot);
      } else if (fcmServiceAccount) {
        // Keep the single-doc cache under Firestore's 1MB limit for fast reads;
        // older logs are never deleted from memory, disk, or the immutable access_logs collection.
        let cacheSlice = snapshot;
        let payloadStr = JSON.stringify(cacheSlice);
        while (payloadStr.length > 880_000 && cacheSlice.length > 50) {
          cacheSlice = cacheSlice.slice(0, Math.max(50, Math.floor(cacheSlice.length * 0.85)));
          payloadStr = JSON.stringify(cacheSlice);
        }
        if (payloadStr.length <= 900_000) {
          const bodyPayload = JSON.stringify({
            fields: {
              payload: { stringValue: payloadStr },
              totalCount: { integerValue: String(snapshot.length) },
              updatedAt: { stringValue: new Date().toISOString() },
            },
          });
          try {
            const { res, errInfo } = await fetchAdminFirestore(
              'documents/server_auth_credentials/access_logs',
              {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: bodyPayload,
                timeoutMs: 4500,
              }
            );
            if (res?.ok) {
              lastAccessLogsFirestoreSyncAt = Date.now();
            } else if (res?.status === 404 && !errInfo?.isDatabaseMissing) {
              const { res: createRes } = await fetchAdminFirestore(
                'documents/server_auth_credentials?documentId=access_logs',
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: bodyPayload,
                  timeoutMs: 4500,
                }
              );
              if (createRes?.ok) {
                lastAccessLogsFirestoreSyncAt = Date.now();
              }
            }
          } catch {
            // Non-fatal Firestore write
          }
        }
      }
      } while (accessLogsPersistQueued);
    } finally {
      accessLogsPersistInFlight = false;
      accessLogsPersistPromise = null;
    }
  })();
  await accessLogsPersistPromise;
}

function detectClientPlatformAndDevice(
  req: Request,
  rawPlatformHint?: unknown
): { platform: AccessLogPlatform; deviceLabel: string } {
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  const uaLower = ua.toLowerCase();
  const headerHint =
    typeof req.headers['x-sisma-platform'] === 'string'
      ? req.headers['x-sisma-platform'].trim().toLowerCase()
      : '';
  const hint =
    typeof rawPlatformHint === 'string' && rawPlatformHint.trim()
      ? rawPlatformHint.trim().toLowerCase()
      : headerHint;

  let platform: AccessLogPlatform = 'Web Browser';
  if (
    hint === 'apk' ||
    hint === 'android-apk' ||
    uaLower.includes('capacitor') ||
    uaLower.includes('sismaandroid') ||
    (uaLower.includes('android') && uaLower.includes('; wv)'))
  ) {
    platform = 'Android APK';
  } else if (hint === 'pwa' || hint === 'pwa-mobile') {
    platform = 'PWA Mobile';
  }

  let osLabel = 'Perangkat';
  if (uaLower.includes('android')) osLabel = 'Android';
  else if (uaLower.includes('iphone')) osLabel = 'iPhone';
  else if (uaLower.includes('ipad')) osLabel = 'iPad';
  else if (uaLower.includes('windows')) osLabel = 'Windows';
  else if (uaLower.includes('mac os') || uaLower.includes('macintosh')) osLabel = 'macOS';
  else if (uaLower.includes('linux')) osLabel = 'Linux';

  let browserLabel = 'Browser';
  if (platform === 'Android APK') {
    browserLabel = 'Aplikasi APK';
  } else if (uaLower.includes('edg/')) {
    browserLabel = 'Edge';
  } else if (uaLower.includes('opr/') || uaLower.includes('opera')) {
    browserLabel = 'Opera';
  } else if (uaLower.includes('samsungbrowser')) {
    browserLabel = 'Samsung Internet';
  } else if (uaLower.includes('chrome/') && !uaLower.includes('edg/')) {
    browserLabel = 'Chrome';
  } else if (uaLower.includes('firefox/')) {
    browserLabel = 'Firefox';
  } else if (uaLower.includes('safari/') && !uaLower.includes('chrome/')) {
    browserLabel = 'Safari';
  }

  const deviceLabel =
    platform === 'PWA Mobile'
      ? `${osLabel} · PWA`
      : `${osLabel} · ${browserLabel}`;

  return {
    platform,
    deviceLabel: deviceLabel.slice(0, 64),
  };
}

const ACCESS_LOG_LOGIN_DEDUPE_MS = 2_000;
const ACCESS_LOG_VISIT_COOLDOWN_MS = 3_000; // 3 detik hanya untuk mencegah dobel-kirim paralel
const ACCESS_LOG_MENU_COOLDOWN_MS = 1_000; // 1 detik hanya untuk mencegah dobel-klik tidak sengaja

function recordAccessLogEvent(params: {
  req: Request;
  id?: string;
  email: string;
  memberName?: string;
  position?: string;
  eventType: AccessLogEventType;
  method: AccessLogMethod;
  platformHint?: unknown;
  forceAdminFlag?: boolean;
  module?: string;
  summary?: string;
  targetName?: string;
  deferPersist?: boolean;
  onCreated?: (entry: AccessLogEntry) => void;
}): boolean {
  const normEmail = params.email.trim().toLowerCase().slice(0, 160);
  if (!normEmail) return false;

  const requestedId =
    typeof params.id === 'string' && params.id.trim()
      ? params.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)
      : '';
  if (requestedId && accessLogs.some((item) => item.id === requestedId)) {
    return false;
  }

  const isAdminAlias =
    params.forceAdminFlag === true ||
    isConfiguredAdminEmailAlias(normEmail) ||
    isFirebaseAdminEmail(normEmail);
  const matchedMember = isAdminAlias
    ? null
    : findSharedMemberByIdentity({
        email: normEmail,
        name: params.memberName,
      });

  const resolvedEmail = isAdminAlias
    ? normEmail
    : (matchedMember?.email && matchedMember.email.includes('@')
        ? matchedMember.email.trim().toLowerCase()
        : normEmail);
  const resolvedName = isAdminAlias
    ? params.memberName?.trim() || 'Administrator'
    : matchedMember?.name ||
      params.memberName?.trim() ||
      formatFallbackNameFromEmail(resolvedEmail);
  const resolvedRole = isAdminAlias
    ? params.position?.trim() || 'Administrator'
    : matchedMember?.position || params.position?.trim() || 'Anggota Majlis';
  const roleLower = resolvedRole.trim().toLowerCase();
  const isManager =
    isAdminAlias ||
    MANAGER_POSITION_KEYWORDS.some((kw) => roleLower.includes(kw)) ||
    isManagerEmailInSharedState(resolvedEmail, resolvedName);
  const accountType: AccessLogAccountType = isManager ? 'pengurus' : 'anggota';

  const { platform, deviceLabel } = detectClientPlatformAndDevice(params.req, params.platformHint);
  const nowMs = Date.now();
  const cleanModule =
    typeof params.module === 'string' && params.module.trim()
      ? params.module.trim().slice(0, 80)
      : undefined;
  const cleanSummary =
    typeof params.summary === 'string' && params.summary.trim()
      ? params.summary.trim().slice(0, 400)
      : undefined;
  const cleanTargetName =
    typeof params.targetName === 'string' && params.targetName.trim()
      ? params.targetName.trim().slice(0, 160)
      : undefined;

  if (params.eventType === 'MASUK') {
    const recentSameLogin = accessLogs.find((item) => {
      if (item.eventType !== 'MASUK' || item.method !== params.method) return false;
      if (item.userEmail !== resolvedEmail) return false;
      const ts = Date.parse(item.timestamp);
      return Number.isFinite(ts) && nowMs - ts < ACCESS_LOG_LOGIN_DEDUPE_MS;
    });
    if (recentSameLogin) return false;
  } else if (params.eventType === 'KELUAR') {
    const recentSameLogout = accessLogs.find((item) => {
      if (item.eventType !== 'KELUAR' || item.userEmail !== resolvedEmail) return false;
      const ts = Date.parse(item.timestamp);
      return Number.isFinite(ts) && nowMs - ts < 2_000;
    });
    if (recentSameLogout) return false;
  } else if (params.eventType === 'KUNJUNGAN') {
    if (params.method === 'Buka Menu' && cleanModule) {
      const recentSameMenu = accessLogs.find((item) => {
        if (
          item.eventType !== 'KUNJUNGAN' ||
          item.method !== 'Buka Menu' ||
          item.userEmail !== resolvedEmail ||
          item.platform !== platform ||
          item.module !== cleanModule
        ) {
          return false;
        }
        const ts = Date.parse(item.timestamp);
        return Number.isFinite(ts) && nowMs - ts < ACCESS_LOG_MENU_COOLDOWN_MS;
      });
      if (recentSameMenu) return false;
    } else {
      const recentSameVisit = accessLogs.find((item) => {
        if (
          item.userEmail !== resolvedEmail ||
          item.platform !== platform ||
          (item.eventType !== 'KUNJUNGAN' && item.eventType !== 'MASUK') ||
          item.method === 'Buka Menu'
        ) {
          return false;
        }
        const ts = Date.parse(item.timestamp);
        return Number.isFinite(ts) && nowMs - ts < ACCESS_LOG_VISIT_COOLDOWN_MS;
      });
      if (recentSameVisit) return false;
    }
  } else if (params.eventType === 'KEAMANAN') {
    const recentSameSec = accessLogs.find((item) => {
      if (
        item.eventType !== 'KEAMANAN' ||
        item.userEmail !== resolvedEmail ||
        item.method !== params.method ||
        (item.summary || '') !== (cleanSummary || '')
      ) {
        return false;
      }
      const ts = Date.parse(item.timestamp);
      return Number.isFinite(ts) && nowMs - ts < 2_000;
    });
    if (recentSameSec) return false;
  } else if (params.eventType === 'AKTIVITAS') {
    const recentSameActivity = accessLogs.find((item) => {
      if (
        item.eventType !== 'AKTIVITAS' ||
        item.userEmail !== resolvedEmail ||
        item.method !== params.method ||
        (item.module || '') !== (cleanModule || '') ||
        (item.summary || '') !== (cleanSummary || '') ||
        (item.targetName || '') !== (cleanTargetName || '')
      ) {
        return false;
      }
      const ts = Date.parse(item.timestamp);
      return Number.isFinite(ts) && nowMs - ts < 500;
    });
    if (recentSameActivity) return false;
  }

  const entry: AccessLogEntry = {
    id:
      requestedId ||
      `LOG-${nowMs.toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    userName: resolvedName.slice(0, 120),
    userEmail: resolvedEmail.slice(0, 160),
    userRole: resolvedRole.slice(0, 100),
    accountType,
    eventType: params.eventType,
    method: params.method,
    platform,
    deviceLabel,
    timestamp: new Date(nowMs).toISOString(),
    ...(cleanModule ? { module: cleanModule } : {}),
    ...(cleanSummary ? { summary: cleanSummary } : {}),
    ...(cleanTargetName ? { targetName: cleanTargetName } : {}),
  };

  // Append-only, unlimited permanent retention: never truncate or delete older records
  accessLogs = [entry, ...accessLogs];
  if (!params.deferPersist) {
    void persistAccessLogs();
    void persistAccessLogEntryToFirestoreCollection(entry);
  }
  broadcastAccessLogEntry(entry);
  params.onCreated?.(entry);
  return true;
}

async function flushAccessLogEntry(entry: AccessLogEntry | null): Promise<void> {
  if (!entry) return;
  await Promise.allSettled([
    persistAccessLogs(),
    persistAccessLogEntryToFirestoreCollection(entry),
  ]);
}

async function resolveVerifiedActorFromRequest(
  req: Request,
  body?: { visitToken?: unknown; credentialTokens?: unknown }
): Promise<{
  email: string;
  name?: string;
  position?: string;
  forceAdmin: boolean;
} | null> {
  const authToken = extractRequestAuthToken(req, true);
  if (authToken) {
    const adminPayload = verifyAppAdminSessionPayload(authToken);
    if (adminPayload) {
      return {
        email: (adminPayload.email || getEffectiveAppAdminEmail()).trim().toLowerCase(),
        name: 'Administrator',
        position: 'Administrator',
        forceAdmin: true,
      };
    }
    const managerPayload = verifyManagerSessionPayload(authToken);
    if (managerPayload?.email) {
      return {
        email: managerPayload.email.trim().toLowerCase(),
        name: (managerPayload.name || '').trim() || undefined,
        position: (managerPayload.position || '').trim() || undefined,
        forceAdmin: false,
      };
    }
    const verifiedFb = await resolveVerifiedFirebaseBearer(authToken);
    if (verifiedFb?.email) {
      const fbEmail = verifiedFb.email.trim().toLowerCase();
      return {
        email: fbEmail,
        name: (verifiedFb.displayName || '').trim() || undefined,
        forceAdmin: isFirebaseAdminEmail(fbEmail),
      };
    }
  }

  const visitTokenCandidate =
    (typeof body?.visitToken === 'string' ? body.visitToken.trim() : '') ||
    (typeof req.headers['x-sisma-visit-token'] === 'string'
      ? req.headers['x-sisma-visit-token'].trim()
      : '') ||
    getCookieValue(req, VISIT_COOKIE_NAME) ||
    '';
  const verifiedVisit = visitTokenCandidate ? verifyMemberVisitToken(visitTokenCandidate) : null;
  if (verifiedVisit?.email) {
    const visitEmail = verifiedVisit.email.trim().toLowerCase();
    return {
      email: visitEmail,
      name: (verifiedVisit.name || '').trim() || undefined,
      forceAdmin: isConfiguredAdminEmailAlias(visitEmail),
    };
  }

  const backupCandidates: string[] = [];
  const cookieBackup = getCookieValue(req, CRED_BACKUP_COOKIE_NAME);
  if (cookieBackup) backupCandidates.push(cookieBackup);
  if (Array.isArray(body?.credentialTokens)) {
    for (const item of body.credentialTokens.slice(0, 4)) {
      if (typeof item === 'string' && item.trim()) {
        backupCandidates.push(item.trim());
      }
    }
  }
  for (const tok of backupCandidates) {
    const decrypted = decryptCredentialBackupToken(tok);
    if (decrypted?.email && decrypted.passwordHash) {
      return {
        email: decrypted.email.trim().toLowerCase(),
        name: (decrypted.memberName || '').trim() || undefined,
        forceAdmin: false,
      };
    }
  }

  return null;
}

const MANAGER_POSITION_KEYWORDS = [
  'admin',
  'administrator',
  'ketua',
  'wakil',
  'sekretaris',
  'bendahara',
  'koordinator',
  'pengurus',
  'pembina',
  'penasehat',
];

function isConfiguredAdminEmailAlias(email: string): boolean {
  const norm = email.trim().toLowerCase();
  if (!norm) return false;
  if (
    norm === envAppAdminEmail ||
    norm === 'admin@hijratulfata.org' ||
    norm === 'admin@gmail.com'
  ) {
    return true;
  }
  if (customAppAdminEmail && norm === customAppAdminEmail) {
    return true;
  }
  const savedOrgEmail =
    typeof sharedState?.data?.organization?.adminEmail === 'string'
      ? sharedState.data.organization.adminEmail.trim().toLowerCase()
      : '';
  if (!savedOrgEmail || norm !== savedOrgEmail) {
    return false;
  }
  // Jangan anggap email anggota biasa sebagai alias Administrator
  const sharedMembers = Array.isArray(sharedState?.data?.members)
    ? (sharedState!.data.members as Array<Record<string, unknown>>)
    : [];
  const belongsToMember = sharedMembers.some(
    (m) => typeof m?.email === 'string' && m.email.trim().toLowerCase() === norm
  );
  return !belongsToMember && !memberCredentials.has(norm);
}

function resolveMemberPositionFromSharedState(identity: {
  email?: string;
  memberId?: string;
  name?: string;
}): string | null {
  const matched = findSharedMemberByIdentity({
    memberId: identity.memberId,
    email: identity.email,
    name: identity.name,
  });
  return matched?.position || null;
}

function isManagerEmailInSharedState(email: string, name?: string): boolean {
  const norm = email.trim().toLowerCase();
  if (!norm && !name) return false;
  if (norm && isConfiguredAdminEmailAlias(norm)) return true;
  const pos = resolveMemberPositionFromSharedState({ email: norm, name });
  if (!pos) return false;
  const posLower = pos.trim().toLowerCase();
  return MANAGER_POSITION_KEYWORDS.some((kw) => posLower.includes(kw));
}

function isArisanEditorPosition(position: string): boolean {
  const r = position.trim().toLowerCase();
  if (!r) return false;
  return (
    r.includes('bendahara') ||
    r.includes('sekretaris') ||
    /(?:^|[\s_-])admin(?:istrator)?(?:$|[\s_0-9-])/.test(r)
  );
}

function isSekretarisEditorPosition(position: string): boolean {
  const r = position.trim().toLowerCase();
  if (!r) return false;
  return (
    r.includes('sekretaris') ||
    /(?:^|[\s_-])admin(?:istrator)?(?:$|[\s_0-9-])/.test(r)
  );
}

function isBendaharaUtamaEditorPosition(position: string): boolean {
  const r = position.trim().toLowerCase();
  if (!r) return false;
  return (
    /(?:^|[\s_-])admin(?:istrator)?(?:$|[\s_0-9-])/.test(r) ||
    (r.includes('bendahara') && !r.includes('kegiatan'))
  );
}

function isBendaharaKegiatanEditorPosition(position: string): boolean {
  const r = position.trim().toLowerCase();
  if (!r) return false;
  return (
    /(?:^|[\s_-])admin(?:istrator)?(?:$|[\s_0-9-])/.test(r) ||
    (r.includes('bendahara') && !r.includes('utama'))
  );
}

interface SyncActorPermissions {
  isManager: boolean;
  arisanRole: 'arisan-editor' | 'non-editor-manager' | 'none';
  canEditSekretaris: boolean;
  canEditBendaharaUtama: boolean;
  canEditBendaharaKegiatan: boolean;
}

function classifySyncActorPermissions(token?: string | null): SyncActorPermissions {
  if (!token || typeof token !== 'string') {
    return {
      isManager: false,
      arisanRole: 'none',
      canEditSekretaris: false,
      canEditBendaharaUtama: false,
      canEditBendaharaKegiatan: false,
    };
  }
  const trimmed = token.trim();
  if (!trimmed) {
    return {
      isManager: false,
      arisanRole: 'none',
      canEditSekretaris: false,
      canEditBendaharaUtama: false,
      canEditBendaharaKegiatan: false,
    };
  }
  if (isValidAppAdminSessionToken(trimmed)) {
    return {
      isManager: true,
      arisanRole: 'arisan-editor',
      canEditSekretaris: true,
      canEditBendaharaUtama: true,
      canEditBendaharaKegiatan: true,
    };
  }
  const verifiedManager = verifyManagerSessionPayload(trimmed);
  if (verifiedManager && verifiedManager.email) {
    if (isConfiguredAdminEmailAlias(verifiedManager.email)) {
      return {
        isManager: true,
        arisanRole: 'arisan-editor',
        canEditSekretaris: true,
        canEditBendaharaUtama: true,
        canEditBendaharaKegiatan: true,
      };
    }
    const livePosition = resolveMemberPositionFromSharedState({
      memberId: verifiedManager.memberId,
      email: verifiedManager.email,
      name: verifiedManager.name,
    });
    const effectivePosition = livePosition || verifiedManager.position || '';
    const posLower = effectivePosition.trim().toLowerCase();
    const isMgr =
      MANAGER_POSITION_KEYWORDS.some((kw) => posLower.includes(kw)) ||
      isManagerEmailInSharedState(verifiedManager.email, verifiedManager.name);
    if (!isMgr) {
      return {
        isManager: false,
        arisanRole: 'none',
        canEditSekretaris: false,
        canEditBendaharaUtama: false,
        canEditBendaharaKegiatan: false,
      };
    }
    return {
      isManager: true,
      arisanRole: isArisanEditorPosition(effectivePosition)
        ? 'arisan-editor'
        : 'non-editor-manager',
      canEditSekretaris: isSekretarisEditorPosition(effectivePosition),
      canEditBendaharaUtama: isBendaharaUtamaEditorPosition(effectivePosition),
      canEditBendaharaKegiatan: isBendaharaKegiatanEditorPosition(effectivePosition),
    };
  }
  return {
    isManager: false,
    arisanRole: 'none',
    canEditSekretaris: false,
    canEditBendaharaUtama: false,
    canEditBendaharaKegiatan: false,
  };
}

async function classifySyncActorPermissionsAsync(
  token?: string | null
): Promise<SyncActorPermissions> {
  const syncPerms = classifySyncActorPermissions(token);
  if (syncPerms.isManager || !token || typeof token !== 'string') {
    return syncPerms;
  }
  const verifiedFb = await resolveVerifiedFirebaseBearer(token.trim());
  if (!verifiedFb) {
    return syncPerms;
  }
  return resolveFirebaseActorPermissions(verifiedFb);
}

function isValidManagerOrAdminRequest(req: Request): boolean {
  if (isValidAdminRequest(req)) return true;
  const token = extractRequestAuthToken(req);
  if (!token) return false;
  return isValidManagerSessionToken(token);
}

async function isValidManagerOrAdminRequestAsync(req: Request): Promise<boolean> {
  if (isValidManagerOrAdminRequest(req)) return true;
  if (await isValidAdminRequestAsync(req)) return true;
  const token = extractRequestAuthToken(req);
  if (!token) return false;
  const verifiedFb = await resolveVerifiedFirebaseBearer(token);
  if (!verifiedFb) return false;
  return resolveFirebaseActorPermissions(verifiedFb).isManager;
}

function isValidAdminRequest(req: Request): boolean {
  const token = extractRequestAuthToken(req);
  if (!token) return false;

  if (isValidAppAdminSessionToken(token)) {
    return true;
  }

  const expiresAt = adminSessions.get(token);
  if (expiresAt) {
    if (expiresAt <= Date.now()) {
      adminSessions.delete(token);
      return false;
    }
    return true;
  }

  // Stateless verification so tokens work across Vercel Serverless instances
  const verified = verifyStatelessPayload<{ role?: string; exp?: number }>(
    token,
    getAdminTokenSecret()
  );
  if (!verified || verified.role !== 'push-admin' || typeof verified.exp !== 'number') {
    return false;
  }
  return verified.exp > Date.now();
}

async function isValidAdminRequestAsync(req: Request): Promise<boolean> {
  if (isValidAdminRequest(req)) return true;
  const token = extractRequestAuthToken(req);
  if (!token) return false;
  const verifiedFb = await resolveVerifiedFirebaseBearer(token);
  if (!verifiedFb) return false;
  return isFirebaseAdminEmail(verifiedFb.email);
}

// ---------------------------------------------------------------------------
// In-App Broadcast Announcement Store (delivers even when browser push = 0)
// ---------------------------------------------------------------------------
interface StoredAnnouncement {
  id: string;
  title: string;
  body: string;
  url: string;
  sender: string;
  createdAt: string;
  pushSent: number;
}

const MAX_ANNOUNCEMENTS = 30;
const ANNOUNCEMENTS_FILE = resolveServerDataFile('sisma-announcements.json');
const ANNOUNCEMENTS_META_FILE = resolveServerDataFile('sisma-announcements-meta.json');
const KV_ANNOUNCEMENTS_KEY = 'sisma:announcements';
const KV_ANNOUNCEMENTS_META_KEY = 'sisma:announcements:meta';
let announcements: StoredAnnouncement[] = [];
let announcementNotifyAfterTs = 0;

function loadAnnouncementsFromDisk(): void {
  try {
    if (fs.existsSync(ANNOUNCEMENTS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(ANNOUNCEMENTS_FILE, 'utf8')) as unknown;
      if (Array.isArray(raw)) {
        announcements = raw
          .filter(
            (item): item is StoredAnnouncement =>
              Boolean(item) &&
              typeof (item as StoredAnnouncement).id === 'string' &&
              typeof (item as StoredAnnouncement).title === 'string' &&
              typeof (item as StoredAnnouncement).body === 'string' &&
              typeof (item as StoredAnnouncement).createdAt === 'string'
          )
          .slice(0, MAX_ANNOUNCEMENTS);
      }
    }
  } catch {
    // Ignore corrupt temp cache
  }
  try {
    if (fs.existsSync(ANNOUNCEMENTS_META_FILE)) {
      const meta = JSON.parse(fs.readFileSync(ANNOUNCEMENTS_META_FILE, 'utf8')) as {
        notifyAfterTs?: unknown;
      };
      if (typeof meta?.notifyAfterTs === 'number' && Number.isFinite(meta.notifyAfterTs)) {
        announcementNotifyAfterTs = Math.max(announcementNotifyAfterTs, meta.notifyAfterTs);
      }
    }
  } catch {
    // Ignore corrupt temp cache
  }
}

const firestoreNotifSyncTimestamps = new Map<string, number>();
const lastWrittenNotifBlobPayload = new Map<string, string>();
let lastNotifFirestoreError: { docName: string; message: string; at: number } | null = null;
const NOTIF_FIRESTORE_ERROR_TTL_MS = 10 * 60 * 1000;
const ADMIN_FIRESTORE_UNAVAILABLE_TTL_MS = 30 * 60 * 1000;
const ADMIN_FIRESTORE_QUOTA_COOLDOWN_MS = 5 * 60 * 1000;

let resolvedAdminFirestoreDbId: string | null = null;
let adminFirestoreUnavailable: {
  reason: 'no_database' | 'service_disabled' | 'quota_exhausted';
  message: string;
  until: number;
} | null = null;

function isAdminFirestoreTemporarilyUnavailable(): boolean {
  if (!adminFirestoreUnavailable) return false;
  if (Date.now() >= adminFirestoreUnavailable.until) {
    adminFirestoreUnavailable = null;
    return false;
  }
  return true;
}

function getClientAppletFirestoreDatabaseId(): string {
  const cfgDb =
    typeof BUNDLED_FIREBASE_APPLET_CONFIG.firestoreDatabaseId === 'string'
      ? BUNDLED_FIREBASE_APPLET_CONFIG.firestoreDatabaseId.trim()
      : '';
  if (cfgDb) return cfgDb;
  const envDb = (process.env.VITE_FIREBASE_DATABASE_ID || process.env.FIREBASE_DATABASE_ID || '').trim();
  if (envDb) return envDb;
  return '(default)';
}

function getAdminFirestoreCandidateDatabaseIds(): string[] {
  const candidates: string[] = [];
  const add = (db?: string | null) => {
    const clean = typeof db === 'string' ? db.trim() : '';
    if (clean && !candidates.includes(clean)) {
      candidates.push(clean);
    }
  };
  if (resolvedAdminFirestoreDbId) {
    add(resolvedAdminFirestoreDbId);
  }
  const explicitAdminDb = (process.env.FIREBASE_DATABASE_ID || '').trim();
  add(explicitAdminDb);

  const bundledProject =
    typeof BUNDLED_FIREBASE_APPLET_CONFIG.projectId === 'string'
      ? BUNDLED_FIREBASE_APPLET_CONFIG.projectId.trim()
      : '';
  const bundledDb =
    typeof BUNDLED_FIREBASE_APPLET_CONFIG.firestoreDatabaseId === 'string'
      ? BUNDLED_FIREBASE_APPLET_CONFIG.firestoreDatabaseId.trim()
      : '';

  // Only try the AI Studio named database when the service account belongs to the same project
  if (fcmServiceAccount && bundledProject && fcmServiceAccount.project_id === bundledProject) {
    add(bundledDb);
  }
  add('(default)');
  return candidates;
}

function isNonFatalFcmMirrorErrorMessage(message: string): boolean {
  return /database firestore \(default\)|does not exist|cloud firestore api|service_disabled|permission_denied|belum dibuat|belum diaktifkan/i.test(
    message
  );
}

function recordNotifFirestoreError(docName: string, message: string): void {
  const safeMsg = message.replace(/\s+/g, ' ').trim().slice(0, 180);
  if (
    (isAdminFirestoreTemporarilyUnavailable() &&
      adminFirestoreUnavailable?.reason !== 'quota_exhausted') ||
    isNonFatalFcmMirrorErrorMessage(safeMsg)
  ) {
    return;
  }
  lastNotifFirestoreError = { docName, message: safeMsg, at: Date.now() };
  console.warn(`[SISMA] Firestore sync (${docName}): ${safeMsg}`);
}

function clearNotifFirestoreError(docName: string): void {
  if (lastNotifFirestoreError && lastNotifFirestoreError.docName === docName) {
    lastNotifFirestoreError = null;
  }
}

function getActiveNotifFirestoreWarning(): string | null {
  // When the FCM service account project only handles FCM (no default Firestore DB or API disabled),
  // app data already runs on the provisioned Firestore DB + durable server storage, so avoid false alarms.
  if (
    isAdminFirestoreTemporarilyUnavailable() &&
    adminFirestoreUnavailable?.reason !== 'quota_exhausted'
  ) {
    return null;
  }
  if (!lastNotifFirestoreError) return null;
  if (Date.now() - lastNotifFirestoreError.at > NOTIF_FIRESTORE_ERROR_TTL_MS) {
    lastNotifFirestoreError = null;
    return null;
  }
  return `Sinkronisasi cadangan Firestore dijeda sementara (${lastNotifFirestoreError.docName}: ${lastNotifFirestoreError.message}). Data sementara memakai cache server.`;
}

const SAFE_FIRESTORE_STATUS_CODES = new Set([
  'PERMISSION_DENIED',
  'UNAUTHENTICATED',
  'NOT_FOUND',
  'FAILED_PRECONDITION',
  'INVALID_ARGUMENT',
  'RESOURCE_EXHAUSTED',
  'UNAVAILABLE',
  'DEADLINE_EXCEEDED',
  'ALREADY_EXISTS',
]);

interface InspectedFirestoreError {
  safeText: string;
  statusCode: string;
  isDatabaseMissing: boolean;
  isServiceDisabled: boolean;
}

async function inspectFirestoreErrorResponse(res: globalThis.Response): Promise<InspectedFirestoreError> {
  let statusCode = '';
  let rawMessage = '';
  try {
    const rawText = await res.text();
    if (rawText) {
      const json = JSON.parse(rawText) as { error?: { status?: unknown; message?: unknown } };
      const candidate = typeof json?.error?.status === 'string' ? json.error.status.trim() : '';
      if (SAFE_FIRESTORE_STATUS_CODES.has(candidate)) {
        statusCode = candidate;
      }
      if (typeof json?.error?.message === 'string') {
        rawMessage = json.error.message;
      }
    }
  } catch {
    // ignore non-JSON body
  }

  const trimmedMessage = rawMessage.trim();
  const isDocumentNotFound =
    res.status === 404 && /^Document\s+"[^"]+"\s+not found/i.test(trimmedMessage);
  const isDatabaseMissing =
    res.status === 404 &&
    !isDocumentNotFound &&
    /(?:the\s+)?database\s+(?:\([^)]+\)|[a-z0-9-]+)\s+(?:does not exist|not found)/i.test(
      trimmedMessage
    );
  const isServiceDisabled =
    (res.status === 403 || statusCode === 'PERMISSION_DENIED') &&
    /firestore\.googleapis\.com.*disabled|Cloud Firestore API has not been used|SERVICE_DISABLED/i.test(
      trimmedMessage
    );

  let safeText = `HTTP ${res.status}`;
  if (isServiceDisabled) {
    safeText =
      'Cloud Firestore API belum aktif di project akun layanan — aktifkan di Firebase Console atau atur VAPID di Secrets';
  } else if (isDatabaseMissing) {
    safeText =
      'Database Firestore (default) belum dibuat di project akun layanan — aktifkan Cloud Firestore di Firebase Console atau atur VAPID di Secrets';
  } else if (res.status === 403 || statusCode === 'PERMISSION_DENIED') {
    safeText = `HTTP ${res.status} PERMISSION_DENIED — akun layanan belum memiliki izin Firestore; atur kunci VAPID di Secrets`;
  } else if (res.status === 429 || statusCode === 'RESOURCE_EXHAUSTED') {
    safeText = `HTTP ${res.status} RESOURCE_EXHAUSTED — kuota Firestore sedang penuh`;
  } else if (statusCode) {
    safeText = `HTTP ${res.status} ${statusCode}`;
  }

  return {
    safeText,
    statusCode,
    isDatabaseMissing,
    isServiceDisabled,
  };
}

async function fetchAdminFirestore(
  relativePathWithQuery: string,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  } = {}
): Promise<{
  res: globalThis.Response | null;
  errInfo: InspectedFirestoreError | null;
  unavailableMessage: string | null;
}> {
  if (!fcmServiceAccount) {
    return { res: null, errInfo: null, unavailableMessage: null };
  }
  if (isAdminFirestoreTemporarilyUnavailable() && adminFirestoreUnavailable) {
    return {
      res: null,
      errInfo: null,
      unavailableMessage: adminFirestoreUnavailable.message,
    };
  }
  const token = await getFirestoreServiceAccessToken();
  if (!token) {
    return {
      res: null,
      errInfo: null,
      unavailableMessage: 'Gagal memperoleh token akses Firestore',
    };
  }

  const candidateDbIds = getAdminFirestoreCandidateDatabaseIds();
  let lastRes: globalThis.Response | null = null;
  let lastErrInfo: InspectedFirestoreError | null = null;

  for (const dbId of candidateDbIds) {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      fcmServiceAccount.project_id
    )}/databases/${encodeURIComponent(dbId)}/${relativePathWithQuery}`;
    const res = await fetch(url, {
      method: init.method || 'GET',
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${token}`,
      },
      body: init.body,
      signal: AbortSignal.timeout(init.timeoutMs ?? 4500),
    });

    if (res.ok || res.status === 409) {
      resolvedAdminFirestoreDbId = dbId;
      adminFirestoreUnavailable = null;
      return { res, errInfo: null, unavailableMessage: null };
    }

    const errInfo = await inspectFirestoreErrorResponse(res);
    lastRes = res;
    lastErrInfo = errInfo;

    if (res.status === 404 && !errInfo.isDatabaseMissing) {
      // Database exists, only the document is missing
      resolvedAdminFirestoreDbId = dbId;
      adminFirestoreUnavailable = null;
      return { res, errInfo, unavailableMessage: null };
    }

    if (errInfo.isDatabaseMissing) {
      if (resolvedAdminFirestoreDbId === dbId) {
        resolvedAdminFirestoreDbId = null;
      }
      continue;
    }

    if (errInfo.isServiceDisabled) {
      const msg =
        'Cloud Firestore API di project akun layanan FCM belum diaktifkan; menggunakan penyimpanan server & Firestore utama aplikasi.';
      adminFirestoreUnavailable = {
        reason: 'service_disabled',
        message: msg,
        until: Date.now() + ADMIN_FIRESTORE_UNAVAILABLE_TTL_MS,
      };
      lastNotifFirestoreError = null;
      return { res, errInfo, unavailableMessage: null };
    }

    if (res.status === 429 || errInfo.statusCode === 'RESOURCE_EXHAUSTED') {
      const retryAfterRaw = Number(res.headers.get('retry-after'));
      const cooldownMs =
        Number.isFinite(retryAfterRaw) && retryAfterRaw > 0
          ? Math.min(Math.max(retryAfterRaw * 1000, 60_000), 15 * 60 * 1000)
          : ADMIN_FIRESTORE_QUOTA_COOLDOWN_MS;
      adminFirestoreUnavailable = {
        reason: 'quota_exhausted',
        message: errInfo.safeText,
        until: Date.now() + cooldownMs,
      };
      return { res, errInfo, unavailableMessage: null };
    }

    return { res, errInfo, unavailableMessage: null };
  }

  if (lastErrInfo?.isDatabaseMissing) {
    const msg =
      'Database Firestore (default) di project akun layanan FCM tidak tersedia; menggunakan penyimpanan server & Firestore utama aplikasi.';
    adminFirestoreUnavailable = {
      reason: 'no_database',
      message: msg,
      until: Date.now() + ADMIN_FIRESTORE_UNAVAILABLE_TTL_MS,
    };
    lastNotifFirestoreError = null;
    return { res: lastRes, errInfo: lastErrInfo, unavailableMessage: null };
  }

  return { res: lastRes, errInfo: lastErrInfo, unavailableMessage: null };
}

async function readServerFirestoreNotifBlob<T>(
  docName: string,
  maxAgeMs = 45_000
): Promise<T | null> {
  if (!fcmServiceAccount) return null;
  if (isAdminFirestoreTemporarilyUnavailable()) return null;
  const lastSync = firestoreNotifSyncTimestamps.get(docName) ?? 0;
  if (maxAgeMs > 0 && lastSync > 0 && Date.now() - lastSync < maxAgeMs) {
    return null;
  }
  try {
    const { res, errInfo, unavailableMessage } = await fetchAdminFirestore(
      `documents/server_auth_credentials/${encodeURIComponent(docName)}`,
      { timeoutMs: 4000 }
    );
    if (!res) {
      firestoreNotifSyncTimestamps.set(docName, Date.now());
      if (unavailableMessage && !isAdminFirestoreTemporarilyUnavailable()) {
        recordNotifFirestoreError(docName, unavailableMessage);
      }
      return null;
    }
    if (res.status === 404 && !errInfo?.isDatabaseMissing) {
      firestoreNotifSyncTimestamps.set(docName, Date.now());
      return null;
    }
    if (!res.ok) {
      firestoreNotifSyncTimestamps.set(docName, Date.now());
      if (
        !isAdminFirestoreTemporarilyUnavailable() ||
        adminFirestoreUnavailable?.reason === 'quota_exhausted'
      ) {
        recordNotifFirestoreError(docName, errInfo?.safeText || `HTTP ${res.status}`);
      }
      return null;
    }
    const docJson = (await res.json()) as {
      fields?: { payload?: { stringValue?: string } };
    };
    const rawStr = docJson?.fields?.payload?.stringValue;
    firestoreNotifSyncTimestamps.set(docName, Date.now());
    clearNotifFirestoreError(docName);
    if (!rawStr) return null;
    lastWrittenNotifBlobPayload.set(docName, rawStr);
    return JSON.parse(rawStr) as T;
  } catch (err: unknown) {
    firestoreNotifSyncTimestamps.set(docName, Date.now());
    recordNotifFirestoreError(
      docName,
      err instanceof Error ? err.name || 'Timeout/Network' : 'Gagal jaringan'
    );
    return null;
  }
}

async function createServerFirestoreNotifBlobIfMissing(
  docName: string,
  data: unknown
): Promise<'created' | 'exists' | 'error'> {
  if (!fcmServiceAccount || isAdminFirestoreTemporarilyUnavailable()) return 'error';
  const payloadStr = JSON.stringify(data);
  if (payloadStr.length > 900_000) {
    recordNotifFirestoreError(docName, 'Ukuran data melebihi batas dokumen Firestore');
    return 'error';
  }
  try {
    const { res, errInfo, unavailableMessage } = await fetchAdminFirestore(
      `documents/server_auth_credentials?documentId=${encodeURIComponent(docName)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            payload: { stringValue: payloadStr },
            updatedAt: { stringValue: new Date().toISOString() },
          },
        }),
        timeoutMs: 4500,
      }
    );
    if (!res) {
      if (unavailableMessage && !isAdminFirestoreTemporarilyUnavailable()) {
        recordNotifFirestoreError(docName, unavailableMessage);
      }
      return 'error';
    }
    if (res.ok) {
      firestoreNotifSyncTimestamps.set(docName, Date.now());
      lastWrittenNotifBlobPayload.set(docName, payloadStr);
      clearNotifFirestoreError(docName);
      return 'created';
    }
    if (res.status === 409) {
      return 'exists';
    }
    if (
      !isAdminFirestoreTemporarilyUnavailable() ||
      adminFirestoreUnavailable?.reason === 'quota_exhausted'
    ) {
      recordNotifFirestoreError(docName, errInfo?.safeText || `HTTP ${res.status}`);
    }
    return 'error';
  } catch (err: unknown) {
    recordNotifFirestoreError(
      docName,
      err instanceof Error ? err.name || 'Timeout/Network' : 'Gagal jaringan'
    );
    return 'error';
  }
}

async function writeServerFirestoreNotifBlob(docName: string, data: unknown): Promise<boolean> {
  if (!fcmServiceAccount || isAdminFirestoreTemporarilyUnavailable()) return false;
  const payloadStr = JSON.stringify(data);
  if (payloadStr.length > 900_000) {
    recordNotifFirestoreError(docName, 'Ukuran data melebihi batas dokumen Firestore');
    return false;
  }
  if (lastWrittenNotifBlobPayload.get(docName) === payloadStr) {
    return true;
  }
  const body = JSON.stringify({
    fields: {
      payload: { stringValue: payloadStr },
      updatedAt: { stringValue: new Date().toISOString() },
    },
  });
  try {
    const { res, errInfo, unavailableMessage } = await fetchAdminFirestore(
      `documents/server_auth_credentials/${encodeURIComponent(docName)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body,
        timeoutMs: 4500,
      }
    );
    if (!res) {
      if (unavailableMessage && !isAdminFirestoreTemporarilyUnavailable()) {
        recordNotifFirestoreError(docName, unavailableMessage);
      }
      return false;
    }
    if (res.ok) {
      firestoreNotifSyncTimestamps.set(docName, Date.now());
      lastWrittenNotifBlobPayload.set(docName, payloadStr);
      clearNotifFirestoreError(docName);
      return true;
    }
    if (res.status === 404 && !errInfo?.isDatabaseMissing) {
      const createStatus = await createServerFirestoreNotifBlobIfMissing(docName, data);
      if (createStatus === 'created') {
        return true;
      }
      if (createStatus === 'exists') {
        const { res: retryRes } = await fetchAdminFirestore(
          `documents/server_auth_credentials/${encodeURIComponent(docName)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body,
            timeoutMs: 4500,
          }
        );
        if (retryRes?.ok) {
          firestoreNotifSyncTimestamps.set(docName, Date.now());
          lastWrittenNotifBlobPayload.set(docName, payloadStr);
          clearNotifFirestoreError(docName);
          return true;
        }
      }
      return false;
    }
    if (
      !isAdminFirestoreTemporarilyUnavailable() ||
      adminFirestoreUnavailable?.reason === 'quota_exhausted'
    ) {
      recordNotifFirestoreError(docName, errInfo?.safeText || `HTTP ${res.status}`);
    }
    return false;
  } catch (err: unknown) {
    recordNotifFirestoreError(
      docName,
      err instanceof Error ? err.name || 'Timeout/Network' : 'Gagal jaringan'
    );
    return false;
  }
}

function mergeStoredAnnouncements(
  localList: StoredAnnouncement[],
  remoteList: StoredAnnouncement[],
  notifyAfterTs: number
): StoredAnnouncement[] {
  const byId = new Map<string, StoredAnnouncement>();
  const add = (item: StoredAnnouncement) => {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) return;
    if (typeof item.title !== 'string' || typeof item.createdAt !== 'string') return;
    const ts = Date.parse(item.createdAt);
    if (notifyAfterTs > 0 && (!Number.isFinite(ts) || ts <= notifyAfterTs)) {
      return;
    }
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
      return;
    }
    const existingTs = Date.parse(existing.createdAt) || 0;
    const nextTs = Number.isFinite(ts) ? ts : 0;
    if (nextTs >= existingTs) {
      byId.set(item.id, {
        ...existing,
        ...item,
        pushSent: Math.max(existing.pushSent || 0, item.pushSent || 0),
      });
    }
  };
  for (const item of localList) add(item);
  for (const item of remoteList) add(item);
  return Array.from(byId.values())
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
    .slice(0, MAX_ANNOUNCEMENTS);
}

let lastFirestoreAnnouncementsColSyncAt = 0;

async function syncAnnouncementsCollectionFromFirestore(maxAgeMs = 15_000): Promise<StoredAnnouncement[]> {
  if (!fcmServiceAccount) return [];
  if (
    maxAgeMs > 0 &&
    lastFirestoreAnnouncementsColSyncAt > 0 &&
    Date.now() - lastFirestoreAnnouncementsColSyncAt < maxAgeMs
  ) {
    return [];
  }
  try {
    const { res } = await fetchAdminFirestore('documents/announcements?pageSize=30', {
      timeoutMs: 4000,
    });
    if (!res || !res.ok) return [];
    lastFirestoreAnnouncementsColSyncAt = Date.now();
    const json = (await res.json()) as {
      documents?: Array<{
        name?: string;
        fields?: {
          id?: { stringValue?: string };
          title?: { stringValue?: string };
          body?: { stringValue?: string };
          url?: { stringValue?: string };
          sender?: { stringValue?: string };
          createdAt?: { timestampValue?: string; stringValue?: string };
          pushSent?: { integerValue?: string; doubleValue?: number };
        };
      }>;
    };
    const docs = Array.isArray(json?.documents) ? json.documents : [];
    const out: StoredAnnouncement[] = [];
    for (const d of docs) {
      const f = d?.fields;
      const docId =
        (typeof f?.id?.stringValue === 'string' && f.id.stringValue.trim()) ||
        (typeof d?.name === 'string' ? d.name.split('/').pop() || '' : '');
      const title = typeof f?.title?.stringValue === 'string' ? f.title.stringValue.trim() : '';
      const body = typeof f?.body?.stringValue === 'string' ? f.body.stringValue.trim() : '';
      const createdAt =
        f?.createdAt?.timestampValue || f?.createdAt?.stringValue || '';
      if (!docId || !title || !createdAt) continue;
      const pushSentRaw =
        typeof f?.pushSent?.integerValue === 'string'
          ? Number(f.pushSent.integerValue)
          : typeof f?.pushSent?.doubleValue === 'number'
            ? f.pushSent.doubleValue
            : 0;
      out.push({
        id: docId,
        title,
        body,
        url: typeof f?.url?.stringValue === 'string' && f.url.stringValue.trim() ? f.url.stringValue.trim() : '/',
        sender:
          typeof f?.sender?.stringValue === 'string' && f.sender.stringValue.trim()
            ? f.sender.stringValue.trim()
            : 'Administrator',
        createdAt,
        pushSent: Number.isFinite(pushSentRaw) ? pushSentRaw : 0,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function syncAnnouncementsFromKv(maxAgeMs = 60_000): Promise<void> {
  if (KV_ENABLED) {
    const [remote, remoteMeta] = await Promise.all([
      kvGet<StoredAnnouncement[]>(KV_ANNOUNCEMENTS_KEY, maxAgeMs),
      kvGet<{ notifyAfterTs?: unknown }>(KV_ANNOUNCEMENTS_META_KEY, maxAgeMs),
    ]);
    if (typeof remoteMeta?.notifyAfterTs === 'number' && Number.isFinite(remoteMeta.notifyAfterTs)) {
      announcementNotifyAfterTs = Math.max(announcementNotifyAfterTs, remoteMeta.notifyAfterTs);
    }
    if (Array.isArray(remote)) {
      announcements = mergeStoredAnnouncements(announcements, remote, announcementNotifyAfterTs);
    }
    return;
  }
  const [fsData, fsColDocs] = await Promise.all([
    readServerFirestoreNotifBlob<{
      announcements?: StoredAnnouncement[];
      notifyAfterTs?: number;
    }>('notif_announcements', maxAgeMs),
    syncAnnouncementsCollectionFromFirestore(maxAgeMs),
  ]);
  if (fsData && typeof fsData.notifyAfterTs === 'number' && Number.isFinite(fsData.notifyAfterTs)) {
      announcementNotifyAfterTs = Math.max(announcementNotifyAfterTs, fsData.notifyAfterTs);
  }
  const remoteAnnouncements = [
    ...(Array.isArray(fsData?.announcements) ? fsData.announcements : []),
    ...fsColDocs,
  ];
  if (remoteAnnouncements.length > 0) {
    announcements = mergeStoredAnnouncements(
      announcements,
      remoteAnnouncements,
      announcementNotifyAfterTs
    );
  }
}

async function persistAnnouncements(): Promise<void> {
  const trimmed = announcements.slice(0, MAX_ANNOUNCEMENTS);
  announcements = trimmed;
  try {
    fs.writeFileSync(ANNOUNCEMENTS_FILE, JSON.stringify(trimmed), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal
  }
  await kvSet(KV_ANNOUNCEMENTS_KEY, trimmed);
  if (!KV_ENABLED) {
    await writeServerFirestoreNotifBlob('notif_announcements', {
      announcements: trimmed,
      notifyAfterTs: announcementNotifyAfterTs,
    });
  }
}

async function persistAnnouncementsMeta(): Promise<void> {
  const payload = { notifyAfterTs: announcementNotifyAfterTs };
  try {
    fs.writeFileSync(ANNOUNCEMENTS_META_FILE, JSON.stringify(payload), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal
  }
  await kvSet(KV_ANNOUNCEMENTS_META_KEY, payload);
  if (!KV_ENABLED) {
    await writeServerFirestoreNotifBlob('notif_announcements', {
      announcements: announcements.slice(0, MAX_ANNOUNCEMENTS),
      notifyAfterTs: announcementNotifyAfterTs,
    });
  }
}

function getLatestNotifiableAnnouncement(): StoredAnnouncement | null {
  const top = announcements[0] || null;
  if (!top) return null;
  if (announcementNotifyAfterTs > 0) {
    const topTs = Date.parse(top.createdAt);
    if (!Number.isFinite(topTs) || topTs <= announcementNotifyAfterTs) {
      return null;
    }
  }
  return top;
}

loadAnnouncementsFromDisk();

// ---------------------------------------------------------------------------
// Targeted Member Reminder Store (per-member Arisan / iuran notifications)
// ---------------------------------------------------------------------------
interface StoredMemberReminder {
  id: string;
  targetMemberId?: string;
  targetName: string;
  targetEmail?: string;
  title: string;
  body: string;
  url: string;
  sender: string;
  createdAt: string;
  pushSent: number;
}

const MAX_MEMBER_REMINDERS = 60;
const MEMBER_REMINDERS_FILE = resolveServerDataFile('sisma-member-reminders.json');
const KV_MEMBER_REMINDERS_KEY = 'sisma:member_reminders';
let memberReminders: StoredMemberReminder[] = [];

function normalizeIdentityText(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

function normalizeNameKey(value: unknown): string {
  return typeof value === 'string'
    ? value
        .trim()
        .replace(/\([^)]*\)/g, ' ')
        .replace(/[.,\-_'`]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
    : '';
}

function collectMemberIdentityAliases(
  email?: string,
  name?: string,
  memberId?: string
): { emails: Set<string>; names: Set<string>; memberIds: Set<string> } {
  const emails = new Set<string>();
  const names = new Set<string>();
  const memberIds = new Set<string>();

  const addEmail = (v?: unknown) => {
    const norm = normalizeIdentityText(v);
    if (norm && norm !== '-') {
      emails.add(norm);
      const atIdx = norm.indexOf('@');
      if (atIdx > 1) {
        const localPart = normalizeNameKey(norm.slice(0, atIdx));
        if (localPart && localPart !== 'admin' && localPart !== 'administrator') {
          names.add(localPart);
        }
      }
    }
  };
  const addName = (v?: unknown) => {
    const raw = normalizeIdentityText(v);
    const key = normalizeNameKey(v);
    if (raw && raw !== '-') names.add(raw);
    if (key && key !== '-') names.add(key);
  };
  const addId = (v?: unknown) => {
    const norm = normalizeIdentityText(v);
    if (!norm) return;
    memberIds.add(norm);
    if (norm.startsWith('ars-')) {
      memberIds.add(norm.slice(4));
    }
  };

  addEmail(email);
  addName(name);
  addId(memberId);

  const sharedMembers = sharedState?.data?.members;
  if (Array.isArray(sharedMembers)) {
    for (const item of sharedMembers) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as { id?: unknown; name?: unknown; email?: unknown };
      const recId = normalizeIdentityText(rec.id);
      const recEmail = normalizeIdentityText(rec.email);
      const recNameRaw = normalizeIdentityText(rec.name);
      const recNameKey = normalizeNameKey(rec.name);

      const matches =
        (recId && memberIds.has(recId)) ||
        (recEmail && emails.has(recEmail)) ||
        (recNameRaw && names.has(recNameRaw)) ||
        (recNameKey && names.has(recNameKey));

      if (matches) {
        addId(rec.id);
        addEmail(rec.email);
        addName(rec.name);
      }
    }
  }

  return { emails, names, memberIds };
}

function doesReminderMatchIdentity(
  reminder: StoredMemberReminder,
  userEmail: string,
  userName: string,
  altName = ''
): boolean {
  const queryAliases = collectMemberIdentityAliases(userEmail, userName);
  if (altName.trim()) {
    const extra = collectMemberIdentityAliases('', altName);
    extra.emails.forEach((v) => queryAliases.emails.add(v));
    extra.names.forEach((v) => queryAliases.names.add(v));
    extra.memberIds.forEach((v) => queryAliases.memberIds.add(v));
  }
  const targetAliases = collectMemberIdentityAliases(
    reminder.targetEmail,
    reminder.targetName,
    reminder.targetMemberId
  );

  for (const id of queryAliases.memberIds) {
    if (targetAliases.memberIds.has(id)) return true;
  }
  for (const em of queryAliases.emails) {
    if (targetAliases.emails.has(em) || targetAliases.names.has(em)) return true;
  }
  for (const nm of queryAliases.names) {
    if (targetAliases.names.has(nm) || targetAliases.emails.has(nm)) return true;
  }
  return false;
}

function doesSubscriberMatchTarget(
  subscriber: { label?: string; email?: string; name?: string },
  targetEmail: string,
  targetName: string,
  targetMemberId?: string
): boolean {
  const targetAliases = collectMemberIdentityAliases(targetEmail, targetName, targetMemberId);
  const subAliases = collectMemberIdentityAliases(
    subscriber.email,
    subscriber.name || subscriber.label
  );
  const subLabelRaw = normalizeIdentityText(subscriber.label);
  const subLabelKey = normalizeNameKey(subscriber.label);
  if (subLabelRaw) subAliases.names.add(subLabelRaw);
  if (subLabelKey) subAliases.names.add(subLabelKey);

  for (const id of subAliases.memberIds) {
    if (targetAliases.memberIds.has(id)) return true;
  }
  for (const em of subAliases.emails) {
    if (targetAliases.emails.has(em) || targetAliases.names.has(em)) return true;
  }
  for (const nm of subAliases.names) {
    if (targetAliases.names.has(nm) || targetAliases.emails.has(nm)) return true;
  }
  return false;
}

function loadMemberRemindersFromDisk(): void {
  try {
    if (!fs.existsSync(MEMBER_REMINDERS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(MEMBER_REMINDERS_FILE, 'utf8')) as unknown;
    if (!Array.isArray(raw)) return;
    memberReminders = raw
      .filter(
        (item): item is StoredMemberReminder =>
          Boolean(item) &&
          typeof (item as StoredMemberReminder).id === 'string' &&
          typeof (item as StoredMemberReminder).targetName === 'string' &&
          typeof (item as StoredMemberReminder).title === 'string' &&
          typeof (item as StoredMemberReminder).body === 'string' &&
          typeof (item as StoredMemberReminder).createdAt === 'string'
      )
      .slice(0, MAX_MEMBER_REMINDERS);
  } catch {
    // Ignore corrupt temp cache
  }
}

function mergeStoredMemberReminders(
  localList: StoredMemberReminder[],
  remoteList: StoredMemberReminder[]
): StoredMemberReminder[] {
  const byId = new Map<string, StoredMemberReminder>();
  const add = (item: StoredMemberReminder) => {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) return;
    if (typeof item.targetName !== 'string' || typeof item.createdAt !== 'string') return;
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  };
  for (const item of localList) add(item);
  for (const item of remoteList) add(item);
  return Array.from(byId.values())
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
    .slice(0, MAX_MEMBER_REMINDERS);
}

async function syncMemberRemindersFromKv(maxAgeMs = 60_000): Promise<void> {
  if (KV_ENABLED) {
    const remote = await kvGet<StoredMemberReminder[]>(KV_MEMBER_REMINDERS_KEY, maxAgeMs);
    if (Array.isArray(remote)) {
      memberReminders = mergeStoredMemberReminders(memberReminders, remote);
    }
    return;
  }
  const fsRemote = await readServerFirestoreNotifBlob<StoredMemberReminder[]>(
    'notif_reminders',
    maxAgeMs
  );
  if (Array.isArray(fsRemote)) {
    memberReminders = mergeStoredMemberReminders(memberReminders, fsRemote);
  }
}

async function persistMemberReminders(): Promise<void> {
  const trimmed = memberReminders.slice(0, MAX_MEMBER_REMINDERS);
  memberReminders = trimmed;
  try {
    fs.writeFileSync(MEMBER_REMINDERS_FILE, JSON.stringify(trimmed), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal
  }
  await kvSet(KV_MEMBER_REMINDERS_KEY, trimmed);
  if (!KV_ENABLED) {
    await writeServerFirestoreNotifBlob('notif_reminders', trimmed);
  }
}

loadMemberRemindersFromDisk();

// ---------------------------------------------------------------------------
// Notification Delivery Receipts Store (Tracks Proses / Pending / Selesai)
// ---------------------------------------------------------------------------
interface StoredDeliveryReceipt {
  notificationId: string;
  email?: string;
  name?: string;
  memberId?: string;
  receivedAt: string;
}

const MAX_DELIVERY_RECEIPTS = 200;
const DELIVERY_PROSES_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const DELIVERY_RECEIPTS_FILE = resolveServerDataFile('sisma-notif-receipts.json');
const KV_DELIVERY_RECEIPTS_KEY = 'sisma:notif_receipts';
const VALID_NOTIF_ID_RE = /^(ann|rem)-[a-zA-Z0-9_-]{3,80}$/;
let deliveryReceipts: StoredDeliveryReceipt[] = [];

function loadDeliveryReceiptsFromDisk(): void {
  try {
    if (!fs.existsSync(DELIVERY_RECEIPTS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(DELIVERY_RECEIPTS_FILE, 'utf8')) as unknown;
    if (!Array.isArray(raw)) return;
    deliveryReceipts = raw
      .filter(
        (item): item is StoredDeliveryReceipt =>
          Boolean(item) &&
          typeof (item as StoredDeliveryReceipt).notificationId === 'string' &&
          typeof (item as StoredDeliveryReceipt).receivedAt === 'string'
      )
      .slice(0, MAX_DELIVERY_RECEIPTS);
  } catch {
    // Ignore corrupt temp cache
  }
}

function mergeStoredDeliveryReceipts(
  localList: StoredDeliveryReceipt[],
  remoteList: StoredDeliveryReceipt[]
): StoredDeliveryReceipt[] {
  const byKey = new Map<string, StoredDeliveryReceipt>();
  const add = (item: StoredDeliveryReceipt) => {
    if (
      !item ||
      typeof item.notificationId !== 'string' ||
      typeof item.receivedAt !== 'string'
    ) {
      return;
    }
    const ident =
      normalizeIdentityText(item.email) ||
      normalizeIdentityText(item.memberId) ||
      normalizeNameKey(item.name);
    const key = `${item.notificationId}::${ident}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, item);
      return;
    }
    const prevTs = Date.parse(prev.receivedAt) || 0;
    const nextTs = Date.parse(item.receivedAt) || 0;
    if (nextTs >= prevTs) {
      byKey.set(key, {
        ...prev,
        ...item,
        email: item.email || prev.email,
        name: item.name || prev.name,
        memberId: item.memberId || prev.memberId,
      });
    }
  };
  for (const item of localList) add(item);
  for (const item of remoteList) add(item);
  return Array.from(byKey.values())
    .sort((a, b) => (Date.parse(b.receivedAt) || 0) - (Date.parse(a.receivedAt) || 0))
    .slice(0, MAX_DELIVERY_RECEIPTS);
}

async function syncDeliveryReceiptsFromKv(maxAgeMs = 60_000): Promise<void> {
  if (KV_ENABLED) {
    const remote = await kvGet<StoredDeliveryReceipt[]>(KV_DELIVERY_RECEIPTS_KEY, maxAgeMs);
    if (Array.isArray(remote)) {
      deliveryReceipts = mergeStoredDeliveryReceipts(deliveryReceipts, remote);
    }
    return;
  }
  const fsRemote = await readServerFirestoreNotifBlob<StoredDeliveryReceipt[]>(
    'notif_receipts',
    maxAgeMs
  );
  if (Array.isArray(fsRemote)) {
    deliveryReceipts = mergeStoredDeliveryReceipts(deliveryReceipts, fsRemote);
  }
}

async function persistDeliveryReceipts(): Promise<void> {
  const trimmed = deliveryReceipts.slice(0, MAX_DELIVERY_RECEIPTS);
  deliveryReceipts = trimmed;
  try {
    fs.writeFileSync(DELIVERY_RECEIPTS_FILE, JSON.stringify(trimmed), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal
  }
  await kvSet(KV_DELIVERY_RECEIPTS_KEY, trimmed);
  if (!KV_ENABLED) {
    await writeServerFirestoreNotifBlob('notif_receipts', trimmed);
  }
}

function doesReceiptMatchAliases(
  receipt: StoredDeliveryReceipt,
  targetAliases: { emails: Set<string>; names: Set<string>; memberIds: Set<string> }
): boolean {
  const receiptAliases = collectMemberIdentityAliases(
    receipt.email,
    receipt.name,
    receipt.memberId
  );
  for (const id of receiptAliases.memberIds) {
    if (targetAliases.memberIds.has(id)) return true;
  }
  for (const em of receiptAliases.emails) {
    if (targetAliases.emails.has(em) || targetAliases.names.has(em)) return true;
  }
  for (const nm of receiptAliases.names) {
    if (targetAliases.names.has(nm) || targetAliases.emails.has(nm)) return true;
  }
  return false;
}

function findDeliveryReceiptForMember(
  notificationId: string,
  memberEmail: string,
  memberName: string,
  memberId?: string
): StoredDeliveryReceipt | undefined {
  const targetAliases = collectMemberIdentityAliases(memberEmail, memberName, memberId);
  return deliveryReceipts.find(
    (receipt) =>
      receipt.notificationId === notificationId &&
      doesReceiptMatchAliases(receipt, targetAliases)
  );
}

function recordDeliveryReceipt(params: {
  notificationId: string;
  email?: string;
  name?: string;
  altName?: string;
  memberId?: string;
}): boolean {
  const notifId = typeof params.notificationId === 'string' ? params.notificationId.trim() : '';
  if (!VALID_NOTIF_ID_RE.test(notifId)) return false;

  const cleanEmail =
    typeof params.email === 'string' && params.email.trim() && params.email.trim() !== '-'
      ? params.email.trim().toLowerCase().slice(0, 160)
      : '';
  const cleanName =
    typeof params.name === 'string' && params.name.trim() && params.name.trim() !== '-'
      ? params.name.trim().slice(0, 120)
      : '';
  const cleanAltName =
    typeof params.altName === 'string' && params.altName.trim() && params.altName.trim() !== '-'
      ? params.altName.trim().slice(0, 120)
      : '';
  const cleanMemberId =
    typeof params.memberId === 'string' && params.memberId.trim()
      ? params.memberId.trim().slice(0, 80)
      : '';

  const effectiveName = cleanName || cleanAltName;
  if (!cleanEmail && !effectiveName && !cleanMemberId) return false;

  const aliases = collectMemberIdentityAliases(cleanEmail, effectiveName, cleanMemberId);
  if (cleanAltName && cleanAltName !== effectiveName) {
    const extra = collectMemberIdentityAliases('', cleanAltName);
    extra.emails.forEach((v) => aliases.emails.add(v));
    extra.names.forEach((v) => aliases.names.add(v));
    extra.memberIds.forEach((v) => aliases.memberIds.add(v));
  }

  const isCancelled = cancelledDeliveries.some(
    (entry) =>
      entry.notificationId === notifId &&
      doesReceiptMatchAliases(
        {
          notificationId: entry.notificationId,
          email: entry.email,
          name: entry.name,
          memberId: entry.memberId,
          receivedAt: entry.cancelledAt,
        },
        aliases
      )
  );
  if (isCancelled) return false;

  const alreadyExists = deliveryReceipts.some(
    (receipt) =>
      receipt.notificationId === notifId && doesReceiptMatchAliases(receipt, aliases)
  );
  if (alreadyExists) return false;

  const receipt: StoredDeliveryReceipt = {
    notificationId: notifId,
    ...(cleanEmail ? { email: cleanEmail } : {}),
    ...(effectiveName ? { name: effectiveName } : {}),
    ...(cleanMemberId ? { memberId: cleanMemberId } : {}),
    receivedAt: new Date().toISOString(),
  };

  deliveryReceipts = [receipt, ...deliveryReceipts].slice(0, MAX_DELIVERY_RECEIPTS);
  return true;
}

loadDeliveryReceiptsFromDisk();

// ---------------------------------------------------------------------------
// Cancelled Push Notification Deliveries Store (Resets member status to Pending)
// ---------------------------------------------------------------------------
interface StoredCancelledDelivery {
  notificationId: string;
  email?: string;
  name?: string;
  memberId?: string;
  cancelledAt: string;
}

const MAX_CANCELLED_DELIVERIES = 150;
const CANCELLED_DELIVERIES_FILE = resolveServerDataFile('sisma-notif-cancelled.json');
const KV_CANCELLED_DELIVERIES_KEY = 'sisma:notif_cancelled';
let cancelledDeliveries: StoredCancelledDelivery[] = [];

function loadCancelledDeliveriesFromDisk(): void {
  try {
    if (!fs.existsSync(CANCELLED_DELIVERIES_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(CANCELLED_DELIVERIES_FILE, 'utf8')) as unknown;
    if (!Array.isArray(raw)) return;
    cancelledDeliveries = raw
      .filter(
        (item): item is StoredCancelledDelivery =>
          Boolean(item) &&
          typeof (item as StoredCancelledDelivery).notificationId === 'string' &&
          typeof (item as StoredCancelledDelivery).cancelledAt === 'string'
      )
      .slice(0, MAX_CANCELLED_DELIVERIES);
  } catch {
    // Ignore corrupt temp cache
  }
}

function mergeStoredCancelledDeliveries(
  localList: StoredCancelledDelivery[],
  remoteList: StoredCancelledDelivery[]
): StoredCancelledDelivery[] {
  const byKey = new Map<string, StoredCancelledDelivery>();
  const add = (item: StoredCancelledDelivery) => {
    if (
      !item ||
      typeof item.notificationId !== 'string' ||
      typeof item.cancelledAt !== 'string'
    ) {
      return;
    }
    const ident =
      normalizeIdentityText(item.email) ||
      normalizeIdentityText(item.memberId) ||
      normalizeNameKey(item.name);
    const key = `${item.notificationId}::${ident}`;
    const prev = byKey.get(key);
    if (!prev || (Date.parse(item.cancelledAt) || 0) >= (Date.parse(prev.cancelledAt) || 0)) {
      byKey.set(key, item);
    }
  };
  for (const item of localList) add(item);
  for (const item of remoteList) add(item);
  return Array.from(byKey.values())
    .sort((a, b) => (Date.parse(b.cancelledAt) || 0) - (Date.parse(a.cancelledAt) || 0))
    .slice(0, MAX_CANCELLED_DELIVERIES);
}

async function syncCancelledDeliveriesFromKv(maxAgeMs = 60_000): Promise<void> {
  if (KV_ENABLED) {
    const remote = await kvGet<StoredCancelledDelivery[]>(KV_CANCELLED_DELIVERIES_KEY, maxAgeMs);
    if (Array.isArray(remote)) {
      cancelledDeliveries = mergeStoredCancelledDeliveries(cancelledDeliveries, remote);
    }
    return;
  }
  const fsRemote = await readServerFirestoreNotifBlob<StoredCancelledDelivery[]>(
    'notif_cancelled',
    maxAgeMs
  );
  if (Array.isArray(fsRemote)) {
    cancelledDeliveries = mergeStoredCancelledDeliveries(cancelledDeliveries, fsRemote);
  }
}

async function persistCancelledDeliveries(): Promise<void> {
  const trimmed = cancelledDeliveries.slice(0, MAX_CANCELLED_DELIVERIES);
  cancelledDeliveries = trimmed;
  try {
    fs.writeFileSync(CANCELLED_DELIVERIES_FILE, JSON.stringify(trimmed), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal
  }
  await kvSet(KV_CANCELLED_DELIVERIES_KEY, trimmed);
  if (!KV_ENABLED) {
    await writeServerFirestoreNotifBlob('notif_cancelled', trimmed);
  }
}

function findCancelledDeliveryForMember(
  notificationId: string,
  memberEmail: string,
  memberName: string,
  memberId?: string
): StoredCancelledDelivery | undefined {
  const targetAliases = collectMemberIdentityAliases(memberEmail, memberName, memberId);
  return cancelledDeliveries.find(
    (entry) =>
      entry.notificationId === notificationId &&
      doesReceiptMatchAliases(
        {
          notificationId: entry.notificationId,
          email: entry.email,
          name: entry.name,
          memberId: entry.memberId,
          receivedAt: entry.cancelledAt,
        },
        targetAliases
      )
  );
}

loadCancelledDeliveriesFromDisk();

// ---------------------------------------------------------------------------
// Server-Side Member Password Credentials Store (scrypt hashed, never plaintext)
// ---------------------------------------------------------------------------
interface StoredMemberCredential {
  email: string;
  memberName?: string;
  phone?: string;
  passwordHash?: HashedPasscode;
  mustReregister?: boolean;
  updatedAt: string;
}

const MEMBER_CREDS_FILE = resolveServerDataFile('sisma-member-creds.json');
const KV_MEMBER_CREDS_KEY = 'sisma:member_credentials';
const memberCredentials = new Map<string, StoredMemberCredential>();

const CRED_BACKUP_COOKIE_NAME = 'sisma_cred_backup';
let cachedFirestoreAccessToken: { token: string; expiresAt: number } | null = null;
let lastFirestoreCredSyncAt = 0;

function getDeterministicCredentialKey(): Buffer {
  const seed =
    process.env.SESSION_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    process.env.VAPID_PRIVATE_KEY?.trim() ||
    process.env.PUSH_ADMIN_PASSCODE?.trim() ||
    DEFAULT_APP_ADMIN_HASH.hash;
  return crypto
    .createHash('sha256')
    .update(`sisma-member-cred-backup-v1:${seed}`)
    .digest();
}

function encryptCredentialBackupToken(cred: StoredMemberCredential): string | null {
  if (!cred.passwordHash || cred.mustReregister) return null;
  try {
    const key = getDeterministicCredentialKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const payload = JSON.stringify({
      v: 1,
      email: cred.email.trim().toLowerCase(),
      ...(cred.memberName ? { memberName: cred.memberName.trim() } : {}),
      ...(cred.phone && cred.phone.trim() && cred.phone.trim() !== '-'
        ? { phone: cred.phone.trim().slice(0, 40) }
        : {}),
      passwordHash: cred.passwordHash,
      updatedAt: cred.updatedAt,
    });
    const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
  } catch {
    return null;
  }
}

function decryptCredentialBackupToken(token: string): StoredMemberCredential | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const key = getDeterministicCredentialKey();
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as {
      v?: number;
      email?: unknown;
      memberName?: unknown;
      phone?: unknown;
      passwordHash?: { salt?: unknown; hash?: unknown };
      updatedAt?: unknown;
    };
    if (
      parsed?.v !== 1 ||
      typeof parsed.email !== 'string' ||
      !parsed.email.includes('@') ||
      typeof parsed.passwordHash?.salt !== 'string' ||
      typeof parsed.passwordHash?.hash !== 'string'
    ) {
      return null;
    }
    return {
      email: parsed.email.trim().toLowerCase(),
      ...(typeof parsed.memberName === 'string' && parsed.memberName.trim()
        ? { memberName: parsed.memberName.trim() }
        : {}),
      ...(typeof parsed.phone === 'string' && parsed.phone.trim() && parsed.phone.trim() !== '-'
        ? { phone: parsed.phone.trim().slice(0, 40) }
        : {}),
      passwordHash: {
        salt: parsed.passwordHash.salt,
        hash: parsed.passwordHash.hash,
      },
      mustReregister: false,
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function getFirestoreServiceAccessToken(): Promise<string | null> {
  if (!fcmServiceAccount) return null;
  const now = Math.floor(Date.now() / 1000);
  if (cachedFirestoreAccessToken && cachedFirestoreAccessToken.expiresAt > now + 60) {
    return cachedFirestoreAccessToken.token;
  }
  try {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claimSet = Buffer.from(
      JSON.stringify({
        iss: fcmServiceAccount.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: fcmServiceAccount.token_uri || 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      })
    ).toString('base64url');
    const unsigned = `${header}.${claimSet}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    const signature = signer.sign(fcmServiceAccount.private_key, 'base64url');
    const jwt = `${unsigned}.${signature}`;

    const res = await fetch(fcmServiceAccount.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      recordNotifFirestoreError('oauth_token', `HTTP ${res.status}`);
      return null;
    }
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json?.access_token) {
      recordNotifFirestoreError('oauth_token', 'Token akses kosong');
      return null;
    }
    cachedFirestoreAccessToken = {
      token: json.access_token,
      expiresAt: now + (typeof json.expires_in === 'number' ? json.expires_in : 3500),
    };
    return json.access_token;
  } catch (err: unknown) {
    recordNotifFirestoreError(
      'oauth_token',
      err instanceof Error ? err.name || 'Timeout/Network' : 'Gagal jaringan'
    );
    return null;
  }
}

async function syncMemberCredentialsFromFirestore(force = false): Promise<void> {
  if (!fcmServiceAccount) return;
  if (!force && Date.now() - lastFirestoreCredSyncAt < 10_000 && memberCredentials.size > 0) return;
  try {
    const { res, errInfo } = await fetchAdminFirestore(
      'documents/server_auth_credentials/member_creds',
      { timeoutMs: 3500 }
    );
    if (!res) return;
    if (!res.ok) {
      if (res.status !== 404 && !isAdminFirestoreTemporarilyUnavailable()) {
        recordNotifFirestoreError('member_creds', errInfo?.safeText || `HTTP ${res.status}`);
      }
      return;
    }
    const docJson = (await res.json()) as {
      fields?: { payload?: { stringValue?: string } };
    };
    const rawStr = docJson?.fields?.payload?.stringValue;
    if (!rawStr) return;
    const list = JSON.parse(rawStr) as unknown;
    if (!Array.isArray(list)) return;
    lastFirestoreCredSyncAt = Date.now();
    clearNotifFirestoreError('member_creds');
    for (const item of list) {
      const rec = item as StoredMemberCredential;
      if (!rec || typeof rec.email !== 'string' || !rec.email.trim()) continue;
      const key = rec.email.trim().toLowerCase();
      const existing = memberCredentials.get(key);
      const existingTs = existing?.updatedAt ? Date.parse(existing.updatedAt) : 0;
      const remoteTs = rec.updatedAt ? Date.parse(rec.updatedAt) : 0;
      if (!existing || remoteTs >= existingTs) {
        const mergedPhone =
          typeof rec.phone === 'string' && rec.phone.trim() && rec.phone.trim() !== '-'
            ? rec.phone.trim().slice(0, 40)
            : existing?.phone;
        memberCredentials.set(key, {
          email: key,
          ...(typeof rec.memberName === 'string' && rec.memberName.trim()
            ? { memberName: rec.memberName.trim() }
            : existing?.memberName
              ? { memberName: existing.memberName }
              : {}),
          ...(mergedPhone ? { phone: mergedPhone } : {}),
          passwordHash:
            rec.passwordHash &&
            typeof rec.passwordHash.salt === 'string' &&
            typeof rec.passwordHash.hash === 'string'
              ? { salt: rec.passwordHash.salt, hash: rec.passwordHash.hash }
              : undefined,
          mustReregister: Boolean(rec.mustReregister),
          updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
        });
      }
    }
  } catch (err: unknown) {
    recordNotifFirestoreError(
      'member_creds',
      err instanceof Error ? err.name || 'Timeout/Network' : 'Gagal jaringan'
    );
  }
}

async function persistMemberCredentialsToFirestore(list: StoredMemberCredential[]): Promise<boolean> {
  if (!fcmServiceAccount) return false;
  const payloadJson = JSON.stringify(list);
  const payloadBytes = Buffer.byteLength(payloadJson, 'utf8');
  if (payloadBytes > 980_000) {
    recordNotifFirestoreError(
      'member_creds',
      `Ukuran kredensial (${payloadBytes} byte) melebihi batas 980KB Firestore`
    );
    return false;
  }
  const body = JSON.stringify({
    fields: {
      payload: { stringValue: payloadJson },
      updatedAt: { stringValue: new Date().toISOString() },
    },
  });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { res, errInfo } = await fetchAdminFirestore(
        'documents/server_auth_credentials/member_creds',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body,
          timeoutMs: 4500,
        }
      );
      if (!res) {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 350));
          continue;
        }
        return false;
      }
      if (res.ok) {
        clearNotifFirestoreError('member_creds');
        return true;
      }
      if (res.status === 404 && !errInfo?.isDatabaseMissing) {
        const { res: createRes } = await fetchAdminFirestore(
          'documents/server_auth_credentials?documentId=member_creds',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            timeoutMs: 4500,
          }
        );
        if (createRes?.ok || createRes?.status === 409) {
          clearNotifFirestoreError('member_creds');
          return true;
        }
      }
      const isTransient =
        res.status === 429 ||
        res.status === 500 ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504;
      if (isTransient && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        continue;
      }
      if (!isAdminFirestoreTemporarilyUnavailable()) {
        recordNotifFirestoreError('member_creds', errInfo?.safeText || `PATCH HTTP ${res.status}`);
      }
      return false;
    } catch (err: unknown) {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        continue;
      }
      recordNotifFirestoreError(
        'member_creds',
        err instanceof Error ? err.name || 'PATCH Timeout/Network' : 'PATCH Gagal jaringan'
      );
      return false;
    }
  }
  return false;
}

function loadMemberCredentialsFromDisk(): void {
  try {
    if (!fs.existsSync(MEMBER_CREDS_FILE)) return;
    let raw = JSON.parse(fs.readFileSync(MEMBER_CREDS_FILE, 'utf8')) as unknown;
    const decrypted = decryptSharedStateEnvelope(raw);
    if (decrypted !== null) {
      raw = JSON.parse(decrypted) as unknown;
    }
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      const rec = item as StoredMemberCredential;
      if (rec && typeof rec.email === 'string' && rec.email.trim()) {
        memberCredentials.set(rec.email.trim().toLowerCase(), {
          email: rec.email.trim().toLowerCase(),
          ...(typeof rec.memberName === 'string' && rec.memberName.trim()
            ? { memberName: rec.memberName.trim() }
            : {}),
          ...(typeof rec.phone === 'string' && rec.phone.trim() && rec.phone.trim() !== '-'
            ? { phone: rec.phone.trim().slice(0, 40) }
            : {}),
          passwordHash:
            rec.passwordHash &&
            typeof rec.passwordHash.salt === 'string' &&
            typeof rec.passwordHash.hash === 'string'
              ? { salt: rec.passwordHash.salt, hash: rec.passwordHash.hash }
              : undefined,
          mustReregister: Boolean(rec.mustReregister),
          updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
        });
      }
    }
  } catch {
    // Ignore corrupt temp cache
  }
}

async function syncMemberCredentialsFromKv(): Promise<void> {
  if (fcmServiceAccount) {
    await Promise.all([
      syncMemberCredentialsFromFirestore(),
      syncRegisteredAccountsFromFirestore(15_000),
    ]);
  }
  if (!KV_ENABLED) return;
  const remote = await kvGet<StoredMemberCredential[]>(KV_MEMBER_CREDS_KEY);
  if (!Array.isArray(remote)) return;
  memberCredentials.clear();
  for (const rec of remote) {
    if (rec && typeof rec.email === 'string' && rec.email.trim()) {
      memberCredentials.set(rec.email.trim().toLowerCase(), rec);
    }
  }
}

async function persistMemberCredentials(): Promise<boolean> {
  const list = Array.from(memberCredentials.values());
  let diskOk = false;
  try {
    const tmpFile = `${MEMBER_CREDS_FILE}.tmp.${process.pid}.${Date.now()}`;
    const encrypted = encryptSharedStateJson(JSON.stringify(list));
    fs.writeFileSync(tmpFile, encrypted, {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpFile, MEMBER_CREDS_FILE);
    diskOk = true;
  } catch {
    // Non-fatal
  }
  if (KV_ENABLED) {
    const kvOk = await kvSet(KV_MEMBER_CREDS_KEY, list);
    if (fcmServiceAccount && !isAdminFirestoreTemporarilyUnavailable()) {
      await persistMemberCredentialsToFirestore(list);
    }
    return kvOk;
  }
  if (fcmServiceAccount && !isAdminFirestoreTemporarilyUnavailable()) {
    return persistMemberCredentialsToFirestore(list);
  }
  return diskOk || !IS_VERCEL;
}

loadMemberCredentialsFromDisk();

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
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  const host = (req.headers.host || '').toLowerCase();
  const isLocalHost =
    host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('[::1]');
  const forwardedProto = (req.headers['x-forwarded-proto'] || '').toString().split(',')[0].trim();
  const isHttps = req.secure || forwardedProto === 'https';
  if (isHttps && !isLocalHost) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  } else if (!isLocalHost && forwardedProto === 'http' && (req.method === 'GET' || req.method === 'HEAD')) {
    res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
    return;
  }
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});
const defaultJsonParser = express.json({ limit: '16kb' });
const mobileAuthJsonParser = express.json({ limit: '64kb' });
const receiptJsonParser = express.json({ limit: '2mb' });
const syncJsonParser = express.json({ limit: '5mb' });
const skJsonParser = express.json({ limit: '8mb' });
app.use((req: Request, res: Response, next: NextFunction) => {
  // If serverless runtime (e.g. Vercel) already parsed and consumed the body stream, skip re-parsing
  if (req.readableEnded && req.body !== undefined) {
    next();
    return;
  }
  if (req.path === '/api/sync/state') {
    syncJsonParser(req, res, next);
    return;
  }
  if (
    req.path === '/api/sk-pengurus' ||
    req.path === '/api/lpjk' ||
    req.path.startsWith('/api/qosidah')
  ) {
    skJsonParser(req, res, next);
    return;
  }
  if (req.path === '/api/payments/extract-receipt') {
    receiptJsonParser(req, res, next);
    return;
  }
  if (req.path.startsWith('/api/auth/mobile-google/')) {
    mobileAuthJsonParser(req, res, next);
    return;
  }
  defaultJsonParser(req, res, next);
});

const subscribeLimiter = createRateLimiter(30, 60_000);
const testPushLimiter = createRateLimiter(12, 60_000);
const authLimiter = createRateLimiter(15, 60_000);
const mobileAuthPollLimiter = createRateLimiter(60, 60_000);
const broadcastLimiter = createRateLimiter(10, 60_000);
const syncLimiter = createRateLimiter(180, 60_000);
const receiptOcrLimiter = createRateLimiter(20, 60_000);

// Health check endpoint for Vercel / uptime verification
app.get('/api/health', async (_req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncNativePushTokensFromKv(0),
    syncPushSubscriptionsFromKv(0),
  ]);
  res.json({
    ok: true,
    vercel: IS_VERCEL,
    storage: 'firebase-firestore',
    upstashDisconnected: true,
    vapidConfigured,
    vapidSource,
    fcmConfigured: Boolean(fcmServiceAccount),
    sharedStateInitialized: Boolean(sharedState),
    sharedStateVersion: sharedState?.version ?? 0,
    cloudMirrorAvailable: KV_ENABLED
      ? true
      : Boolean(fcmServiceAccount) && !isAdminFirestoreTemporarilyUnavailable(),
    cloudMirrorMatchesAppProject: Boolean(
      fcmServiceAccount &&
        BUNDLED_FIREBASE_APPLET_CONFIG.projectId &&
        fcmServiceAccount.project_id === BUNDLED_FIREBASE_APPLET_CONFIG.projectId
    ),
    cloudMirrorLastOk: lastSharedStateCloudPersistOk,
    cloudMirrorUnavailableReason: adminFirestoreUnavailable?.reason ?? null,
    encryptionAtRest: 'AES-256-GCM',
    transportSecurity: 'SSL/TLS + HSTS',
    webSubscriberCount: subscriptions.size,
    nativeSubscriberCount: nativePushTokens.size,
  });
});

// Extract Rupiah payment amount from an uploaded QRIS/transfer receipt image via Gemini
app.post('/api/payments/extract-receipt', receiptOcrLimiter, async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.status(503).json({
      detected: false,
      amount: null,
      error: 'Pembacaan otomatis belum tersedia di server. Silakan isi nominal secara manual.',
    });
    return;
  }

  const rawImage = (req.body as { imageDataUrl?: unknown })?.imageDataUrl;
  if (typeof rawImage !== 'string') {
    res.status(400).json({ detected: false, amount: null, error: 'Gambar bukti transfer tidak valid.' });
    return;
  }

  const match = rawImage.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    res.status(400).json({
      detected: false,
      amount: null,
      error: 'Format gambar harus JPG, PNG, atau WEBP.',
    });
    return;
  }

  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64Data = match[2];
  if (base64Data.length > 2_200_000) {
    res.status(413).json({
      detected: false,
      amount: null,
      error: 'Ukuran gambar terlalu besar untuk dibaca otomatis.',
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          {
            text: [
              'Baca gambar bukti transfer / pembayaran QRIS Indonesia ini.',
              'Ambil nominal uang yang dibayarkan (dalam Rupiah, bilangan bulat tanpa koma desimal sen ,00/.00 dan tanpa titik pemisah ribuan).',
              'Prioritaskan nominal transfer/transaksi utama (bukan biaya admin, bukan nomor referensi, bukan saldo tersisa).',
              'Jika ada "Nominal" dan "Total" karena biaya admin terpisah, ambil nilai "Nominal" (pokok pembayaran). Jika hanya ada satu total pembayaran QRIS, ambil nilai tersebut.',
              'Jika gambar bukan bukti transfer atau nominal tidak terbaca jelas, isi detected=false dan amount=0.',
            ].join(' '),
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detected: { type: Type.BOOLEAN },
            amount: { type: Type.INTEGER },
            sourceApp: { type: Type.STRING },
          },
          required: ['detected', 'amount'],
        },
      },
    });

    const rawText = response.text?.trim() || '';
    let parsed: { detected?: boolean; amount?: number; sourceApp?: string } = {};
    try {
      parsed = JSON.parse(rawText) as { detected?: boolean; amount?: number; sourceApp?: string };
    } catch {
      parsed = {};
    }

    const amount =
      typeof parsed.amount === 'number' && Number.isFinite(parsed.amount)
        ? Math.round(parsed.amount)
        : 0;

    if (!parsed.detected || amount < 500 || amount > 1_000_000_000) {
      res.json({
        detected: false,
        amount: null,
        error: 'Nominal tidak terbaca jelas dari gambar. Silakan masukkan secara manual.',
      });
      return;
    }

    res.json({
      detected: true,
      amount,
      sourceApp: typeof parsed.sourceApp === 'string' ? parsed.sourceApp.trim().slice(0, 40) : '',
    });
  } catch {
    res.status(502).json({
      detected: false,
      amount: null,
      error: 'Gagal membaca bukti transfer otomatis. Silakan isi nominal secara manual.',
    });
  }
});

// Track active background-polling devices (e.g., already-installed Android APKs polling /api/push/summary)
const activePollingDevices = new Map<string, number>();
const ACTIVE_POLLING_TTL_MS = 24 * 60 * 60 * 1000;

function recordActivePollingDevice(key: string): void {
  const cleanKey = key.trim().toLowerCase().slice(0, 180);
  if (!cleanKey) return;
  const now = Date.now();
  activePollingDevices.set(cleanKey, now);
  if (activePollingDevices.size > 500) {
    for (const [k, ts] of activePollingDevices.entries()) {
      if (now - ts > ACTIVE_POLLING_TTL_MS) {
        activePollingDevices.delete(k);
      }
    }
  }
}

function collectActiveRegisteredEmails(): Set<string> {
  const registeredIdentities = new Set<string>();
  for (const [credEmail, cred] of memberCredentials.entries()) {
    if (cred.passwordHash && !cred.mustReregister) {
      const clean = credEmail.trim().toLowerCase();
      if (!clean) continue;
      const matched = findSharedMemberByIdentity({ email: clean, name: cred.memberName });
      if (
        matched?.email &&
        matched.email.includes('@') &&
        !matched.email.endsWith('@hijratulfata.org') &&
        matched.email !== clean
      ) {
        continue;
      }
      registeredIdentities.add(clean);
    }
  }
  for (const [regEmail, regAcc] of firestoreRegisteredAccounts.entries()) {
    const clean = regEmail.trim().toLowerCase();
    if (!clean || !clean.includes('@') || clean.endsWith('@hijratulfata.org')) continue;
    if (isConfiguredAdminEmailAlias(clean) || clean === 'shahrur234@gmail.com') continue;
    if (memberCredentials.get(clean)?.mustReregister) continue;
    const matched = findSharedMemberByIdentity({
      memberId: regAcc.memberId,
      email: clean,
      name: regAcc.memberName,
    });
    if (
      matched?.email &&
      matched.email.includes('@') &&
      !matched.email.endsWith('@hijratulfata.org') &&
      matched.email !== clean
    ) {
      continue;
    }
    registeredIdentities.add(clean);
  }
  if (sharedState?.data?.members && Array.isArray(sharedState.data.members)) {
    for (const rawMem of sharedState.data.members as Array<Record<string, unknown>>) {
      if (!rawMem || typeof rawMem !== 'object') continue;
      const mEmail = typeof rawMem.email === 'string' ? rawMem.email.trim().toLowerCase() : '';
      if (!mEmail || !mEmail.includes('@') || mEmail.endsWith('@hijratulfata.org')) continue;
      if (isConfiguredAdminEmailAlias(mEmail) || mEmail === 'shahrur234@gmail.com') continue;
      const cred = memberCredentials.get(mEmail);
      if (cred?.mustReregister) continue;
      registeredIdentities.add(mEmail);
    }
  }
  return registeredIdentities;
}

function getNotificationRecipientStats(): {
  registeredAccountCount: number;
  pushDeviceCount: number;
  webSubscriberCount: number;
  nativeSubscriberCount: number;
  activePollingCount: number;
  totalRecipientCount: number;
} {
  const now = Date.now();
  for (const [k, ts] of activePollingDevices.entries()) {
    if (now - ts > ACTIVE_POLLING_TTL_MS) {
      activePollingDevices.delete(k);
    }
  }

  const registeredIdentities = collectActiveRegisteredEmails();
  const pushDeviceCount = subscriptions.size + nativePushTokens.size;
  const distinctTargets = new Set<string>(registeredIdentities);
  for (const sub of subscriptions.values()) {
    const key =
      normalizeIdentityText(sub.email) ||
      normalizeNameKey(sub.name || sub.label) ||
      sub.subscription.endpoint;
    if (key) distinctTargets.add(key);
  }
  for (const nativeRec of nativePushTokens.values()) {
    const key =
      normalizeIdentityText(nativeRec.email) ||
      normalizeNameKey(nativeRec.name || nativeRec.label) ||
      nativeRec.token;
    if (key) distinctTargets.add(key);
  }
  for (const pollKey of activePollingDevices.keys()) {
    distinctTargets.add(pollKey);
  }

  const totalRecipientCount = Math.max(
    pushDeviceCount,
    registeredIdentities.size,
    distinctTargets.size
  );

  return {
    registeredAccountCount: registeredIdentities.size,
    pushDeviceCount,
    webSubscriberCount: subscriptions.size,
    nativeSubscriberCount: nativePushTokens.size,
    activePollingCount: activePollingDevices.size,
    totalRecipientCount,
  };
}

// Public VAPID key & push readiness metadata
app.get('/api/push/public-key', async (_req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncPushSubscriptionsFromKv(0),
    syncNativePushTokensFromKv(0),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
  ]);
  const stats = getNotificationRecipientStats();
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
  res.json({
    publicKey: vapidKeys.publicKey,
    vapidConfigured,
    vapidSource,
    subscriberCount: stats.totalRecipientCount,
    registeredAccountCount: stats.registeredAccountCount,
    pushDeviceCount: stats.pushDeviceCount,
    webSubscriberCount: stats.webSubscriberCount,
    nativeSubscriberCount: stats.nativeSubscriberCount,
    activePollingCount: stats.activePollingCount,
    fcmConfigured: Boolean(fcmServiceAccount),
    firestoreSyncWarning: getActiveNotifFirestoreWarning(),
  });
});

// Save or refresh a browser push subscription
app.post('/api/push/subscribe', subscribeLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncPushSubscriptionsFromKv(0),
    syncNativePushTokensFromKv(0),
  ]);
  const body = req.body as {
    subscription?: unknown;
    label?: unknown;
    email?: unknown;
    name?: unknown;
  };
  const parsed = parsePushSubscription(body?.subscription);
  if (!parsed) {
    res.status(400).json({ error: 'Data langganan notifikasi tidak valid.' });
    return;
  }

  if (!subscriptions.has(parsed.endpoint) && subscriptions.size >= MAX_SUBSCRIPTIONS) {
    res.status(503).json({ error: 'Kapasitas perangkat terdaftar telah penuh.' });
    return;
  }

  const existingSub = subscriptions.get(parsed.endpoint);
  const incomingLabel =
    typeof body.label === 'string' && body.label.trim()
      ? body.label.trim().slice(0, 60)
      : undefined;
  const incomingEmail =
    typeof body.email === 'string' && body.email.trim()
      ? body.email.trim().toLowerCase().slice(0, 160)
      : undefined;
  const incomingName =
    typeof body.name === 'string' && body.name.trim()
      ? body.name.trim().slice(0, 120)
      : undefined;

  const isGenericLabel =
    !incomingLabel ||
    incomingLabel.toLowerCase() === 'pengguna baru' ||
    incomingLabel.toLowerCase() === 'perangkat baru' ||
    incomingLabel.toLowerCase() === 'anggota';

  subscriptions.set(parsed.endpoint, {
    subscription: parsed,
    createdAt: existingSub?.createdAt || new Date().toISOString(),
    label: !isGenericLabel ? incomingLabel : existingSub?.label || incomingLabel,
    email: incomingEmail || existingSub?.email,
    name: incomingName || existingSub?.name,
  });
  await Promise.all([
    persistPushSubscriptions(),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
  ]);
  const stats = getNotificationRecipientStats();

  res.status(201).json({
    ok: true,
    vapidConfigured,
    vapidSource,
    fcmConfigured: Boolean(fcmServiceAccount),
    subscriberCount: stats.totalRecipientCount,
    registeredAccountCount: stats.registeredAccountCount,
    pushDeviceCount: stats.pushDeviceCount,
    webSubscriberCount: stats.webSubscriberCount,
    nativeSubscriberCount: stats.nativeSubscriberCount,
    activePollingCount: stats.activePollingCount,
    firestoreSyncWarning: getActiveNotifFirestoreWarning(),
  });
});

// Save a native Android / iOS FCM push token
app.post('/api/push/subscribe-native', subscribeLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncNativePushTokensFromKv(0),
    syncPushSubscriptionsFromKv(0),
  ]);
  const body = req.body as {
    token?: unknown;
    platform?: unknown;
    label?: unknown;
    email?: unknown;
    name?: unknown;
  };
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  if (!token || token.length < 10 || token.length > 512 || /\s/.test(token)) {
    res.status(400).json({ error: 'Token FCM tidak valid.' });
    return;
  }
  if (!nativePushTokens.has(token) && nativePushTokens.size >= MAX_SUBSCRIPTIONS) {
    res.status(503).json({ error: 'Kapasitas perangkat FCM terdaftar telah penuh.' });
    return;
  }
  const existingNative = nativePushTokens.get(token);
  const platform =
    typeof body.platform === 'string' && body.platform.trim()
      ? body.platform.trim().slice(0, 20)
      : existingNative?.platform || 'android';
  const incomingLabel =
    typeof body.label === 'string' && body.label.trim()
      ? body.label.trim().slice(0, 60)
      : undefined;
  const incomingEmail =
    typeof body.email === 'string' && body.email.trim()
      ? body.email.trim().toLowerCase().slice(0, 160)
      : undefined;
  const incomingName =
    typeof body.name === 'string' && body.name.trim()
      ? body.name.trim().slice(0, 120)
      : undefined;

  const isGenericLabel =
    !incomingLabel ||
    incomingLabel.toLowerCase() === 'pengguna baru' ||
    incomingLabel.toLowerCase() === 'perangkat baru' ||
    incomingLabel.toLowerCase() === 'anggota';

  nativePushTokens.set(token, {
    token,
    platform,
    label: !isGenericLabel ? incomingLabel : existingNative?.label || incomingLabel,
    email: incomingEmail || existingNative?.email,
    name: incomingName || existingNative?.name,
    createdAt: existingNative?.createdAt || new Date().toISOString(),
  });
  await Promise.all([persistNativePushTokens(), syncMemberCredentialsFromKv()]);
  const stats = getNotificationRecipientStats();

  res.status(201).json({
    ok: true,
    native: true,
    vapidConfigured,
    fcmConfigured: Boolean(fcmServiceAccount),
    nativeSubscriberCount: stats.nativeSubscriberCount,
    subscriberCount: stats.totalRecipientCount,
    registeredAccountCount: stats.registeredAccountCount,
    pushDeviceCount: stats.pushDeviceCount,
  });
});

// Remove a browser push subscription
app.post('/api/push/unsubscribe', subscribeLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncPushSubscriptionsFromKv(0),
    syncNativePushTokensFromKv(0),
    syncMemberCredentialsFromKv(),
  ]);
  const endpoint = (req.body as { endpoint?: unknown })?.endpoint;
  if (typeof endpoint !== 'string' || !isValidPushEndpoint(endpoint)) {
    res.status(400).json({ error: 'Endpoint tidak valid.' });
    return;
  }
  subscriptions.delete(endpoint);
  await persistPushSubscriptions();
  const stats = getNotificationRecipientStats();
  res.json({
    ok: true,
    vapidConfigured,
    fcmConfigured: Boolean(fcmServiceAccount),
    subscriberCount: stats.totalRecipientCount,
    registeredAccountCount: stats.registeredAccountCount,
    pushDeviceCount: stats.pushDeviceCount,
    nativeSubscriberCount: stats.nativeSubscriberCount,
  });
});

// Send a self-test background notification strictly to the caller's own endpoint
app.post('/api/push/test', testPushLimiter, async (req: Request, res: Response) => {
  await Promise.all([ensureVapidKeysSyncedFromKv(), syncPushSubscriptionsFromKv(0)]);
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
    tag: `sisma-test-${Date.now()}`,
  });

  try {
    await webpush.sendNotification(record.subscription, payload, {
      TTL: 86400,
      urgency: 'high',
    });
    res.json({ ok: true });
  } catch (err: unknown) {
    if (isStaleWebPushError(err)) {
      await syncPushSubscriptionsFromKv(0);
      subscriptions.delete(body.endpoint);
      await persistPushSubscriptions();
      res.status(410).json({ error: 'Langganan sudah kedaluwarsa. Silakan aktifkan kembali.' });
      return;
    }
    res.status(502).json({ error: 'Gagal mengirim uji notifikasi ke layanan push browser.' });
  }
});

interface MatchedSharedMember {
  id?: string;
  name?: string;
  email?: string;
  phone?: string;
  position?: string;
  division?: string;
}

function stripNameHonorificsForMatch(value: string): string {
  return normalizeNameKey(value).replace(
    /^(?:(?:kh|ustadz|ustadzah|ust|habib|hb|kyai|h|hj|bpk|bapak|ibu|sdr|sdri)\s+)+/i,
    ''
  );
}

function findSharedMemberByIdentity(opts: {
  memberId?: string;
  email?: string;
  name?: string;
}): MatchedSharedMember | null {
  const membersList = Array.isArray(sharedState?.data?.members)
    ? (sharedState!.data.members as Array<Record<string, unknown>>)
    : [];
  if (membersList.length === 0) return null;

  const targetId = (opts.memberId || '').trim().toLowerCase();
  const targetEmail = (opts.email || '').trim().toLowerCase();
  const targetNameKey = normalizeNameKey(opts.name);
  const targetStripped = opts.name ? stripNameHonorificsForMatch(opts.name) : '';

  const toMember = (rec: Record<string, unknown>): MatchedSharedMember => ({
    id: typeof rec.id === 'string' ? rec.id.trim() : undefined,
    name: typeof rec.name === 'string' ? rec.name.trim() : undefined,
    email: typeof rec.email === 'string' ? rec.email.trim().toLowerCase() : undefined,
    phone: typeof rec.phone === 'string' ? rec.phone.trim() : undefined,
    position: typeof rec.position === 'string' ? rec.position.trim() : undefined,
    division: typeof rec.division === 'string' ? rec.division.trim() : undefined,
  });

  if (targetId) {
    const byId = membersList.find(
      (rec) => typeof rec?.id === 'string' && rec.id.trim().toLowerCase() === targetId
    );
    if (byId) return toMember(byId);
  }
  if (targetEmail) {
    const byEmail = membersList.find(
      (rec) => typeof rec?.email === 'string' && rec.email.trim().toLowerCase() === targetEmail
    );
    if (byEmail) return toMember(byEmail);
  }
  if (targetNameKey) {
    const byExactName = membersList.find(
      (rec) => normalizeNameKey(rec?.name) === targetNameKey
    );
    if (byExactName) return toMember(byExactName);
  }
  if (targetStripped && targetStripped.length >= 3) {
    const byStripped = membersList.find(
      (rec) =>
        typeof rec?.name === 'string' &&
        stripNameHonorificsForMatch(rec.name) === targetStripped
    );
    if (byStripped) return toMember(byStripped);
  }
  return null;
}

async function markMemberPasswordResetCompletedInSharedState(
  emails: string[],
  memberName?: string,
  statusesToClose: string[] = ['Disetujui', 'Menunggu']
): Promise<void> {
  if (!sharedState || !Array.isArray(sharedState.data.passwordResetRequests)) return;
  const emailSet = new Set(
    emails.map((e) => e.trim().toLowerCase()).filter(Boolean)
  );
  const normName = (memberName || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const statusSet = new Set(statusesToClose);
  const nowIso = new Date().toISOString();

  let changed = false;
  const updatedRequests = sharedState.data.passwordResetRequests.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const rec = item as Record<string, unknown>;
    const status = typeof rec.status === 'string' ? rec.status : '';
    if (!statusSet.has(status)) return item;
    const recEmail =
      typeof rec.memberEmail === 'string' ? rec.memberEmail.trim().toLowerCase() : '';
    const recName =
      typeof rec.memberName === 'string'
        ? rec.memberName.trim().replace(/\s+/g, ' ').toLowerCase()
        : '';
    if (
      (recEmail && emailSet.has(recEmail)) ||
      (normName && recName === normName)
    ) {
      changed = true;
      return {
        ...rec,
        status: 'Selesai',
        completedAt: nowIso,
      };
    }
    return item;
  });

  if (!changed) return;

  const nextSnapshot: StoredSharedState = {
    version: sharedState.version + 1,
    updatedAt: nowIso,
    data: {
      ...sharedState.data,
      passwordResetRequests: updatedRequests,
    },
  };
  sharedState = nextSnapshot;
  persistSharedState(nextSnapshot, true);
  if (KV_ENABLED) {
    await kvSet(KV_SHARED_STATE_KEY, nextSnapshot).catch(() => {});
  }
  broadcastSharedState(nextSnapshot, 'server-auth');
}

// Register / re-register a member password (hashed with scrypt on server)
app.post('/api/auth/register', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
  ]);
  const raw = req.body as {
    email?: unknown;
    password?: unknown;
    name?: unknown;
    phone?: unknown;
    matchedMemberId?: unknown;
    platform?: unknown;
  };
  const inputEmail = typeof raw?.email === 'string' ? raw.email.trim().toLowerCase() : '';
  const inputName = typeof raw?.name === 'string' ? raw.name.trim() : '';
  const inputPhone = typeof raw?.phone === 'string' ? raw.phone.trim().slice(0, 40) : '';
  const matchedMemberId =
    typeof raw?.matchedMemberId === 'string' ? raw.matchedMemberId.trim() : '';
  const password = typeof raw?.password === 'string' ? raw.password : '';
  const clientPlatformHint = raw?.platform;

  if (
    !inputEmail ||
    inputEmail.length > 160 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inputEmail)
  ) {
    res.status(400).json({ error: 'Email aktif wajib diisi dengan format yang valid.' });
    return;
  }
  if (isConfiguredAdminEmailAlias(inputEmail) || inputEmail === 'shahrur234@gmail.com') {
    res.status(403).json({ error: 'Email administrator tidak dapat digunakan untuk registrasi.' });
    return;
  }

  const cleanPassword = password.trim();
  if (cleanPassword.length < 4 || cleanPassword.length > 128) {
    res.status(400).json({ error: 'Kata sandi minimal 4 karakter.' });
    return;
  }

  const matchedMember = findSharedMemberByIdentity({
    memberId: matchedMemberId,
    email: inputEmail,
    name: inputName,
  });
  const email = inputEmail;

  if (sharedState?.data?.members && Array.isArray(sharedState.data.members)) {
    const conflictingMember = (sharedState.data.members as Array<Record<string, unknown>>).find(
      (m) => {
        if (!m || typeof m !== 'object') return false;
        const mEmail = typeof m.email === 'string' ? m.email.trim().toLowerCase() : '';
        const mId = typeof m.id === 'string' ? m.id.trim() : '';
        return Boolean(mEmail && mEmail === email && (!matchedMember || mId !== matchedMember.id));
      }
    );
    if (conflictingMember) {
      res.status(409).json({
        error: 'Email aktif ini sudah terdaftar pada anggota lain. Gunakan email aktif Anda sendiri.',
      });
      return;
    }
  }

  const matchedMemberOldEmail =
    matchedMember?.email && matchedMember.email.includes('@')
      ? matchedMember.email.trim().toLowerCase()
      : '';
  const credByNewEmail = memberCredentials.get(email);
  const credByOldEmail =
    matchedMemberOldEmail && matchedMemberOldEmail !== email
      ? memberCredentials.get(matchedMemberOldEmail)
      : undefined;

  if (
    (credByNewEmail?.passwordHash && !credByNewEmail.mustReregister) ||
    (credByOldEmail?.passwordHash && !credByOldEmail.mustReregister)
  ) {
    res.status(409).json({
      error:
        'Akun anggota ini sudah terdaftar. Jika lupa password, tekan "Lupa Password?" dan tunggu persetujuan Pengurus untuk reset.',
    });
    return;
  }

  const prevNewCred = memberCredentials.get(email);
  const prevOldCred =
    matchedMemberOldEmail && matchedMemberOldEmail !== email
      ? memberCredentials.get(matchedMemberOldEmail)
      : undefined;
  const resolvedMemberName =
    matchedMember?.name || (inputName ? inputName.toUpperCase() : undefined);
  const resolvedMemberPhone =
    inputPhone && inputPhone !== '-'
      ? inputPhone
      : matchedMember?.phone && matchedMember.phone !== '-'
        ? matchedMember.phone
        : undefined;
  const newCredRecord: StoredMemberCredential = {
    email,
    ...(resolvedMemberName ? { memberName: resolvedMemberName } : {}),
    ...(resolvedMemberPhone ? { phone: resolvedMemberPhone } : {}),
    passwordHash: hashPasscode(cleanPassword),
    mustReregister: false,
    updatedAt: new Date().toISOString(),
  };
  memberCredentials.set(email, newCredRecord);
  if (matchedMemberOldEmail && matchedMemberOldEmail !== email) {
    memberCredentials.delete(matchedMemberOldEmail);
  }
  const persistedCreds = await persistMemberCredentials();
  if (!persistedCreds) {
    if (prevNewCred) memberCredentials.set(email, prevNewCred);
    else memberCredentials.delete(email);
    if (prevOldCred && matchedMemberOldEmail) {
      memberCredentials.set(matchedMemberOldEmail, prevOldCred);
    }
    res.status(503).json({
      error: 'Gagal menyimpan kata sandi ke server. Silakan coba lagi sebentar.',
    });
    return;
  }

  let syncedNewMember: Record<string, unknown> | undefined;
  let syncedUpdatedMember: Record<string, unknown> | undefined;
  if (sharedState && Array.isArray(sharedState.data.members)) {
    const membersList = sharedState.data.members as Array<Record<string, unknown>>;
    if (!matchedMember && inputName) {
      const wibNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
      const todayIso = wibNow.toISOString().slice(0, 10);
      const year = todayIso.slice(0, 4);
      const usedNias = new Set(
        membersList.map((m) => (typeof m?.nia === 'string' ? m.nia.trim().toLowerCase() : '')).filter(Boolean)
      );
      let seq = membersList.length + 1;
      let nia = `HF.${year}.${String(seq).padStart(3, '0')}`;
      while (usedNias.has(nia.toLowerCase())) {
        seq += 1;
        nia = `HF.${year}.${String(seq).padStart(3, '0')}`;
      }
      const newMemberRec: Record<string, unknown> = {
        id: `AGT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        nia,
        name: inputName.toUpperCase(),
        division: 'Pengurus Inti',
        position: 'Anggota Majlis',
        phone: inputPhone || '-',
        email,
        joinedAt: todayIso,
        status: 'Aktif',
        arrearsAmount: 0,
        arrearsNote: '',
      };
      const prevParticipants = Array.isArray(sharedState.data.arisan?.participants)
        ? sharedState.data.arisan.participants
        : [];
      const participantId = `ARS-${String(newMemberRec.id)}`;
      const hasParticipant = prevParticipants.some(
        (p) => p && typeof p === 'object' && (p as { id?: unknown }).id === participantId
      );
      const nextParticipants = hasParticipant
        ? prevParticipants
        : [
            {
              id: participantId,
              memberName: newMemberRec.name,
              division: newMemberRec.division,
              role: newMemberRec.position,
              memberNumber: newMemberRec.nia,
              phone: newMemberRec.phone,
              paid: false,
            },
            ...prevParticipants,
          ];
      const nextSnapshot: StoredSharedState = {
        version: sharedState.version + 1,
        updatedAt: new Date().toISOString(),
        ...(sharedState.tombstones ? { tombstones: sharedState.tombstones } : {}),
        data: {
          ...sharedState.data,
          members: [newMemberRec, ...membersList],
          arisan: {
            ...sharedState.data.arisan,
            participants: nextParticipants,
          },
        },
      };
      const kvOk = !KV_ENABLED || (await kvSet(KV_SHARED_STATE_KEY, nextSnapshot));
      if (kvOk) {
        sharedState = nextSnapshot;
        persistSharedState(nextSnapshot, true);
        broadcastSharedState(nextSnapshot, 'server-register');
        if (!KV_ENABLED) {
          void persistSharedStateToFirestore(nextSnapshot).catch(() => false);
        }
        syncedNewMember = newMemberRec;
      }
    } else if (matchedMember) {
      let memberChanged = false;
      const updatedMembers = membersList.map((m) => {
        if (!m || m.id !== matchedMember.id) return m;
        const currentMemberEmail =
          typeof m.email === 'string' ? m.email.trim().toLowerCase() : '';
        const shouldUpdateEmail = currentMemberEmail !== email;
        const shouldUpdatePhone = Boolean(inputPhone && (!m.phone || m.phone === '-'));
        if (!shouldUpdateEmail && !shouldUpdatePhone) {
          syncedUpdatedMember = m;
          return m;
        }
        memberChanged = true;
        const nextRec = {
          ...m,
          ...(shouldUpdateEmail ? { email } : {}),
          ...(shouldUpdatePhone ? { phone: inputPhone } : {}),
        };
        syncedUpdatedMember = nextRec;
        return nextRec;
      });
      if (memberChanged) {
        const nextSnapshot: StoredSharedState = {
          version: sharedState.version + 1,
          updatedAt: new Date().toISOString(),
          data: {
            ...sharedState.data,
            members: updatedMembers,
          },
        };
        const kvOk = !KV_ENABLED || (await kvSet(KV_SHARED_STATE_KEY, nextSnapshot));
        if (kvOk) {
          sharedState = nextSnapshot;
          persistSharedState(nextSnapshot, true);
          broadcastSharedState(nextSnapshot, 'server-register');
          if (!KV_ENABLED) {
            void persistSharedStateToFirestore(nextSnapshot).catch(() => false);
          }
        }
      }
    }
  }

  await markMemberPasswordResetCompletedInSharedState(
    [email, matchedMemberOldEmail].filter(Boolean),
    matchedMember?.name || inputName,
    ['Disetujui', 'Menunggu']
  );

  const firestoreRegisteredOk = await upsertRegisteredAccountInFirestoreAdmin({
    email,
    memberName: matchedMember?.name || resolvedMemberName || inputName || email,
    memberId: matchedMember?.id || (syncedNewMember?.id as string | undefined),
    phone: inputPhone || undefined,
    position: matchedMember?.position || 'Anggota Majlis',
    division: matchedMember?.division || 'Pengurus Inti',
    registeredBy: 'self_register',
  });

  const resolvedPosition = matchedMember?.position || 'Anggota Majlis';
  const canonicalEmail = email;
  const token = issueManagerSessionToken(canonicalEmail, {
    memberId: matchedMember?.id,
    name: matchedMember?.name || inputName,
    position: resolvedPosition,
  });
  setSessionCookie(req, res, token);
  const visitToken = issueMemberVisitToken(canonicalEmail, matchedMember?.name || resolvedMemberName);
  setMemberVisitCookie(req, res, visitToken);
  recordAccessLogEvent({
    req,
    email: canonicalEmail,
    memberName: matchedMember?.name || resolvedMemberName,
    position: resolvedPosition,
    eventType: 'MASUK',
    method: 'Registrasi',
    platformHint: clientPlatformHint,
    module: 'Autentikasi',
    summary: 'Mendaftar akun baru & masuk ke aplikasi SISMA',
  });
  const credentialToken = encryptCredentialBackupToken({
    ...newCredRecord,
    email: canonicalEmail,
    memberName: matchedMember?.name || resolvedMemberName,
  });
  if (credentialToken) {
    const maxAgeSec = 180 * 24 * 60 * 60;
    const attrs = isHttpsRequest(req)
      ? `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`
      : `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
    res.append('Set-Cookie', `${CRED_BACKUP_COOKIE_NAME}=${encodeURIComponent(credentialToken)}; ${attrs}`);
  }
  res.status(201).json({
    ok: true,
    email: canonicalEmail,
    firestoreRegisteredOk,
    ...(matchedMember?.name ? { memberName: matchedMember.name } : resolvedMemberName ? { memberName: resolvedMemberName } : {}),
    position: resolvedPosition,
    ...(matchedMember?.division ? { division: matchedMember.division } : {}),
    ...(syncedNewMember ? { member: syncedNewMember } : {}),
    ...(syncedUpdatedMember ? { updatedMember: syncedUpdatedMember } : {}),
    ...(token ? { token } : {}),
    visitToken,
    ...(credentialToken ? { credentialToken } : {}),
  });
});

// ================= FORGOT PASSWORD VIA WHATSAPP OTP =================
const otpRequestLimiter = createRateLimiter(8, 10 * 60_000);
const otpVerifyLimiter = createRateLimiter(15, 5 * 60_000);

const WA_OTP_TTL_MS = 5 * 60_000;
const WA_OTP_COOLDOWN_MS = 60_000;
const WA_OTP_MAX_ATTEMPTS = 5;
const WA_RESET_TOKEN_TTL_MS = 10 * 60_000;

interface WaOtpChallenge {
  id: string;
  email: string;
  memberId?: string;
  memberName: string;
  phone: string;
  otpSalt: string;
  otpHash: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
}

interface WaOtpChallengeTokenPayload {
  purpose: 'wa_otp_challenge';
  jti: string;
  email: string;
  memberId?: string;
  memberName: string;
  phone: string;
  otpSalt: string;
  otpHash: string;
  exp: number;
}

interface WaResetTokenPayload {
  purpose: 'wa_password_reset';
  email: string;
  memberId?: string;
  memberName: string;
  phone?: string;
  jti: string;
  exp: number;
}

const waOtpChallenges = new Map<string, WaOtpChallenge>();
const waOtpAttemptsByJti = new Map<string, { attempts: number; exp: number }>();
const usedWaOtpChallengeJtis = new Map<string, number>();
const waOtpCooldownByKey = new Map<string, number>();
const usedWaResetJtis = new Map<string, number>();

function cleanupWaOtpStores(): void {
  const now = Date.now();
  for (const [id, ch] of waOtpChallenges.entries()) {
    if (ch.expiresAt <= now) waOtpChallenges.delete(id);
  }
  for (const [jti, info] of waOtpAttemptsByJti.entries()) {
    if (info.exp <= now) waOtpAttemptsByJti.delete(jti);
  }
  for (const [jti, exp] of usedWaOtpChallengeJtis.entries()) {
    if (exp <= now) usedWaOtpChallengeJtis.delete(jti);
  }
  for (const [key, until] of waOtpCooldownByKey.entries()) {
    if (until <= now) waOtpCooldownByKey.delete(key);
  }
  for (const [jti, exp] of usedWaResetJtis.entries()) {
    if (exp <= now) usedWaResetJtis.delete(jti);
  }
}

function normalizeIndonesianWhatsApp(raw: string): string {
  const digits = raw.replace(/\D+/g, '');
  if (!digits) return '';
  let normalized = digits;
  if (normalized.startsWith('620')) {
    normalized = `62${normalized.slice(3)}`;
  } else if (normalized.startsWith('0')) {
    normalized = `62${normalized.slice(1)}`;
  } else if (normalized.startsWith('8')) {
    normalized = `62${normalized}`;
  }
  if (!/^62\d{8,13}$/.test(normalized)) return '';
  return normalized;
}

function maskWhatsAppNumber(normalizedPhone: string): string {
  if (normalizedPhone.length < 7) return normalizedPhone;
  const start = normalizedPhone.slice(0, 5);
  const end = normalizedPhone.slice(-3);
  return `${start}${'*'.repeat(Math.max(3, normalizedPhone.length - 8))}${end}`;
}

function hashWaOtp(otp: string, salt: string, secretOverride?: string): string {
  return crypto
    .createHmac('sha256', `${secretOverride || getStatelessSigningKey()}:${salt}`)
    .update(otp, 'utf8')
    .digest('hex');
}

function verifyWaOtpHashAnyKey(otp: string, salt: string, expectedHash: string): boolean {
  for (const key of getCandidateStatelessSigningKeys()) {
    const candidate = hashWaOtp(otp, salt, key);
    if (timingSafeHexEqual(candidate, expectedHash)) return true;
  }
  // Backward compatibility with legacy salt-only HMAC challenges already in memory
  const legacyCandidate = crypto.createHmac('sha256', salt).update(otp, 'utf8').digest('hex');
  return timingSafeHexEqual(legacyCandidate, expectedHash);
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function isWhatsAppGatewayConfigured(): boolean {
  const fonnteToken = (process.env.FONNTE_TOKEN || '').trim();
  const customUrl = (process.env.WHATSAPP_API_URL || '').trim();
  return Boolean(fonnteToken || customUrl);
}

async function sendWhatsAppOtpMessage(
  normalizedPhone: string,
  otpCode: string,
  memberName: string
): Promise<{ ok: boolean; notConfigured?: boolean; error?: string }> {
  const message =
    `Kode OTP reset kata sandi SISMA Anda adalah *${otpCode}*.\n\n` +
    `Atas nama: ${memberName}\n` +
    `Berlaku selama 5 menit. Jangan bagikan kode ini kepada siapa pun.`;

  const fonnteToken = (process.env.FONNTE_TOKEN || '').trim();
  if (fonnteToken) {
    try {
      const response = await fetch('https://api.fonnte.com/send', {
        method: 'POST',
        headers: {
          Authorization: fonnteToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          target: normalizedPhone,
          message,
          countryCode: '62',
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await response.json().catch(() => ({}))) as {
        status?: boolean;
        reason?: string;
      };
      if (!response.ok || json.status === false) {
        return {
          ok: false,
          error: json.reason || 'Gateway WhatsApp menolak pengiriman pesan OTP.',
        };
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Gagal terhubung ke layanan WhatsApp OTP. Coba lagi beberapa saat.',
      };
    }
  }

  const customUrlRaw = (process.env.WHATSAPP_API_URL || '').trim();
  if (customUrlRaw) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(customUrlRaw);
      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        throw new Error('Invalid protocol');
      }
    } catch {
      return {
        ok: false,
        error: 'Konfigurasi WHATSAPP_API_URL di server tidak valid.',
      };
    }
    const customToken = (process.env.WHATSAPP_API_TOKEN || '').trim();
    try {
      const response = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(customToken ? { Authorization: `Bearer ${customToken}` } : {}),
        },
        body: JSON.stringify({
          target: normalizedPhone,
          phone: normalizedPhone,
          message,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        return {
          ok: false,
          error: 'Gateway WhatsApp gagal mengirim pesan OTP.',
        };
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Gagal terhubung ke layanan WhatsApp OTP. Coba lagi beberapa saat.',
      };
    }
  }

  return {
    ok: false,
    notConfigured: true,
    error:
      'Layanan pengiriman OTP WhatsApp belum dikonfigurasi di server. Hubungi Tim IT atau atur FONNTE_TOKEN / WHATSAPP_API_URL di pengaturan Secrets.',
  };
}

const otpLookupLimiter = createRateLimiter(25, 5 * 60_000);

interface ForgotAccountResolution {
  ok: boolean;
  status?: number;
  error?: string;
  matchedMemberId?: string;
  resolvedEmail?: string;
  resolvedName?: string;
  primaryPhone?: string;
  primaryPhoneSource?: 'data_anggota' | 'akun';
  registeredPhones: Set<string>;
}

async function resolveForgotPasswordAccount(
  req: Request,
  body: {
    username?: unknown;
    email?: unknown;
    credentialTokens?: unknown;
  },
  opts?: { skipAdminBlock?: boolean }
): Promise<ForgotAccountResolution> {
  await Promise.all([
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
    syncRegisteredAccountsFromFirestore(15_000),
  ]);

  const backupTokenCandidates: string[] = [];
  if (Array.isArray(body.credentialTokens)) {
    for (const item of body.credentialTokens.slice(0, 8)) {
      if (typeof item === 'string' && item.trim()) {
        backupTokenCandidates.push(item.trim());
      }
    }
  }
  const cookieBackup = getCookieValue(req, CRED_BACKUP_COOKIE_NAME);
  if (cookieBackup && !backupTokenCandidates.includes(cookieBackup)) {
    backupTokenCandidates.push(cookieBackup);
  }
  for (const tok of backupTokenCandidates) {
    const decrypted = decryptCredentialBackupToken(tok);
    if (!decrypted || !decrypted.email) continue;
    const existingCred = memberCredentials.get(decrypted.email);
    if (existingCred?.mustReregister || (existingCred?.passwordHash && existingCred?.phone)) {
      continue;
    }
    if (
      !hasNewerApprovedResetForMember(
        decrypted.email,
        decrypted.memberName,
        decrypted.updatedAt
      )
    ) {
      memberCredentials.set(decrypted.email, {
        ...decrypted,
        ...(existingCred?.passwordHash ? { passwordHash: existingCred.passwordHash } : {}),
        ...(existingCred?.phone && !decrypted.phone ? { phone: existingCred.phone } : {}),
      });
    }
  }

  const inputUsername = typeof body.username === 'string' ? body.username.trim() : '';
  const inputEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (!inputUsername || inputUsername.length > 120) {
    return { ok: false, status: 400, error: 'Username wajib diisi.', registeredPhones: new Set() };
  }
  if (!inputEmail || inputEmail.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inputEmail)) {
    return { ok: false, status: 400, error: 'Format email tidak valid.', registeredPhones: new Set() };
  }
  if (
    !opts?.skipAdminBlock &&
    (isConfiguredAdminEmailAlias(inputEmail) ||
      inputEmail === 'shahrur234@gmail.com' ||
      inputUsername.toLowerCase() === 'admin' ||
      inputUsername.toLowerCase() === 'administrator')
  ) {
    return {
      ok: false,
      status: 403,
      error: 'Password akun administrator utama hanya dapat diubah melalui pengaturan Secrets server.',
      registeredPhones: new Set(),
    };
  }

  const inputNameKey = normalizeNameKey(inputUsername);
  const inputStripped = stripNameHonorificsForMatch(inputUsername);
  const inputUserLower = inputUsername.toLowerCase();

  const matchesNameLoose = (candidateName?: string): boolean => {
    if (!candidateName) return false;
    const candKey = normalizeNameKey(candidateName);
    if (inputNameKey && candKey && inputNameKey === candKey) return true;
    const candStripped = stripNameHonorificsForMatch(candidateName);
    if (inputStripped.length >= 3 && candStripped && inputStripped === candStripped) return true;
    return false;
  };

  const scanAccount = () => {
    const matchedMember = findSharedMemberByIdentity({
      email: inputEmail,
      name: inputUsername,
    });

    const regByEmail = firestoreRegisteredAccounts.get(inputEmail);
    let regByName: StoredFirestoreRegisteredAccount | undefined;
    for (const reg of firestoreRegisteredAccounts.values()) {
      if (
        (matchedMember?.id && reg.memberId && reg.memberId === matchedMember.id) ||
        matchesNameLoose(reg.memberName)
      ) {
        regByName = reg;
        break;
      }
    }

    const credByEmail = memberCredentials.get(inputEmail);
    let credByName: StoredMemberCredential | undefined;
    for (const cred of memberCredentials.values()) {
      if (matchesNameLoose(cred.memberName)) {
        credByName = cred;
        break;
      }
    }

    const resolvedRecordName =
      matchedMember?.name ||
      regByEmail?.memberName ||
      regByName?.memberName ||
      credByEmail?.memberName ||
      credByName?.memberName ||
      '';

    const memberEmail = matchedMember?.email?.trim().toLowerCase() || '';
    const knownEmails = new Set<string>();
    if (memberEmail) knownEmails.add(memberEmail);
    if (regByName?.email) knownEmails.add(regByName.email.trim().toLowerCase());
    if (credByName?.email) knownEmails.add(credByName.email.trim().toLowerCase());

    const hasAnyIdentityRecord = Boolean(matchedMember || regByEmail || credByEmail);
    const emailOwnedByOtherName =
      (regByEmail?.memberName && !matchesNameLoose(regByEmail.memberName) && inputUserLower !== inputEmail) ||
      (credByEmail?.memberName && !matchesNameLoose(credByEmail.memberName) && inputUserLower !== inputEmail);
    const usernameMatches = Boolean(
      inputUserLower === inputEmail ||
        (matchedMember?.name && matchesNameLoose(matchedMember.name)) ||
        (regByEmail?.memberName && matchesNameLoose(regByEmail.memberName)) ||
        (credByEmail?.memberName && matchesNameLoose(credByEmail.memberName))
    );

    const phones = new Set<string>();
    let primaryPhone = '';
    let primaryPhoneSource: 'data_anggota' | 'akun' = 'data_anggota';

    const addPhoneCandidate = (rawVal: unknown, source: 'data_anggota' | 'akun') => {
      if (typeof rawVal !== 'string') return;
      const trimmed = rawVal.trim();
      if (!trimmed || trimmed === '-') return;
      const norm = normalizeIndonesianWhatsApp(trimmed);
      if (!norm) return;
      if (!primaryPhone) {
        primaryPhone = norm;
        primaryPhoneSource = source;
      }
      phones.add(norm);
    };

    // Prioritas #1: Data Anggota (sharedState.data.members)
    addPhoneCandidate(matchedMember?.phone, 'data_anggota');

    const resolvedMemberIds = new Set<string>();
    if (matchedMember?.id) resolvedMemberIds.add(matchedMember.id.trim().toLowerCase());
    if (regByEmail?.memberId) resolvedMemberIds.add(regByEmail.memberId.trim().toLowerCase());
    if (regByName?.memberId) resolvedMemberIds.add(regByName.memberId.trim().toLowerCase());

    if (Array.isArray(sharedState?.data?.members)) {
      for (const rec of sharedState!.data.members as Array<Record<string, unknown>>) {
        if (!rec || typeof rec !== 'object') continue;
        const rId = typeof rec.id === 'string' ? rec.id.trim().toLowerCase() : '';
        const rEmail = typeof rec.email === 'string' ? rec.email.trim().toLowerCase() : '';
        const rName = typeof rec.name === 'string' ? rec.name.trim() : '';
        if (
          (rId && resolvedMemberIds.has(rId)) ||
          (rEmail && (rEmail === inputEmail || knownEmails.has(rEmail))) ||
          (rName && matchesNameLoose(rName))
        ) {
          addPhoneCandidate(rec.phone, 'data_anggota');
        }
      }
    }

    // Fallback #2: Peserta Arisan (tersinkron dengan Data Anggota)
    const arisanParticipants = sharedState?.data?.arisan?.participants;
    if (Array.isArray(arisanParticipants)) {
      for (const p of arisanParticipants as Array<Record<string, unknown>>) {
        if (!p || typeof p !== 'object') continue;
        const pId = typeof p.id === 'string' ? p.id.trim().toLowerCase() : '';
        const pMemberId = pId.startsWith('ars-') ? pId.slice(4) : pId;
        const pEmail = typeof p.memberEmail === 'string' ? p.memberEmail.trim().toLowerCase() : '';
        const pName = typeof p.memberName === 'string' ? p.memberName.trim() : '';
        if (
          (pMemberId && resolvedMemberIds.has(pMemberId)) ||
          (pEmail && (pEmail === inputEmail || knownEmails.has(pEmail))) ||
          (pName && matchesNameLoose(pName))
        ) {
          addPhoneCandidate(p.phone, 'data_anggota');
        }
      }
    }

    // Fallback #3: Akun terdaftar Firestore & kredensial server
    addPhoneCandidate(regByEmail?.phone, 'akun');
    addPhoneCandidate(regByName?.phone, 'akun');
    addPhoneCandidate(credByEmail?.phone, 'akun');
    addPhoneCandidate(credByName?.phone, 'akun');

    for (const reg of firestoreRegisteredAccounts.values()) {
      const rId = reg.memberId?.trim().toLowerCase() || '';
      const rEmail = reg.email?.trim().toLowerCase() || '';
      if (
        (rId && resolvedMemberIds.has(rId)) ||
        (rEmail && (rEmail === inputEmail || knownEmails.has(rEmail))) ||
        matchesNameLoose(reg.memberName)
      ) {
        addPhoneCandidate(reg.phone, 'akun');
      }
    }

    for (const cred of memberCredentials.values()) {
      const cEmail = cred.email?.trim().toLowerCase() || '';
      if (
        (cEmail && (cEmail === inputEmail || knownEmails.has(cEmail))) ||
        matchesNameLoose(cred.memberName)
      ) {
        addPhoneCandidate(cred.phone, 'akun');
      }
    }

    return {
      matchedMember,
      regByEmail,
      regByName,
      resolvedRecordName,
      memberEmail,
      knownEmails,
      hasAnyIdentityRecord,
      emailOwnedByOtherName,
      usernameMatches,
      phones,
      primaryPhone,
      primaryPhoneSource,
    };
  };

  let result = scanAccount();
  if ((!result.hasAnyIdentityRecord || result.phones.size === 0) && fcmServiceAccount) {
    await Promise.all([
      syncMemberCredentialsFromFirestore(true),
      syncSharedStateFromFirestore(0),
      syncRegisteredAccountsFromFirestore(0),
    ]);
    result = scanAccount();
  }

  if (
    !result.hasAnyIdentityRecord ||
    result.emailOwnedByOtherName ||
    !result.usernameMatches ||
    (result.knownEmails.size > 0 && !result.knownEmails.has(inputEmail))
  ) {
    return {
      ok: false,
      status: 404,
      error: 'Data akun tidak ditemukan atau tidak cocok. Periksa kembali Username dan Email Anda.',
      registeredPhones: new Set(),
    };
  }

  return {
    ok: true,
    matchedMemberId: result.matchedMember?.id || result.regByEmail?.memberId || result.regByName?.memberId,
    resolvedEmail: result.knownEmails.has(inputEmail)
      ? inputEmail
      : result.memberEmail || inputEmail,
    resolvedName: result.resolvedRecordName || inputUsername.toUpperCase(),
    primaryPhone: result.primaryPhone || undefined,
    primaryPhoneSource: result.primaryPhoneSource,
    registeredPhones: result.phones,
  };
}

app.post('/api/auth/forgot-password/lookup-phone', otpLookupLimiter, async (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    username?: unknown;
    email?: unknown;
    credentialTokens?: unknown;
  };
  const resolution = await resolveForgotPasswordAccount(req, body);
  if (!resolution.ok) {
    res.status(200).json({
      ok: true,
      found: false,
      hasPhone: false,
      ...(resolution.status === 403 ? { isAdminBlocked: true, message: resolution.error } : {}),
    });
    return;
  }
  if (!resolution.primaryPhone) {
    res.status(200).json({
      ok: true,
      found: true,
      hasPhone: false,
    });
    return;
  }
  res.status(200).json({
    ok: true,
    found: true,
    hasPhone: true,
    maskedPhone: maskWhatsAppNumber(resolution.primaryPhone),
    source: resolution.primaryPhoneSource || 'data_anggota',
  });
});

app.post('/api/auth/forgot-password/request-otp', otpRequestLimiter, async (req: Request, res: Response) => {
  cleanupWaOtpStores();
  const body = (req.body || {}) as {
    username?: unknown;
    email?: unknown;
    phone?: unknown;
    credentialTokens?: unknown;
  };

  const resolution = await resolveForgotPasswordAccount(req, body);
  if (!resolution.ok) {
    res.status(resolution.status || 400).json({
      ok: false,
      error: resolution.error || 'Data akun tidak valid.',
    });
    return;
  }

  if (resolution.registeredPhones.size === 0 || !resolution.primaryPhone) {
    res.status(400).json({
      ok: false,
      error: 'Nomor WhatsApp belum terdaftar pada Data Anggota untuk akun ini. Hubungi Tim IT / Pengurus untuk melengkapi nomor WhatsApp.',
    });
    return;
  }

  const inputPhoneRaw = typeof body.phone === 'string' ? body.phone.trim() : '';
  let memberPhone = resolution.primaryPhone;
  if (inputPhoneRaw) {
    const normalizedPhone = normalizeIndonesianWhatsApp(inputPhoneRaw);
    if (!normalizedPhone) {
      res.status(400).json({
        ok: false,
        error: 'Nomor WhatsApp tidak valid. Gunakan format seperti 081234567890.',
      });
      return;
    }
    if (!resolution.registeredPhones.has(normalizedPhone)) {
      res.status(400).json({
        ok: false,
        error: 'Nomor WhatsApp tidak sesuai dengan nomor yang terdaftar pada Data Anggota SISMA.',
      });
      return;
    }
    memberPhone = normalizedPhone;
  }

  const resolvedEmail = resolution.resolvedEmail!;
  const resolvedName = resolution.resolvedName!;
  const resolvedMemberId = resolution.matchedMemberId;

  const now = Date.now();
  const cooldownKey = `${resolvedEmail}|${memberPhone}`;
  const cooldownUntil = waOtpCooldownByKey.get(cooldownKey) || 0;
  if (cooldownUntil > now) {
    const waitSec = Math.ceil((cooldownUntil - now) / 1000);
    res.status(429).json({
      ok: false,
      retryAfterSec: waitSec,
      error: `Tunggu ${waitSec} detik sebelum meminta kode OTP baru.`,
    });
    return;
  }

  if (!isWhatsAppGatewayConfigured()) {
    res.status(503).json({
      ok: false,
      gatewayNotConfigured: true,
      error:
        'Layanan pengiriman OTP WhatsApp belum dikonfigurasi di server. Hubungi Tim IT / Administrator.',
    });
    return;
  }

  const otpCode = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  const otpSalt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashWaOtp(otpCode, otpSalt);
  const challengeJti = crypto.randomUUID();
  const expiresAt = now + WA_OTP_TTL_MS;
  const challengePayload: WaOtpChallengeTokenPayload = {
    purpose: 'wa_otp_challenge',
    jti: challengeJti,
    email: resolvedEmail,
    ...(resolvedMemberId ? { memberId: resolvedMemberId } : {}),
    memberName: resolvedName,
    phone: memberPhone,
    otpSalt,
    otpHash,
    exp: expiresAt,
  };
  const challengeId = signStatelessPayload(challengePayload);

  const sendResult = await sendWhatsAppOtpMessage(memberPhone, otpCode, resolvedName);
  if (!sendResult.ok) {
    res.status(sendResult.notConfigured ? 503 : 502).json({
      ok: false,
      gatewayNotConfigured: Boolean(sendResult.notConfigured),
      error: sendResult.error || 'Gagal mengirim kode OTP ke WhatsApp.',
    });
    return;
  }

  waOtpChallenges.set(challengeJti, {
    id: challengeJti,
    email: resolvedEmail,
    memberId: resolvedMemberId,
    memberName: resolvedName,
    phone: memberPhone,
    otpSalt,
    otpHash,
    createdAt: now,
    expiresAt,
    attempts: 0,
  });
  waOtpAttemptsByJti.set(challengeJti, { attempts: 0, exp: expiresAt });
  waOtpCooldownByKey.set(cooldownKey, now + WA_OTP_COOLDOWN_MS);

  res.status(200).json({
    ok: true,
    challengeId,
    maskedPhone: maskWhatsAppNumber(memberPhone),
    expiresInSec: Math.floor(WA_OTP_TTL_MS / 1000),
    cooldownSec: Math.floor(WA_OTP_COOLDOWN_MS / 1000),
  });
});

app.post('/api/auth/forgot-password/verify-otp', otpVerifyLimiter, async (req: Request, res: Response) => {
  cleanupWaOtpStores();
  const body = (req.body || {}) as { challengeId?: unknown; otp?: unknown };
  const challengeId = typeof body.challengeId === 'string' ? body.challengeId.trim() : '';
  const otp = typeof body.otp === 'string' ? body.otp.replace(/\s+/g, '') : '';

  if (!challengeId || !/^\d{6}$/.test(otp)) {
    res.status(400).json({ ok: false, error: 'Masukkan kode OTP 6 digit yang valid.' });
    return;
  }

  let resolvedChallenge: {
    jti: string;
    email: string;
    memberId?: string;
    memberName: string;
    phone: string;
    otpSalt: string;
    otpHash: string;
    expiresAt: number;
  } | null = null;

  const memChallenge = waOtpChallenges.get(challengeId);
  if (memChallenge) {
    resolvedChallenge = {
      jti: memChallenge.id,
      email: memChallenge.email,
      memberId: memChallenge.memberId,
      memberName: memChallenge.memberName,
      phone: memChallenge.phone,
      otpSalt: memChallenge.otpSalt,
      otpHash: memChallenge.otpHash,
      expiresAt: memChallenge.expiresAt,
    };
  } else {
    const signed = verifyStatelessPayloadAnyKey<WaOtpChallengeTokenPayload>(challengeId);
    if (
      signed &&
      signed.purpose === 'wa_otp_challenge' &&
      signed.jti &&
      signed.email &&
      signed.phone &&
      signed.otpSalt &&
      signed.otpHash &&
      typeof signed.exp === 'number'
    ) {
      resolvedChallenge = {
        jti: signed.jti,
        email: signed.email,
        memberId: signed.memberId,
        memberName: signed.memberName,
        phone: signed.phone,
        otpSalt: signed.otpSalt,
        otpHash: signed.otpHash,
        expiresAt: signed.exp,
      };
    }
  }

  if (!resolvedChallenge || usedWaOtpChallengeJtis.has(resolvedChallenge.jti)) {
    res.status(410).json({
      ok: false,
      error: 'Sesi kode OTP tidak ditemukan atau sudah kedaluwarsa. Silakan kirim ulang kode OTP.',
    });
    return;
  }
  if (resolvedChallenge.expiresAt <= Date.now()) {
    waOtpChallenges.delete(challengeId);
    waOtpChallenges.delete(resolvedChallenge.jti);
    waOtpAttemptsByJti.delete(resolvedChallenge.jti);
    res.status(410).json({
      ok: false,
      error: 'Kode OTP sudah kedaluwarsa. Silakan kirim ulang kode OTP baru.',
    });
    return;
  }

  const attemptEntry = waOtpAttemptsByJti.get(resolvedChallenge.jti) || {
    attempts: memChallenge?.attempts || 0,
    exp: resolvedChallenge.expiresAt,
  };
  if (attemptEntry.attempts >= WA_OTP_MAX_ATTEMPTS) {
    usedWaOtpChallengeJtis.set(resolvedChallenge.jti, resolvedChallenge.expiresAt);
    waOtpChallenges.delete(challengeId);
    waOtpChallenges.delete(resolvedChallenge.jti);
    waOtpAttemptsByJti.delete(resolvedChallenge.jti);
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak percobaan OTP salah. Silakan minta kode OTP baru.',
    });
    return;
  }

  attemptEntry.attempts += 1;
  waOtpAttemptsByJti.set(resolvedChallenge.jti, attemptEntry);
  if (memChallenge) memChallenge.attempts = attemptEntry.attempts;
  const activeMem = waOtpChallenges.get(resolvedChallenge.jti);
  if (activeMem) activeMem.attempts = attemptEntry.attempts;

  if (!verifyWaOtpHashAnyKey(otp, resolvedChallenge.otpSalt, resolvedChallenge.otpHash)) {
    const remainingAttempts = Math.max(0, WA_OTP_MAX_ATTEMPTS - attemptEntry.attempts);
    if (remainingAttempts === 0) {
      usedWaOtpChallengeJtis.set(resolvedChallenge.jti, resolvedChallenge.expiresAt);
      waOtpChallenges.delete(challengeId);
      waOtpChallenges.delete(resolvedChallenge.jti);
      waOtpAttemptsByJti.delete(resolvedChallenge.jti);
    }
    res.status(400).json({
      ok: false,
      remainingAttempts,
      error:
        remainingAttempts > 0
          ? `Kode OTP salah. Sisa percobaan: ${remainingAttempts} kali.`
          : 'Kode OTP salah terlalu banyak. Silakan kirim ulang kode OTP baru.',
    });
    return;
  }

  usedWaOtpChallengeJtis.set(resolvedChallenge.jti, resolvedChallenge.expiresAt);
  waOtpChallenges.delete(challengeId);
  waOtpChallenges.delete(resolvedChallenge.jti);
  waOtpAttemptsByJti.delete(resolvedChallenge.jti);

  const resetPayload: WaResetTokenPayload = {
    purpose: 'wa_password_reset',
    email: resolvedChallenge.email,
    ...(resolvedChallenge.memberId ? { memberId: resolvedChallenge.memberId } : {}),
    memberName: resolvedChallenge.memberName,
    ...(resolvedChallenge.phone ? { phone: resolvedChallenge.phone } : {}),
    jti: crypto.randomUUID(),
    exp: Date.now() + WA_RESET_TOKEN_TTL_MS,
  };
  const resetToken = signStatelessPayload(resetPayload);

  res.status(200).json({
    ok: true,
    resetToken,
    email: resolvedChallenge.email,
    memberName: resolvedChallenge.memberName,
  });
});

app.post('/api/auth/forgot-password/reset-password', authLimiter, async (req: Request, res: Response) => {
  cleanupWaOtpStores();
  await Promise.all([syncMemberCredentialsFromKv(), syncSharedStateFromKv()]);

  const body = (req.body || {}) as {
    resetToken?: unknown;
    newPassword?: unknown;
    confirmPassword?: unknown;
    platform?: unknown;
  };
  const resetToken = typeof body.resetToken === 'string' ? body.resetToken.trim() : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

  if (!resetToken) {
    res.status(401).json({
      ok: false,
      error: 'Sesi reset password tidak valid. Ulangi verifikasi OTP WhatsApp.',
    });
    return;
  }

  const verified = verifyStatelessPayloadAnyKey<WaResetTokenPayload>(resetToken);
  if (
    !verified ||
    verified.purpose !== 'wa_password_reset' ||
    !verified.email ||
    !verified.jti ||
    typeof verified.exp !== 'number' ||
    verified.exp <= Date.now()
  ) {
    res.status(401).json({
      ok: false,
      error: 'Sesi verifikasi OTP sudah kedaluwarsa. Silakan kirim ulang kode OTP.',
    });
    return;
  }
  if (usedWaResetJtis.has(verified.jti)) {
    res.status(401).json({
      ok: false,
      error: 'Tautan reset password ini sudah digunakan. Silakan minta OTP baru jika diperlukan.',
    });
    return;
  }

  const email = verified.email.trim().toLowerCase();
  if (isConfiguredAdminEmailAlias(email) || email === 'shahrur234@gmail.com') {
    res.status(403).json({
      ok: false,
      error: 'Password akun administrator utama hanya dapat diubah melalui pengaturan Secrets server.',
    });
    return;
  }

  const cleanPassword = newPassword.trim();
  if (cleanPassword.length < 4 || cleanPassword.length > 128) {
    res.status(400).json({ ok: false, error: 'Kata sandi baru minimal 4 karakter.' });
    return;
  }
  if (newPassword !== confirmPassword) {
    res.status(400).json({ ok: false, error: 'Konfirmasi kata sandi tidak cocok.' });
    return;
  }

  usedWaResetJtis.set(verified.jti, verified.exp);
  const prevCred = memberCredentials.get(email);
  const preservedPhone =
    prevCred?.phone && prevCred.phone.trim() && prevCred.phone.trim() !== '-'
      ? prevCred.phone.trim()
      : verified.phone && verified.phone.trim()
        ? verified.phone.trim()
        : undefined;
  const nextCred: StoredMemberCredential = {
    email,
    ...(verified.memberName ? { memberName: verified.memberName } : {}),
    ...(preservedPhone ? { phone: preservedPhone } : {}),
    passwordHash: hashPasscode(cleanPassword),
    mustReregister: false,
    updatedAt: new Date().toISOString(),
  };
  memberCredentials.set(email, nextCred);

  const persisted = await persistMemberCredentials();
  if (!persisted) {
    usedWaResetJtis.delete(verified.jti);
    if (prevCred) memberCredentials.set(email, prevCred);
    else memberCredentials.delete(email);
    res.status(503).json({
      ok: false,
      error: 'Gagal menyimpan kata sandi baru ke server. Silakan coba lagi.',
    });
    return;
  }

  await markMemberPasswordResetCompletedInSharedState(
    [email],
    verified.memberName,
    ['Disetujui', 'Menunggu']
  );

  const credentialToken = encryptCredentialBackupToken({
    ...nextCred,
    email,
    memberName: verified.memberName,
  });
  if (credentialToken) {
    const maxAgeSec = 180 * 24 * 60 * 60;
    const attrs = isHttpsRequest(req)
      ? `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`
      : `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
    res.append(
      'Set-Cookie',
      `${CRED_BACKUP_COOKIE_NAME}=${encodeURIComponent(credentialToken)}; ${attrs}`
    );
  }

  recordAccessLogEvent({
    req,
    email,
    memberName: verified.memberName,
    position: 'Anggota Majlis',
    eventType: 'AKTIVITAS',
    method: 'Reset Password',
    platformHint: body.platform,
    module: 'Autentikasi',
    summary: 'Berhasil mereset kata sandi melalui kode OTP WhatsApp',
  });

  res.status(200).json({
    ok: true,
    email,
    memberName: verified.memberName,
    ...(credentialToken ? { credentialToken } : {}),
  });
});

// Admin/Pengurus endpoint to list registered active member emails so Edit Data Anggota stays synced
app.get('/api/auth/admin/registered-accounts', async (req: Request, res: Response) => {
  await Promise.all([
    syncClaimedAdminHashFromKv(),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
  ]);
  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).json({ error: 'Akses ditolak. Diperlukan sesi administrator atau pengurus.' });
    return;
  }
  type ListedAccount = {
    email: string;
    memberName: string;
    memberId?: string;
    phone?: string;
    position?: string;
    division?: string;
    updatedAt?: string;
  };
  const accountsByIdentity = new Map<string, ListedAccount>();
  const getIdentityKey = (email: string, memberId?: string, memberName?: string): string => {
    if (memberId?.trim()) return `id:${memberId.trim().toLowerCase()}`;
    const norm = normalizeNameKey(memberName);
    if (norm) return `name:${norm}`;
    return `email:${email}`;
  };
  const upsertAccount = (candidate: ListedAccount, preferCandidate = false) => {
    const key = getIdentityKey(candidate.email, candidate.memberId, candidate.memberName);
    const prev = accountsByIdentity.get(key);
    if (!prev) {
      accountsByIdentity.set(key, candidate);
      return;
    }
    const prevTs = prev.updatedAt ? Date.parse(prev.updatedAt) || 0 : 0;
    const candTs = candidate.updatedAt ? Date.parse(candidate.updatedAt) || 0 : 0;
    if (preferCandidate || candTs > prevTs) {
      accountsByIdentity.set(key, {
        ...prev,
        ...candidate,
        memberId: candidate.memberId || prev.memberId,
        memberName: candidate.memberName || prev.memberName,
        phone: candidate.phone || prev.phone,
        position: candidate.position || prev.position,
        division: candidate.division || prev.division,
        updatedAt: candidate.updatedAt || prev.updatedAt,
      });
    }
  };

  if (sharedState?.data?.members && Array.isArray(sharedState.data.members)) {
    for (const rawMem of sharedState.data.members as Array<Record<string, unknown>>) {
      if (!rawMem || typeof rawMem !== 'object') continue;
      const mEmail = typeof rawMem.email === 'string' ? rawMem.email.trim().toLowerCase() : '';
      if (!mEmail || !mEmail.includes('@') || mEmail.endsWith('@hijratulfata.org')) continue;
      if (isConfiguredAdminEmailAlias(mEmail) || mEmail === 'shahrur234@gmail.com') continue;
      const cred = memberCredentials.get(mEmail);
      if (cred?.mustReregister) continue;
      upsertAccount(
        {
          email: mEmail,
          memberName: typeof rawMem.name === 'string' ? rawMem.name.trim() : '',
          ...(typeof rawMem.id === 'string' && rawMem.id.trim() ? { memberId: rawMem.id.trim() } : {}),
          ...(typeof rawMem.phone === 'string' && rawMem.phone.trim() && rawMem.phone.trim() !== '-'
            ? { phone: rawMem.phone.trim() }
            : {}),
          ...(typeof rawMem.position === 'string' && rawMem.position.trim()
            ? { position: rawMem.position.trim() }
            : {}),
          ...(typeof rawMem.division === 'string' && rawMem.division.trim()
            ? { division: rawMem.division.trim() }
            : {}),
          ...(cred?.updatedAt ? { updatedAt: cred.updatedAt } : sharedState.updatedAt ? { updatedAt: sharedState.updatedAt } : {}),
        },
        true
      );
    }
  }

  for (const regAcc of firestoreRegisteredAccounts.values()) {
    const email = (regAcc.email || '').trim().toLowerCase();
    if (!email || !email.includes('@') || email.endsWith('@hijratulfata.org')) continue;
    if (isConfiguredAdminEmailAlias(email) || email === 'shahrur234@gmail.com') continue;
    if (memberCredentials.get(email)?.mustReregister) continue;
    const matched = findSharedMemberByIdentity({
      memberId: regAcc.memberId,
      email,
      name: regAcc.memberName,
    });
    if (
      matched?.email &&
      matched.email.includes('@') &&
      !matched.email.endsWith('@hijratulfata.org') &&
      matched.email !== email
    ) {
      continue;
    }
    upsertAccount({
      email,
      memberName: matched?.name || regAcc.memberName || '',
      ...(matched?.id || regAcc.memberId ? { memberId: matched?.id || regAcc.memberId } : {}),
      ...(matched?.phone && matched.phone !== '-'
        ? { phone: matched.phone }
        : regAcc.phone && regAcc.phone !== '-'
          ? { phone: regAcc.phone }
          : {}),
      ...(matched?.position || regAcc.position
        ? { position: matched?.position || regAcc.position }
        : {}),
      ...(matched?.division || regAcc.division
        ? { division: matched?.division || regAcc.division }
        : {}),
      ...(regAcc.updatedAt ? { updatedAt: regAcc.updatedAt } : {}),
    });
  }

  for (const cred of memberCredentials.values()) {
    const email = (cred.email || '').trim().toLowerCase();
    if (!email || !email.includes('@') || email.endsWith('@hijratulfata.org')) continue;
    if (!cred.passwordHash || cred.mustReregister) continue;
    const matched = findSharedMemberByIdentity({
      email,
      name: cred.memberName,
    });
    // Skip stale credential email if sharedState.data.members already records a newer active email for this member
    if (
      matched?.email &&
      matched.email.includes('@') &&
      !matched.email.endsWith('@hijratulfata.org') &&
      matched.email !== email
    ) {
      continue;
    }
    upsertAccount({
      email,
      memberName: matched?.name || cred.memberName || '',
      ...(matched?.id ? { memberId: matched.id } : {}),
      ...(matched?.phone && matched.phone !== '-' ? { phone: matched.phone } : {}),
      ...(matched?.position ? { position: matched.position } : {}),
      ...(matched?.division ? { division: matched.division } : {}),
      ...(cred.updatedAt ? { updatedAt: cred.updatedAt } : {}),
    });
  }

  res.json({ ok: true, accounts: Array.from(accountsByIdentity.values()) });
});

// Admin/Pengurus endpoint to clear a member's password hash and require re-registration (preserves member data)
app.post('/api/auth/admin/reset-password', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    syncClaimedAdminHashFromKv(),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
  ]);
  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).json({ error: 'Akses ditolak. Diperlukan sesi administrator atau pengurus.' });
    return;
  }
  const raw = req.body as { email?: unknown };
  const inputEmail = typeof raw?.email === 'string' ? raw.email.trim().toLowerCase() : '';
  if (!inputEmail || inputEmail.length > 160) {
    res.status(400).json({ error: 'Email anggota wajib diisi.' });
    return;
  }
  if (isConfiguredAdminEmailAlias(inputEmail)) {
    res.status(400).json({ error: 'Password administrator sistem diubah melalui pengaturan Secrets.' });
    return;
  }

  const matchedMember = findSharedMemberByIdentity({ email: inputEmail, name: inputEmail });
  const canonicalEmail =
    matchedMember?.email && matchedMember.email.includes('@')
      ? matchedMember.email.trim().toLowerCase()
      : inputEmail;

  const resetRecord: StoredMemberCredential = {
    email: canonicalEmail,
    passwordHash: undefined,
    mustReregister: true,
    updatedAt: new Date().toISOString(),
  };
  memberCredentials.set(canonicalEmail, resetRecord);
  if (inputEmail !== canonicalEmail) {
    memberCredentials.set(inputEmail, { ...resetRecord, email: inputEmail });
  }
  await Promise.all([
    persistMemberCredentials(),
    deleteRegisteredAccountInFirestoreAdmin(canonicalEmail),
    inputEmail !== canonicalEmail
      ? deleteRegisteredAccountInFirestoreAdmin(inputEmail)
      : Promise.resolve(),
  ]);
  const resetActor = await resolveVerifiedActorFromRequest(req);
  if (resetActor) {
    recordAccessLogEvent({
      req,
      email: resetActor.email,
      memberName: resetActor.name,
      position: resetActor.position,
      eventType: 'KEAMANAN',
      method: 'Reset Password',
      forceAdminFlag: resetActor.forceAdmin,
      module: 'Reset Password',
      summary: `Mereset kredensial login akun "${matchedMember?.name || canonicalEmail}"`,
      targetName: matchedMember?.name || canonicalEmail,
    });
  }
  res.json({ ok: true, email: canonicalEmail, mustReregister: true });
});

// Change account email for Anggota, Pengurus, or Administrator with immediate server + DB sync
app.post('/api/auth/change-email', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncAppAdminEmailFromStorage(0),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(0),
    syncWebAuthnCredentialsFromKv(),
    syncPushSubscriptionsFromKv(0),
    syncNativePushTokensFromKv(0),
    syncAccessLogsFromStorage(0),
  ]);
  res.setHeader('Cache-Control', 'no-store');

  const body = (req.body || {}) as {
    newEmail?: unknown;
    newPhone?: unknown;
    currentEmail?: unknown;
    memberName?: unknown;
    visitToken?: unknown;
    credentialTokens?: unknown;
  };

  const newEmail =
    typeof body.newEmail === 'string' ? body.newEmail.trim().toLowerCase().slice(0, 160) : '';
  const rawNewPhone =
    typeof body.newPhone === 'string' ? body.newPhone.trim().slice(0, 40) : '';
  let formattedNewPhone = '';
  if (rawNewPhone && rawNewPhone !== '-') {
    const normalizedWa = normalizeIndonesianWhatsApp(rawNewPhone);
    if (!normalizedWa) {
      res.status(400).json({
        error: 'Format nomor WhatsApp tidak valid. Gunakan contoh: 081234567890.',
      });
      return;
    }
    formattedNewPhone = normalizedWa.startsWith('62')
      ? `0${normalizedWa.slice(2)}`
      : normalizedWa;
  }
  const claimedCurrentEmail =
    typeof body.currentEmail === 'string'
      ? body.currentEmail.trim().toLowerCase().slice(0, 160)
      : '';
  const requestedMemberName =
    typeof body.memberName === 'string' ? body.memberName.trim().slice(0, 120) : '';

  if (!newEmail || newEmail.length < 5 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
    res.status(400).json({ error: 'Format email baru tidak valid.' });
    return;
  }

  // Authenticate the caller strictly via server-verified session, Firebase ID token, visit token, or AES-GCM credential backup
  let verifiedActorEmail = '';
  let verifiedActorName = '';
  let verifiedActorMemberId = '';
  let verifiedActorPosition = '';
  let isAdminActor = false;

  const authToken = extractRequestAuthToken(req, true);
  if (authToken) {
    const adminPayload = verifyAppAdminSessionPayload(authToken);
    if (adminPayload) {
      isAdminActor = true;
      verifiedActorEmail = (adminPayload.email || getEffectiveAppAdminEmail())
        .trim()
        .toLowerCase();
      verifiedActorName = 'Administrator';
      verifiedActorPosition = 'Administrator';
    } else {
      const managerPayload = verifyManagerSessionPayload(authToken);
      if (managerPayload?.email) {
        verifiedActorEmail = managerPayload.email.trim().toLowerCase();
        verifiedActorName = (managerPayload.name || '').trim();
        verifiedActorMemberId = (managerPayload.memberId || '').trim();
        verifiedActorPosition = (managerPayload.position || '').trim();
      } else {
        const verifiedFb = await resolveVerifiedFirebaseBearer(authToken);
        if (verifiedFb?.email) {
          verifiedActorEmail = verifiedFb.email.trim().toLowerCase();
          verifiedActorName = (verifiedFb.displayName || '').trim();
          isAdminActor = isFirebaseAdminEmail(verifiedActorEmail);
          if (isAdminActor) {
            verifiedActorPosition = 'Administrator';
          }
        }
      }
    }
  }

  if (!verifiedActorEmail) {
    const visitTokenCandidate =
      (typeof body.visitToken === 'string' ? body.visitToken.trim() : '') ||
      (typeof req.headers['x-sisma-visit-token'] === 'string'
        ? req.headers['x-sisma-visit-token'].trim()
        : '') ||
      getCookieValue(req, VISIT_COOKIE_NAME) ||
      '';
    const verifiedVisit = visitTokenCandidate ? verifyMemberVisitToken(visitTokenCandidate) : null;
    if (verifiedVisit?.email) {
      verifiedActorEmail = verifiedVisit.email.trim().toLowerCase();
      verifiedActorName = (verifiedVisit.name || '').trim();
      isAdminActor = isConfiguredAdminEmailAlias(verifiedActorEmail);
      if (isAdminActor) {
        verifiedActorPosition = 'Administrator';
      }
    }
  }

  if (!verifiedActorEmail) {
    const backupCandidates: string[] = [];
    const cookieBackup = getCookieValue(req, CRED_BACKUP_COOKIE_NAME);
    if (cookieBackup) backupCandidates.push(cookieBackup);
    if (Array.isArray(body.credentialTokens)) {
      for (const item of body.credentialTokens.slice(0, 8)) {
        if (typeof item === 'string' && item.trim()) {
          backupCandidates.push(item.trim());
        }
      }
    }
    for (const tok of backupCandidates) {
      const decrypted = decryptCredentialBackupToken(tok);
      if (!decrypted || !decrypted.email || !decrypted.passwordHash) continue;
      const storedForEmail = memberCredentials.get(decrypted.email);
      if (storedForEmail?.mustReregister) continue;
      if (
        !claimedCurrentEmail ||
        decrypted.email === claimedCurrentEmail ||
        isConfiguredAdminEmailAlias(decrypted.email)
      ) {
        verifiedActorEmail = decrypted.email.trim().toLowerCase();
        verifiedActorName = (decrypted.memberName || '').trim();
        isAdminActor = isConfiguredAdminEmailAlias(verifiedActorEmail);
        break;
      }
    }
  }

  if (!verifiedActorEmail) {
    res.status(401).json({
      error: 'Sesi pengguna tidak terverifikasi. Silakan login ulang sebelum mengubah email.',
    });
    return;
  }

  const effectiveOldEmail = isAdminActor
    ? getEffectiveAppAdminEmail()
    : verifiedActorEmail;

  const credByActorEmail =
    !isAdminActor
      ? memberCredentials.get(effectiveOldEmail) ||
        (claimedCurrentEmail ? memberCredentials.get(claimedCurrentEmail) : undefined)
      : undefined;

  const matchedMember = !isAdminActor
    ? findSharedMemberByIdentity({
        memberId: verifiedActorMemberId || undefined,
        email: effectiveOldEmail,
        name: verifiedActorName || credByActorEmail?.memberName || undefined,
      }) ||
      (requestedMemberName
        ? (() => {
            const candidate = findSharedMemberByIdentity({ name: requestedMemberName });
            if (!candidate) return null;
            const cEmail = (candidate.email || '').trim().toLowerCase();
            if (
              !cEmail ||
              cEmail.endsWith('@hijratulfata.org') ||
              cEmail === effectiveOldEmail ||
              cEmail === verifiedActorEmail ||
              (claimedCurrentEmail && cEmail === claimedCurrentEmail)
            ) {
              return candidate;
            }
            return null;
          })()
        : null)
    : null;

  const memberEmailsToMigrate = Array.from(
    new Set(
      [
        effectiveOldEmail,
        verifiedActorEmail,
        matchedMember?.email ? matchedMember.email.trim().toLowerCase() : '',
        claimedCurrentEmail && claimedCurrentEmail === effectiveOldEmail ? claimedCurrentEmail : '',
      ].filter(Boolean)
    )
  );

  const resolveAdminMatchedMember = (): {
    id: string;
    name?: string;
    division?: string;
    position?: string;
    phone?: string;
    email?: string;
  } | null => {
    const membersList = Array.isArray(sharedState?.data?.members)
      ? (sharedState.data.members as Array<Record<string, unknown>>)
      : [];
    const orgAdminName =
      typeof sharedState?.data?.organization?.adminName === 'string'
        ? sharedState.data.organization.adminName.trim()
        : '';
    const candidateEmails = new Set(
      [effectiveOldEmail, verifiedActorEmail, newEmail, claimedCurrentEmail]
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    );
    const byEmail = membersList.find(
      (m) =>
        m &&
        typeof m.email === 'string' &&
        candidateEmails.has(m.email.trim().toLowerCase())
    );
    const byName =
      !byEmail && (requestedMemberName || orgAdminName)
        ? membersList.find((m) => {
            if (!m || typeof m.name !== 'string') return false;
            const mNorm = normalizeNameKey(m.name);
            return Boolean(
              (requestedMemberName && mNorm === normalizeNameKey(requestedMemberName)) ||
                (orgAdminName && mNorm === normalizeNameKey(orgAdminName))
            );
          })
        : undefined;
    const byAdminPos =
      !byEmail && !byName
        ? (() => {
            const adminMatches = membersList.filter(
              (m) =>
                m &&
                typeof m.position === 'string' &&
                m.position.toLowerCase().includes('administrator')
            );
            return adminMatches.length === 1 ? adminMatches[0] : undefined;
          })()
        : undefined;
    const found = byEmail || byName || byAdminPos;
    if (!found || typeof found.id !== 'string') return null;
    return {
      id: found.id,
      name: typeof found.name === 'string' ? found.name : undefined,
      division: typeof found.division === 'string' ? found.division : undefined,
      position: typeof found.position === 'string' ? found.position : undefined,
      phone: typeof found.phone === 'string' ? found.phone : undefined,
      email: typeof found.email === 'string' ? found.email : undefined,
    };
  };

  const effectiveMatchedMember = isAdminActor ? resolveAdminMatchedMember() : matchedMember;
  const currentStoredPhone = (effectiveMatchedMember?.phone || '').trim();
  const currentStoredPhoneNorm = currentStoredPhone && currentStoredPhone !== '-'
    ? normalizeIndonesianWhatsApp(currentStoredPhone)
    : '';
  const requestedPhoneNorm = formattedNewPhone
    ? normalizeIndonesianWhatsApp(formattedNewPhone)
    : '';
  const phoneChanged = Boolean(
    formattedNewPhone && formattedNewPhone !== currentStoredPhone && requestedPhoneNorm !== currentStoredPhoneNorm
  );
  const resolvedEffectivePhone = formattedNewPhone || currentStoredPhone;

  // If no actual email change, handle phone-only update or harmless idempotent response
  if (newEmail === effectiveOldEmail && (!isAdminActor || effectiveOldEmail === newEmail)) {
    if (!phoneChanged) {
      res.json({
        ok: true,
        unchanged: true,
        isAdmin: isAdminActor,
        email: newEmail,
        oldEmail: effectiveOldEmail,
        ...(effectiveMatchedMember?.id ? { memberId: effectiveMatchedMember.id } : {}),
        ...(effectiveMatchedMember?.name || verifiedActorName
          ? { memberName: effectiveMatchedMember?.name || verifiedActorName }
          : {}),
        ...(resolvedEffectivePhone && resolvedEffectivePhone !== '-'
          ? { phone: resolvedEffectivePhone }
          : {}),
        position: isAdminActor
          ? 'Administrator'
          : effectiveMatchedMember?.position || verifiedActorPosition || 'Anggota Majlis',
      });
      return;
    }

    const nowIsoPhone = new Date().toISOString();
    const resolvedActorNameForPhone =
      requestedMemberName ||
      effectiveMatchedMember?.name ||
      verifiedActorName ||
      (isAdminActor ? 'Administrator' : effectiveOldEmail);
    const resolvedActorPosForPhone = isAdminActor
      ? 'Administrator'
      : effectiveMatchedMember?.position || verifiedActorPosition || 'Anggota Majlis';

    let nextVersionPhone = sharedState?.version ?? 0;
    let updatedMemberRecPhone: Record<string, unknown> | null = null;
    await runSerializedSharedStateTask(async () => {
      await syncSharedStateFromKv(0);
      if (!sharedState) return;
      const membersList = Array.isArray(sharedState.data.members)
        ? (sharedState.data.members as Array<Record<string, unknown>>)
        : [];
      let memberPhoneUpdated = false;
      const resolvedNameNorm = normalizeNameKey(resolvedActorNameForPhone);
      const nextMembers: Array<Record<string, unknown>> = membersList.map((m) => {
        if (!m || typeof m !== 'object') return m;
        const mId = typeof m.id === 'string' ? m.id.trim() : '';
        const mEmail = typeof m.email === 'string' ? m.email.trim().toLowerCase() : '';
        const mNameNorm = normalizeNameKey(m.name);
        const isTarget =
          (effectiveMatchedMember?.id && mId === effectiveMatchedMember.id) ||
          (mEmail && memberEmailsToMigrate.includes(mEmail)) ||
          (!effectiveMatchedMember &&
            resolvedNameNorm &&
            mNameNorm === resolvedNameNorm &&
            (!mEmail || mEmail.endsWith('@hijratulfata.org') || memberEmailsToMigrate.includes(mEmail)));
        if (!isTarget) return m;
        memberPhoneUpdated = true;
        const nextRec: Record<string, unknown> = {
          ...m,
          phone: formattedNewPhone,
        };
        updatedMemberRecPhone = nextRec;
        return nextRec;
      });

      const prevArisan = sharedState.data.arisan;
      let arisanPhoneUpdated = false;
      const nextParticipants = Array.isArray(prevArisan?.participants)
        ? prevArisan.participants.map((rawP) => {
            if (!rawP || typeof rawP !== 'object') return rawP;
            const p = rawP as Record<string, unknown>;
            const pId = typeof p.id === 'string' ? p.id.trim() : '';
            const pEmail =
              typeof p.memberEmail === 'string' ? p.memberEmail.trim().toLowerCase() : '';
            const matchesParticipant =
              (effectiveMatchedMember?.id && pId === `ARS-${effectiveMatchedMember.id}`) ||
              (pEmail && memberEmailsToMigrate.includes(pEmail));
            if (!matchesParticipant) return rawP;
            arisanPhoneUpdated = true;
            return {
              ...p,
              phone: formattedNewPhone,
            };
          })
        : prevArisan?.participants || [];

      const nextAuditEntry = {
        id: `AUD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        action: 'UPDATE',
        module: 'Profil',
        summary: `Memperbarui nomor WhatsApp ${resolvedActorNameForPhone} (${formattedNewPhone})`,
        ...(effectiveMatchedMember?.id ? { targetId: effectiveMatchedMember.id } : {}),
        targetName: resolvedActorNameForPhone,
        actorName: resolvedActorNameForPhone,
        actorRole: resolvedActorPosForPhone,
        actorEmail: newEmail,
        timestamp: nowIsoPhone,
      };
      const existingLogs = Array.isArray(sharedState.data.auditLogs)
        ? sharedState.data.auditLogs
        : [];

      const nextSnapshot: StoredSharedState = {
        version: sharedState.version + 1,
        updatedAt: nowIsoPhone,
        data: {
          ...sharedState.data,
          ...(memberPhoneUpdated ? { members: nextMembers } : {}),
          ...(arisanPhoneUpdated
            ? {
                arisan: {
                  ...prevArisan,
                  participants: nextParticipants,
                },
              }
            : {}),
          auditLogs: [nextAuditEntry, ...existingLogs].slice(0, 300),
        },
      };
      if (KV_ENABLED) {
        await kvSet(KV_SHARED_STATE_KEY, nextSnapshot).catch(() => false);
      }
      sharedState = nextSnapshot;
      nextVersionPhone = nextSnapshot.version;
      persistSharedState(nextSnapshot, true);
      broadcastSharedState(nextSnapshot, 'server-auth');
      if (!KV_ENABLED) {
        void persistSharedStateToFirestore(nextSnapshot).catch(() => false);
      }
    });

    if (!isAdminActor) {
      const credKey = memberEmailsToMigrate.find((k) => memberCredentials.has(k));
      const existingCredPhone = credKey ? memberCredentials.get(credKey) : undefined;
      if (credKey && existingCredPhone) {
        memberCredentials.set(credKey, {
          ...existingCredPhone,
          phone: formattedNewPhone,
          updatedAt: nowIsoPhone,
        });
        await persistMemberCredentials().catch(() => false);
      }
    }

    const firestoreRegisteredOkPhone = !isAdminActor
      ? await upsertRegisteredAccountInFirestoreAdmin({
          email: newEmail,
          memberName: resolvedActorNameForPhone,
          memberId: effectiveMatchedMember?.id,
          phone: formattedNewPhone,
          position: resolvedActorPosForPhone,
          division: effectiveMatchedMember?.division,
          registeredBy: 'self_register',
        })
      : true;

    recordAccessLogEvent({
      req,
      email: newEmail,
      memberName: resolvedActorNameForPhone,
      position: resolvedActorPosForPhone,
      eventType: 'KEAMANAN',
      method: 'Ubah Data',
      ...(isAdminActor ? { forceAdminFlag: true } : {}),
      module: 'Profil',
      summary: `Mengubah nomor WhatsApp akun menjadi ${formattedNewPhone}`,
      targetName: resolvedActorNameForPhone,
    });

    res.json({
      ok: true,
      unchanged: false,
      phoneChanged: true,
      isAdmin: isAdminActor,
      email: newEmail,
      oldEmail: effectiveOldEmail,
      ...(effectiveMatchedMember?.id ? { memberId: effectiveMatchedMember.id } : {}),
      memberName: resolvedActorNameForPhone,
      position: resolvedActorPosForPhone,
      ...(effectiveMatchedMember?.division ? { division: effectiveMatchedMember.division } : {}),
      phone: formattedNewPhone,
      ...(updatedMemberRecPhone ? { updatedMember: updatedMemberRecPhone } : {}),
      firestoreRegisteredOk: firestoreRegisteredOkPhone,
      version: nextVersionPhone,
    });
    return;
  }

  if (isAdminActor) {
    // Reject if newEmail belongs to a regular member
    if (memberCredentials.has(newEmail)) {
      res.status(409).json({
        error: 'Email baru sudah digunakan oleh akun anggota/pengurus lain.',
      });
      return;
    }
    if (sharedState?.data?.members && Array.isArray(sharedState.data.members)) {
      const conflictMember = (sharedState.data.members as Array<Record<string, unknown>>).find(
        (m) => typeof m?.email === 'string' && m.email.trim().toLowerCase() === newEmail
      );
      if (conflictMember) {
        res.status(409).json({
          error: 'Email baru sudah terdaftar pada data anggota lain.',
        });
        return;
      }
    }

    const prevCustomAdminEmail = customAppAdminEmail;
    customAppAdminEmail = newEmail;
    const savedAdminEmail = await persistAppAdminEmail(newEmail);
    if (!savedAdminEmail) {
      customAppAdminEmail = prevCustomAdminEmail;
      res.status(503).json({
        error: 'Gagal menyimpan perubahan email administrator ke server database.',
      });
      return;
    }

    let nextVersion = sharedState?.version ?? 0;
    const nowIso = new Date().toISOString();
    const resolvedAdminName =
      requestedMemberName ||
      (typeof sharedState?.data?.organization?.adminName === 'string' &&
      sharedState.data.organization.adminName.trim()
        ? sharedState.data.organization.adminName.trim()
        : 'Administrator');

    await runSerializedSharedStateTask(async () => {
      await syncSharedStateFromKv(0);
      if (!sharedState) return;
      const prevOrg = sharedState.data.organization || {
        organizationName: "Majlis Maulid Wat Ta'lim Hijratulfata",
        period: '2024 - 2029',
      };
      const nextAvatars = { ...(sharedState.data.userAvatars || {}) };
      for (const oldKey of memberEmailsToMigrate) {
        if (oldKey !== newEmail && typeof nextAvatars[oldKey] === 'string') {
          if (!nextAvatars[newEmail]) {
            nextAvatars[newEmail] = nextAvatars[oldKey];
          }
          if (oldKey !== 'admin@hijratulfata.org') {
            delete nextAvatars[oldKey];
          }
        }
      }
      const nextAuditEntry = {
        id: `AUD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        action: 'UPDATE',
        module: 'Profil',
        summary: `Memperbarui email administrator (${effectiveOldEmail} → ${newEmail})`,
        targetName: resolvedAdminName,
        actorName: resolvedAdminName,
        actorRole: typeof prevOrg.adminRole === 'string' && prevOrg.adminRole ? prevOrg.adminRole : 'Administrator',
        actorEmail: newEmail,
        timestamp: nowIso,
      };
      const existingLogs = Array.isArray(sharedState.data.auditLogs)
        ? sharedState.data.auditLogs
        : [];
      const nextMembersAdmin =
        phoneChanged && Array.isArray(sharedState.data.members)
          ? (sharedState.data.members as Array<Record<string, unknown>>).map((m) => {
              if (!m || typeof m !== 'object') return m;
              const mId = typeof m.id === 'string' ? m.id.trim() : '';
              if (effectiveMatchedMember?.id && mId === effectiveMatchedMember.id) {
                return { ...m, phone: formattedNewPhone };
              }
              return m;
            })
          : sharedState.data.members;
      const nextSnapshot: StoredSharedState = {
        version: sharedState.version + 1,
        updatedAt: nowIso,
        data: {
          ...sharedState.data,
          members: nextMembersAdmin,
          organization: {
            ...prevOrg,
            adminName: resolvedAdminName,
            adminEmail: newEmail,
          },
          userAvatars: nextAvatars,
          auditLogs: [nextAuditEntry, ...existingLogs].slice(0, 300),
        },
      };
      if (KV_ENABLED) {
        await kvSet(KV_SHARED_STATE_KEY, nextSnapshot).catch(() => false);
      }
      sharedState = nextSnapshot;
      nextVersion = nextSnapshot.version;
      persistSharedState(nextSnapshot, true);
      broadcastSharedState(nextSnapshot, 'server-auth');
      if (!KV_ENABLED) {
        void persistSharedStateToFirestore(nextSnapshot).catch(() => false);
      }
    });

    // Migrate WebAuthn credentials, push subscriptions, native push tokens & access logs
    let webauthnChanged = false;
    for (const [id, cred] of webauthnCredentials.entries()) {
      const credEmail = cred.email.trim().toLowerCase();
      if (memberEmailsToMigrate.includes(credEmail) && credEmail !== newEmail) {
        webauthnCredentials.set(id, { ...cred, email: newEmail });
        webauthnChanged = true;
      }
    }
    if (webauthnChanged) {
      await saveWebAuthnCredentials().catch(() => {});
    }

    let pushSubsChanged = false;
    for (const [ep, sub] of subscriptions.entries()) {
      const subEmail = typeof sub.email === 'string' ? sub.email.trim().toLowerCase() : '';
      if (subEmail && memberEmailsToMigrate.includes(subEmail) && subEmail !== newEmail) {
        subscriptions.set(ep, { ...sub, email: newEmail });
        pushSubsChanged = true;
      }
    }
    if (pushSubsChanged) {
      await persistPushSubscriptions().catch(() => {});
    }

    let nativePushChanged = false;
    for (const [tok, rec] of nativePushTokens.entries()) {
      const recEmail = typeof rec.email === 'string' ? rec.email.trim().toLowerCase() : '';
      if (recEmail && memberEmailsToMigrate.includes(recEmail) && recEmail !== newEmail) {
        nativePushTokens.set(tok, { ...rec, email: newEmail });
        nativePushChanged = true;
      }
    }
    if (nativePushChanged) {
      await persistNativePushTokens().catch(() => {});
    }

    let accessLogsChanged = false;
    accessLogs = accessLogs.map((entry) => {
      const eEmail = (entry.userEmail || '').trim().toLowerCase();
      if (eEmail && memberEmailsToMigrate.includes(eEmail) && eEmail !== newEmail) {
        accessLogsChanged = true;
        return { ...entry, userEmail: newEmail };
      }
      return entry;
    });
    if (accessLogsChanged) {
      await persistAccessLogs().catch(() => {});
    }
    recordAccessLogEvent({
      req,
      email: newEmail,
      memberName: resolvedAdminName,
      position: 'Administrator',
      eventType: 'KEAMANAN',
      method: 'Ganti Email',
      forceAdminFlag: true,
      module: 'Profil',
      summary: `Mengubah email administrator (${effectiveOldEmail} → ${newEmail})`,
      targetName: resolvedAdminName,
    });

    const token = issueAppAdminSessionToken(newEmail);
    setSessionCookie(req, res, token);
    const visitToken = issueMemberVisitToken(newEmail, resolvedAdminName);
    setMemberVisitCookie(req, res, visitToken);

    res.json({
      ok: true,
      isAdmin: true,
      email: newEmail,
      oldEmail: effectiveOldEmail,
      ...(effectiveMatchedMember?.id ? { memberId: effectiveMatchedMember.id } : {}),
      memberName: resolvedAdminName,
      position: 'Administrator',
      ...(resolvedEffectivePhone && resolvedEffectivePhone !== '-'
        ? { phone: resolvedEffectivePhone }
        : {}),
      ...(phoneChanged ? { phoneChanged: true } : {}),
      firestoreRegisteredOk: true,
      version: nextVersion,
      token,
      visitToken,
    });
    return;
  }

  // Non-admin (Pengurus or Anggota)
  if (newEmail.endsWith('@hijratulfata.org')) {
    res.status(400).json({
      error: 'Gunakan alamat email aktif pribadi Anda, bukan email placeholder sistem.',
    });
    return;
  }
  if (isConfiguredAdminEmailAlias(newEmail) || newEmail === 'shahrur234@gmail.com') {
    res.status(403).json({
      error: 'Email administrator sistem tidak dapat digunakan untuk akun anggota/pengurus.',
    });
    return;
  }

  // Check duplicate in memberCredentials
  if (!memberEmailsToMigrate.includes(newEmail) && memberCredentials.has(newEmail)) {
    res.status(409).json({
      error: 'Email baru sudah digunakan oleh akun lain. Gunakan email lain.',
    });
    return;
  }

  // Check duplicate in sharedState.data.members
  if (sharedState?.data?.members && Array.isArray(sharedState.data.members)) {
    const conflictingMember = (sharedState.data.members as Array<Record<string, unknown>>).find(
      (m) => {
        if (!m || typeof m !== 'object') return false;
        const mEmail = typeof m.email === 'string' ? m.email.trim().toLowerCase() : '';
        const mId = typeof m.id === 'string' ? m.id.trim() : '';
        return Boolean(
          mEmail &&
            mEmail === newEmail &&
            (!matchedMember || mId !== matchedMember.id)
        );
      }
    );
    if (conflictingMember) {
      res.status(409).json({
        error: 'Email baru sudah terdaftar pada anggota lain. Gunakan email pribadi Anda sendiri.',
      });
      return;
    }
  }

  // Check duplicate in Firestore registered_accounts
  if (!memberEmailsToMigrate.includes(newEmail)) {
    const fsExists = await checkRegisteredAccountInFirestoreAdmin(newEmail);
    if (fsExists === true) {
      res.status(409).json({
        error: 'Email baru sudah tercatat pada akun lain di database Firebase.',
      });
      return;
    }
  }

  const nowIso = new Date().toISOString();
  const resolvedMemberName =
    (requestedMemberName && isManagerEmailInSharedState(effectiveOldEmail, matchedMember?.name)
      ? requestedMemberName
      : matchedMember?.name || verifiedActorName || effectiveOldEmail);
  const resolvedPosition = matchedMember?.position || verifiedActorPosition || 'Anggota Majlis';

  // Migrate memberCredentials entry (if user registered with password)
  const existingCredKey = memberEmailsToMigrate.find((k) => memberCredentials.has(k));
  const existingCred = existingCredKey ? memberCredentials.get(existingCredKey) : undefined;
  const backupOldCredEntries = new Map<string, StoredMemberCredential>();
  for (const k of memberEmailsToMigrate) {
    const c = memberCredentials.get(k);
    if (c) backupOldCredEntries.set(k, c);
  }
  const prevNewCred = memberCredentials.get(newEmail);

  let updatedCredRecord: StoredMemberCredential | null = null;
  if (existingCred) {
    updatedCredRecord = {
      ...existingCred,
      email: newEmail,
      ...(resolvedMemberName ? { memberName: resolvedMemberName } : {}),
      ...(formattedNewPhone ? { phone: formattedNewPhone } : {}),
      updatedAt: nowIso,
    };
    for (const k of memberEmailsToMigrate) {
      if (k !== newEmail) {
        memberCredentials.delete(k);
      }
    }
    memberCredentials.set(newEmail, updatedCredRecord);
    const persistedCreds = await persistMemberCredentials();
    if (!persistedCreds) {
      memberCredentials.delete(newEmail);
      if (prevNewCred) memberCredentials.set(newEmail, prevNewCred);
      for (const [k, c] of backupOldCredEntries.entries()) {
        memberCredentials.set(k, c);
      }
      res.status(503).json({
        error: 'Gagal merekam perubahan email ke database kredensial server. Coba lagi.',
      });
      return;
    }
  }

  let nextVersion = sharedState?.version ?? 0;
  let updatedMemberRecord: Record<string, unknown> | null = null;
  await runSerializedSharedStateTask(async () => {
    await syncSharedStateFromKv(0);
    if (!sharedState) return;
    const membersList = Array.isArray(sharedState.data.members)
      ? (sharedState.data.members as Array<Record<string, unknown>>)
      : [];
    let memberUpdated = false;
    const resolvedNameNorm = normalizeNameKey(resolvedMemberName);
    const nextMembers: Array<Record<string, unknown>> = membersList.map((m) => {
      if (!m || typeof m !== 'object') return m;
      const mId = typeof m.id === 'string' ? m.id.trim() : '';
      const mEmail = typeof m.email === 'string' ? m.email.trim().toLowerCase() : '';
      const mNameNorm = normalizeNameKey(m.name);
      const isTarget =
        (matchedMember?.id && mId === matchedMember.id) ||
        (mEmail && memberEmailsToMigrate.includes(mEmail)) ||
        (!matchedMember &&
          resolvedNameNorm &&
          mNameNorm === resolvedNameNorm &&
          (!mEmail || mEmail.endsWith('@hijratulfata.org') || memberEmailsToMigrate.includes(mEmail)));
      if (!isTarget) return m;
      memberUpdated = true;
      const nextRec: Record<string, unknown> = {
        ...m,
        email: newEmail,
        ...(formattedNewPhone ? { phone: formattedNewPhone } : {}),
        ...(requestedMemberName && isManagerEmailInSharedState(effectiveOldEmail, matchedMember?.name)
          ? { name: requestedMemberName }
          : {}),
      };
      updatedMemberRecord = nextRec;
      return nextRec;
    });

    if (
      !memberUpdated &&
      resolvedMemberName &&
      !resolvedMemberName.includes('@') &&
      !isConfiguredAdminEmailAlias(newEmail)
    ) {
      const wibNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
      const todayIso = wibNow.toISOString().slice(0, 10);
      const year = todayIso.slice(0, 4);
      const usedNias = new Set(
        nextMembers
          .map((m) => (typeof m?.nia === 'string' ? m.nia.trim().toLowerCase() : ''))
          .filter(Boolean)
      );
      let seq = nextMembers.length + 1;
      let nia = `HF.${year}.${String(seq).padStart(3, '0')}`;
      while (usedNias.has(nia.toLowerCase())) {
        seq += 1;
        nia = `HF.${year}.${String(seq).padStart(3, '0')}`;
      }
      const createdMemberRec: Record<string, unknown> = {
        id: `AGT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        nia,
        name: resolvedMemberName.toUpperCase(),
        division: matchedMember?.division || 'Pengurus Inti',
        position: resolvedPosition || 'Anggota Majlis',
        phone: formattedNewPhone || matchedMember?.phone || '-',
        email: newEmail,
        joinedAt: todayIso,
        status: 'Aktif',
        arrearsAmount: 0,
        arrearsNote: '',
      };
      nextMembers.unshift(createdMemberRec);
      updatedMemberRecord = createdMemberRec;
      memberUpdated = true;
    }

    const prevArisan = sharedState.data.arisan;
    let arisanUpdated = false;
    const nextParticipants = Array.isArray(prevArisan?.participants)
      ? prevArisan.participants.map((rawP) => {
          if (!rawP || typeof rawP !== 'object') return rawP;
          const p = rawP as Record<string, unknown>;
          const pId = typeof p.id === 'string' ? p.id.trim() : '';
          const pEmail =
            typeof p.memberEmail === 'string' ? p.memberEmail.trim().toLowerCase() : '';
          const matchesParticipant =
            (matchedMember?.id && pId === `ARS-${matchedMember.id}`) ||
            (pEmail && memberEmailsToMigrate.includes(pEmail));
          if (!matchesParticipant) return rawP;
          arisanUpdated = true;
          return {
            ...p,
            memberEmail: newEmail,
            ...(formattedNewPhone ? { phone: formattedNewPhone } : {}),
            ...(requestedMemberName &&
            isManagerEmailInSharedState(effectiveOldEmail, matchedMember?.name)
              ? { memberName: requestedMemberName }
              : {}),
          };
        })
      : prevArisan?.participants || [];

    const nextAvatars = { ...(sharedState.data.userAvatars || {}) };
    let avatarMoved = false;
    for (const oldKey of memberEmailsToMigrate) {
      if (oldKey !== newEmail && typeof nextAvatars[oldKey] === 'string') {
        if (!nextAvatars[newEmail]) {
          nextAvatars[newEmail] = nextAvatars[oldKey];
        }
        delete nextAvatars[oldKey];
        avatarMoved = true;
      }
    }

    const nextAuditEntry = {
      id: `AUD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      action: 'UPDATE',
      module: 'Profil',
      summary: `Memperbarui email akun ${resolvedMemberName} (${effectiveOldEmail} → ${newEmail})`,
      ...(matchedMember?.id ? { targetId: matchedMember.id } : {}),
      targetName: resolvedMemberName,
      actorName: resolvedMemberName,
      actorRole: resolvedPosition,
      actorEmail: newEmail,
      timestamp: nowIso,
    };
    const existingLogs = Array.isArray(sharedState.data.auditLogs)
      ? sharedState.data.auditLogs
      : [];

    if (memberUpdated || arisanUpdated || avatarMoved || existingLogs.length >= 0) {
      const nextSnapshot: StoredSharedState = {
        version: sharedState.version + 1,
        updatedAt: nowIso,
        data: {
          ...sharedState.data,
          members: nextMembers,
          arisan: {
            ...prevArisan,
            participants: nextParticipants,
          },
          userAvatars: nextAvatars,
          auditLogs: [nextAuditEntry, ...existingLogs].slice(0, 300),
        },
      };
      if (KV_ENABLED) {
        await kvSet(KV_SHARED_STATE_KEY, nextSnapshot).catch(() => false);
      }
      sharedState = nextSnapshot;
      nextVersion = nextSnapshot.version;
      persistSharedState(nextSnapshot, true);
      broadcastSharedState(nextSnapshot, 'server-auth');
      if (!KV_ENABLED) {
        void persistSharedStateToFirestore(nextSnapshot).catch(() => false);
      }
    }
  });

  // Update Firestore registered_accounts (upsert new email + delete old email entries)
  const [firestoreRegisteredOk] = await Promise.all([
    upsertRegisteredAccountInFirestoreAdmin({
      email: newEmail,
      memberName: resolvedMemberName,
      memberId: matchedMember?.id,
      phone: formattedNewPhone || matchedMember?.phone,
      position: resolvedPosition,
      division: matchedMember?.division,
      registeredBy: 'self_register',
    }),
    ...memberEmailsToMigrate
      .filter((oldEmail) => oldEmail !== newEmail)
      .map((oldEmail) => deleteRegisteredAccountInFirestoreAdmin(oldEmail)),
  ]);

  // Migrate WebAuthn, Push Subscriptions, Native Push Tokens, and Access Logs
  let webauthnChanged = false;
  for (const [id, cred] of webauthnCredentials.entries()) {
    const credEmail = cred.email.trim().toLowerCase();
    if (memberEmailsToMigrate.includes(credEmail) && credEmail !== newEmail) {
      webauthnCredentials.set(id, {
        ...cred,
        email: newEmail,
        ...(resolvedMemberName ? { displayName: resolvedMemberName } : {}),
      });
      webauthnChanged = true;
    }
  }
  if (webauthnChanged) {
    await saveWebAuthnCredentials().catch(() => {});
  }

  let pushSubsChanged = false;
  for (const [ep, sub] of subscriptions.entries()) {
    const subEmail = typeof sub.email === 'string' ? sub.email.trim().toLowerCase() : '';
    if (subEmail && memberEmailsToMigrate.includes(subEmail) && subEmail !== newEmail) {
      subscriptions.set(ep, { ...sub, email: newEmail });
      pushSubsChanged = true;
    }
  }
  if (pushSubsChanged) {
    await persistPushSubscriptions().catch(() => {});
  }

  let nativePushChanged = false;
  for (const [tok, rec] of nativePushTokens.entries()) {
    const recEmail = typeof rec.email === 'string' ? rec.email.trim().toLowerCase() : '';
    if (recEmail && memberEmailsToMigrate.includes(recEmail) && recEmail !== newEmail) {
      nativePushTokens.set(tok, { ...rec, email: newEmail });
      nativePushChanged = true;
    }
  }
  if (nativePushChanged) {
    await persistNativePushTokens().catch(() => {});
  }

  let accessLogsChanged = false;
  accessLogs = accessLogs.map((entry) => {
    const eEmail = (entry.userEmail || '').trim().toLowerCase();
    if (eEmail && memberEmailsToMigrate.includes(eEmail) && eEmail !== newEmail) {
      accessLogsChanged = true;
      return {
        ...entry,
        userEmail: newEmail,
        ...(resolvedMemberName ? { userName: resolvedMemberName } : {}),
      };
    }
    return entry;
  });
  if (accessLogsChanged) {
    await persistAccessLogs().catch(() => {});
  }
  recordAccessLogEvent({
    req,
    email: newEmail,
    memberName: resolvedMemberName,
    position: resolvedPosition,
    eventType: 'KEAMANAN',
    method: 'Ganti Email',
    module: 'Profil',
    summary: `Mengubah alamat email akun (${effectiveOldEmail} → ${newEmail})`,
    targetName: resolvedMemberName,
  });

  const token = issueManagerSessionToken(newEmail, {
    memberId: matchedMember?.id,
    name: resolvedMemberName,
    position: resolvedPosition,
  });
  setSessionCookie(req, res, token);

  const visitToken = issueMemberVisitToken(newEmail, resolvedMemberName);
  setMemberVisitCookie(req, res, visitToken);

  const credentialToken = updatedCredRecord
    ? encryptCredentialBackupToken({
        ...updatedCredRecord,
        email: newEmail,
        ...(resolvedMemberName ? { memberName: resolvedMemberName } : {}),
      })
    : null;
  if (credentialToken) {
    const maxAgeSec = 180 * 24 * 60 * 60;
    const attrs = isHttpsRequest(req)
      ? `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`
      : `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
    res.append(
      'Set-Cookie',
      `${CRED_BACKUP_COOKIE_NAME}=${encodeURIComponent(credentialToken)}; ${attrs}`
    );
  }

  res.json({
    ok: true,
    isAdmin: false,
    email: newEmail,
    oldEmail: effectiveOldEmail,
    ...(matchedMember?.id ? { memberId: matchedMember.id } : {}),
    memberName: resolvedMemberName,
    position: resolvedPosition,
    ...(matchedMember?.division ? { division: matchedMember.division } : {}),
    ...(resolvedEffectivePhone && resolvedEffectivePhone !== '-'
      ? { phone: resolvedEffectivePhone }
      : {}),
    ...(phoneChanged ? { phoneChanged: true } : {}),
    ...(updatedMemberRecord ? { updatedMember: updatedMemberRecord } : {}),
    firestoreRegisteredOk,
    version: nextVersion,
    ...(token ? { token } : {}),
    visitToken,
    ...(credentialToken ? { credentialToken } : {}),
  });
});

function verifyPasscodeFlexible(password: string, stored: HashedPasscode): boolean {
  if (verifyPasscode(password, stored)) return true;
  const trimmed = password.trim();
  if (trimmed && trimmed !== password && verifyPasscode(trimmed, stored)) {
    return true;
  }
  return false;
}

function resolveCandidateEmailsForLogin(userInput: string): string[] {
  const norm = userInput.trim().toLowerCase();
  if (!norm) return [];
  if (
    norm === 'admin' ||
    norm === 'administrator' ||
    norm === 'admin@gmail.com' ||
    norm === 'admin@hijratulfata.org'
  ) {
    return ['admin@hijratulfata.org'];
  }

  const candidates: string[] = [];
  const pushCandidate = (candidate?: string) => {
    const clean = (candidate || '').trim().toLowerCase();
    if (clean && !candidates.includes(clean)) {
      candidates.push(clean);
    }
  };

  if (norm.includes('@')) {
    pushCandidate(norm);
  }

  const inputNameKey = normalizeNameKey(userInput);
  const inputStripped = stripNameHonorificsForMatch(userInput);
  const inputSlug = norm
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');

  if (sharedState?.data?.members && Array.isArray(sharedState.data.members)) {
    const membersList = sharedState.data.members as Array<Record<string, unknown>>;
    // 1. Exact email / exact name / exact id matches
    for (const rec of membersList) {
      if (!rec || typeof rec !== 'object') continue;
      const name = typeof rec.name === 'string' ? rec.name.trim().toLowerCase() : '';
      const email = typeof rec.email === 'string' ? rec.email.trim().toLowerCase() : '';
      const id = typeof rec.id === 'string' ? rec.id.trim().toLowerCase() : '';
      if (email && (email === norm || name === norm || id === norm)) {
        pushCandidate(email);
      }
    }
    // 2. Normalized name & honorific-stripped matches
    for (const rec of membersList) {
      if (!rec || typeof rec !== 'object') continue;
      const email = typeof rec.email === 'string' ? rec.email.trim().toLowerCase() : '';
      if (!email) continue;
      const recNameKey = normalizeNameKey(rec.name);
      const recStripped = typeof rec.name === 'string' ? stripNameHonorificsForMatch(rec.name) : '';
      if (
        (inputNameKey && recNameKey === inputNameKey) ||
        (inputStripped.length >= 3 && recStripped === inputStripped)
      ) {
        pushCandidate(email);
      }
    }
  }

  // 3. Direct, memberName, or slug-based matches against stored memberCredentials
  for (const [storedEmail, cred] of memberCredentials.entries()) {
    const lowerStored = storedEmail.toLowerCase();
    if (lowerStored === norm) {
      pushCandidate(lowerStored);
      continue;
    }
    if (cred.memberName) {
      const credNameKey = normalizeNameKey(cred.memberName);
      const credStripped = stripNameHonorificsForMatch(cred.memberName);
      if (
        (inputNameKey && credNameKey === inputNameKey) ||
        (inputStripped.length >= 3 && credStripped === inputStripped)
      ) {
        pushCandidate(lowerStored);
        continue;
      }
    }
    if (!norm.includes('@') && inputSlug) {
      const localPart = lowerStored.split('@')[0] || '';
      const localWithoutNumericSuffix = localPart.replace(/\.\d+$/, '');
      if (
        localPart === inputSlug ||
        localWithoutNumericSuffix === inputSlug ||
        normalizeNameKey(localPart.replace(/\./g, ' ')) === inputNameKey
      ) {
        pushCandidate(lowerStored);
      }
    }
  }

  if (candidates.length === 0) {
    pushCandidate(norm);
  }
  return candidates;
}

function resolveUserToEmail(userInput: string): string {
  const candidates = resolveCandidateEmailsForLogin(userInput);
  return candidates[0] || '';
}

function doesBackupMatchUserInput(
  cred: StoredMemberCredential,
  rawInput: string,
  candidateEmails: string[]
): boolean {
  const norm = rawInput.trim().toLowerCase();
  const credEmail = cred.email.trim().toLowerCase();
  if (credEmail === norm || candidateEmails.includes(credEmail)) {
    return true;
  }
  const inputNameKey = normalizeNameKey(rawInput);
  const inputStripped = stripNameHonorificsForMatch(rawInput);
  if (cred.memberName) {
    const credNameKey = normalizeNameKey(cred.memberName);
    const credStripped = stripNameHonorificsForMatch(cred.memberName);
    if (
      (inputNameKey && credNameKey === inputNameKey) ||
      (inputStripped.length >= 3 && credStripped === inputStripped)
    ) {
      return true;
    }
  }
  if (!norm.includes('@')) {
    const inputSlug = norm.replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '');
    const localPart = credEmail.split('@')[0] || '';
    const localWithoutNumericSuffix = localPart.replace(/\.\d+$/, '');
    if (
      (inputSlug && (localPart === inputSlug || localWithoutNumericSuffix === inputSlug)) ||
      (inputNameKey && normalizeNameKey(localPart.replace(/\./g, ' ')) === inputNameKey)
    ) {
      return true;
    }
  }
  return false;
}

function hasNewerApprovedResetForMember(
  email: string,
  memberName: string | undefined,
  credUpdatedAt: string
): boolean {
  const requests = Array.isArray(sharedState?.data?.passwordResetRequests)
    ? (sharedState!.data.passwordResetRequests as Array<Record<string, unknown>>)
    : [];
  if (requests.length === 0) return false;
  const credTs = Date.parse(credUpdatedAt) || 0;
  const normEmail = email.trim().toLowerCase();
  const normName = normalizeNameKey(memberName);
  return requests.some((rec) => {
    if (!rec || typeof rec !== 'object' || rec.status !== 'Disetujui') return false;
    const rEmail = typeof rec.memberEmail === 'string' ? rec.memberEmail.trim().toLowerCase() : '';
    const rName = typeof rec.memberName === 'string' ? normalizeNameKey(rec.memberName) : '';
    const matches =
      (normEmail && rEmail === normEmail) || (normName && rName === normName);
    if (!matches) return false;
    const reviewedTs =
      (typeof rec.reviewedAt === 'string' ? Date.parse(rec.reviewedAt) : NaN) ||
      (typeof rec.requestedAt === 'string' ? Date.parse(rec.requestedAt) : NaN);
    return Number.isFinite(reviewedTs) ? reviewedTs > credTs : true;
  });
}

// Verify application login credentials (enforces server-side scrypt check for admin & registered members)
app.post('/api/auth/login', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncAppAdminEmailFromStorage(15_000),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
    syncAccessLogsFromStorage(0),
  ]);
  const raw = req.body as {
    email?: unknown;
    username?: unknown;
    password?: unknown;
    credentialTokens?: unknown;
    platform?: unknown;
  };
  const clientPlatformHint = raw?.platform;
  const rawInput =
    typeof raw?.username === 'string' && raw.username.trim()
      ? raw.username.trim()
      : typeof raw?.email === 'string'
        ? raw.email.trim()
        : '';
  const initialCandidateEmails = resolveCandidateEmailsForLogin(rawInput);
  const primaryEmail = initialCandidateEmails[0] || '';
  const password = typeof raw?.password === 'string' ? raw.password : '';

  if (!primaryEmail || primaryEmail.length > 160 || !password || password.length > 128) {
    res.status(400).json({ error: 'Username dan kata sandi wajib diisi.' });
    return;
  }

  const isAdminEmail = isConfiguredAdminEmailAlias(primaryEmail);

  if (isAdminEmail) {
    if (!verifyPasscodeFlexible(password, activeAppAdminHash)) {
      recordAccessLogEvent({
        req,
        email: getEffectiveAppAdminEmail(),
        memberName: 'Administrator',
        position: 'Administrator',
        eventType: 'KEAMANAN',
        method: 'Password',
        platformHint: clientPlatformHint,
        forceAdminFlag: true,
        module: 'Autentikasi',
        summary: 'Percobaan login Administrator gagal (kata sandi salah)',
      });
      res.status(401).json({
        error: 'Username atau kata sandi administrator salah.',
      });
      return;
    }
    const resolvedAdminEmail = getEffectiveAppAdminEmail();
    const token = issueAppAdminSessionToken(resolvedAdminEmail);
    setSessionCookie(req, res, token);
    const visitToken = issueMemberVisitToken(resolvedAdminEmail, 'Administrator');
    setMemberVisitCookie(req, res, visitToken);
    let createdAdminLog: AccessLogEntry | null = null;
    recordAccessLogEvent({
      req,
      email: resolvedAdminEmail,
      memberName: 'Administrator',
      position: 'Administrator',
      eventType: 'MASUK',
      method: 'Password',
      platformHint: clientPlatformHint,
      forceAdminFlag: true,
      module: 'Autentikasi',
      summary: 'Berhasil masuk sebagai Administrator (Password)',
      deferPersist: true,
      onCreated: (entry) => {
        createdAdminLog = entry;
      },
    });
    await flushAccessLogEntry(createdAdminLog);
    res.json({
      ok: true,
      isAdmin: true,
      email: resolvedAdminEmail,
      name: 'Administrator',
      memberName: 'Administrator',
      role: 'Administrator',
      position: 'Administrator',
      token,
      visitToken,
      ...(createdAdminLog ? { accessLogEntry: createdAdminLog } : {}),
    });
    return;
  }

  if (password.trim().length < 4) {
    res.status(400).json({ error: 'Kata sandi minimal 4 karakter.' });
    return;
  }

  // Hydrate encrypted credential backup tokens if this server/serverless instance restarted
  const backupTokenCandidates: string[] = [];
  if (Array.isArray(raw?.credentialTokens)) {
    for (const item of raw.credentialTokens.slice(0, 8)) {
      if (typeof item === 'string' && item.trim()) {
        backupTokenCandidates.push(item.trim());
      }
    }
  }
  const cookieBackup = getCookieValue(req, CRED_BACKUP_COOKIE_NAME);
  if (cookieBackup && !backupTokenCandidates.includes(cookieBackup)) {
    backupTokenCandidates.push(cookieBackup);
  }

  let hydratedAnyBackup = false;
  for (const tok of backupTokenCandidates) {
    const decrypted = decryptCredentialBackupToken(tok);
    if (!decrypted || !decrypted.passwordHash) continue;
    const existingServerCred = memberCredentials.get(decrypted.email);
    if (existingServerCred?.mustReregister || existingServerCred?.passwordHash) {
      continue;
    }
    if (
      hasNewerApprovedResetForMember(
        decrypted.email,
        decrypted.memberName,
        decrypted.updatedAt
      )
    ) {
      continue;
    }
    if (doesBackupMatchUserInput(decrypted, rawInput, initialCandidateEmails)) {
      memberCredentials.set(decrypted.email, decrypted);
      hydratedAnyBackup = true;
    }
  }
  if (hydratedAnyBackup) {
    void persistMemberCredentials();
  }

  const candidateEmails = resolveCandidateEmailsForLogin(rawInput);

  let verifiedEmail: string | null = null;
  let verifiedCred: StoredMemberCredential | null = null;
  let hasMustReregister = false;
  let hasPasswordHash = false;

  for (const candidate of candidateEmails) {
    const storedCred = memberCredentials.get(candidate);
    if (!storedCred) continue;
    if (storedCred.mustReregister) {
      hasMustReregister = true;
      continue;
    }
    if (!storedCred.passwordHash) continue;
    hasPasswordHash = true;
    if (verifyPasscodeFlexible(password, storedCred.passwordHash)) {
      verifiedEmail = candidate;
      verifiedCred = storedCred;
      break;
    }
  }

  if (!verifiedEmail) {
    if (hasMustReregister && !hasPasswordHash) {
      res.status(403).json({
        code: 'PASSWORD_RESET_REQUIRED',
        error:
          'Password Anda telah direset oleh Pengurus. Silakan lakukan Register ulang untuk membuat password baru (data keanggotaan Anda tetap tersimpan).',
      });
      return;
    }
    if (hasPasswordHash) {
      const failEmail = candidateEmails[0] || primaryEmail;
      const failMember = findSharedMemberByIdentity({ email: failEmail, name: rawInput });
      if (failEmail) {
        recordAccessLogEvent({
          req,
          email: failMember?.email || failEmail,
          memberName: failMember?.name,
          position: failMember?.position,
          eventType: 'KEAMANAN',
          method: 'Password',
          platformHint: clientPlatformHint,
          module: 'Autentikasi',
          summary: 'Percobaan login gagal (kata sandi tidak sesuai)',
        });
      }
      res.status(401).json({ error: 'Email atau kata sandi tidak sesuai.' });
      return;
    }
    if (hasMustReregister) {
      res.status(403).json({
        code: 'PASSWORD_RESET_REQUIRED',
        error:
          'Password Anda telah direset oleh Pengurus. Silakan lakukan Register ulang untuk membuat password baru (data keanggotaan Anda tetap tersimpan).',
      });
      return;
    }
    res.status(403).json({
      code: 'REGISTRATION_REQUIRED',
      error:
        'Akun ini belum memiliki kata sandi terdaftar. Silakan tekan Register untuk membuat kata sandi terlebih dahulu (data Anda tetap tersimpan).',
    });
    return;
  }

  const email = verifiedEmail;
  const matchedMember = findSharedMemberByIdentity({
    email,
    name: verifiedCred?.memberName || rawInput,
  });
  const resolvedPosition = matchedMember?.position || 'Anggota Majlis';
  const canonicalEmail = matchedMember?.email || email;
  const resolvedMemberName = matchedMember?.name || verifiedCred?.memberName;

  if (verifiedCred && resolvedMemberName && !verifiedCred.memberName) {
    verifiedCred.memberName = resolvedMemberName;
    void persistMemberCredentials();
  }

  await markMemberPasswordResetCompletedInSharedState(
    [email, canonicalEmail],
    resolvedMemberName || rawInput,
    ['Disetujui']
  );
  const token = issueManagerSessionToken(canonicalEmail, {
    memberId: matchedMember?.id,
    name: resolvedMemberName || rawInput,
    position: resolvedPosition,
  });
  setSessionCookie(req, res, token);
  const refreshedCredentialToken = verifiedCred
    ? encryptCredentialBackupToken({
        ...verifiedCred,
        email: canonicalEmail,
        ...(resolvedMemberName ? { memberName: resolvedMemberName } : {}),
      })
    : null;
  if (refreshedCredentialToken) {
    const maxAgeSec = 180 * 24 * 60 * 60;
    const attrs = isHttpsRequest(req)
      ? `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`
      : `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
    res.append(
      'Set-Cookie',
      `${CRED_BACKUP_COOKIE_NAME}=${encodeURIComponent(refreshedCredentialToken)}; ${attrs}`
    );
  }
  const visitToken = issueMemberVisitToken(canonicalEmail, resolvedMemberName);
  setMemberVisitCookie(req, res, visitToken);
  let createdMemberLog: AccessLogEntry | null = null;
  recordAccessLogEvent({
    req,
    email: canonicalEmail,
    memberName: resolvedMemberName,
    position: resolvedPosition,
    eventType: 'MASUK',
    method: 'Password',
    platformHint: clientPlatformHint,
    module: 'Autentikasi',
    summary: 'Berhasil masuk menggunakan email & kata sandi',
    deferPersist: true,
    onCreated: (entry) => {
      createdMemberLog = entry;
    },
  });
  await flushAccessLogEntry(createdMemberLog);
  res.json({
    ok: true,
    isAdmin: false,
    email: canonicalEmail,
    ...(resolvedMemberName ? { memberName: resolvedMemberName } : {}),
    position: resolvedPosition,
    ...(matchedMember?.division ? { division: matchedMember.division } : {}),
    ...(token ? { token } : {}),
    visitToken,
    ...(refreshedCredentialToken ? { credentialToken: refreshedCredentialToken } : {}),
    ...(createdMemberLog ? { accessLogEntry: createdMemberLog } : {}),
  });
});

// Verify / refresh active HttpOnly or Bearer session token in memory
app.get('/api/auth/session', async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncAppAdminEmailFromStorage(15_000),
    syncSharedStateFromKv(),
  ]);
  res.setHeader('Cache-Control', 'no-store');
  const token = extractRequestAuthToken(req, true);
  if (!token) {
    res.json({
      authenticated: false,
      role: 'none',
      canEditSekretaris: false,
      canEditArisan: false,
      canEditBendaharaKegiatan: false,
    });
    return;
  }

  const adminPayload = verifyAppAdminSessionPayload(token);
  if (adminPayload) {
    const resolvedAdminEmail = adminPayload.email || getEffectiveAppAdminEmail();
    const refreshedToken = issueAppAdminSessionToken(resolvedAdminEmail);
    setSessionCookie(req, res, refreshedToken);
    res.json({
      authenticated: true,
      role: 'administrator',
      email: resolvedAdminEmail,
      canEditSekretaris: true,
      canEditArisan: true,
      canEditBendaharaUtama: true,
      canEditBendaharaKegiatan: true,
      token: refreshedToken,
    });
    return;
  }

  const managerPayload = verifyManagerSessionPayload(token);
  if (managerPayload && managerPayload.email) {
    const permissions = classifySyncActorPermissions(token);
    const refreshedToken = issueManagerSessionToken(managerPayload.email, {
      memberId: managerPayload.memberId,
      name: managerPayload.name,
      position:
        resolveMemberPositionFromSharedState({
          memberId: managerPayload.memberId,
          email: managerPayload.email,
          name: managerPayload.name,
        }) || managerPayload.position,
    });
    setSessionCookie(req, res, refreshedToken);
    res.json({
      authenticated: true,
      role: permissions.isManager ? 'manager' : 'member',
      email: managerPayload.email,
      canEditSekretaris: permissions.canEditSekretaris,
      canEditArisan: permissions.arisanRole === 'arisan-editor',
      canEditBendaharaUtama: permissions.canEditBendaharaUtama,
      canEditBendaharaKegiatan: permissions.canEditBendaharaKegiatan,
      token: refreshedToken,
    });
    return;
  }

  const verifiedFb = await resolveVerifiedFirebaseBearer(token);
  if (verifiedFb) {
    const permissions = resolveFirebaseActorPermissions(verifiedFb);
    const isAdminFb = isFirebaseAdminEmail(verifiedFb.email);
    res.json({
      authenticated: true,
      role: isAdminFb ? 'administrator' : permissions.isManager ? 'manager' : 'member',
      email: verifiedFb.email,
      canEditSekretaris: permissions.canEditSekretaris,
      canEditArisan: permissions.arisanRole === 'arisan-editor',
      canEditBendaharaUtama: permissions.canEditBendaharaUtama,
      canEditBendaharaKegiatan: permissions.canEditBendaharaKegiatan,
      token,
    });
    return;
  }

  clearSessionCookie(req, res);
  res.json({
    authenticated: false,
    role: 'none',
    canEditSekretaris: false,
    canEditArisan: false,
    canEditBendaharaKegiatan: false,
  });
});

app.post('/api/auth/logout', async (req: Request, res: Response) => {
  await Promise.all([
    syncAppAdminEmailFromStorage(20_000),
    syncSharedStateFromKv(20_000),
    syncAccessLogsFromStorage(15_000),
  ]).catch(() => {});
  const body = (req.body || {}) as {
    reason?: unknown;
    platform?: unknown;
    visitToken?: unknown;
    credentialTokens?: unknown;
  };
  const actor = await resolveVerifiedActorFromRequest(req, body).catch(() => null);
  if (actor?.email) {
    const reason = typeof body.reason === 'string' ? body.reason.trim().toLowerCase() : 'manual';
    const summary =
      reason === 'inactivity'
        ? 'Keluar otomatis karena tidak aktif selama 5 menit'
        : reason === 'expired'
          ? 'Sesi berakhir dan keluar dari aplikasi'
          : 'Keluar (logout) dari aplikasi SISMA';
    let createdLogoutLog: AccessLogEntry | null = null;
    recordAccessLogEvent({
      req,
      email: actor.email,
      memberName: actor.name,
      position: actor.position,
      eventType: 'KELUAR',
      method: 'Logout',
      platformHint: body.platform,
      forceAdminFlag: actor.forceAdmin,
      module: 'Autentikasi',
      summary,
      deferPersist: true,
      onCreated: (entry) => {
        createdLogoutLog = entry;
      },
    });
    await flushAccessLogEntry(createdLogoutLog);
  }
  clearSessionCookie(req, res);
  clearMemberVisitCookie(req, res);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Mobile Google Auth Handoff (for Capacitor Android APK & Standalone PWA)
// ---------------------------------------------------------------------------
const MOBILE_GOOGLE_TTL_MS = 5 * 60 * 1000;
const MOBILE_GOOGLE_SID_RE = /^[a-zA-Z0-9_-]{16,80}$/;
const MOBILE_GOOGLE_SECRET_RE = /^[a-zA-Z0-9_-]{16,128}$/;
const MOBILE_GOOGLE_HASH_RE = /^[a-f0-9]{64}$/i;

interface MobileGoogleStartPayload {
  purpose: 'mobile_google_start';
  sid: string;
  rsh: string;
  exp: number;
}

interface SealedMobileGooglePacket {
  v: 1;
  sid: string;
  uid: string;
  email: string;
  displayName?: string;
  googleIdToken?: string;
  googleAccessToken?: string;
  exp: number;
}

interface StoredMobileGoogleSession {
  sid: string;
  readSecretHash: string;
  sealedPacket?: string;
  consumed?: boolean;
  expiresAt: number;
}

const mobileGoogleSessions = new Map<string, StoredMobileGoogleSession>();

function pruneMobileGoogleSessions(): void {
  const now = Date.now();
  for (const [sid, entry] of mobileGoogleSessions.entries()) {
    if (entry.expiresAt <= now) {
      mobileGoogleSessions.delete(sid);
    }
  }
  if (mobileGoogleSessions.size > 500) {
    const sorted = Array.from(mobileGoogleSessions.entries()).sort(
      (a, b) => a[1].expiresAt - b[1].expiresAt
    );
    const excess = sorted.length - 400;
    for (let i = 0; i < excess; i += 1) {
      mobileGoogleSessions.delete(sorted[i][0]);
    }
  }
}

function getMobileGoogleCipherKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update('sisma-mobile-google-handoff-v1:')
    .update(getDeterministicCredentialKey())
    .digest();
}

function sealMobileGooglePacket(payload: SealedMobileGooglePacket): string {
  const key = getMobileGoogleCipherKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function unsealMobileGooglePacket(token: string): SealedMobileGooglePacket | null {
  if (typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) return null;
    const key = getMobileGoogleCipherKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const raw = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(raw) as Partial<SealedMobileGooglePacket>;
    if (
      parsed?.v !== 1 ||
      typeof parsed.sid !== 'string' ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.exp !== 'number' ||
      (!parsed.googleIdToken && !parsed.googleAccessToken)
    ) {
      return null;
    }
    return parsed as SealedMobileGooglePacket;
  } catch {
    return null;
  }
}

function getServerFirebaseWebApiKey(): string {
  const cfgKey =
    typeof BUNDLED_FIREBASE_APPLET_CONFIG.apiKey === 'string'
      ? BUNDLED_FIREBASE_APPLET_CONFIG.apiKey.trim()
      : '';
  if (cfgKey) return cfgKey;
  const envKey = (
    process.env.VITE_FIREBASE_API_KEY ||
    process.env.FIREBASE_API_KEY ||
    ''
  ).trim();
  if (envKey) return envKey;
  return '';
}

interface VerifiedFirebaseUserInfo {
  uid: string;
  email: string;
  displayName?: string;
}

const FIREBASE_TOKEN_CACHE_TTL_MS = 60_000;
const verifiedFirebaseTokenCache = new Map<
  string,
  { user: VerifiedFirebaseUserInfo; expiresAt: number }
>();

function isFirebaseAdminEmail(email: string): boolean {
  const norm = email.trim().toLowerCase();
  if (!norm) return false;
  return norm === 'shahrur234@gmail.com' || isConfiguredAdminEmailAlias(norm);
}

function resolveFirebaseActorPermissions(
  verifiedUser: VerifiedFirebaseUserInfo
): SyncActorPermissions {
  if (isFirebaseAdminEmail(verifiedUser.email)) {
    return {
      isManager: true,
      arisanRole: 'arisan-editor',
      canEditSekretaris: true,
      canEditBendaharaUtama: true,
      canEditBendaharaKegiatan: true,
    };
  }
  const matchedMember = findSharedMemberByIdentity({
    email: verifiedUser.email,
    name: verifiedUser.displayName,
  });
  const position = matchedMember?.position || '';
  const posLower = position.trim().toLowerCase();
  const isMgr = MANAGER_POSITION_KEYWORDS.some((kw) => posLower.includes(kw));
  if (!isMgr) {
    return {
      isManager: false,
      arisanRole: 'none',
      canEditSekretaris: false,
      canEditBendaharaUtama: false,
      canEditBendaharaKegiatan: false,
    };
  }
  return {
    isManager: true,
    arisanRole: isArisanEditorPosition(position)
      ? 'arisan-editor'
      : 'non-editor-manager',
    canEditSekretaris: isSekretarisEditorPosition(position),
    canEditBendaharaUtama: isBendaharaUtamaEditorPosition(position),
    canEditBendaharaKegiatan: isBendaharaKegiatanEditorPosition(position),
  };
}

async function verifyFirebaseIdTokenViaIdentityToolkit(
  idToken: string
): Promise<VerifiedFirebaseUserInfo | null> {
  const apiKey = getServerFirebaseWebApiKey();
  if (!apiKey || !idToken || idToken.length > 8192) return null;
  const cacheKey = crypto.createHash('sha256').update(idToken, 'utf8').digest('hex');
  const cached = verifiedFirebaseTokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }
  if (cached) {
    verifiedFirebaseTokenCache.delete(cacheKey);
  }
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
        disabled?: boolean;
      }>;
    };
    const user = json?.users?.[0];
    if (!user || user.disabled || user.emailVerified === false || !user.localId || !user.email) {
      return null;
    }
    const resolved: VerifiedFirebaseUserInfo = {
      uid: user.localId,
      email: user.email.trim().toLowerCase(),
      displayName: typeof user.displayName === 'string' ? user.displayName.trim() : undefined,
    };
    if (verifiedFirebaseTokenCache.size > 500) {
      const now = Date.now();
      for (const [k, v] of verifiedFirebaseTokenCache.entries()) {
        if (v.expiresAt <= now) verifiedFirebaseTokenCache.delete(k);
      }
      if (verifiedFirebaseTokenCache.size > 500) {
        verifiedFirebaseTokenCache.clear();
      }
    }
    verifiedFirebaseTokenCache.set(cacheKey, {
      user: resolved,
      expiresAt: Date.now() + FIREBASE_TOKEN_CACHE_TTL_MS,
    });
    return resolved;
  } catch {
    return null;
  }
}

async function resolveVerifiedFirebaseBearer(
  token?: string | null
): Promise<VerifiedFirebaseUserInfo | null> {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();
  // Firebase ID tokens are 3-segment JWTs starting with 'eyJ'
  if (!trimmed.startsWith('eyJ') || trimmed.split('.').length !== 3) {
    return null;
  }
  return verifyFirebaseIdTokenViaIdentityToolkit(trimmed);
}

function verifyMobileGoogleStartToken(
  sessionId: string,
  readSecret: string,
  startToken: string
): boolean {
  if (
    !MOBILE_GOOGLE_SID_RE.test(sessionId) ||
    !MOBILE_GOOGLE_SECRET_RE.test(readSecret) ||
    typeof startToken !== 'string' ||
    !startToken.includes('.')
  ) {
    return false;
  }
  const secretHash = crypto.createHash('sha256').update(readSecret, 'utf8').digest('hex');
  const candidateKeys = getCandidateStatelessSigningKeys();
  for (const key of candidateKeys) {
    const payload = verifyStatelessPayload<MobileGoogleStartPayload>(startToken, key);
    if (
      payload &&
      payload.purpose === 'mobile_google_start' &&
      payload.sid === sessionId &&
      typeof payload.rsh === 'string' &&
      typeof payload.exp === 'number' &&
      payload.exp > Date.now()
    ) {
      const a = Buffer.from(secretHash.toLowerCase(), 'utf8');
      const b = Buffer.from(payload.rsh.toLowerCase(), 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return true;
      }
    }
  }
  return false;
}

async function saveMobileGoogleSessionToFirestore(
  session: StoredMobileGoogleSession
): Promise<void> {
  if (!fcmServiceAccount) return;
  const docId = encodeURIComponent(`mobile_google_${session.sid}`);
  const body = JSON.stringify({
    fields: {
      payload: { stringValue: JSON.stringify(session) },
      updatedAt: { stringValue: new Date().toISOString() },
    },
  });
  try {
    const { res, errInfo } = await fetchAdminFirestore(`documents/server_auth_credentials/${docId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body,
      timeoutMs: 3000,
    });
    if (res?.status === 404 && !errInfo?.isDatabaseMissing) {
      await fetchAdminFirestore(`documents/server_auth_credentials?documentId=${docId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        timeoutMs: 3000,
      });
    }
  } catch {
    // non-fatal best-effort
  }
}

async function loadMobileGoogleSessionFromFirestore(
  sessionId: string
): Promise<StoredMobileGoogleSession | null> {
  if (!fcmServiceAccount) return null;
  const docId = encodeURIComponent(`mobile_google_${sessionId}`);
  try {
    const { res } = await fetchAdminFirestore(`documents/server_auth_credentials/${docId}`, {
      timeoutMs: 3000,
    });
    if (!res || !res.ok) return null;
    const docJson = (await res.json()) as {
      fields?: { payload?: { stringValue?: string } };
    };
    const raw = docJson?.fields?.payload?.stringValue;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredMobileGoogleSession;
    if (parsed?.sid === sessionId && typeof parsed.expiresAt === 'number') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

app.post('/api/auth/mobile-google/start', authLimiter, async (req: Request, res: Response) => {
  await ensureVapidKeysSyncedFromKv();
  res.setHeader('Cache-Control', 'no-store');
  const body = (req.body || {}) as { sessionId?: unknown; readSecretHash?: unknown };
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
  const readSecretHash =
    typeof body.readSecretHash === 'string' ? body.readSecretHash.trim().toLowerCase() : '';
  if (!MOBILE_GOOGLE_SID_RE.test(sessionId) || !MOBILE_GOOGLE_HASH_RE.test(readSecretHash)) {
    res.status(400).json({ error: 'Parameter sesi login mobile tidak valid.' });
    return;
  }

  pruneMobileGoogleSessions();
  const expiresAt = Date.now() + MOBILE_GOOGLE_TTL_MS;
  const startPayload: MobileGoogleStartPayload = {
    purpose: 'mobile_google_start',
    sid: sessionId,
    rsh: readSecretHash,
    exp: expiresAt,
  };
  const startToken = signStatelessPayload(startPayload);
  const existing = mobileGoogleSessions.get(sessionId);
  const sessionRecord: StoredMobileGoogleSession = existing?.sealedPacket
    ? {
        ...existing,
        readSecretHash,
        expiresAt,
      }
    : {
        sid: sessionId,
        readSecretHash,
        expiresAt,
      };
  mobileGoogleSessions.set(sessionId, sessionRecord);
  if (!existing?.sealedPacket) {
    void saveMobileGoogleSessionToFirestore(sessionRecord);
  }

  res.json({ ok: true, startToken, expiresAt });
});

interface StoredFirestoreRegisteredAccount {
  email: string;
  memberName?: string;
  memberId?: string;
  phone?: string;
  position?: string;
  division?: string;
  updatedAt?: string;
}

const REGISTERED_ACCOUNTS_CACHE_FILE = resolveServerDataFile('sisma-registered-accounts.json');
const firestoreRegisteredAccounts = new Map<string, StoredFirestoreRegisteredAccount>();
let lastFirestoreRegisteredAccountsSyncAt = 0;

function loadRegisteredAccountsFromDisk(): void {
  try {
    if (!fs.existsSync(REGISTERED_ACCOUNTS_CACHE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(REGISTERED_ACCOUNTS_CACHE_FILE, 'utf8')) as unknown;
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      const rec = item as Partial<StoredFirestoreRegisteredAccount>;
      const email = typeof rec?.email === 'string' ? rec.email.trim().toLowerCase() : '';
      if (!email || !email.includes('@')) continue;
      firestoreRegisteredAccounts.set(email, {
        email,
        ...(typeof rec.memberName === 'string' && rec.memberName.trim()
          ? { memberName: rec.memberName.trim() }
          : {}),
        ...(typeof rec.memberId === 'string' && rec.memberId.trim()
          ? { memberId: rec.memberId.trim() }
          : {}),
        ...(typeof rec.phone === 'string' && rec.phone.trim() ? { phone: rec.phone.trim() } : {}),
        ...(typeof rec.position === 'string' && rec.position.trim()
          ? { position: rec.position.trim() }
          : {}),
        ...(typeof rec.division === 'string' && rec.division.trim()
          ? { division: rec.division.trim() }
          : {}),
        ...(typeof rec.updatedAt === 'string' && rec.updatedAt.trim()
          ? { updatedAt: rec.updatedAt.trim() }
          : {}),
      });
    }
  } catch {
    // ignore corrupt disk cache
  }
}

function saveRegisteredAccountsToDisk(): void {
  try {
    fs.writeFileSync(
      REGISTERED_ACCOUNTS_CACHE_FILE,
      JSON.stringify(Array.from(firestoreRegisteredAccounts.values())),
      { encoding: 'utf8', mode: 0o600 }
    );
  } catch {
    // non-fatal
  }
}

loadRegisteredAccountsFromDisk();

async function syncRegisteredAccountsFromFirestore(maxAgeMs = 15_000): Promise<void> {
  if (!fcmServiceAccount) return;
  if (
    maxAgeMs > 0 &&
    lastFirestoreRegisteredAccountsSyncAt > 0 &&
    firestoreRegisteredAccounts.size > 0 &&
    Date.now() - lastFirestoreRegisteredAccountsSyncAt < maxAgeMs
  ) {
    return;
  }
  try {
    const { res } = await fetchAdminFirestore('documents/registered_accounts?pageSize=300', {
      timeoutMs: 4000,
    });
    if (!res || !res.ok) return;
    const json = (await res.json()) as {
      documents?: Array<{
        fields?: {
          email?: { stringValue?: string };
          memberName?: { stringValue?: string };
          memberId?: { stringValue?: string };
          phone?: { stringValue?: string };
          position?: { stringValue?: string };
          division?: { stringValue?: string };
          updatedAt?: { timestampValue?: string; stringValue?: string };
          createdAt?: { timestampValue?: string; stringValue?: string };
        };
      }>;
    };
    const docs = Array.isArray(json?.documents) ? json.documents : null;
    if (!docs) return;
    lastFirestoreRegisteredAccountsSyncAt = Date.now();
    for (const d of docs) {
      const f = d?.fields;
      const email = typeof f?.email?.stringValue === 'string' ? f.email.stringValue.trim().toLowerCase() : '';
      if (!email || !email.includes('@')) continue;
      const updatedAt =
        f?.updatedAt?.timestampValue ||
        f?.updatedAt?.stringValue ||
        f?.createdAt?.timestampValue ||
        f?.createdAt?.stringValue ||
        undefined;
      const existingReg = firestoreRegisteredAccounts.get(email);
      const mergedPhone =
        typeof f?.phone?.stringValue === 'string' && f.phone.stringValue.trim() && f.phone.stringValue.trim() !== '-'
          ? f.phone.stringValue.trim()
          : existingReg?.phone;
      firestoreRegisteredAccounts.set(email, {
        email,
        ...(typeof f?.memberName?.stringValue === 'string' && f.memberName.stringValue.trim()
          ? { memberName: f.memberName.stringValue.trim() }
          : existingReg?.memberName
            ? { memberName: existingReg.memberName }
            : {}),
        ...(typeof f?.memberId?.stringValue === 'string' && f.memberId.stringValue.trim()
          ? { memberId: f.memberId.stringValue.trim() }
          : existingReg?.memberId
            ? { memberId: existingReg.memberId }
            : {}),
        ...(mergedPhone ? { phone: mergedPhone } : {}),
        ...(typeof f?.position?.stringValue === 'string' && f.position.stringValue.trim()
          ? { position: f.position.stringValue.trim() }
          : existingReg?.position
            ? { position: existingReg.position }
            : {}),
        ...(typeof f?.division?.stringValue === 'string' && f.division.stringValue.trim()
          ? { division: f.division.stringValue.trim() }
          : existingReg?.division
            ? { division: existingReg.division }
            : {}),
        ...(updatedAt ? { updatedAt } : existingReg?.updatedAt ? { updatedAt: existingReg.updatedAt } : {}),
      });
    }
    saveRegisteredAccountsToDisk();
  } catch {
    // Non-fatal fallback
  }
}

let lastUserTokenRegSyncAt = 0;

async function syncRegisteredAccountsFromUserToken(
  token?: string | null,
  maxAgeMs = 15_000
): Promise<void> {
  if (!token || !token.startsWith('eyJ') || token.split('.').length !== 3) return;
  if (
    maxAgeMs > 0 &&
    lastUserTokenRegSyncAt > 0 &&
    firestoreRegisteredAccounts.size > 0 &&
    Date.now() - lastUserTokenRegSyncAt < maxAgeMs
  ) {
    return;
  }
  const verified = await resolveVerifiedFirebaseBearer(token);
  if (!verified || !resolveFirebaseActorPermissions(verified).isManager) return;
  const projectId = getServerFirebaseProjectId();
  if (!projectId) return;
  const dbId = encodeURIComponent(getClientAppletFirestoreDatabaseId());
  const baseDocsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${dbId}/documents`;

  try {
    const [regRes, memRes] = await Promise.all([
      fetch(`${baseDocsUrl}/registered_accounts?pageSize=300`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(4500),
      }).catch(() => null),
      fetch(`${baseDocsUrl}/members?pageSize=300`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(4500),
      }).catch(() => null),
    ]);

    let updated = false;
    if (regRes && regRes.ok) {
      const json = (await regRes.json().catch(() => ({}))) as {
        documents?: Array<{
          fields?: {
            email?: { stringValue?: string };
            memberName?: { stringValue?: string };
            memberId?: { stringValue?: string };
            phone?: { stringValue?: string };
            position?: { stringValue?: string };
            division?: { stringValue?: string };
            updatedAt?: { timestampValue?: string; stringValue?: string };
            createdAt?: { timestampValue?: string; stringValue?: string };
          };
        }>;
      };
      if (Array.isArray(json.documents)) {
        for (const d of json.documents) {
          const f = d?.fields;
          const email =
            typeof f?.email?.stringValue === 'string'
              ? f.email.stringValue.trim().toLowerCase()
              : '';
          if (!email || !email.includes('@')) continue;
          const updatedAt =
            f?.updatedAt?.timestampValue ||
            f?.updatedAt?.stringValue ||
            f?.createdAt?.timestampValue ||
            f?.createdAt?.stringValue ||
            undefined;
          const existingReg = firestoreRegisteredAccounts.get(email);
          const mergedPhone =
            typeof f?.phone?.stringValue === 'string' && f.phone.stringValue.trim() && f.phone.stringValue.trim() !== '-'
              ? f.phone.stringValue.trim()
              : existingReg?.phone;
          firestoreRegisteredAccounts.set(email, {
            email,
            ...(typeof f?.memberName?.stringValue === 'string' && f.memberName.stringValue.trim()
              ? { memberName: f.memberName.stringValue.trim() }
              : existingReg?.memberName
                ? { memberName: existingReg.memberName }
                : {}),
            ...(typeof f?.memberId?.stringValue === 'string' && f.memberId.stringValue.trim()
              ? { memberId: f.memberId.stringValue.trim() }
              : existingReg?.memberId
                ? { memberId: existingReg.memberId }
                : {}),
            ...(mergedPhone ? { phone: mergedPhone } : {}),
            ...(typeof f?.position?.stringValue === 'string' && f.position.stringValue.trim()
              ? { position: f.position.stringValue.trim() }
              : existingReg?.position
                ? { position: existingReg.position }
                : {}),
            ...(typeof f?.division?.stringValue === 'string' && f.division.stringValue.trim()
              ? { division: f.division.stringValue.trim() }
              : existingReg?.division
                ? { division: existingReg.division }
                : {}),
            ...(updatedAt ? { updatedAt } : existingReg?.updatedAt ? { updatedAt: existingReg.updatedAt } : {}),
          });
          updated = true;
        }
      }
    }

    if (memRes && memRes.ok) {
      const json = (await memRes.json().catch(() => ({}))) as {
        documents?: Array<{
          fields?: {
            id?: { stringValue?: string };
            name?: { stringValue?: string };
            email?: { stringValue?: string };
            phone?: { stringValue?: string };
            position?: { stringValue?: string };
            division?: { stringValue?: string };
            updatedAt?: { timestampValue?: string; stringValue?: string };
          };
        }>;
      };
      if (Array.isArray(json.documents)) {
        for (const d of json.documents) {
          const f = d?.fields;
          const email =
            typeof f?.email?.stringValue === 'string'
              ? f.email.stringValue.trim().toLowerCase()
              : '';
          if (!email || !email.includes('@') || email.endsWith('@hijratulfata.org')) continue;
          const existing = firestoreRegisteredAccounts.get(email);
          firestoreRegisteredAccounts.set(email, {
            email,
            memberName:
              (typeof f?.name?.stringValue === 'string' && f.name.stringValue.trim()) ||
              existing?.memberName,
            memberId:
              (typeof f?.id?.stringValue === 'string' && f.id.stringValue.trim()) ||
              existing?.memberId,
            phone:
              (typeof f?.phone?.stringValue === 'string' && f.phone.stringValue.trim()) ||
              existing?.phone,
            position:
              (typeof f?.position?.stringValue === 'string' && f.position.stringValue.trim()) ||
              existing?.position,
            division:
              (typeof f?.division?.stringValue === 'string' && f.division.stringValue.trim()) ||
              existing?.division,
            updatedAt:
              f?.updatedAt?.timestampValue ||
              f?.updatedAt?.stringValue ||
              existing?.updatedAt,
          });
          updated = true;
        }
      }
    }

    if (updated) {
      lastUserTokenRegSyncAt = Date.now();
      saveRegisteredAccountsToDisk();
    }
  } catch {
    // non-fatal best-effort
  }
}

async function upsertRegisteredAccountInFirestoreAdmin(input: {
  email: string;
  memberName: string;
  memberId?: string;
  phone?: string;
  position?: string;
  division?: string;
  registeredBy?: 'self_register' | 'admin';
}): Promise<boolean> {
  const normEmail = input.email.trim().toLowerCase();
  if (!normEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normEmail)) return false;
  const nowIso = new Date().toISOString();
  firestoreRegisteredAccounts.set(normEmail, {
    email: normEmail,
    memberName: input.memberName.trim() || 'Anggota Majlis',
    ...(input.memberId?.trim() ? { memberId: input.memberId.trim() } : {}),
    ...(input.phone?.trim() && input.phone.trim() !== '-' ? { phone: input.phone.trim() } : {}),
    ...(input.position?.trim() ? { position: input.position.trim() } : {}),
    ...(input.division?.trim() ? { division: input.division.trim() } : {}),
    updatedAt: nowIso,
  });
  if (!fcmServiceAccount) return false;
  const emailHash = crypto.createHash('sha256').update(normEmail, 'utf8').digest('hex');
  const fields: Record<string, { stringValue?: string; timestampValue?: string }> = {
    emailHash: { stringValue: emailHash },
    email: { stringValue: normEmail.slice(0, 160) },
    memberName: { stringValue: (input.memberName.trim() || 'Anggota Majlis').slice(0, 120) },
    registeredBy: { stringValue: input.registeredBy === 'admin' ? 'admin' : 'self_register' },
    createdAt: { timestampValue: nowIso },
    updatedAt: { timestampValue: nowIso },
  };
  if (input.memberId?.trim()) fields.memberId = { stringValue: input.memberId.trim().slice(0, 64) };
  if (input.phone?.trim() && input.phone.trim() !== '-') {
    fields.phone = { stringValue: input.phone.trim().slice(0, 40) };
  }
  if (input.position?.trim()) fields.position = { stringValue: input.position.trim().slice(0, 100) };
  if (input.division?.trim()) fields.division = { stringValue: input.division.trim().slice(0, 100) };

  const body = JSON.stringify({ fields });
  try {
    const { res, errInfo } = await fetchAdminFirestore(
      `documents/registered_accounts/${encodeURIComponent(emailHash)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body,
        timeoutMs: 4000,
      }
    );
    if (!res) return false;
    if (res.ok) return true;
    if (res.status === 404 && !errInfo?.isDatabaseMissing) {
      const { res: createRes } = await fetchAdminFirestore(
        `documents/registered_accounts?documentId=${encodeURIComponent(emailHash)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          timeoutMs: 4000,
        }
      );
      if (createRes?.ok) return true;
    }
    if (!isAdminFirestoreTemporarilyUnavailable()) {
      console.warn(`[register] Gagal menyimpan registered_accounts ke Firestore (HTTP ${res.status}).`);
    }
    return false;
  } catch (err) {
    console.warn(
      '[register] Kesalahan jaringan saat menyimpan registered_accounts ke Firestore:',
      err instanceof Error ? err.message : 'unknown'
    );
    return false;
  }
}

async function deleteRegisteredAccountInFirestoreAdmin(email: string): Promise<void> {
  const normEmail = email.trim().toLowerCase();
  if (!normEmail) return;
  firestoreRegisteredAccounts.delete(normEmail);
  if (!fcmServiceAccount) return;
  const emailHash = crypto.createHash('sha256').update(normEmail, 'utf8').digest('hex');
  try {
    await fetchAdminFirestore(`documents/registered_accounts/${encodeURIComponent(emailHash)}`, {
      method: 'DELETE',
      timeoutMs: 3500,
    });
  } catch {
    // Non-fatal best-effort
  }
}

function getServerFirebaseProjectId(): string {
  const cfgProj =
    typeof BUNDLED_FIREBASE_APPLET_CONFIG.projectId === 'string'
      ? BUNDLED_FIREBASE_APPLET_CONFIG.projectId.trim()
      : '';
  if (cfgProj) return cfgProj;
  const envProj = (process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || '').trim();
  if (envProj) return envProj;
  if (fcmServiceAccount?.project_id) return fcmServiceAccount.project_id;
  return '';
}

async function checkRegisteredAccountInFirestoreWithUserToken(
  email: string,
  firebaseIdToken: string
): Promise<{ registered: boolean; memberName?: string; position?: string } | null> {
  const projectId = getServerFirebaseProjectId();
  const normEmail = email.trim().toLowerCase();
  if (!projectId || !normEmail || !firebaseIdToken) return null;
  const emailHash = crypto.createHash('sha256').update(normEmail, 'utf8').digest('hex');
  const dbId = encodeURIComponent(getClientAppletFirestoreDatabaseId());
  const baseDocsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${dbId}/documents`;
  const regDocUrl = `${baseDocsUrl}/registered_accounts/${encodeURIComponent(emailHash)}`;

  let regConfirmedAbsent = false;
  try {
    const res = await fetch(regDocUrl, {
      headers: { Authorization: `Bearer ${firebaseIdToken}` },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const docJson = (await res.json().catch(() => ({}))) as {
        fields?: {
          memberName?: { stringValue?: string };
          position?: { stringValue?: string };
        };
      };
      return {
        registered: true,
        memberName: docJson?.fields?.memberName?.stringValue || undefined,
        position: docJson?.fields?.position?.stringValue || undefined,
      };
    }
    if (res.status === 404 || res.status === 403) {
      regConfirmedAbsent = true;
    }
  } catch {
    // try members query fallback below
  }

  // Fallback: check members collection for this verified user's own email
  // (explicitly allowed by firestore.rules: resource.data.email == request.auth.token.email)
  if (!normEmail.endsWith('@hijratulfata.org')) {
    try {
      const queryRes = await fetch(`${baseDocsUrl}:runQuery`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${firebaseIdToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'members' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'email' },
                op: 'EQUAL',
                value: { stringValue: normEmail },
              },
            },
            limit: 1,
          },
        }),
        signal: AbortSignal.timeout(4500),
      });
      if (queryRes.ok) {
        const rows = (await queryRes.json().catch(() => [])) as Array<{
          document?: {
            fields?: {
              name?: { stringValue?: string };
              position?: { stringValue?: string };
            };
          };
        }>;
        const matchedDoc = Array.isArray(rows) ? rows.find((r) => Boolean(r?.document))?.document : undefined;
        if (matchedDoc) {
          return {
            registered: true,
            memberName: matchedDoc.fields?.name?.stringValue || undefined,
            position: matchedDoc.fields?.position?.stringValue || undefined,
          };
        }
        return { registered: false };
      }
    } catch {
      // fall through
    }
  }

  return regConfirmedAbsent ? { registered: false } : null;
}

async function checkRegisteredAccountInFirestoreAdmin(email: string): Promise<boolean | null> {
  if (!fcmServiceAccount) return null;
  const normEmail = email.trim().toLowerCase();
  if (!normEmail) return false;
  const emailHash = crypto.createHash('sha256').update(normEmail, 'utf8').digest('hex');
  try {
    const { res, errInfo } = await fetchAdminFirestore(
      `documents/registered_accounts/${encodeURIComponent(emailHash)}`,
      { timeoutMs: 3500 }
    );
    if (!res || isAdminFirestoreTemporarilyUnavailable()) return null;
    if (res.status === 404 && !errInfo?.isDatabaseMissing) return false;
    if (res.ok) return true;
    return null;
  } catch {
    return null;
  }
}

async function checkGoogleEmailRegistrationOnServer(
  email: string,
  firebaseIdToken?: string
): Promise<{
  registered: boolean;
  mustReregister: boolean;
  hasServerAuthority: boolean;
  memberName?: string;
  position?: string;
}> {
  const norm = email.trim().toLowerCase();
  if (!norm) {
    return { registered: false, mustReregister: false, hasServerAuthority: true };
  }
  if (isConfiguredAdminEmailAlias(norm) || norm === 'shahrur234@gmail.com') {
    return {
      registered: true,
      mustReregister: false,
      hasServerAuthority: true,
      memberName: 'Administrator',
      position: 'Administrator',
    };
  }
  const cred = memberCredentials.get(norm);
  if (cred?.mustReregister) {
    return { registered: false, mustReregister: true, hasServerAuthority: true };
  }
  if (cred?.passwordHash) {
    const matchedMember = findSharedMemberByIdentity({ email: norm, name: cred.memberName });
    return {
      registered: true,
      mustReregister: false,
      hasServerAuthority: true,
      memberName: matchedMember?.name || cred.memberName,
      position: matchedMember?.position || 'Anggota Majlis',
    };
  }

  // Also check if email is already recorded on a real member in sharedState
  if (!norm.endsWith('@hijratulfata.org')) {
    const matchedSharedMember = findSharedMemberByIdentity({ email: norm });
    if (matchedSharedMember) {
      return {
        registered: true,
        mustReregister: false,
        hasServerAuthority: true,
        memberName: matchedSharedMember.name,
        position: matchedSharedMember.position || 'Anggota Majlis',
      };
    }
  }

  // Verify directly against Firebase Firestore registered_accounts & members using the user's own verified ID token
  // (matches Laptop client SDK check and works even without server IAM service account)
  let fsUserChecked: { registered: boolean; memberName?: string; position?: string } | null = null;
  if (firebaseIdToken) {
    fsUserChecked = await checkRegisteredAccountInFirestoreWithUserToken(norm, firebaseIdToken);
    if (fsUserChecked?.registered) {
      const matchedMember = findSharedMemberByIdentity({
        email: norm,
        name: fsUserChecked.memberName,
      });
      return {
        registered: true,
        mustReregister: false,
        hasServerAuthority: true,
        memberName: matchedMember?.name || fsUserChecked.memberName,
        position: matchedMember?.position || fsUserChecked.position || 'Anggota Majlis',
      };
    }
  }

  const fsRegistered = await checkRegisteredAccountInFirestoreAdmin(norm);
  if (fsRegistered === true) {
    const matchedMember = findSharedMemberByIdentity({ email: norm });
    return {
      registered: true,
      mustReregister: false,
      hasServerAuthority: true,
      memberName: matchedMember?.name,
      position: matchedMember?.position || 'Anggota Majlis',
    };
  }
  // Only treat a negative lookup (404) from the admin service account as authoritative
  // when it belongs to the same Firebase project as the client app.
  const adminMatchesAppProject = Boolean(
    fcmServiceAccount &&
      BUNDLED_FIREBASE_APPLET_CONFIG.projectId &&
      fcmServiceAccount.project_id === BUNDLED_FIREBASE_APPLET_CONFIG.projectId
  );
  const hasServerAuthority =
    KV_ENABLED || fsUserChecked !== null || (adminMatchesAppProject && fsRegistered !== null);
  return {
    registered: false,
    mustReregister: false,
    hasServerAuthority,
  };
}

// Public eligibility check so already-registered users on a new browser/device can unlock Masuk dengan Google
app.post('/api/auth/check-google-eligible', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
  ]);
  res.setHeader('Cache-Control', 'no-store');
  const body = (req.body || {}) as { email?: unknown };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Masukkan alamat email Google aktif yang valid.' });
    return;
  }
  const status = await checkGoogleEmailRegistrationOnServer(email);
  const memberInShared = Boolean(
    !status.mustReregister &&
      findSharedMemberByIdentity({ email }) &&
      !email.endsWith('@hijratulfata.org')
  );
  const eligible = !status.mustReregister && (status.registered || memberInShared);
  res.json({
    ok: true,
    eligible,
    mustReregister: status.mustReregister,
    hasServerAuthority: status.hasServerAuthority,
  });
});

app.post('/api/auth/google-verify', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
    syncAccessLogsFromStorage(0),
  ]);
  res.setHeader('Cache-Control', 'no-store');
  const body = (req.body || {}) as { firebaseIdToken?: unknown; platform?: unknown };
  const firebaseIdToken =
    typeof body.firebaseIdToken === 'string' ? body.firebaseIdToken.trim() : '';
  if (!firebaseIdToken) {
    res.status(400).json({ error: 'Token verifikasi Google wajib disertakan.' });
    return;
  }
  const verifiedUser = await verifyFirebaseIdTokenViaIdentityToolkit(firebaseIdToken);
  if (!verifiedUser) {
    res.status(401).json({ error: 'Verifikasi akun Google Firebase gagal atau sudah kedaluwarsa.' });
    return;
  }
  const status = await checkGoogleEmailRegistrationOnServer(verifiedUser.email, firebaseIdToken);
  let visitToken: string | undefined;
  let createdGoogleLog: AccessLogEntry | null = null;
  if (status.registered && !status.mustReregister) {
    const resolvedGoogleName = status.memberName || verifiedUser.displayName || undefined;
    visitToken = issueMemberVisitToken(verifiedUser.email, resolvedGoogleName);
    setMemberVisitCookie(req, res, visitToken);
    recordAccessLogEvent({
      req,
      email: verifiedUser.email,
      memberName: resolvedGoogleName,
      position: status.position,
      eventType: 'MASUK',
      method: 'Google',
      platformHint: body.platform,
      module: 'Autentikasi',
      summary: 'Berhasil masuk menggunakan akun Google',
      deferPersist: true,
      onCreated: (entry) => {
        createdGoogleLog = entry;
      },
    });
    await flushAccessLogEntry(createdGoogleLog);
  }
  res.json({
    ok: true,
    email: verifiedUser.email,
    registered: status.registered,
    mustReregister: status.mustReregister,
    hasServerAuthority: status.hasServerAuthority,
    ...(status.memberName ? { memberName: status.memberName } : {}),
    ...(status.position ? { position: status.position } : {}),
    ...(visitToken ? { visitToken } : {}),
    ...(createdGoogleLog ? { accessLogEntry: createdGoogleLog } : {}),
  });
});

app.post('/api/auth/mobile-google/complete', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
  ]);
  res.setHeader('Cache-Control', 'no-store');
  const body = (req.body || {}) as {
    sessionId?: unknown;
    firebaseIdToken?: unknown;
    googleIdToken?: unknown;
    googleAccessToken?: unknown;
  };
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
  const firebaseIdToken =
    typeof body.firebaseIdToken === 'string' ? body.firebaseIdToken.trim() : '';
  const googleIdToken =
    typeof body.googleIdToken === 'string' && body.googleIdToken.trim().length <= 8192
      ? body.googleIdToken.trim()
      : '';
  const googleAccessToken =
    typeof body.googleAccessToken === 'string' && body.googleAccessToken.trim().length <= 4096
      ? body.googleAccessToken.trim()
      : '';

  if (!MOBILE_GOOGLE_SID_RE.test(sessionId) || !firebaseIdToken) {
    res.status(400).json({ error: 'Sesi atau token Google tidak valid.' });
    return;
  }
  if (!googleIdToken && !googleAccessToken) {
    res.status(400).json({ error: 'Kredensial OAuth Google tidak tersedia dari browser.' });
    return;
  }

  const verifiedUser = await verifyFirebaseIdTokenViaIdentityToolkit(firebaseIdToken);
  if (!verifiedUser) {
    res.status(401).json({ error: 'Verifikasi akun Google Firebase gagal atau sudah kedaluwarsa.' });
    return;
  }

  const regStatus = await checkGoogleEmailRegistrationOnServer(
    verifiedUser.email,
    firebaseIdToken
  );
  if (regStatus.mustReregister) {
    res.status(403).json({
      error:
        'Password akun ini telah direset oleh Pengurus. Silakan Register ulang dengan Email Aktif sebelum Masuk dengan Google.',
    });
    return;
  }
  if (regStatus.hasServerAuthority && !regStatus.registered) {
    res.status(403).json({
      error: `Akun Google (${verifiedUser.email}) belum pernah terdaftar. Silakan Register terlebih dahulu dengan Email Aktif tersebut.`,
    });
    return;
  }

  pruneMobileGoogleSessions();
  const expiresAt = Date.now() + MOBILE_GOOGLE_TTL_MS;
  const sealedPacket = sealMobileGooglePacket({
    v: 1,
    sid: sessionId,
    uid: verifiedUser.uid,
    email: verifiedUser.email,
    ...(verifiedUser.displayName ? { displayName: verifiedUser.displayName } : {}),
    ...(googleIdToken ? { googleIdToken } : {}),
    ...(googleAccessToken ? { googleAccessToken } : {}),
    exp: expiresAt,
  });

  const existing = mobileGoogleSessions.get(sessionId);
  const completedRecord: StoredMobileGoogleSession = {
    sid: sessionId,
    readSecretHash: existing?.readSecretHash || '',
    sealedPacket,
    consumed: false,
    expiresAt,
  };
  mobileGoogleSessions.set(sessionId, completedRecord);
  await saveMobileGoogleSessionToFirestore(completedRecord);

  res.json({
    ok: true,
    sealedPacket,
    email: verifiedUser.email,
    ...(verifiedUser.displayName ? { displayName: verifiedUser.displayName } : {}),
    expiresAt,
  });
});

app.post(
  '/api/auth/mobile-google/status',
  mobileAuthPollLimiter,
  async (req: Request, res: Response) => {
    await ensureVapidKeysSyncedFromKv();
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as {
      sessionId?: unknown;
      readSecret?: unknown;
      startToken?: unknown;
    };
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
    const readSecret = typeof body.readSecret === 'string' ? body.readSecret.trim() : '';
    const startToken = typeof body.startToken === 'string' ? body.startToken.trim() : '';

    if (!verifyMobileGoogleStartToken(sessionId, readSecret, startToken)) {
      res.status(403).json({ error: 'Token sesi login mobile tidak sah atau sudah kedaluwarsa.' });
      return;
    }

    pruneMobileGoogleSessions();
    let entry = mobileGoogleSessions.get(sessionId) || null;
    if ((!entry || !entry.sealedPacket) && fcmServiceAccount) {
      const remoteEntry = await loadMobileGoogleSessionFromFirestore(sessionId);
      if (remoteEntry) {
        entry = remoteEntry;
        mobileGoogleSessions.set(sessionId, remoteEntry);
      }
    }

    if (!entry) {
      res.json({ ok: true, status: 'pending' });
      return;
    }
    if (entry.expiresAt <= Date.now()) {
      mobileGoogleSessions.delete(sessionId);
      res.json({ ok: true, status: 'expired' });
      return;
    }
    if (entry.consumed) {
      res.json({ ok: true, status: 'consumed' });
      return;
    }
    if (!entry.sealedPacket) {
      res.json({ ok: true, status: 'pending' });
      return;
    }

    const unsealed = unsealMobileGooglePacket(entry.sealedPacket);
    if (!unsealed || unsealed.sid !== sessionId || unsealed.exp <= Date.now()) {
      res.json({ ok: true, status: 'expired' });
      return;
    }

    entry.consumed = true;
    mobileGoogleSessions.set(sessionId, entry);
    void saveMobileGoogleSessionToFirestore(entry);

    res.json({
      ok: true,
      status: 'completed',
      email: unsealed.email,
      ...(unsealed.displayName ? { displayName: unsealed.displayName } : {}),
      ...(unsealed.googleIdToken ? { googleIdToken: unsealed.googleIdToken } : {}),
      ...(unsealed.googleAccessToken ? { googleAccessToken: unsealed.googleAccessToken } : {}),
    });
  }
);

app.post('/api/auth/mobile-google/exchange', authLimiter, async (req: Request, res: Response) => {
  await ensureVapidKeysSyncedFromKv();
  res.setHeader('Cache-Control', 'no-store');
  const body = (req.body || {}) as {
    sessionId?: unknown;
    readSecret?: unknown;
    startToken?: unknown;
    packet?: unknown;
  };
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
  const readSecret = typeof body.readSecret === 'string' ? body.readSecret.trim() : '';
  const startToken = typeof body.startToken === 'string' ? body.startToken.trim() : '';
  const packet = typeof body.packet === 'string' ? body.packet.trim() : '';

  if (!verifyMobileGoogleStartToken(sessionId, readSecret, startToken)) {
    res.status(403).json({ error: 'Sesi login mobile tidak sah atau sudah kedaluwarsa.' });
    return;
  }

  const unsealed = unsealMobileGooglePacket(packet);
  if (!unsealed || unsealed.sid !== sessionId || unsealed.exp <= Date.now()) {
    res.status(400).json({ error: 'Kode/paket login Google tidak valid atau sudah kedaluwarsa.' });
    return;
  }

  const existing = mobileGoogleSessions.get(sessionId);
  if (existing?.consumed) {
    res.status(409).json({ error: 'Sesi login Google ini sudah digunakan.' });
    return;
  }
  const consumedRecord: StoredMobileGoogleSession = {
    sid: sessionId,
    readSecretHash: existing?.readSecretHash || '',
    sealedPacket: packet,
    consumed: true,
    expiresAt: unsealed.exp,
  };
  mobileGoogleSessions.set(sessionId, consumedRecord);
  void saveMobileGoogleSessionToFirestore(consumedRecord);

  res.json({
    ok: true,
    email: unsealed.email,
    ...(unsealed.displayName ? { displayName: unsealed.displayName } : {}),
    ...(unsealed.googleIdToken ? { googleIdToken: unsealed.googleIdToken } : {}),
    ...(unsealed.googleAccessToken ? { googleAccessToken: unsealed.googleAccessToken } : {}),
  });
});

type NotificationDeliveryStatus = 'selesai' | 'proses' | 'pending' | 'none';

interface RegisteredMemberNotificationItem {
  id: string;
  email?: string;
  name: string;
  position: string;
  registeredAt: string;
  hasPushDevice: boolean;
  isManager: boolean;
  deliveryStatus: NotificationDeliveryStatus;
  deliveryUpdatedAt?: string;
  deliveryCancelled?: boolean;
  lastNotificationTitle?: string;
}

function formatFallbackNameFromEmail(rawEmail: string): string {
  const localPart = rawEmail.split('@')[0] || rawEmail;
  const cleaned = localPart.replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Anggota SISMA';
  return cleaned
    .split(' ')
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

function buildRegisteredMembersDirectory(): RegisteredMemberNotificationItem[] {
  const sharedMembers = Array.isArray(sharedState?.data?.members)
    ? (sharedState.data.members as Array<{
        id?: unknown;
        name?: unknown;
        email?: unknown;
        position?: unknown;
      }>)
    : [];
  const latestAnn = getLatestNotifiableAnnouncement();
  const latestAnnTs = latestAnn?.createdAt ? Date.parse(latestAnn.createdAt) : 0;
  const nowMs = Date.now();

  const list: RegisteredMemberNotificationItem[] = [];
  const directoryEntries: Array<{ email: string; registeredAt: string; fallbackName?: string; fallbackPosition?: string; fallbackId?: string }> = [];
  const seenDirEmails = new Set<string>();

  for (const [credEmail, cred] of memberCredentials.entries()) {
    if (!cred.passwordHash || cred.mustReregister) continue;
    const normCredEmail = normalizeIdentityText(credEmail);
    if (!normCredEmail || seenDirEmails.has(normCredEmail)) continue;
    const matched = findSharedMemberByIdentity({ email: normCredEmail, name: cred.memberName });
    if (
      matched?.email &&
      matched.email.includes('@') &&
      !matched.email.endsWith('@hijratulfata.org') &&
      matched.email !== normCredEmail
    ) {
      continue;
    }
    seenDirEmails.add(normCredEmail);
    directoryEntries.push({
      email: normCredEmail,
      registeredAt: cred.updatedAt || '',
      ...(cred.memberName ? { fallbackName: cred.memberName } : {}),
    });
  }
  for (const [regEmail, regAcc] of firestoreRegisteredAccounts.entries()) {
    const normRegEmail = normalizeIdentityText(regEmail);
    if (!normRegEmail || !normRegEmail.includes('@') || normRegEmail.endsWith('@hijratulfata.org')) continue;
    if (isConfiguredAdminEmailAlias(normRegEmail) || normRegEmail === 'shahrur234@gmail.com') continue;
    if (seenDirEmails.has(normRegEmail)) continue;
    const cred = memberCredentials.get(normRegEmail);
    if (cred?.mustReregister) continue;
    const matched = findSharedMemberByIdentity({
      memberId: regAcc.memberId,
      email: normRegEmail,
      name: regAcc.memberName,
    });
    if (
      matched?.email &&
      matched.email.includes('@') &&
      !matched.email.endsWith('@hijratulfata.org') &&
      matched.email !== normRegEmail
    ) {
      continue;
    }
    seenDirEmails.add(normRegEmail);
    directoryEntries.push({
      email: normRegEmail,
      registeredAt: cred?.updatedAt || regAcc.updatedAt || '',
      ...(regAcc.memberName ? { fallbackName: regAcc.memberName } : {}),
      ...(regAcc.position ? { fallbackPosition: regAcc.position } : {}),
      ...(regAcc.memberId ? { fallbackId: regAcc.memberId } : {}),
    });
  }
  for (const rawMem of sharedMembers) {
    if (!rawMem || typeof rawMem !== 'object') continue;
    const mEmail = normalizeIdentityText(rawMem.email);
    if (!mEmail || !mEmail.includes('@') || mEmail.endsWith('@hijratulfata.org')) continue;
    if (isConfiguredAdminEmailAlias(mEmail) || mEmail === 'shahrur234@gmail.com') continue;
    if (seenDirEmails.has(mEmail)) continue;
    const cred = memberCredentials.get(mEmail);
    if (cred?.mustReregister) continue;
    const fsReg = firestoreRegisteredAccounts.get(mEmail);
    seenDirEmails.add(mEmail);
    directoryEntries.push({ email: mEmail, registeredAt: cred?.updatedAt || fsReg?.updatedAt || '' });
  }

  for (const entry of directoryEntries) {
    const normCredEmail = entry.email;
    const cred = { updatedAt: entry.registeredAt };
    const localKey = normalizeNameKey(normCredEmail.split('@')[0] || '');

    const matchedMember = sharedMembers.find((m) => {
      if (!m || typeof m !== 'object') return false;
      const mEmail = normalizeIdentityText(m.email);
      const mNameKey = normalizeNameKey(m.name);
      return (
        (Boolean(entry.fallbackId) && typeof m.id === 'string' && m.id.trim() === entry.fallbackId) ||
        (Boolean(mEmail) && mEmail === normCredEmail) ||
        (Boolean(entry.fallbackName) && Boolean(mNameKey) && mNameKey === normalizeNameKey(entry.fallbackName)) ||
        (Boolean(localKey) && Boolean(mNameKey) && mNameKey === localKey)
      );
    });

    const displayName =
      typeof matchedMember?.name === 'string' && matchedMember.name.trim()
        ? matchedMember.name.trim()
        : entry.fallbackName || formatFallbackNameFromEmail(normCredEmail);
    const position =
      typeof matchedMember?.position === 'string' && matchedMember.position.trim()
        ? matchedMember.position.trim()
        : entry.fallbackPosition || 'Anggota Majlis';
    const memberId =
      typeof matchedMember?.id === 'string' && matchedMember.id.trim()
        ? matchedMember.id.trim()
        : entry.fallbackId ||
          `reg-${crypto.createHash('sha256').update(normCredEmail).digest('hex').slice(0, 10)}`;
    const posLower = position.toLowerCase();
    const isManager = MANAGER_POSITION_KEYWORDS.some((kw) => posLower.includes(kw));

    const hasWebPush = Array.from(subscriptions.values()).some((sub) =>
      doesSubscriberMatchTarget(sub, normCredEmail, displayName, memberId)
    );
    const hasNativePush = Array.from(nativePushTokens.values()).some((rec) =>
      doesSubscriberMatchTarget(rec, normCredEmail, displayName, memberId)
    );

    const latestRem =
      memberReminders.find((r) => doesReminderMatchIdentity(r, normCredEmail, displayName, '')) ||
      null;
    const latestRemTs = latestRem?.createdAt ? Date.parse(latestRem.createdAt) : 0;

    let latestNotif: { id: string; title: string; createdAt: string } | null = null;
    if (latestAnn && latestRem) {
      latestNotif =
        Number.isFinite(latestRemTs) && latestRemTs >= (Number.isFinite(latestAnnTs) ? latestAnnTs : 0)
          ? latestRem
          : latestAnn;
    } else if (latestAnn) {
      latestNotif = latestAnn;
    } else if (latestRem) {
      latestNotif = latestRem;
    }

    let deliveryStatus: NotificationDeliveryStatus = 'none';
    let deliveryUpdatedAt: string | undefined;
    let deliveryCancelled = false;
    let lastNotificationTitle: string | undefined;

    if (latestNotif) {
      lastNotificationTitle = latestNotif.title;
      const cancelled = findCancelledDeliveryForMember(
        latestNotif.id,
        normCredEmail,
        displayName,
        memberId
      );
      if (cancelled) {
        deliveryStatus = 'pending';
        deliveryUpdatedAt = cancelled.cancelledAt;
        deliveryCancelled = true;
      } else {
        const receipt = findDeliveryReceiptForMember(
          latestNotif.id,
          normCredEmail,
          displayName,
          memberId
        );
        if (receipt) {
          deliveryStatus = 'selesai';
          deliveryUpdatedAt = receipt.receivedAt;
        } else {
          const sentMs = Date.parse(latestNotif.createdAt);
          const ageMs = Number.isFinite(sentMs) ? Math.max(0, nowMs - sentMs) : Infinity;
          deliveryStatus = ageMs <= DELIVERY_PROSES_WINDOW_MS ? 'proses' : 'pending';
          deliveryUpdatedAt = latestNotif.createdAt;
        }
      }
    } else {
      const manualCancel = findCancelledDeliveryForMember(
        'manual',
        normCredEmail,
        displayName,
        memberId
      );
      if (manualCancel) {
        deliveryStatus = 'pending';
        deliveryUpdatedAt = manualCancel.cancelledAt;
        deliveryCancelled = true;
      }
    }

    list.push({
      id: memberId,
      email: normCredEmail,
      name: displayName,
      position,
      registeredAt: cred.updatedAt || '',
      hasPushDevice: hasWebPush || hasNativePush,
      isManager,
      deliveryStatus,
      ...(deliveryUpdatedAt ? { deliveryUpdatedAt } : {}),
      ...(deliveryCancelled ? { deliveryCancelled: true } : {}),
      ...(lastNotificationTitle ? { lastNotificationTitle } : {}),
    });
  }

  list.sort((a, b) => {
    const timeA = a.registeredAt ? Date.parse(a.registeredAt) : 0;
    const timeB = b.registeredAt ? Date.parse(b.registeredAt) : 0;
    if (Number.isFinite(timeB) && Number.isFinite(timeA) && timeB !== timeA) {
      return timeB - timeA;
    }
    return a.name.localeCompare(b.name, 'id');
  });

  return list;
}

// Check admin broadcast auth status (whether passcode is configured/claimed & token valid)
app.get('/api/push/admin/status', async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncPushSubscriptionsFromKv(),
    syncNativePushTokensFromKv(),
    syncMemberCredentialsFromKv(),
    syncRegisteredAccountsFromUserToken(extractRequestAuthToken(req)),
    syncSharedStateFromKv(),
    syncAnnouncementsFromKv(),
    syncMemberRemindersFromKv(),
    syncDeliveryReceiptsFromKv(),
    syncCancelledDeliveriesFromKv(),
  ]);
  const stats = getNotificationRecipientStats();
  const isAuthedManager = await isValidManagerOrAdminRequestAsync(req);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    configured: Boolean(envAdminHash),
    claimed: Boolean(claimedAdminHash),
    needsSetup: getActiveAdminHash() === null,
    authenticated: isAuthedManager,
    vapidConfigured,
    vapidSource,
    adminPasscodePersisted:
      Boolean(envAdminHash) || Boolean(KV_ENABLED) || hasPersistentServerStorage,
    subscriberCount: stats.totalRecipientCount,
    registeredAccountCount: stats.registeredAccountCount,
    pushDeviceCount: stats.pushDeviceCount,
    webSubscriberCount: stats.webSubscriberCount,
    nativeSubscriberCount: stats.nativeSubscriberCount,
    activePollingCount: stats.activePollingCount,
    fcmConfigured: Boolean(fcmServiceAccount),
    firestoreSyncWarning: getActiveNotifFirestoreWarning(),
    ...(isAuthedManager ? { registeredMembers: buildRegisteredMembersDirectory() } : {}),
  });
});

// Protected list of registered members/pengurus eligible for notifications (Admin/Pengurus only)
app.get('/api/push/registered-members', async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncMemberCredentialsFromKv(),
    syncRegisteredAccountsFromUserToken(extractRequestAuthToken(req)),
    syncSharedStateFromKv(),
    syncPushSubscriptionsFromKv(),
    syncNativePushTokensFromKv(),
    syncAnnouncementsFromKv(),
    syncMemberRemindersFromKv(),
    syncDeliveryReceiptsFromKv(),
    syncCancelledDeliveriesFromKv(),
  ]);
  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).json({ error: 'Akses ditolak. Diperlukan sesi administrator atau pengurus.' });
    return;
  }
  const stats = getNotificationRecipientStats();
  res.json({
    registeredMembers: buildRegisteredMembersDirectory(),
    registeredAccountCount: stats.registeredAccountCount,
    pushDeviceCount: stats.pushDeviceCount,
    subscriberCount: stats.totalRecipientCount,
  });
});

// Cancel push notification & reset delivery status back to Pending for a registered member (Admin/Pengurus only)
app.post('/api/push/cancel-member', broadcastLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
    syncPushSubscriptionsFromKv(0),
    syncNativePushTokensFromKv(0),
    syncAnnouncementsFromKv(),
    syncMemberRemindersFromKv(),
    syncDeliveryReceiptsFromKv(),
    syncCancelledDeliveriesFromKv(),
  ]);

  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).json({ error: 'Akses ditolak. Diperlukan sesi administrator atau pengurus.' });
    return;
  }

  const raw = req.body as { memberId?: unknown; name?: unknown };
  const targetMemberId =
    typeof raw?.memberId === 'string' ? raw.memberId.trim().slice(0, 80) : '';
  const targetNameInput = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  if (!targetMemberId && !targetNameInput) {
    res.status(400).json({ error: 'Identitas anggota wajib diisi.' });
    return;
  }

  let resolvedEmail = '';
  let resolvedName = targetNameInput;
  let resolvedMemberId = targetMemberId;

  const directory = buildRegisteredMembersDirectory();
  const matchedDirItem = directory.find(
    (item) =>
      (targetMemberId &&
        normalizeIdentityText(item.id) === normalizeIdentityText(targetMemberId)) ||
      (targetNameInput && normalizeNameKey(item.name) === normalizeNameKey(targetNameInput))
  );
  if (matchedDirItem) {
    resolvedEmail = matchedDirItem.email || '';
    resolvedName = matchedDirItem.name || resolvedName;
    resolvedMemberId = matchedDirItem.id || resolvedMemberId;
  }

  if (!resolvedEmail && !resolvedName) {
    res.status(404).json({ error: 'Data anggota terdaftar tidak ditemukan.' });
    return;
  }

  // 1. Remove active Web Push subscriptions & Native FCM tokens for this member
  let removedWeb = 0;
  for (const [endpoint, sub] of Array.from(subscriptions.entries())) {
    if (doesSubscriberMatchTarget(sub, resolvedEmail, resolvedName, resolvedMemberId)) {
      subscriptions.delete(endpoint);
      removedWeb += 1;
    }
  }
  let removedNative = 0;
  for (const [token, rec] of Array.from(nativePushTokens.entries())) {
    if (doesSubscriberMatchTarget(rec, resolvedEmail, resolvedName, resolvedMemberId)) {
      nativePushTokens.delete(token);
      removedNative += 1;
    }
  }

  // 2. Remove existing delivery receipts for latest announcement & latest targeted reminder
  const memberAliases = collectMemberIdentityAliases(resolvedEmail, resolvedName, resolvedMemberId);
  const latestAnn = getLatestNotifiableAnnouncement();
  const latestRem =
    memberReminders.find((r) => doesReminderMatchIdentity(r, resolvedEmail, resolvedName, '')) ||
    null;

  const notifIdsToCancel = new Set<string>();
  if (latestAnn?.id) notifIdsToCancel.add(latestAnn.id);
  if (latestRem?.id) notifIdsToCancel.add(latestRem.id);
  if (notifIdsToCancel.size === 0) notifIdsToCancel.add('manual');

  const prevReceiptCount = deliveryReceipts.length;
  deliveryReceipts = deliveryReceipts.filter(
    (receipt) =>
      !(
        notifIdsToCancel.has(receipt.notificationId) &&
        doesReceiptMatchAliases(receipt, memberAliases)
      )
  );
  const receiptsRemoved = prevReceiptCount - deliveryReceipts.length;

  // 3. Record cancellation markers so status stays Pending until a newer notification is sent
  const cancelledAt = new Date().toISOString();
  cancelledDeliveries = cancelledDeliveries.filter(
    (entry) =>
      !(
        notifIdsToCancel.has(entry.notificationId) &&
        doesReceiptMatchAliases(
          {
            notificationId: entry.notificationId,
            email: entry.email,
            name: entry.name,
            memberId: entry.memberId,
            receivedAt: entry.cancelledAt,
          },
          memberAliases
        )
      )
  );
  for (const notifId of notifIdsToCancel) {
    cancelledDeliveries.unshift({
      notificationId: notifId,
      ...(resolvedEmail ? { email: resolvedEmail } : {}),
      ...(resolvedName ? { name: resolvedName } : {}),
      ...(resolvedMemberId ? { memberId: resolvedMemberId } : {}),
      cancelledAt,
    });
  }
  cancelledDeliveries = cancelledDeliveries.slice(0, MAX_CANCELLED_DELIVERIES);

  await Promise.all([
    ...(removedWeb > 0 ? [persistPushSubscriptions()] : []),
    ...(removedNative > 0 ? [persistNativePushTokens()] : []),
    ...(receiptsRemoved > 0 ? [persistDeliveryReceipts()] : []),
    persistCancelledDeliveries(),
  ]);

  const stats = getNotificationRecipientStats();
  res.json({
    ok: true,
    memberId: resolvedMemberId,
    memberName: resolvedName,
    removedPushDevices: removedWeb + removedNative,
    registeredMembers: buildRegisteredMembersDirectory(),
    registeredAccountCount: stats.registeredAccountCount,
    pushDeviceCount: stats.pushDeviceCount,
    subscriberCount: stats.totalRecipientCount,
  });
});

// Record notification delivery receipt when a member's app or Service Worker receives a notification
app.post('/api/push/ack', subscribeLimiter, async (req: Request, res: Response) => {
  const raw = req.body as {
    notificationId?: unknown;
    email?: unknown;
    name?: unknown;
    altName?: unknown;
    memberId?: unknown;
    endpoint?: unknown;
  };
  const notificationId =
    typeof raw?.notificationId === 'string' ? raw.notificationId.trim().slice(0, 90) : '';
  if (!VALID_NOTIF_ID_RE.test(notificationId)) {
    res.status(400).json({ error: 'ID notifikasi tidak valid.' });
    return;
  }

  let email = typeof raw?.email === 'string' ? raw.email.trim().toLowerCase().slice(0, 160) : '';
  let name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  const altName = typeof raw?.altName === 'string' ? raw.altName.trim().slice(0, 120) : '';
  const memberId = typeof raw?.memberId === 'string' ? raw.memberId.trim().slice(0, 80) : '';
  const endpoint =
    typeof raw?.endpoint === 'string' && raw.endpoint.length <= 2048 ? raw.endpoint.trim() : '';

  await Promise.all([
    syncDeliveryReceiptsFromKv(),
    syncCancelledDeliveriesFromKv(),
    syncSharedStateFromKv(),
    ...(endpoint ? [syncPushSubscriptionsFromKv()] : []),
  ]);

  if (endpoint) {
    const subRecord = subscriptions.get(endpoint);
    if (subRecord) {
      if (!email && subRecord.email) email = subRecord.email;
      if (!name && (subRecord.name || subRecord.label)) {
        name = subRecord.name || subRecord.label || '';
      }
    }
  }

  const recorded = recordDeliveryReceipt({
    notificationId,
    email,
    name,
    altName,
    memberId,
  });
  if (recorded) {
    await persistDeliveryReceipts();
  }
  res.json({ ok: true, recorded });
});

// One-time first-run admin passcode setup (locks automatically once claimed or env is set)
app.post('/api/push/admin/claim', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([ensureVapidKeysSyncedFromKv(), syncClaimedAdminHashFromKv(0)]);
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
  const persistedToCloud = await persistClaimedAdminHash(claimedAdminHash);
  const token = issueAdminToken();
  res.status(201).json({ ok: true, token, persistedToCloud });
});

// Verify admin passcode and issue Bearer token (accepts push passcode OR administrator password)
app.post('/api/push/admin/login', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([ensureVapidKeysSyncedFromKv(), syncClaimedAdminHashFromKv()]);
  const passcode = (req.body as { passcode?: unknown })?.passcode;
  if (typeof passcode !== 'string' || passcode.length === 0 || passcode.length > 128) {
    res.status(400).json({ error: 'Kata sandi wajib diisi.' });
    return;
  }

  const trimmed = passcode.trim();
  const activeHash = getActiveAdminHash();
  const matchesPushPasscode = activeHash ? verifyPasscode(trimmed, activeHash) : false;
  const matchesAppAdminPassword = verifyPasscode(trimmed, activeAppAdminHash);

  if (!matchesPushPasscode && !matchesAppAdminPassword) {
    if (!activeHash) {
      res.status(401).json({
        error: 'Kata sandi tidak sesuai. Gunakan kata sandi administrator atau buat kode sandi pengumuman.',
      });
      return;
    }
    res.status(401).json({ error: 'Kode sandi pengumuman tidak sesuai.' });
    return;
  }

  const token = matchesAppAdminPassword
    ? issueAppAdminSessionToken(envAppAdminEmail)
    : issueAdminToken();
  res.json({ ok: true, token });
});

// List recent broadcast announcements for in-app notification delivery
app.get('/api/push/announcements', async (_req: Request, res: Response) => {
  await syncAnnouncementsFromKv();
  res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=60, stale-while-revalidate=120');
  res.json({
    announcements,
    notifyAfterTs: announcementNotifyAfterTs,
    latestNotifiableAnnouncement: getLatestNotifiableAnnouncement(),
  });
});

// List recent targeted reminders matching the logged-in member's email/name
app.get('/api/push/reminders', async (req: Request, res: Response) => {
  await Promise.all([
    syncMemberRemindersFromKv(),
    syncSharedStateFromKv(),
    syncDeliveryReceiptsFromKv(),
    syncCancelledDeliveriesFromKv(),
  ]);
  const email = typeof req.query.email === 'string' ? req.query.email : '';
  const name = typeof req.query.name === 'string' ? req.query.name : '';
  const altName = typeof req.query.altName === 'string' ? req.query.altName : '';
  const matching =
    email.trim() || name.trim() || altName.trim()
      ? memberReminders.filter(
          (r) =>
            doesReminderMatchIdentity(r, email, name, altName) &&
            !findCancelledDeliveryForMember(r.id, email, name || altName)
        )
      : [];
  if (matching.length > 0 && (email.trim() || name.trim() || altName.trim())) {
    const recorded = recordDeliveryReceipt({
      notificationId: matching[0].id,
      email,
      name,
      altName,
    });
    if (recorded) {
      await persistDeliveryReceipts().catch(() => {});
    }
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ reminders: matching });
});

// Send a targeted iuran/arisan reminder notification to a specific member
app.post('/api/push/remind-member', broadcastLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(),
    syncPushSubscriptionsFromKv(0),
    syncNativePushTokensFromKv(0),
    syncMemberRemindersFromKv(0),
  ]);

  const raw = req.body as {
    targetMemberId?: unknown;
    targetName?: unknown;
    targetEmail?: unknown;
    title?: unknown;
    body?: unknown;
    url?: unknown;
    senderName?: unknown;
    senderEmail?: unknown;
  };

  const senderName =
    typeof raw?.senderName === 'string' ? raw.senderName.trim() : '';

  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(403).json({
      error: 'Hanya Administrator atau Pengurus yang dapat mengirim pengingat notifikasi anggota.',
    });
    return;
  }

  const rawTargetName = typeof raw?.targetName === 'string' ? raw.targetName.trim().slice(0, 120) : '';
  const rawTargetEmail =
    typeof raw?.targetEmail === 'string' ? raw.targetEmail.trim().toLowerCase().slice(0, 160) : '';
  const rawTargetMemberId =
    typeof raw?.targetMemberId === 'string' ? raw.targetMemberId.trim().slice(0, 80) : undefined;
  const title = typeof raw?.title === 'string' ? raw.title.trim().slice(0, 120) : '';
  const body = typeof raw?.body === 'string' ? raw.body.trim().slice(0, 400) : '';
  const sender = senderName ? senderName.slice(0, 60) : 'Pengurus SISMA';

  if (!rawTargetName || !title || !body) {
    res.status(400).json({
      error: 'Nama anggota tujuan, judul, dan isi pengingat wajib diisi.',
    });
    return;
  }

  // Enrich target email/memberId from sharedState.members when participant email wasn't passed
  let targetName = rawTargetName;
  let targetEmail = rawTargetEmail && rawTargetEmail !== '-' ? rawTargetEmail : '';
  let targetMemberId = rawTargetMemberId;
  if (Array.isArray(sharedState?.data?.members)) {
    const targetNameKey = normalizeNameKey(rawTargetName);
    const strippedId = rawTargetMemberId?.toLowerCase().startsWith('ars-')
      ? rawTargetMemberId.slice(4).toLowerCase()
      : rawTargetMemberId?.toLowerCase();
    const matchedSharedMember = sharedState.data.members.find((item) => {
      if (!item || typeof item !== 'object') return false;
      const rec = item as { id?: unknown; name?: unknown; email?: unknown };
      const recId = normalizeIdentityText(rec.id);
      const recEmail = normalizeIdentityText(rec.email);
      const recNameKey = normalizeNameKey(rec.name);
      return (
        (strippedId && recId === strippedId) ||
        (targetEmail && recEmail === targetEmail) ||
        (targetNameKey && recNameKey === targetNameKey)
      );
    }) as { id?: unknown; name?: unknown; email?: unknown } | undefined;

    if (matchedSharedMember) {
      if (typeof matchedSharedMember.id === 'string' && matchedSharedMember.id.trim()) {
        targetMemberId = matchedSharedMember.id.trim().slice(0, 80);
      }
      if (typeof matchedSharedMember.name === 'string' && matchedSharedMember.name.trim()) {
        targetName = matchedSharedMember.name.trim().slice(0, 120);
      }
      if (
        !targetEmail &&
        typeof matchedSharedMember.email === 'string' &&
        matchedSharedMember.email.trim() &&
        matchedSharedMember.email.trim() !== '-'
      ) {
        targetEmail = matchedSharedMember.email.trim().toLowerCase().slice(0, 160);
      }
    }
  }

  const url = sanitizeSafeRelativeUrl(raw?.url);
  const reminderId = `rem-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const payload = JSON.stringify({
    title,
    body,
    url,
    tag: `sisma-rem-${reminderId}`,
  });

  const matchingWebSubs = Array.from(subscriptions.entries()).filter(([, record]) =>
    doesSubscriberMatchTarget(record, targetEmail, targetName, targetMemberId)
  );
  let sent = 0;
  const removedEndpoints: string[] = [];

  await Promise.all(
    matchingWebSubs.map(async ([endpoint, record]) => {
      try {
        await webpush.sendNotification(record.subscription, payload, {
          TTL: 86400,
          urgency: 'high',
        });
        sent += 1;
      } catch (err: unknown) {
        if (isStaleWebPushError(err)) {
          subscriptions.delete(endpoint);
          removedEndpoints.push(endpoint);
        }
      }
    })
  );

  if (removedEndpoints.length > 0) {
    await syncPushSubscriptionsFromKv(0);
    for (const deadEndpoint of removedEndpoints) {
      subscriptions.delete(deadEndpoint);
    }
    await persistPushSubscriptions();
  }

  const matchingNativeTokens = Array.from(nativePushTokens.values())
    .filter((rec) => doesSubscriberMatchTarget(rec, targetEmail, targetName, targetMemberId))
    .map((rec) => rec.token);
  const nativeResult = await sendNativeFcmBroadcast(
    title,
    body,
    url,
    matchingNativeTokens,
    reminderId
  );
  sent += nativeResult.sent;

  const reminder: StoredMemberReminder = {
    id: reminderId,
    ...(targetMemberId ? { targetMemberId } : {}),
    targetName,
    ...(targetEmail ? { targetEmail } : {}),
    title,
    body,
    url,
    sender,
    createdAt: new Date().toISOString(),
    pushSent: sent,
  };

  memberReminders = [reminder, ...memberReminders].slice(0, MAX_MEMBER_REMINDERS);
  await persistMemberReminders();
  broadcastMemberReminder(reminder);

  res.json({
    ok: true,
    reminder,
    sent,
    matchedDevices: matchingWebSubs.length + matchingNativeTokens.length,
  });
});

// Lightweight summary endpoint for native Android background notification polling
app.get('/api/push/summary', async (req: Request, res: Response) => {
  await Promise.all([
    syncAnnouncementsFromKv(),
    syncMemberRemindersFromKv(),
    syncSharedStateFromKv(),
    syncMemberCredentialsFromKv(),
    syncDeliveryReceiptsFromKv(),
    syncCancelledDeliveriesFromKv(),
  ]);
  const qEmail = typeof req.query.email === 'string' ? req.query.email : '';
  const qName = typeof req.query.name === 'string' ? req.query.name : '';
  const qAltName = typeof req.query.altName === 'string' ? req.query.altName : '';
  const hasQueryIdentity = Boolean(qEmail.trim() || qName.trim() || qAltName.trim());
  const rawLatestAnnouncement = getLatestNotifiableAnnouncement();
  const latestAnnouncement =
    rawLatestAnnouncement &&
    hasQueryIdentity &&
    findCancelledDeliveryForMember(rawLatestAnnouncement.id, qEmail, qName || qAltName)
      ? null
      : rawLatestAnnouncement;
  const pollIdentityKey =
    normalizeIdentityText(qEmail) ||
    normalizeNameKey(qName || qAltName) ||
    (req.ip ? `device:${req.ip}` : '');
  if (pollIdentityKey) {
    recordActivePollingDevice(pollIdentityKey);
  }
  const latestMemberReminder = hasQueryIdentity
    ? memberReminders.find(
        (r) =>
          doesReminderMatchIdentity(r, qEmail, qName, qAltName) &&
          !findCancelledDeliveryForMember(r.id, qEmail, qName || qAltName)
      ) || null
    : null;

  // Automatically record delivery receipts for installed Android APKs polling in background
  // only when the notification is recent (<= 24h), matching SismaNotificationChecker's display rule.
  if (hasQueryIdentity) {
    let receiptsChanged = false;
    const isWithin24h = (iso?: string): boolean => {
      if (!iso) return false;
      const ts = Date.parse(iso);
      if (!Number.isFinite(ts)) return false;
      const age = Date.now() - ts;
      return age >= -60_000 && age <= 24 * 60 * 60 * 1000;
    };
    if (latestAnnouncement?.id && isWithin24h(latestAnnouncement.createdAt)) {
      if (
        recordDeliveryReceipt({
          notificationId: latestAnnouncement.id,
          email: qEmail,
          name: qName,
          altName: qAltName,
        })
      ) {
        receiptsChanged = true;
      }
    }
    if (latestMemberReminder?.id && isWithin24h(latestMemberReminder.createdAt)) {
      if (
        recordDeliveryReceipt({
          notificationId: latestMemberReminder.id,
          email: qEmail,
          name: qName,
          altName: qAltName,
        })
      ) {
        receiptsChanged = true;
      }
    }
    if (receiptsChanged) {
      await persistDeliveryReceipts().catch(() => {});
    }
  }

  const data = sharedState?.data as SharedSismaData | undefined;
  const pendingSummary = data ? computePendingManagerSummary(data) : null;
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    latestAnnouncement,
    latestMemberReminder,
    pendingTotal: pendingSummary ? pendingSummary.pendingTotal : null,
    pendingBreakdown: pendingSummary
      ? {
          qris: pendingSummary.pendingQris,
          tickets: pendingSummary.openTickets,
          resets: pendingSummary.pendingResets,
        }
      : null,
    pendingHash: pendingSummary ? pendingSummary.pendingHash : '',
    pendingMessage: pendingSummary ? pendingSummary.pendingMessage : '',
    serverTime: Date.now(),
  });
});

// Direct SISMA.apk download link storage & redirect (non-ZIP direct APK)
const KV_APK_LINK_KEY = 'sisma:apk_download_url';
const APK_LINK_FILE = resolveServerDataFile('sisma-apk-link.json');
const DEFAULT_APK_DOWNLOAD_URL =
  'https://github.com/shahrur234-source/SISMA/releases/latest/download/SISMA.apk';
let storedApkDownloadUrl =
  stripSurroundingQuotes(process.env.APK_DOWNLOAD_URL || '') || DEFAULT_APK_DOWNLOAD_URL;

function isValidHttpsApkUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const lowerPath = parsed.pathname.toLowerCase();
    return lowerPath.endsWith('.apk') || parsed.hostname === 'github.com';
  } catch {
    return false;
  }
}

try {
  if (!storedApkDownloadUrl && fs.existsSync(APK_LINK_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(APK_LINK_FILE, 'utf8')) as { url?: string };
    if (typeof parsed?.url === 'string' && isValidHttpsApkUrl(parsed.url)) {
      storedApkDownloadUrl = parsed.url.trim();
    }
  }
} catch {
  // ignore corrupt temp cache
}

async function syncApkDownloadUrlFromKv(): Promise<string> {
  if (KV_ENABLED) {
    const remote = await kvGet<{ url?: string }>(KV_APK_LINK_KEY);
    if (typeof remote?.url === 'string' && isValidHttpsApkUrl(remote.url)) {
      storedApkDownloadUrl = remote.url.trim();
    }
  }
  return storedApkDownloadUrl;
}

app.get('/api/push/apk-link', async (_req: Request, res: Response) => {
  const url = await syncApkDownloadUrlFromKv();
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
  res.json({
    url: url || null,
    shortUrl: '/SISMA.apk',
  });
});

app.post('/api/push/apk-link', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([syncClaimedAdminHashFromKv(), syncSharedStateFromKv()]);
  if (!(await isValidAdminRequestAsync(req))) {
    res.status(401).json({ error: 'Akses ditolak. Verifikasi admin terlebih dahulu.' });
    return;
  }
  const rawUrl = (req.body as { url?: unknown })?.url;
  if (typeof rawUrl !== 'string' || !isValidHttpsApkUrl(rawUrl)) {
    res.status(400).json({
      error: 'Masukkan tautan HTTPS yang valid menuju file .apk (contoh: https://github.com/.../releases/latest/download/SISMA.apk).',
    });
    return;
  }
  storedApkDownloadUrl = rawUrl.trim();
  try {
    fs.writeFileSync(APK_LINK_FILE, JSON.stringify({ url: storedApkDownloadUrl }), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // non-fatal
  }
  await kvSet(KV_APK_LINK_KEY, { url: storedApkDownloadUrl });
  res.json({ ok: true, url: storedApkDownloadUrl, shortUrl: '/SISMA.apk' });
});

const handleDirectApkDownload = async (_req: Request, res: Response) => {
  const url = await syncApkDownloadUrlFromKv();
  if (url && isValidHttpsApkUrl(url)) {
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, url);
    return;
  }
  res.status(404).type('html').send(`<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unduh SISMA.apk</title></head><body style="font-family:sans-serif;max-width:480px;margin:48px auto;padding:0 20px;color:#1e293b;line-height:1.6"><h2 style="color:#0f72c3">File SISMA.apk Belum Tersedia</h2><p>Link unduhan langsung <code>SISMA.apk</code> belum ditautkan oleh pengelola server. Silakan hubungi admin majlis untuk mendapatkan file rilis APK terbaru atau gunakan versi web secara langsung.</p><p><a href="/" style="display:inline-block;padding:10px 18px;background:#0f72c3;color:#fff;text-decoration:none;border-radius:8px;font-weight:600">Buka Aplikasi SISMA</a></p></body></html>`);
};

app.get('/SISMA.apk', handleDirectApkDownload);
app.get('/api/download-apk', handleDirectApkDownload);

const LATEST_APK_VERSION_CODE = Number(process.env.LATEST_APK_VERSION_CODE || 5) || 5;
const LATEST_APK_VERSION_NAME =
  stripSurroundingQuotes(process.env.LATEST_APK_VERSION_NAME || '') || '1.5.1.0';
const LATEST_APK_RELEASE_NOTES =
  stripSurroundingQuotes(process.env.LATEST_APK_RELEASE_NOTES || '') ||
  'Login menggunakan Fingerprint/Biometrik';

app.get('/api/app/update-info', async (_req: Request, res: Response) => {
  const apkUrl = await syncApkDownloadUrlFromKv();
  const hasApkLink = Boolean(apkUrl && isValidHttpsApkUrl(apkUrl));
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
  res.json({
    versionCode: LATEST_APK_VERSION_CODE,
    versionName: LATEST_APK_VERSION_NAME,
    releaseNotes: LATEST_APK_RELEASE_NOTES,
    apkUrl: hasApkLink ? apkUrl : null,
    hasApkLink,
    shortUrl: '/SISMA.apk',
  });
});

// SK Kepengurusan & Legalitas document storage (Admin-only upload/delete, public read for members & managers)
type StoredSkCategory =
  | 'sk_kepala_majlis'
  | 'sk_kepengurusan'
  | 'legalitas_organisasi'
  | 'sk_kepanitiaan'
  | 'berita_acara';

const SINGLE_SK_CATEGORIES: Exclude<StoredSkCategory, 'berita_acara'>[] = [
  'sk_kepala_majlis',
  'sk_kepengurusan',
  'legalitas_organisasi',
  'sk_kepanitiaan',
];

const SK_CATEGORY_LABELS: Record<StoredSkCategory, string> = {
  sk_kepala_majlis: 'SK Kepala Majlis',
  sk_kepengurusan: 'SK Kepengurusan Majlis',
  legalitas_organisasi: 'Dokumen Legalitas Organisasi',
  sk_kepanitiaan: 'SK Kepanitiaan Kegiatan',
  berita_acara: 'Berita Acara',
};

interface StoredSkKepengurusan {
  id: string;
  category?: StoredSkCategory;
  title: string;
  skNumber?: string;
  period?: string;
  notes?: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
  uploadedAt: string;
  uploadedBy: string;
}

interface StoredSkStorePayload {
  sk?: StoredSkKepengurusan | null;
  items?: Partial<Record<Exclude<StoredSkCategory, 'berita_acara'>, StoredSkKepengurusan | null>>;
  beritaAcaraItems?: StoredSkKepengurusan[];
}

function normalizeSkCategory(raw: unknown, docHint?: { id?: string; title?: string }): StoredSkCategory {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (
    val === 'sk_kepala_majlis' ||
    val === 'sk_kepengurusan' ||
    val === 'legalitas_organisasi' ||
    val === 'sk_kepanitiaan' ||
    val === 'berita_acara'
  ) {
    return val;
  }
  const idUpper = typeof docHint?.id === 'string' ? docHint.id.toUpperCase() : '';
  if (idUpper.startsWith('BA-')) return 'berita_acara';
  if (idUpper.includes('SK_KEPALA_MAJLIS')) return 'sk_kepala_majlis';
  if (idUpper.includes('LEGALITAS_ORGANISASI')) return 'legalitas_organisasi';
  if (idUpper.includes('SK_KEPANITIAAN')) return 'sk_kepanitiaan';
  return 'sk_kepengurusan';
}

const KV_SK_PENGURUS_KEY = 'sisma:sk_kepengurusan';
const SK_PENGURUS_FILE = resolveServerDataFile('sisma-sk-kepengurusan.json');
let storedSkItems: Record<Exclude<StoredSkCategory, 'berita_acara'>, StoredSkKepengurusan | null> = {
  sk_kepala_majlis: null,
  sk_kepengurusan: null,
  legalitas_organisasi: null,
  sk_kepanitiaan: null,
};
let storedBeritaAcaraItems: StoredSkKepengurusan[] = [];
const ALLOWED_SK_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

function parseSkDataUrl(dataUrl: string): { mimeType: string; buffer: Buffer } | null {
  if (typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  if (!trimmed || trimmed.length > 5_600_000) return null;
  const match = trimmed.match(/^data:(application\/pdf|image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!ALLOWED_SK_MIME_TYPES.has(mimeType)) return null;
  try {
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 4_100_000) return null;
    return { mimeType, buffer };
  } catch {
    return null;
  }
}

function hydrateSkStorePayload(payload: StoredSkStorePayload | null | undefined): void {
  if (!payload || typeof payload !== 'object') return;
  const nextItems: Record<Exclude<StoredSkCategory, 'berita_acara'>, StoredSkKepengurusan | null> = {
    sk_kepala_majlis: null,
    sk_kepengurusan: null,
    legalitas_organisasi: null,
    sk_kepanitiaan: null,
  };
  let touched = false;
  if (payload.items && typeof payload.items === 'object') {
    touched = true;
    for (const cat of SINGLE_SK_CATEGORIES) {
      const candidate = payload.items[cat];
      if (candidate && typeof candidate.dataUrl === 'string' && parseSkDataUrl(candidate.dataUrl)) {
        nextItems[cat] = { ...candidate, category: cat };
      }
    }
  } else if ('sk' in payload) {
    touched = true;
    if (payload.sk && typeof payload.sk.dataUrl === 'string' && parseSkDataUrl(payload.sk.dataUrl)) {
      const inferred = normalizeSkCategory(payload.sk.category, payload.sk);
      if (inferred !== 'berita_acara') {
        nextItems[inferred] = { ...payload.sk, category: inferred };
      }
    }
  }
  if (touched) {
    storedSkItems = nextItems;
  }
  if (Array.isArray(payload.beritaAcaraItems)) {
    storedBeritaAcaraItems = payload.beritaAcaraItems.filter(
      (item): item is StoredSkKepengurusan =>
        Boolean(item && item.id && typeof item.dataUrl === 'string' && parseSkDataUrl(item.dataUrl))
    ).map((item) => ({ ...item, category: 'berita_acara' }));
  }
}

function buildSkStorePayload(): StoredSkStorePayload {
  return {
    sk: storedSkItems.sk_kepengurusan || null,
    items: { ...storedSkItems },
    beritaAcaraItems: storedBeritaAcaraItems.slice(),
  };
}

try {
  if (fs.existsSync(SK_PENGURUS_FILE)) {
    const rawSk = JSON.parse(fs.readFileSync(SK_PENGURUS_FILE, 'utf8')) as StoredSkStorePayload | null;
    hydrateSkStorePayload(rawSk);
  }
} catch {
  // ignore corrupt temp cache
}

async function syncSkPengurusFromKv(): Promise<StoredSkStorePayload> {
  if (KV_ENABLED) {
    const remote = await kvGet<StoredSkStorePayload>(KV_SK_PENGURUS_KEY, 2_500);
    if (remote && ('sk' in remote || 'items' in remote || 'beritaAcaraItems' in remote)) {
      hydrateSkStorePayload(remote);
    }
    return buildSkStorePayload();
  }
  if (fcmServiceAccount) {
    const hasAny =
      SINGLE_SK_CATEGORIES.some((cat) => Boolean(storedSkItems[cat])) ||
      storedBeritaAcaraItems.length > 0;
    const fsRemote = await readServerFirestoreNotifBlob<StoredSkStorePayload>(
      'notif_sk_pengurus',
      hasAny ? 4_000 : 0
    );
    if (fsRemote && ('sk' in fsRemote || 'items' in fsRemote || 'beritaAcaraItems' in fsRemote)) {
      hydrateSkStorePayload(fsRemote);
    }
  }
  return buildSkStorePayload();
}

async function persistSkStorePayload(): Promise<void> {
  const payload = buildSkStorePayload();
  try {
    fs.writeFileSync(SK_PENGURUS_FILE, JSON.stringify(payload), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // non-fatal
  }
  await kvSet(KV_SK_PENGURUS_KEY, payload);
  if (!KV_ENABLED && fcmServiceAccount) {
    try {
      if (JSON.stringify(payload).length <= 890_000) {
        await writeServerFirestoreNotifBlob('notif_sk_pengurus', payload);
      }
    } catch {
      // non-fatal
    }
  }
}

app.get('/api/sk-pengurus', async (req: Request, res: Response) => {
  const payload = await syncSkPengurusFromKv();
  const rawCat = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
  const reqId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  res.setHeader('Cache-Control', 'no-store');
  if (rawCat === 'berita_acara' && reqId) {
    const matched = storedBeritaAcaraItems.find((item) => item.id === reqId) || null;
    if (!matched) {
      res.status(404).json({ ok: false, error: 'Dokumen Berita Acara tidak ditemukan.' });
      return;
    }
    res.json({ ok: true, sk: matched });
    return;
  }
  const selectedSk =
    rawCat && SINGLE_SK_CATEGORIES.includes(rawCat as Exclude<StoredSkCategory, 'berita_acara'>)
      ? storedSkItems[rawCat as Exclude<StoredSkCategory, 'berita_acara'>]
      : payload.sk || null;
  res.json({
    ok: true,
    sk: selectedSk || null,
    items: payload.items || storedSkItems,
    beritaAcaraItems: payload.beritaAcaraItems || storedBeritaAcaraItems,
  });
});

app.get('/api/sk-pengurus/file', async (req: Request, res: Response) => {
  await syncSkPengurusFromKv();
  const rawCat = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : 'sk_kepengurusan';
  const reqId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  const sk =
    rawCat === 'berita_acara' && reqId
      ? storedBeritaAcaraItems.find((item) => item.id === reqId) || null
      : SINGLE_SK_CATEGORIES.includes(rawCat as Exclude<StoredSkCategory, 'berita_acara'>)
        ? storedSkItems[rawCat as Exclude<StoredSkCategory, 'berita_acara'>]
        : storedSkItems.sk_kepengurusan;
  if (!sk) {
    res.status(404).type('text/plain').send('Dokumen SK belum diunggah.');
    return;
  }
  const parsed = parseSkDataUrl(sk.dataUrl);
  if (!parsed) {
    res.status(404).type('text/plain').send('Format file SK tidak valid.');
    return;
  }
  const safeFileName = (sk.fileName || 'SK-Dokumen.pdf')
    .replace(/["\\\r\n]/g, '_')
    .slice(0, 120);
  const isDownload = req.query.download === '1';
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', parsed.mimeType);
  res.setHeader(
    'Content-Disposition',
    `${isDownload ? 'attachment' : 'inline'}; filename="${safeFileName}"`
  );
  res.send(parsed.buffer);
});

app.post('/api/sk-pengurus', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(),
    syncSkPengurusFromKv(),
  ]);
  if (!(await isValidAdminRequestAsync(req))) {
    res.status(401).json({
      error: 'Akses ditolak. Hanya Administrator yang dapat mengupload dokumen SK.',
    });
    return;
  }

  const body = (req.body || {}) as {
    id?: unknown;
    category?: unknown;
    title?: unknown;
    skNumber?: unknown;
    period?: unknown;
    notes?: unknown;
    fileName?: unknown;
    dataUrl?: unknown;
    uploadedBy?: unknown;
  };

  const category = normalizeSkCategory(body.category, {
    id: typeof body.id === 'string' ? body.id : undefined,
  });
  const isBeritaAcara = category === 'berita_acara';
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
  const skNumber = typeof body.skNumber === 'string' ? body.skNumber.trim().slice(0, 80) : '';
  const period = typeof body.period === 'string' ? body.period.trim().slice(0, 60) : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : '';
  const rawFileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 140) : '';
  const uploadedBy =
    typeof body.uploadedBy === 'string' && body.uploadedBy.trim()
      ? body.uploadedBy.trim().slice(0, 120)
      : 'Administrator';

  const parsedFile = typeof body.dataUrl === 'string' ? parseSkDataUrl(body.dataUrl) : null;
  if (!parsedFile) {
    res.status(400).json({
      error:
        'File SK tidak valid atau melebihi batas 3,8 MB. Gunakan file PDF atau gambar (JPG/PNG/WebP).',
    });
    return;
  }

  const extFallback = parsedFile.mimeType === 'application/pdf' ? 'pdf' : 'jpg';
  const defaultTitle = SK_CATEGORY_LABELS[category];
  const safeFileName = rawFileName || `${category}.${extFallback}`;
  const skId =
    typeof body.id === 'string' && body.id.trim()
      ? body.id.trim().slice(0, 80)
      : isBeritaAcara
        ? `BA-${Date.now()}-${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`
        : `SKP-${category.toUpperCase()}-${Date.now()}`;
  const nextRecord: StoredSkKepengurusan = {
    id: skId,
    category,
    title: title || defaultTitle,
    ...(skNumber ? { skNumber } : {}),
    ...(period ? { period } : {}),
    ...(notes ? { notes } : {}),
    fileName: safeFileName,
    mimeType: parsedFile.mimeType,
    fileSize: parsedFile.buffer.length,
    dataUrl: (body.dataUrl as string).trim(),
    uploadedAt: new Date().toISOString(),
    uploadedBy,
  };

  if (isBeritaAcara) {
    storedBeritaAcaraItems = [
      nextRecord,
      ...storedBeritaAcaraItems.filter((item) => item.id !== nextRecord.id),
    ];
  } else {
    storedSkItems[category] = nextRecord;
  }
  await persistSkStorePayload();
  broadcastSkPengurus(nextRecord, category);
  const skActor = await resolveVerifiedActorFromRequest(req).catch(() => null);
  recordAccessLogEvent({
    req,
    email: skActor?.email || getEffectiveAppAdminEmail(),
    memberName: skActor?.name || uploadedBy,
    position: skActor?.position || 'Administrator',
    eventType: 'AKTIVITAS',
    method: 'Upload Dokumen',
    forceAdminFlag: skActor?.forceAdmin ?? true,
    module: 'SK & Legalitas',
    summary: `Mengunggah/memperbarui ${SK_CATEGORY_LABELS[category]} "${nextRecord.title}"`,
    targetName: nextRecord.title,
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, sk: nextRecord, category });
});

app.delete('/api/sk-pengurus', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(),
    syncSkPengurusFromKv(),
  ]);
  if (!(await isValidAdminRequestAsync(req))) {
    res.status(401).json({
      error: 'Akses ditolak. Hanya Administrator yang dapat menghapus dokumen SK.',
    });
    return;
  }
  const rawCat =
    (typeof req.query.category === 'string' ? req.query.category : '') ||
    (typeof (req.body as { category?: unknown } | undefined)?.category === 'string'
      ? (req.body as { category: string }).category
      : '');
  const targetId =
    (typeof req.query.id === 'string' ? req.query.id.trim() : '') ||
    (typeof (req.body as { id?: unknown } | undefined)?.id === 'string'
      ? (req.body as { id: string }).id.trim()
      : '');
  const category = normalizeSkCategory(rawCat);
  let prevSkTitle = SK_CATEGORY_LABELS[category];
  if (category === 'berita_acara') {
    const matched = storedBeritaAcaraItems.find((item) => item.id === targetId);
    if (matched) prevSkTitle = matched.title;
    storedBeritaAcaraItems = storedBeritaAcaraItems.filter((item) => item.id !== targetId);
  } else {
    prevSkTitle = storedSkItems[category]?.title || SK_CATEGORY_LABELS[category];
    storedSkItems[category] = null;
  }
  await persistSkStorePayload();
  broadcastSkPengurus(null, category, category === 'berita_acara' ? targetId : undefined);
  const skDelActor = await resolveVerifiedActorFromRequest(req).catch(() => null);
  recordAccessLogEvent({
    req,
    email: skDelActor?.email || getEffectiveAppAdminEmail(),
    memberName: skDelActor?.name || 'Administrator',
    position: skDelActor?.position || 'Administrator',
    eventType: 'AKTIVITAS',
    method: 'Hapus Data',
    forceAdminFlag: skDelActor?.forceAdmin ?? true,
    module: 'SK & Legalitas',
    summary: `Menghapus file ${SK_CATEGORY_LABELS[category]} "${prevSkTitle}"`,
    targetName: prevSkTitle,
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, category, ...(targetId ? { deletedId: targetId } : {}) });
});

// ---------------------------------------------------------------------------
// LPJK Documents Store (Metadata + Google Drive / HTTPS PDF Links in Firestore)
// ---------------------------------------------------------------------------
type StoredLpjkDocKind = 'drive' | 'sheets' | 'docs' | 'slides' | 'link' | 'pdf';

interface StoredLpjkMeta {
  id: string;
  title: string;
  activityTitle: string;
  lpjkNumber?: string;
  date: string;
  notes?: string;
  sourceType?: 'link' | 'file';
  docKind?: StoredLpjkDocKind;
  externalUrl?: string;
  embedUrl?: string;
  downloadUrl?: string;
  driveFileId?: string;
  fileName: string;
  fileSize: number;
  uploadedAt: string;
  uploadedBy: string;
}

const KV_LPJK_KEY = 'sisma:lpjk_docs';
const FIRESTORE_LPJK_DOC = 'notif_lpjk_docs';
const LPJK_META_FILE = resolveServerDataFile('sisma-lpjk.json');
const LPJK_FILES_DIR = path.join(path.dirname(LPJK_META_FILE), 'lpjk-files');
const MAX_LPJK_ITEMS = 200;
let storedLpjkItems: StoredLpjkMeta[] = [];

function sanitizeLpjkId(raw: string): string | null {
  const cleaned = raw.trim();
  if (!/^LPJK-\d{10,16}(?:-[a-f0-9]{4,8})?$/.test(cleaned)) return null;
  return cleaned;
}

function getLpjkPdfPath(id: string): string {
  return path.join(LPJK_FILES_DIR, `${id}.pdf`);
}

function extractNumericSheetGid(parsed: URL): string | null {
  const paramGid = parsed.searchParams.get('gid')?.trim();
  if (paramGid && /^\d+$/.test(paramGid)) return paramGid;
  const hashMatch = parsed.hash.match(/(?:^|[#&?])gid=(\d+)/i);
  if (hashMatch?.[1]) return hashMatch[1];
  return null;
}

function extractGoogleWorkspaceInfoFromUrl(parsed: URL): {
  docKind: 'drive' | 'sheets' | 'docs' | 'slides';
  fileId: string;
  gid?: string;
} | null {
  const host = parsed.hostname.toLowerCase();
  if (host !== 'drive.google.com' && host !== 'docs.google.com') {
    return null;
  }

  const sheetsMatch = parsed.pathname.match(
    /\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/
  );
  if (sheetsMatch?.[1]) {
    const gid = extractNumericSheetGid(parsed);
    return {
      docKind: 'sheets',
      fileId: sheetsMatch[1],
      ...(gid ? { gid } : {}),
    };
  }

  const docsMatch = parsed.pathname.match(
    /\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/
  );
  if (docsMatch?.[1]) {
    return {
      docKind: 'docs',
      fileId: docsMatch[1],
    };
  }

  const slidesMatch = parsed.pathname.match(
    /\/presentation\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/
  );
  if (slidesMatch?.[1]) {
    return {
      docKind: 'slides',
      fileId: slidesMatch[1],
    };
  }

  const driveMatch = parsed.pathname.match(
    /\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/
  );
  if (driveMatch?.[1]) {
    return {
      docKind: 'drive',
      fileId: driveMatch[1],
    };
  }

  const openId = parsed.searchParams.get('id')?.trim();
  if (openId && /^[A-Za-z0-9_-]{10,}$/.test(openId)) {
    return {
      docKind: 'drive',
      fileId: openId,
    };
  }

  return null;
}

function normalizeAndValidateLpjkExternalUrl(rawUrl: string): {
  docKind: 'drive' | 'sheets' | 'docs' | 'slides' | 'link';
  externalUrl: string;
  embedUrl?: string;
  downloadUrl?: string;
  driveFileId?: string;
  defaultFileName: string;
} | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2000) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) ||
    host.includes(':')
  ) {
    return null;
  }

  const googleInfo = extractGoogleWorkspaceInfoFromUrl(parsed);
  if (googleInfo) {
    const { docKind, fileId, gid } = googleInfo;
    if (docKind === 'sheets') {
      const gidParam = gid ? `?gid=${gid}` : '';
      const gidAmp = gid ? `&gid=${gid}` : '';
      return {
        docKind: 'sheets',
        externalUrl: `https://docs.google.com/spreadsheets/d/${fileId}/edit${gidParam}`,
        embedUrl: `https://docs.google.com/spreadsheets/d/${fileId}/preview${gidParam}`,
        downloadUrl: `https://docs.google.com/spreadsheets/d/${fileId}/export?format=pdf${gidAmp}`,
        driveFileId: fileId,
        defaultFileName: `LPJK-Sheets-${fileId.slice(0, 8)}.pdf`,
      };
    }
    if (docKind === 'docs') {
      return {
        docKind: 'docs',
        externalUrl: `https://docs.google.com/document/d/${fileId}/view`,
        embedUrl: `https://docs.google.com/document/d/${fileId}/preview`,
        downloadUrl: `https://docs.google.com/document/d/${fileId}/export?format=pdf`,
        driveFileId: fileId,
        defaultFileName: `LPJK-Docs-${fileId.slice(0, 8)}.pdf`,
      };
    }
    if (docKind === 'slides') {
      return {
        docKind: 'slides',
        externalUrl: `https://docs.google.com/presentation/d/${fileId}/edit`,
        embedUrl: `https://docs.google.com/presentation/d/${fileId}/preview`,
        downloadUrl: `https://docs.google.com/presentation/d/${fileId}/export/pdf`,
        driveFileId: fileId,
        defaultFileName: `LPJK-Slides-${fileId.slice(0, 8)}.pdf`,
      };
    }
    return {
      docKind: 'drive',
      externalUrl: `https://drive.google.com/file/d/${fileId}/view`,
      embedUrl: `https://drive.google.com/file/d/${fileId}/preview`,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${fileId}`,
      driveFileId: fileId,
      defaultFileName: `LPJK-${fileId.slice(0, 8)}.pdf`,
    };
  }

  const lastSegment = parsed.pathname.split('/').filter(Boolean).pop() || 'LPJK-Dokumen.pdf';
  let decodedName = lastSegment;
  try {
    decodedName = decodeURIComponent(lastSegment);
  } catch {
    // keep raw segment
  }
  const cleanedName = decodedName
    .replace(/[^\w.\-\s()]/g, '_')
    .trim()
    .slice(0, 120);
  return {
    docKind: 'link',
    externalUrl: parsed.toString(),
    downloadUrl: parsed.toString(),
    defaultFileName: cleanedName || 'LPJK-Dokumen.pdf',
  };
}

function sanitizeStoredLpjkList(rawItems: unknown): StoredLpjkMeta[] {
  if (!Array.isArray(rawItems)) return [];
  const valid: StoredLpjkMeta[] = [];
  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<StoredLpjkMeta>;
    if (
      typeof rec.id !== 'string' ||
      !sanitizeLpjkId(rec.id) ||
      typeof rec.title !== 'string' ||
      typeof rec.fileName !== 'string'
    ) {
      continue;
    }
    const normalizedLink =
      typeof rec.externalUrl === 'string'
        ? normalizeAndValidateLpjkExternalUrl(rec.externalUrl)
        : null;
    const isSafeLink = normalizedLink !== null;
    if (rec.sourceType === 'link' && !isSafeLink) continue;

    const fallbackDocKind: StoredLpjkDocKind = isSafeLink
      ? normalizedLink.docKind
      : 'pdf';

    valid.push({
      id: rec.id.trim(),
      title: rec.title.trim().slice(0, 160),
      activityTitle:
        typeof rec.activityTitle === 'string' ? rec.activityTitle.trim().slice(0, 160) : '',
      ...(typeof rec.lpjkNumber === 'string' && rec.lpjkNumber.trim()
        ? { lpjkNumber: rec.lpjkNumber.trim().slice(0, 80) }
        : {}),
      date:
        typeof rec.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.date.trim())
          ? rec.date.trim()
          : new Date().toISOString().slice(0, 10),
      ...(typeof rec.notes === 'string' && rec.notes.trim()
        ? { notes: rec.notes.trim().slice(0, 500) }
        : {}),
      sourceType: rec.sourceType === 'link' || isSafeLink ? 'link' : 'file',
      docKind: fallbackDocKind,
      ...(isSafeLink ? { externalUrl: normalizedLink.externalUrl } : {}),
      ...(isSafeLink && normalizedLink.embedUrl
        ? { embedUrl: normalizedLink.embedUrl }
        : isSafeLink && typeof rec.embedUrl === 'string' && rec.embedUrl.startsWith('https://')
          ? { embedUrl: rec.embedUrl.trim() }
          : {}),
      ...(isSafeLink && normalizedLink.downloadUrl
        ? { downloadUrl: normalizedLink.downloadUrl }
        : isSafeLink &&
            typeof rec.downloadUrl === 'string' &&
            rec.downloadUrl.startsWith('https://')
          ? { downloadUrl: rec.downloadUrl.trim() }
          : {}),
      ...(isSafeLink && normalizedLink.driveFileId
        ? { driveFileId: normalizedLink.driveFileId }
        : typeof rec.driveFileId === 'string' && /^[A-Za-z0-9_-]{10,}$/.test(rec.driveFileId)
          ? { driveFileId: rec.driveFileId }
          : {}),
      fileName: rec.fileName.trim().slice(0, 140),
      fileSize:
        typeof rec.fileSize === 'number' && Number.isFinite(rec.fileSize) && rec.fileSize >= 0
          ? Math.round(rec.fileSize)
          : 0,
      uploadedAt:
        typeof rec.uploadedAt === 'string' && rec.uploadedAt.trim()
          ? rec.uploadedAt.trim()
          : new Date().toISOString(),
      uploadedBy:
        typeof rec.uploadedBy === 'string' && rec.uploadedBy.trim()
          ? rec.uploadedBy.trim().slice(0, 120)
          : 'Bendahara Kegiatan',
    });
    if (valid.length >= MAX_LPJK_ITEMS) break;
  }
  return valid;
}

function loadLpjkMetaFromDisk(): void {
  try {
    if (!fs.existsSync(LPJK_META_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(LPJK_META_FILE, 'utf8')) as {
      items?: unknown;
    } | null;
    if (raw && Array.isArray(raw.items)) {
      storedLpjkItems = sanitizeStoredLpjkList(raw.items);
    }
  } catch {
    // ignore corrupt meta file
  }
}

function saveLpjkMetaToDisk(): void {
  try {
    fs.writeFileSync(
      LPJK_META_FILE,
      JSON.stringify({ items: storedLpjkItems.slice(0, MAX_LPJK_ITEMS) }),
      { encoding: 'utf8', mode: 0o600 }
    );
  } catch {
    // non-fatal
  }
}

async function syncLpjkMetaFromCloud(maxAgeMs = 4_000): Promise<void> {
  if (KV_ENABLED) {
    const remote = await kvGet<{ items?: unknown }>(KV_LPJK_KEY, maxAgeMs);
    if (remote && Array.isArray(remote.items)) {
      storedLpjkItems = sanitizeStoredLpjkList(remote.items);
      saveLpjkMetaToDisk();
    }
    return;
  }
  if (!fcmServiceAccount || isAdminFirestoreTemporarilyUnavailable()) return;
  const fsRemote = await readServerFirestoreNotifBlob<{ items?: unknown }>(
    FIRESTORE_LPJK_DOC,
    maxAgeMs
  );
  if (fsRemote && Array.isArray(fsRemote.items)) {
    storedLpjkItems = sanitizeStoredLpjkList(fsRemote.items);
    saveLpjkMetaToDisk();
  }
}

async function persistLpjkMetaToCloud(items: StoredLpjkMeta[]): Promise<boolean> {
  const payload = { items: items.slice(0, MAX_LPJK_ITEMS) };
  if (KV_ENABLED) {
    const ok = await kvSet(KV_LPJK_KEY, payload);
    return ok;
  }
  if (!fcmServiceAccount || isAdminFirestoreTemporarilyUnavailable()) {
    return false;
  }
  return writeServerFirestoreNotifBlob(FIRESTORE_LPJK_DOC, payload);
}

loadLpjkMetaFromDisk();

async function isValidLpjkEditorRequestAsync(req: Request): Promise<boolean> {
  if (await isValidAdminRequestAsync(req)) return true;
  const token = extractRequestAuthToken(req);
  if (!token) return false;
  const mgrPayload = verifyManagerSessionPayload(token);
  if (
    mgrPayload?.position &&
    (isBendaharaKegiatanEditorPosition(mgrPayload.position) ||
      isSekretarisEditorPosition(mgrPayload.position))
  ) {
    return true;
  }
  const verifiedFb = await resolveVerifiedFirebaseBearer(token);
  if (!verifiedFb) return false;
  const perms = resolveFirebaseActorPermissions(verifiedFb);
  return perms.canEditBendaharaKegiatan || perms.canEditSekretaris;
}

app.get('/api/lpjk', async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(15_000),
    syncLpjkMetaFromCloud(20_000),
  ]);
  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).json({
      error: 'Akses ditolak. Silakan masuk sebagai Pengurus atau Administrator.',
    });
    return;
  }
  if (!KV_ENABLED && (!fcmServiceAccount || isAdminFirestoreTemporarilyUnavailable())) {
    loadLpjkMetaFromDisk();
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    items: storedLpjkItems,
    cloudBacked: Boolean(
      KV_ENABLED || (fcmServiceAccount && !isAdminFirestoreTemporarilyUnavailable())
    ),
  });
});

app.get('/api/lpjk/:id/file', async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(15_000),
    syncLpjkMetaFromCloud(20_000),
  ]);
  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).type('text/plain').send('Akses ditolak.');
    return;
  }
  const safeId = sanitizeLpjkId(String(req.params.id || ''));
  if (!safeId) {
    res.status(400).type('text/plain').send('ID dokumen LPJK tidak valid.');
    return;
  }
  const meta = storedLpjkItems.find((item) => item.id === safeId);
  if (!meta) {
    res.status(404).type('text/plain').send('Dokumen LPJK tidak ditemukan.');
    return;
  }
  if (meta.sourceType === 'link' && meta.externalUrl) {
    const validated = normalizeAndValidateLpjkExternalUrl(meta.externalUrl);
    if (!validated) {
      res.status(400).type('text/plain').send('Tautan dokumen LPJK tidak valid.');
      return;
    }
    const isDownload = req.query.download === '1';
    res.redirect(302, isDownload ? validated.downloadUrl || validated.externalUrl : validated.externalUrl);
    return;
  }
  const filePath = getLpjkPdfPath(safeId);
  if (!fs.existsSync(filePath)) {
    res.status(404).type('text/plain').send('File PDF LPJK tidak ditemukan di server.');
    return;
  }
  try {
    const buffer = fs.readFileSync(filePath);
    const safeFileName = (meta.fileName || 'LPJK-Kegiatan.pdf')
      .replace(/["\\\r\n]/g, '_')
      .slice(0, 120);
    const isDownload = req.query.download === '1';
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${isDownload ? 'attachment' : 'inline'}; filename="${safeFileName}"`
    );
    res.send(buffer);
  } catch {
    res.status(500).type('text/plain').send('Gagal membaca file PDF LPJK.');
  }
});

app.post('/api/lpjk', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(1_000),
    syncLpjkMetaFromCloud(0),
  ]);
  if (!(await isValidLpjkEditorRequestAsync(req))) {
    res.status(401).json({
      error:
        'Akses ditolak. Hanya Bendahara Kegiatan, Sekretaris, dan Administrator yang dapat menyimpan LPJK.',
    });
    return;
  }

  const body = (req.body || {}) as {
    title?: unknown;
    activityTitle?: unknown;
    lpjkNumber?: unknown;
    date?: unknown;
    notes?: unknown;
    fileName?: unknown;
    externalUrl?: unknown;
    dataUrl?: unknown;
    uploadedBy?: unknown;
  };

  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
  const activityTitle =
    typeof body.activityTitle === 'string'
      ? body.activityTitle.trim().slice(0, 160)
      : '';
  const lpjkNumber =
    typeof body.lpjkNumber === 'string' ? body.lpjkNumber.trim().slice(0, 80) : '';
  const date =
    typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())
      ? body.date.trim()
      : new Date().toISOString().slice(0, 10);
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : '';
  const rawFileName =
    typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 140) : '';
  const uploadedBy =
    typeof body.uploadedBy === 'string' && body.uploadedBy.trim()
      ? body.uploadedBy.trim().slice(0, 120)
      : 'Bendahara Kegiatan';

  if (!title || !activityTitle) {
    res.status(400).json({
      error: 'Judul dokumen LPJK dan nama kegiatan wajib diisi.',
    });
    return;
  }

  const id = `LPJK-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const rawDataUrl = typeof body.dataUrl === 'string' ? body.dataUrl.trim() : '';
  const hasExternalUrl = typeof body.externalUrl === 'string' && body.externalUrl.trim().length > 0;

  let nextItem: StoredLpjkMeta;
  if (rawDataUrl && !hasExternalUrl) {
    const match = rawDataUrl.match(/^data:(application\/pdf|application\/octet-stream);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match?.[2]) {
      res.status(400).json({ error: 'Format file PDF tidak valid.' });
      return;
    }
    const pdfBuffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (pdfBuffer.length === 0 || pdfBuffer.length > 3 * 1024 * 1024) {
      res.status(400).json({ error: 'Ukuran file PDF harus antara 1 byte dan 3 MB.' });
      return;
    }
    if (!pdfBuffer.subarray(0, 1024).toString('latin1').includes('%PDF-')) {
      res.status(400).json({ error: 'File yang diunggah bukan dokumen PDF yang valid.' });
      return;
    }
    fs.mkdirSync(LPJK_FILES_DIR, { recursive: true });
    fs.writeFileSync(getLpjkPdfPath(id), pdfBuffer, { mode: 0o600 });

    const cleanName = (rawFileName || `${title}.pdf`)
      .replace(/[^\w.\-\s()]/g, '_')
      .trim();
    const safeFileName = cleanName.toLowerCase().endsWith('.pdf')
      ? cleanName
      : `${cleanName || title}.pdf`;

    nextItem = {
      id,
      title,
      activityTitle,
      ...(lpjkNumber ? { lpjkNumber } : {}),
      date,
      ...(notes ? { notes } : {}),
      sourceType: 'file',
      docKind: 'pdf',
      fileName: safeFileName.slice(0, 140),
      fileSize: pdfBuffer.length,
      uploadedAt: new Date().toISOString(),
      uploadedBy,
    };
  } else {
    if (!hasExternalUrl) {
      res.status(400).json({
        error: 'Pilih file PDF LPJK atau masukkan tautan Google Sheets / Dokumen / Drive yang valid.',
      });
      return;
    }

    const normalizedLink = normalizeAndValidateLpjkExternalUrl(String(body.externalUrl));
    if (!normalizedLink) {
      res.status(400).json({
        error:
          'Gunakan tautan Google Sheets, Google Dokumen, Google Drive, atau URL PDF HTTPS yang valid (contoh: https://docs.google.com/spreadsheets/d/... atau https://docs.google.com/document/d/...).',
      });
      return;
    }

    const cleanName = (rawFileName || `${title}.pdf`)
      .replace(/[^\w.\-\s()]/g, '_')
      .trim();
    const safeFileName = cleanName || normalizedLink.defaultFileName;

    nextItem = {
      id,
      title,
      activityTitle,
      ...(lpjkNumber ? { lpjkNumber } : {}),
      date,
      ...(notes ? { notes } : {}),
      sourceType: 'link',
      docKind: normalizedLink.docKind,
      externalUrl: normalizedLink.externalUrl,
      ...(normalizedLink.embedUrl ? { embedUrl: normalizedLink.embedUrl } : {}),
      ...(normalizedLink.downloadUrl ? { downloadUrl: normalizedLink.downloadUrl } : {}),
      ...(normalizedLink.driveFileId ? { driveFileId: normalizedLink.driveFileId } : {}),
      fileName: safeFileName,
      fileSize: 0,
      uploadedAt: new Date().toISOString(),
      uploadedBy,
    };
  }

  const prevItems = storedLpjkItems;
  const nextItems = [nextItem, ...prevItems].slice(0, MAX_LPJK_ITEMS);

  const cloudAvailable = Boolean(
    KV_ENABLED || (fcmServiceAccount && !isAdminFirestoreTemporarilyUnavailable())
  );
  if (cloudAvailable) {
    const persisted = await persistLpjkMetaToCloud(nextItems);
    if (!persisted) {
      res.status(503).json({
        error: 'Gagal menyimpan dokumen LPJK ke database Firestore. Silakan coba lagi.',
      });
      return;
    }
  }

  storedLpjkItems = nextItems;
  saveLpjkMetaToDisk();

  const actor = await resolveVerifiedActorFromRequest(req).catch(() => null);
  recordAccessLogEvent({
    req,
    email: actor?.email || getEffectiveAppAdminEmail(),
    memberName: actor?.name || uploadedBy,
    position: actor?.position || 'Bendahara Kegiatan',
    eventType: 'AKTIVITAS',
    method: 'Upload Dokumen',
    forceAdminFlag: actor?.forceAdmin ?? false,
    module: 'Bendahara Kegiatan',
    summary: `Menyimpan dokumen LPJK "${nextItem.title}" (${nextItem.activityTitle})`,
    targetName: nextItem.title,
  });

  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, item: nextItem, cloudBacked: cloudAvailable });
});

app.delete('/api/lpjk/:id', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(1_000),
    syncLpjkMetaFromCloud(0),
  ]);
  if (!(await isValidLpjkEditorRequestAsync(req))) {
    res.status(401).json({
      error:
        'Akses ditolak. Hanya Bendahara Kegiatan, Sekretaris, dan Administrator yang dapat menghapus LPJK.',
    });
    return;
  }
  const safeId = sanitizeLpjkId(String(req.params.id || ''));
  if (!safeId) {
    res.status(400).json({ error: 'ID dokumen LPJK tidak valid.' });
    return;
  }
  const target = storedLpjkItems.find((item) => item.id === safeId);
  if (!target) {
    res.status(404).json({ error: 'Dokumen LPJK tidak ditemukan.' });
    return;
  }
  const nextItems = storedLpjkItems.filter((item) => item.id !== safeId);
  const cloudAvailable = Boolean(
    KV_ENABLED || (fcmServiceAccount && !isAdminFirestoreTemporarilyUnavailable())
  );
  if (cloudAvailable) {
    const persisted = await persistLpjkMetaToCloud(nextItems);
    if (!persisted) {
      res.status(503).json({
        error: 'Gagal menghapus dokumen LPJK dari database Firestore. Silakan coba lagi.',
      });
      return;
    }
  }
  storedLpjkItems = nextItems;
  saveLpjkMetaToDisk();
  try {
    const filePath = getLpjkPdfPath(safeId);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // non-fatal
  }

  const actor = await resolveVerifiedActorFromRequest(req).catch(() => null);
  recordAccessLogEvent({
    req,
    email: actor?.email || getEffectiveAppAdminEmail(),
    memberName: actor?.name || 'Administrator',
    position: actor?.position || 'Bendahara Kegiatan',
    eventType: 'AKTIVITAS',
    method: 'Hapus Data',
    forceAdminFlag: actor?.forceAdmin ?? false,
    module: 'Bendahara Kegiatan',
    summary: `Menghapus dokumen LPJK "${target.title}"`,
    targetName: target.title,
  });

  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Qosidah & Sholawat Lyrics Store (Admin/Pengurus write, All members read)
// ---------------------------------------------------------------------------
interface StoredQosidahItem {
  id: string;
  title: string;
  category: 'Sholawat' | 'Qosidah' | 'Maulid' | 'Syair & Nadhom' | 'Lainnya';
  artist?: string;
  arabicLyrics?: string;
  latinLyrics?: string;
  translation?: string;
  notes?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  dataUrl?: string;
  published: boolean;
  uploadedAt: string;
  uploadedBy: string;
}

const VALID_QOSIDAH_CATS = new Set([
  'Sholawat',
  'Qosidah',
  'Maulid',
  'Syair & Nadhom',
  'Lainnya',
]);
const KV_QOSIDAH_KEY = 'sisma:qosidah_items';
const QOSIDAH_FILE = resolveServerDataFile('sisma-qosidah.json');
let storedQosidahItems: StoredQosidahItem[] = [];

try {
  if (fs.existsSync(QOSIDAH_FILE)) {
    const raw = JSON.parse(fs.readFileSync(QOSIDAH_FILE, 'utf8')) as {
      items?: unknown;
    } | null;
    if (raw && Array.isArray(raw.items)) {
      storedQosidahItems = raw.items.filter(
        (x): x is StoredQosidahItem =>
          Boolean(x) &&
          typeof (x as StoredQosidahItem).id === 'string' &&
          typeof (x as StoredQosidahItem).title === 'string'
      );
    }
  }
} catch {
  // ignore corrupt temp cache
}

function sanitizeStoredQosidahArray(raw: unknown): StoredQosidahItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (x): x is StoredQosidahItem =>
        Boolean(x) &&
        typeof (x as StoredQosidahItem).id === 'string' &&
        typeof (x as StoredQosidahItem).title === 'string'
    )
    .slice(0, 500);
}

function getMergedQosidahList(): StoredQosidahItem[] {
  const byId = new Map<string, StoredQosidahItem>();
  const put = (item: StoredQosidahItem) => {
    const existing = byId.get(item.id);
    if (existing?.dataUrl && !item.dataUrl && item.fileName === existing.fileName) {
      byId.set(item.id, { ...item, dataUrl: existing.dataUrl });
    } else {
      byId.set(item.id, item);
    }
  };
  const sharedQosidah = sanitizeStoredQosidahArray(sharedState?.data?.qosidahItems);
  for (const item of sharedQosidah) put(item);
  for (const item of storedQosidahItems) put(item);
  return Array.from(byId.values())
    .filter((item) => item.published !== false)
    .sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
}

async function syncQosidahFromKv(maxAgeMs = 15_000): Promise<StoredQosidahItem[]> {
  if (KV_ENABLED) {
    const remote = await kvGet<{ items?: unknown }>(KV_QOSIDAH_KEY, maxAgeMs);
    if (remote && Array.isArray(remote.items)) {
      storedQosidahItems = sanitizeStoredQosidahArray(remote.items);
    }
    await syncSharedStateFromKv(maxAgeMs);
    return getMergedQosidahList();
  }
  if (fcmServiceAccount) {
    const fsRemote = await readServerFirestoreNotifBlob<{ items?: unknown }>(
      'notif_qosidah',
      storedQosidahItems.length === 0 ? 0 : maxAgeMs
    );
    if (fsRemote && Array.isArray(fsRemote.items)) {
      const fromFs = sanitizeStoredQosidahArray(fsRemote.items);
      const inMemById = new Map(storedQosidahItems.map((x) => [x.id, x]));
      storedQosidahItems = fromFs.map((item) => {
        if (!item.dataUrl) {
          const cached = inMemById.get(item.id);
          if (cached?.dataUrl) return { ...item, dataUrl: cached.dataUrl };
        }
        return item;
      });
    }
  }
  await syncSharedStateFromKv(maxAgeMs);
  return getMergedQosidahList();
}

function buildCompactQosidahForFirestoreBlob(items: StoredQosidahItem[]): { items: StoredQosidahItem[] } {
  const full = { items };
  try {
    if (JSON.stringify(full).length <= 850_000) return full;
  } catch {
    // ignore
  }
  const compactItems = items.map((item) => {
    if (item.dataUrl && item.dataUrl.startsWith('data:')) {
      const copy = { ...item };
      delete copy.dataUrl;
      return copy;
    }
    return item;
  });
  return { items: compactItems };
}

async function persistQosidahItems(syncShared = true): Promise<void> {
  try {
    fs.writeFileSync(
      QOSIDAH_FILE,
      JSON.stringify({ items: storedQosidahItems }),
      { encoding: 'utf8', mode: 0o600 }
    );
  } catch {
    // non-fatal
  }
  await kvSet(KV_QOSIDAH_KEY, { items: storedQosidahItems });
  if (!KV_ENABLED && fcmServiceAccount) {
    await writeServerFirestoreNotifBlob(
      'notif_qosidah',
      buildCompactQosidahForFirestoreBlob(storedQosidahItems)
    );
  }
  if (syncShared && sharedState) {
    await runSerializedSharedStateTask(async () => {
      if (!sharedState) return;
      const nextSnapshot: StoredSharedState = {
        version: sharedState.version + 1,
        updatedAt: new Date().toISOString(),
        data: {
          ...sharedState.data,
          qosidahItems: storedQosidahItems.slice(0, 500),
        },
      };
      sharedState = nextSnapshot;
      persistSharedState(nextSnapshot, true);
      broadcastSharedState(nextSnapshot, 'server-qosidah');
      if (!KV_ENABLED) {
        void persistSharedStateToFirestore(nextSnapshot).catch(() => false);
      } else {
        await kvSet(KV_SHARED_STATE_KEY, nextSnapshot).catch(() => false);
      }
    });
  }
}

app.get('/api/qosidah', async (_req: Request, res: Response) => {
  const sorted = await syncQosidahFromKv(2_500);
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
  res.json({ items: sorted });
});

app.get('/api/qosidah/:id/file', async (req: Request, res: Response) => {
  const items = await syncQosidahFromKv(2_500);
  const targetId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const item = items.find((x) => x.id === targetId);
  if (!item || !item.dataUrl) {
    res.status(404).type('text/plain').send('Lampiran lirik tidak ditemukan.');
    return;
  }
  const parsed = parseSkDataUrl(item.dataUrl);
  if (!parsed) {
    res.status(404).type('text/plain').send('Format lampiran lirik tidak valid.');
    return;
  }
  const safeFileName = (item.fileName || 'Lirik-Qosidah')
    .replace(/["\\\r\n]/g, '_')
    .slice(0, 120);
  const isDownload = req.query.download === '1';
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', parsed.mimeType);
  res.setHeader(
    'Content-Disposition',
    `${isDownload ? 'attachment' : 'inline'}; filename="${safeFileName}"`
  );
  res.send(parsed.buffer);
});

const handleUpsertQosidah = async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(),
    syncQosidahFromKv(),
  ]);
  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).json({
      error:
        'Akses ditolak. Hanya Admin atau Pengurus yang dapat mengunggah atau mengubah lirik qosidah.',
    });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const paramId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const bodyId = typeof body.id === 'string' ? body.id.trim() : '';
  const rawId = (paramId || bodyId || `QSD-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);

  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
  if (!title) {
    res.status(400).json({ error: 'Judul qosidah wajib diisi.' });
    return;
  }
  const rawCat = typeof body.category === 'string' ? body.category.trim() : 'Sholawat';
  const category = (VALID_QOSIDAH_CATS.has(rawCat) ? rawCat : 'Sholawat') as StoredQosidahItem['category'];
  const artist = typeof body.artist === 'string' ? body.artist.trim().slice(0, 120) : '';
  const arabicLyrics = typeof body.arabicLyrics === 'string' ? body.arabicLyrics.trim().slice(0, 20000) : '';
  const latinLyrics = typeof body.latinLyrics === 'string' ? body.latinLyrics.trim().slice(0, 20000) : '';
  const translation = typeof body.translation === 'string' ? body.translation.trim().slice(0, 20000) : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : '';
  const rawFileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 200) : '';
  const rawDataUrl = typeof body.dataUrl === 'string' ? body.dataUrl.trim() : '';
  const uploadedBy =
    typeof body.uploadedBy === 'string' && body.uploadedBy.trim()
      ? body.uploadedBy.trim().slice(0, 120)
      : 'Pengurus Majlis';

  let fileMeta: { fileName: string; mimeType: string; fileSize: number; dataUrl: string } | null = null;
  if (rawDataUrl) {
    const parsedFile = parseSkDataUrl(rawDataUrl);
    if (!parsedFile || parsedFile.buffer.length > 980_000) {
      res.status(400).json({
        error:
          'Lampiran lirik tidak valid atau terlalu besar (maksimal ~700 KB). Gunakan PDF ringan atau gambar JPG/PNG/WebP.',
      });
      return;
    }
    const ext = parsedFile.mimeType === 'application/pdf' ? 'pdf' : 'jpg';
    fileMeta = {
      fileName: rawFileName || `Lirik-Qosidah.${ext}`,
      mimeType: parsedFile.mimeType,
      fileSize: parsedFile.buffer.length,
      dataUrl: rawDataUrl,
    };
  }

  if (!arabicLyrics && !latinLyrics && !translation && !fileMeta) {
    res.status(400).json({
      error:
        'Isi minimal salah satu teks lirik (Arab/Latin/Terjemahan) atau unggah file lirik.',
    });
    return;
  }

  const nextItem: StoredQosidahItem = {
    id: rawId,
    title,
    category,
    ...(artist ? { artist } : {}),
    ...(arabicLyrics ? { arabicLyrics } : {}),
    ...(latinLyrics ? { latinLyrics } : {}),
    ...(translation ? { translation } : {}),
    ...(notes ? { notes } : {}),
    ...(fileMeta ? fileMeta : {}),
    published: body.published !== false,
    uploadedAt:
      typeof body.uploadedAt === 'string' && body.uploadedAt.trim()
        ? body.uploadedAt.trim().slice(0, 64)
        : new Date().toISOString(),
    uploadedBy,
  };

  const currentList = getMergedQosidahList();
  const idx = currentList.findIndex((x) => x.id === rawId);
  if (idx >= 0) {
    currentList[idx] = nextItem;
  } else {
    currentList.unshift(nextItem);
  }
  storedQosidahItems = currentList.slice(0, 500);
  await persistQosidahItems(true);
  broadcastQosidahUpdate('upsert', rawId);
  const qsdActor = await resolveVerifiedActorFromRequest(req).catch(() => null);
  if (qsdActor?.email) {
    recordAccessLogEvent({
      req,
      email: qsdActor.email,
      memberName: qsdActor.name || uploadedBy,
      position: qsdActor.position,
      eventType: 'AKTIVITAS',
      method: idx >= 0 ? 'Ubah Data' : 'Tambah Data',
      forceAdminFlag: qsdActor.forceAdmin,
      module: 'Qosidah & Sholawat',
      summary: `${idx >= 0 ? 'Memperbarui' : 'Menambahkan'} lirik qosidah "${nextItem.title}"`,
      targetName: nextItem.title,
    });
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, item: nextItem });
};

app.post('/api/qosidah', authLimiter, handleUpsertQosidah);
app.put('/api/qosidah/:id', authLimiter, handleUpsertQosidah);

app.delete('/api/qosidah/:id', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(),
    syncQosidahFromKv(),
  ]);
  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).json({
      error:
        'Akses ditolak. Hanya Admin atau Pengurus yang dapat menghapus lirik qosidah.',
    });
    return;
  }
  const targetId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!targetId) {
    res.status(400).json({ error: 'ID qosidah tidak valid.' });
    return;
  }
  const currentList = getMergedQosidahList();
  const targetQosidah = currentList.find((x) => x.id === targetId);
  const nextList = currentList.filter((x) => x.id !== targetId);
  const changed = nextList.length !== currentList.length || storedQosidahItems.some((x) => x.id === targetId);
  storedQosidahItems = nextList;
  if (changed) {
    await persistQosidahItems(true);
    broadcastQosidahUpdate('delete', targetId);
    const qsdDelActor = await resolveVerifiedActorFromRequest(req).catch(() => null);
    if (qsdDelActor?.email) {
      recordAccessLogEvent({
        req,
        email: qsdDelActor.email,
        memberName: qsdDelActor.name,
        position: qsdDelActor.position,
        eventType: 'AKTIVITAS',
        method: 'Hapus Data',
        forceAdminFlag: qsdDelActor.forceAdmin,
        module: 'Qosidah & Sholawat',
        summary: `Menghapus lirik qosidah "${targetQosidah?.title || targetId}"`,
        targetName: targetQosidah?.title || targetId,
      });
    }
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, deleted: changed });
});

// Delete a broadcast announcement (Admin or Pengurus)
const handleDeleteAnnouncement = async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(),
    syncAnnouncementsFromKv(),
  ]);
  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).json({
      error: 'Akses ditolak. Diperlukan sesi administrator atau pengurus untuk menghapus pengumuman.',
    });
    return;
  }
  const paramId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const bodyId =
    typeof (req.body as { id?: unknown })?.id === 'string'
      ? (req.body as { id: string }).id.trim()
      : '';
  const targetId = paramId || bodyId;
  if (!targetId) {
    res.status(400).json({ error: 'ID pengumuman tidak valid.' });
    return;
  }
  const deletedItem = announcements.find((a) => a.id === targetId);
  const deletedTs = deletedItem?.createdAt ? Date.parse(deletedItem.createdAt) : 0;
  const before = announcements.length;
  announcements = announcements.filter((a) => a.id !== targetId);
  if (announcements.length !== before) {
    // Suppress older announcements from resurfacing as "new" notifications on any device
    announcementNotifyAfterTs = Math.max(
      announcementNotifyAfterTs,
      Date.now(),
      Number.isFinite(deletedTs) ? deletedTs : 0
    );
    await Promise.all([persistAnnouncements(), persistAnnouncementsMeta()]);
    const annDelActor = await resolveVerifiedActorFromRequest(req).catch(() => null);
    if (annDelActor?.email) {
      recordAccessLogEvent({
        req,
        email: annDelActor.email,
        memberName: annDelActor.name,
        position: annDelActor.position,
        eventType: 'AKTIVITAS',
        method: 'Hapus Data',
        forceAdminFlag: annDelActor.forceAdmin,
        module: 'Pengumuman',
        summary: `Menghapus pengumuman "${deletedItem?.title || targetId}"`,
        targetName: deletedItem?.title || targetId,
      });
    }
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    deleted: announcements.length !== before,
    announcements,
    notifyAfterTs: announcementNotifyAfterTs,
  });
};

app.delete('/api/push/announcements/:id', syncLimiter, handleDeleteAnnouncement);
app.post('/api/push/announcements/delete', syncLimiter, handleDeleteAnnouncement);

// Broadcast notification to all subscribed devices + save for in-app delivery (Admin or Pengurus)
app.post('/api/push/broadcast', broadcastLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(),
    syncPushSubscriptionsFromKv(0),
    syncNativePushTokensFromKv(0),
    syncAnnouncementsFromKv(0),
    syncRegisteredAccountsFromUserToken(extractRequestAuthToken(req), 0),
  ]);
  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).json({ error: 'Akses ditolak. Verifikasi sesi admin atau pengurus terlebih dahulu.' });
    return;
  }

  const raw = req.body as { title?: unknown; body?: unknown; url?: unknown; sender?: unknown };
  const title = typeof raw?.title === 'string' ? raw.title.trim() : '';
  const body = typeof raw?.body === 'string' ? raw.body.trim() : '';
  const sender =
    typeof raw?.sender === 'string' && raw.sender.trim()
      ? raw.sender.trim().slice(0, 60)
      : 'Administrator';
  if (!title || title.length > 100 || !body || body.length > 300) {
    res.status(400).json({
      error: 'Judul (maks. 100 karakter) dan isi pesan (maks. 300 karakter) wajib diisi.',
    });
    return;
  }

  const url = sanitizeSafeRelativeUrl(raw?.url);
  const announcementId = `ann-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const payload = JSON.stringify({
    title,
    body,
    url,
    tag: `sisma-ann-${announcementId}`,
  });

  const targets = Array.from(subscriptions.entries());
  let sent = 0;
  let failed = 0;
  const removedEndpoints: string[] = [];

  await Promise.all(
    targets.map(async ([endpoint, record]) => {
      try {
        await webpush.sendNotification(record.subscription, payload, {
          TTL: 86400,
          urgency: 'high',
        });
        sent += 1;
      } catch (err: unknown) {
        if (isStaleWebPushError(err)) {
          subscriptions.delete(endpoint);
          removedEndpoints.push(endpoint);
        } else {
          failed += 1;
        }
      }
    })
  );

  if (removedEndpoints.length > 0) {
    await syncPushSubscriptionsFromKv(0);
    for (const deadEndpoint of removedEndpoints) {
      subscriptions.delete(deadEndpoint);
    }
    await persistPushSubscriptions();
  }

  const nativeResult = await sendNativeFcmBroadcast(title, body, url, undefined, announcementId);
  sent += nativeResult.sent;
  failed += nativeResult.failed;
  const removed = removedEndpoints.length + nativeResult.removed;

  await Promise.all([
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
    syncMemberRemindersFromKv(),
    syncDeliveryReceiptsFromKv(),
    syncCancelledDeliveriesFromKv(),
  ]);
  const stats = getNotificationRecipientStats();
  const announcement: StoredAnnouncement = {
    id: announcementId,
    title,
    body,
    url,
    sender,
    createdAt: new Date(Math.max(Date.now(), announcementNotifyAfterTs + 1)).toISOString(),
    pushSent: sent,
  };
  announcements = [announcement, ...announcements].slice(0, MAX_ANNOUNCEMENTS);
  await persistAnnouncements();
  broadcastAnnouncement(announcement);
  const annActor = await resolveVerifiedActorFromRequest(req).catch(() => null);
  if (annActor?.email || sender) {
    recordAccessLogEvent({
      req,
      email: annActor?.email || getEffectiveAppAdminEmail(),
      memberName: annActor?.name || sender,
      position: annActor?.position,
      eventType: 'AKTIVITAS',
      method: 'Pengumuman',
      forceAdminFlag: annActor?.forceAdmin ?? isConfiguredAdminEmailAlias(annActor?.email || ''),
      module: 'Pengumuman',
      summary: `Mengirim pengumuman "${title}"`,
      targetName: title,
    });
  }

  res.json({
    ok: true,
    announcement,
    announcements,
    sent,
    failed,
    removed,
    nativeSent: nativeResult.sent,
    subscriberCount: stats.totalRecipientCount,
    registeredAccountCount: stats.registeredAccountCount,
    pushDeviceCount: stats.pushDeviceCount,
    webSubscriberCount: stats.webSubscriberCount,
    nativeSubscriberCount: stats.nativeSubscriberCount,
    activePollingCount: stats.activePollingCount,
    firestoreSyncWarning: getActiveNotifFirestoreWarning(),
    registeredMembers: buildRegisteredMembersDirectory(),
  });
});

// ---------------------------------------------------------------------------
// WebAuthn / Biometric Fingerprint Authentication (Public-Key Cryptography)
// ---------------------------------------------------------------------------
interface StoredWebAuthnCredential {
  id: string; // base64url credential ID
  publicKeyB64: string; // base64-encoded COSE public key (non-secret)
  counter: number;
  transports?: AuthenticatorTransport[];
  email: string;
  displayName: string;
  deviceLabel: string;
  createdAt: string;
}

interface PendingWebAuthnChallenge {
  challenge: string;
  expectedOrigin: string;
  expectedRPID: string;
  email?: string;
  displayName?: string;
  deviceLabel?: string;
  expiresAt: number;
}

const WEBAUTHN_STORE_PATH = resolveServerDataFile('sisma-webauthn-credentials.json');
const KV_WEBAUTHN_KEY = 'sisma:webauthn_creds';
const MAX_WEBAUTHN_CREDENTIALS = 2000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const webauthnCredentials = new Map<string, StoredWebAuthnCredential>();
const pendingChallenges = new Map<string, PendingWebAuthnChallenge>();
const usedChallengeJtis = new Map<string, number>();

function loadWebAuthnCredentials(): void {
  try {
    if (!fs.existsSync(WEBAUTHN_STORE_PATH)) return;
    const raw = fs.readFileSync(WEBAUTHN_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as StoredWebAuthnCredential).id === 'string' &&
        typeof (item as StoredWebAuthnCredential).publicKeyB64 === 'string' &&
        typeof (item as StoredWebAuthnCredential).email === 'string' &&
        typeof (item as StoredWebAuthnCredential).counter === 'number'
      ) {
        const cred = item as StoredWebAuthnCredential;
        webauthnCredentials.set(cred.id, cred);
      }
    }
  } catch {
    // Ignore corrupt or unavailable temp cache
  }
}

async function syncWebAuthnCredentialsFromKv(): Promise<void> {
  if (!KV_ENABLED) return;
  const remote = await kvGet<StoredWebAuthnCredential[]>(KV_WEBAUTHN_KEY);
  if (!Array.isArray(remote)) return;
  webauthnCredentials.clear();
  for (const cred of remote) {
    if (
      cred &&
      typeof cred.id === 'string' &&
      typeof cred.publicKeyB64 === 'string' &&
      typeof cred.email === 'string' &&
      typeof cred.counter === 'number'
    ) {
      webauthnCredentials.set(cred.id, cred);
    }
  }
}

async function saveWebAuthnCredentials(): Promise<void> {
  const list = Array.from(webauthnCredentials.values());
  try {
    fs.writeFileSync(WEBAUTHN_STORE_PATH, JSON.stringify(list), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal in read-only filesystems
  }
  await kvSet(KV_WEBAUTHN_KEY, list);
}

loadWebAuthnCredentials();

function pruneExpiredChallenges(): void {
  const now = Date.now();
  for (const [id, entry] of pendingChallenges.entries()) {
    if (entry.expiresAt <= now) {
      pendingChallenges.delete(id);
    }
  }
  for (const [jti, expiresAt] of usedChallengeJtis.entries()) {
    if (expiresAt <= now) {
      usedChallengeJtis.delete(jti);
    }
  }
}

function issueChallengeToken(entry: PendingWebAuthnChallenge): string {
  pruneExpiredChallenges();
  const jti = crypto.randomBytes(16).toString('hex');
  const token = signStatelessPayload({ ...entry, jti });
  pendingChallenges.set(token, entry);
  return token;
}

function consumeChallengeToken(token: string): PendingWebAuthnChallenge | null {
  if (!token) return null;
  pruneExpiredChallenges();
  const local = pendingChallenges.get(token);
  if (local) {
    pendingChallenges.delete(token);
    if (local.expiresAt <= Date.now()) return null;
    return local;
  }
  const verified = verifyStatelessPayload<PendingWebAuthnChallenge & { jti?: string }>(token);
  if (!verified || typeof verified.challenge !== 'string' || typeof verified.expiresAt !== 'number') {
    return null;
  }
  if (verified.expiresAt <= Date.now()) return null;
  if (verified.jti) {
    if (usedChallengeJtis.has(verified.jti)) return null;
    usedChallengeJtis.set(verified.jti, verified.expiresAt);
  }
  return verified;
}

function resolveRpContext(req: Request): { rpID: string; origin: string } | null {
  const originHeader = req.get('origin');
  if (originHeader) {
    try {
      const parsed = new URL(originHeader);
      const isLocalhost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalhost)) {
        return null;
      }
      return {
        rpID: parsed.hostname.toLowerCase(),
        origin: parsed.origin,
      };
    } catch {
      return null;
    }
  }

  const hostHeader = req.get('x-forwarded-host') || req.get('host') || '';
  if (!hostHeader) return null;
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  try {
    const parsed = new URL(`${proto}://${hostHeader}`);
    return {
      rpID: parsed.hostname.toLowerCase(),
      origin: parsed.origin,
    };
  } catch {
    return null;
  }
}

// Check if a specific credentialId or email has an active server-registered passkey
app.get('/api/auth/webauthn/status', authLimiter, async (req: Request, res: Response) => {
  await syncWebAuthnCredentialsFromKv();
  const credentialId =
    typeof req.query.credentialId === 'string' ? req.query.credentialId.trim() : '';
  const email =
    typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';

  const hasCredential = credentialId ? webauthnCredentials.has(credentialId) : false;
  let emailCredentialCount = 0;
  if (email && EMAIL_RE.test(email)) {
    for (const cred of webauthnCredentials.values()) {
      if (cred.email === email) emailCredentialCount += 1;
    }
  }

  res.json({
    hasCredential,
    emailCredentialCount,
    totalRegistered: webauthnCredentials.size,
  });
});

// Step 1: Begin biometric fingerprint registration
app.post('/api/auth/webauthn/register/options', authLimiter, async (req: Request, res: Response) => {
  await syncWebAuthnCredentialsFromKv();
  const rp = resolveRpContext(req);
  if (!rp) {
    res.status(400).json({ error: 'Origin aplikasi tidak valid untuk pendaftaran sidik jari (harus HTTPS).' });
    return;
  }

  const body = req.body as {
    email?: unknown;
    displayName?: unknown;
    deviceLabel?: unknown;
  };
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const displayName =
    typeof body?.displayName === 'string' && body.displayName.trim()
      ? body.displayName.trim().slice(0, 80)
      : email;
  const deviceLabel =
    typeof body?.deviceLabel === 'string' && body.deviceLabel.trim()
      ? body.deviceLabel.trim().slice(0, 60)
      : 'Perangkat Ini';

  if (!email || email.length > 120 || !EMAIL_RE.test(email)) {
    res.status(400).json({ error: 'Masukkan email akun yang valid sebelum mendaftarkan sidik jari.' });
    return;
  }

  if (webauthnCredentials.size >= MAX_WEBAUTHN_CREDENTIALS) {
    res.status(503).json({ error: 'Kapasitas pendaftaran biometrik server penuh.' });
    return;
  }

  const excludeCredentials = Array.from(webauthnCredentials.values())
    .filter((c) => c.email === email)
    .map((c) => ({
      id: c.id,
      transports: c.transports,
    }));

  try {
    const userIdBytes = crypto.createHash('sha256').update(email).digest().subarray(0, 32);
    const options = await generateRegistrationOptions({
      rpName: 'SISMA Hijratulfata',
      rpID: rp.rpID,
      userName: email,
      userDisplayName: displayName,
      userID: new Uint8Array(userIdBytes),
      timeout: 60_000,
      attestationType: 'none',
      excludeCredentials,
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
    });

    const challengeId = issueChallengeToken({
      challenge: options.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      email,
      displayName,
      deviceLabel,
      expiresAt: Date.now() + CHALLENGE_TTL_MS,
    });

    res.json({ challengeId, options });
  } catch {
    res.status(500).json({ error: 'Gagal membuat tantangan pendaftaran sidik jari.' });
  }
});

// Step 2: Verify biometric registration & save public key
app.post('/api/auth/webauthn/register/verify', authLimiter, async (req: Request, res: Response) => {
  await syncWebAuthnCredentialsFromKv();
  const body = req.body as {
    challengeId?: unknown;
    response?: RegistrationResponseJSON;
  };
  const challengeId = typeof body?.challengeId === 'string' ? body.challengeId.trim() : '';
  const pending = consumeChallengeToken(challengeId);

  if (!pending || pending.expiresAt <= Date.now() || !pending.email) {
    res.status(400).json({ error: 'Sesi pendaftaran sidik jari sudah kedaluwarsa. Silakan ulangi.' });
    return;
  }

  if (!body?.response || typeof body.response !== 'object') {
    res.status(400).json({ error: 'Respons kredensial biometrik tidak valid.' });
    return;
  }

  try {
    const verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: pending.challenge,
      expectedOrigin: pending.expectedOrigin,
      expectedRPID: pending.expectedRPID,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      res.status(400).json({ error: 'Verifikasi sidik jari gagal. Coba lagi.' });
      return;
    }

    const { credential } = verification.registrationInfo;
    const stored: StoredWebAuthnCredential = {
      id: credential.id,
      publicKeyB64: Buffer.from(credential.publicKey).toString('base64'),
      counter: credential.counter,
      transports: credential.transports as AuthenticatorTransport[] | undefined,
      email: pending.email,
      displayName: pending.displayName || pending.email,
      deviceLabel: pending.deviceLabel || 'Perangkat Ini',
      createdAt: new Date().toISOString(),
    };

    webauthnCredentials.set(stored.id, stored);
    await saveWebAuthnCredentials();
    recordAccessLogEvent({
      req,
      email: stored.email,
      memberName: stored.displayName,
      eventType: 'KEAMANAN',
      method: 'Sidik Jari',
      module: 'Autentikasi',
      summary: `Mengaktifkan autentikasi biometrik / sidik jari (${stored.deviceLabel})`,
    });

    res.json({
      verified: true,
      credentialId: stored.id,
      email: stored.email,
      displayName: stored.displayName,
      createdAt: stored.createdAt,
    });
  } catch {
    res.status(400).json({ error: 'Gagal memverifikasi data sidik jari dari perangkat.' });
  }
});

// Step 3: Begin biometric fingerprint login
app.post('/api/auth/webauthn/login/options', authLimiter, async (req: Request, res: Response) => {
  await syncWebAuthnCredentialsFromKv();
  const rp = resolveRpContext(req);
  if (!rp) {
    res.status(400).json({ error: 'Origin aplikasi tidak valid untuk login sidik jari (harus HTTPS).' });
    return;
  }

  const body = req.body as { email?: unknown; credentialId?: unknown };
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const credentialId = typeof body?.credentialId === 'string' ? body.credentialId.trim() : '';

  let matchingCreds: StoredWebAuthnCredential[] = [];
  if (credentialId && webauthnCredentials.has(credentialId)) {
    matchingCreds = [webauthnCredentials.get(credentialId)!];
  } else if (email && EMAIL_RE.test(email)) {
    matchingCreds = Array.from(webauthnCredentials.values()).filter((c) => c.email === email);
  }

  if (matchingCreds.length === 0) {
    res.status(404).json({
      code: 'NO_CREDENTIAL',
      error: 'Sidik jari belum terdaftar untuk perangkat atau akun ini.',
    });
    return;
  }

  try {
    const options = await generateAuthenticationOptions({
      rpID: rp.rpID,
      timeout: 60_000,
      userVerification: 'required',
      allowCredentials: matchingCreds.map((c) => ({
        id: c.id,
        transports: c.transports,
      })),
    });

    const challengeId = issueChallengeToken({
      challenge: options.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      expiresAt: Date.now() + CHALLENGE_TTL_MS,
    });

    res.json({ challengeId, options });
  } catch {
    res.status(500).json({ error: 'Gagal memulai verifikasi sidik jari.' });
  }
});

// Step 4: Verify biometric login assertion cryptographically
app.post('/api/auth/webauthn/login/verify', authLimiter, async (req: Request, res: Response) => {
  await syncWebAuthnCredentialsFromKv();
  const body = req.body as {
    challengeId?: unknown;
    response?: AuthenticationResponseJSON;
    platform?: unknown;
  };
  const clientPlatformHint = body?.platform;
  const challengeId = typeof body?.challengeId === 'string' ? body.challengeId.trim() : '';
  const pending = consumeChallengeToken(challengeId);

  if (!pending || pending.expiresAt <= Date.now()) {
    res.status(400).json({ error: 'Sesi verifikasi sidik jari sudah kedaluwarsa. Coba lagi.' });
    return;
  }

  if (!body?.response || typeof body.response !== 'object' || typeof body.response.id !== 'string') {
    res.status(400).json({ error: 'Respons autentikasi sidik jari tidak valid.' });
    return;
  }

  const stored = webauthnCredentials.get(body.response.id);
  if (!stored) {
    res.status(404).json({
      code: 'NO_CREDENTIAL',
      error: 'Sidik jari tidak ditemukan di server. Silakan daftarkan ulang.',
    });
    return;
  }

  try {
    const verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: pending.challenge,
      expectedOrigin: pending.expectedOrigin,
      expectedRPID: pending.expectedRPID,
      requireUserVerification: true,
      credential: {
        id: stored.id,
        publicKey: new Uint8Array(Buffer.from(stored.publicKeyB64, 'base64')),
        counter: stored.counter,
        transports: stored.transports,
      },
    });

    if (!verification.verified) {
      res.status(401).json({ error: 'Sidik jari tidak cocok atau gagal diverifikasi.' });
      return;
    }

    stored.counter = verification.authenticationInfo.newCounter;
    webauthnCredentials.set(stored.id, stored);
    await Promise.all([
      ensureVapidKeysSyncedFromKv(),
      syncAppAdminEmailFromStorage(15_000),
      saveWebAuthnCredentials(),
      syncSharedStateFromKv(),
    ]);

    const normEmail = stored.email.trim().toLowerCase();
    const isAdminBio = isConfiguredAdminEmailAlias(normEmail);
    const matchedBioMember = findSharedMemberByIdentity({
      email: normEmail,
      name: stored.displayName,
    });
    const canonicalBioEmail = isAdminBio
      ? getEffectiveAppAdminEmail()
      : matchedBioMember?.email || normEmail;
    const bioToken = isAdminBio
      ? issueAppAdminSessionToken(canonicalBioEmail)
      : issueManagerSessionToken(canonicalBioEmail, {
          memberId: matchedBioMember?.id,
          name: matchedBioMember?.name || stored.displayName,
          position: matchedBioMember?.position || 'Anggota Majlis',
        });
    if (bioToken) {
      setSessionCookie(req, res, bioToken);
    }
    const bioEmailOut = isAdminBio ? canonicalBioEmail : matchedBioMember?.email || stored.email;
    const bioNameOut = matchedBioMember?.name || stored.displayName;
    const visitToken = issueMemberVisitToken(bioEmailOut, bioNameOut);
    setMemberVisitCookie(req, res, visitToken);
    recordAccessLogEvent({
      req,
      email: bioEmailOut,
      memberName: bioNameOut,
      position: isAdminBio ? 'Administrator' : matchedBioMember?.position,
      eventType: 'MASUK',
      method: 'Sidik Jari',
      platformHint: clientPlatformHint,
      forceAdminFlag: isAdminBio,
      module: 'Autentikasi',
      summary: 'Berhasil masuk menggunakan sidik jari (WebAuthn)',
    });

    res.json({
      verified: true,
      credentialId: stored.id,
      email: bioEmailOut,
      displayName: bioNameOut,
      ...(bioToken ? { token: bioToken } : {}),
      visitToken,
    });
  } catch {
    res.status(401).json({ error: 'Verifikasi sidik jari gagal. Coba lagi atau masuk dengan email & kata sandi.' });
  }
});

// Remove a registered biometric credential for this device
app.post('/api/auth/webauthn/remove', authLimiter, async (req: Request, res: Response) => {
  await syncWebAuthnCredentialsFromKv();
  const body = req.body as { credentialId?: unknown; email?: unknown };
  const credentialId = typeof body?.credentialId === 'string' ? body.credentialId.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (!credentialId || !email) {
    res.status(400).json({ error: 'Data kredensial tidak lengkap.' });
    return;
  }

  const existing = webauthnCredentials.get(credentialId);
  if (existing && existing.email === email) {
    webauthnCredentials.delete(credentialId);
    await saveWebAuthnCredentials();
  }

  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Native Android BiometricPrompt Credentials (Server-Verified Device Tokens)
// ---------------------------------------------------------------------------
interface StoredNativeBiometricCredential {
  id: string;
  email: string;
  displayName: string;
  secretHash: string; // sha256 hex of opaque random secret held inside Android private prefs
  deviceLabel: string;
  createdAt: string;
}

const NATIVE_BIO_STORE_PATH = resolveServerDataFile('sisma-native-biometric-creds.json');
const KV_NATIVE_BIO_KEY = 'sisma:native_bio_creds';
const NATIVE_BIO_TOKEN_TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 days
const nativeBiometricCredentials = new Map<string, StoredNativeBiometricCredential>();
const revokedNativeBioIds = new Set<string>();

interface NativeBiometricTokenPayload {
  kind?: string;
  cid?: string;
  email?: string;
  displayName?: string;
  iat?: number;
  exp?: number;
}

function signNativeBiometricToken(params: {
  credentialId: string;
  email: string;
  displayName: string;
  iatMs: number;
}): string {
  return signStatelessPayload(
    {
      kind: 'sisma-native-bio',
      cid: params.credentialId,
      email: params.email.trim().toLowerCase(),
      displayName: params.displayName.trim().slice(0, 120),
      iat: params.iatMs,
      exp: params.iatMs + NATIVE_BIO_TOKEN_TTL_MS,
    },
    `${getStatelessSigningKey()}:native-bio:${getAppAdminTokenNamespace()}`
  );
}

function verifyNativeBiometricToken(token: string): NativeBiometricTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > 2048 || !trimmed.includes('.')) return null;
  const signingKeys = getCandidateStatelessSigningKeys();
  const ns = getAppAdminTokenNamespace();
  for (const key of signingKeys) {
    const parsed = verifyStatelessPayload<NativeBiometricTokenPayload>(
      trimmed,
      `${key}:native-bio:${ns}`
    );
    if (
      parsed &&
      parsed.kind === 'sisma-native-bio' &&
      typeof parsed.cid === 'string' &&
      parsed.cid.length > 0 &&
      typeof parsed.email === 'string' &&
      parsed.email.includes('@') &&
      typeof parsed.exp === 'number' &&
      parsed.exp > Date.now()
    ) {
      return parsed;
    }
  }
  return null;
}

function hashNativeBioSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

function loadNativeBiometricCredentials(): void {
  try {
    if (!fs.existsSync(NATIVE_BIO_STORE_PATH)) return;
    const raw = fs.readFileSync(NATIVE_BIO_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as StoredNativeBiometricCredential).id === 'string' &&
        typeof (item as StoredNativeBiometricCredential).email === 'string' &&
        typeof (item as StoredNativeBiometricCredential).secretHash === 'string'
      ) {
        const cred = item as StoredNativeBiometricCredential;
        nativeBiometricCredentials.set(cred.id, cred);
      }
    }
  } catch {
    // Ignore corrupt or unavailable temp cache
  }
}

async function syncNativeBiometricCredentialsFromKv(): Promise<void> {
  if (!KV_ENABLED) return;
  const remote = await kvGet<StoredNativeBiometricCredential[]>(KV_NATIVE_BIO_KEY);
  if (!Array.isArray(remote)) return;
  nativeBiometricCredentials.clear();
  for (const cred of remote) {
    if (
      cred &&
      typeof cred.id === 'string' &&
      typeof cred.email === 'string' &&
      typeof cred.secretHash === 'string'
    ) {
      nativeBiometricCredentials.set(cred.id, cred);
    }
  }
}

async function saveNativeBiometricCredentials(): Promise<void> {
  const list = Array.from(nativeBiometricCredentials.values());
  try {
    fs.writeFileSync(NATIVE_BIO_STORE_PATH, JSON.stringify(list), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal on read-only filesystems
  }
  await kvSet(KV_NATIVE_BIO_KEY, list);
}

loadNativeBiometricCredentials();

app.get('/api/auth/native-biometric/status', authLimiter, async (req: Request, res: Response) => {
  await syncNativeBiometricCredentialsFromKv();
  const credentialId = typeof req.query.credentialId === 'string' ? req.query.credentialId.trim() : '';
  const email = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
  if (!credentialId || revokedNativeBioIds.has(credentialId)) {
    res.json({ hasCredential: false });
    return;
  }
  // Stateless signed native biometric credentials stay valid across serverless instances
  if (credentialId.startsWith('nbs_')) {
    res.json({ hasCredential: true });
    return;
  }
  const existing = nativeBiometricCredentials.get(credentialId);
  const hasCredential = Boolean(existing && (!email || existing.email === email));
  res.json({ hasCredential });
});

app.post('/api/auth/native-biometric/register', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncAppAdminEmailFromStorage(15_000),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(),
    syncNativeBiometricCredentialsFromKv(),
  ]);

  const body = req.body as {
    email?: unknown;
    password?: unknown;
    displayName?: unknown;
    deviceLabel?: unknown;
    visitToken?: unknown;
    platform?: unknown;
  };
  const rawEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const deviceLabel =
    typeof body?.deviceLabel === 'string' && body.deviceLabel.trim()
      ? body.deviceLabel.trim().slice(0, 80)
      : 'HP Android';

  if (!rawEmail || !EMAIL_RE.test(rawEmail)) {
    res.status(400).json({ error: 'Email akun tidak valid.' });
    return;
  }

  let verifiedEmail = '';
  let verifiedName = '';

  // Option 1: Verify directly with password (used from LoginView enrollment modal)
  if (password) {
    if (isConfiguredAdminEmailAlias(rawEmail)) {
      if (!verifyPasscodeFlexible(password, activeAppAdminHash)) {
        res.status(401).json({ error: 'Kata sandi administrator tidak sesuai.' });
        return;
      }
      verifiedEmail = getEffectiveAppAdminEmail();
      verifiedName = 'Administrator';
    } else {
      const candidates = resolveCandidateEmailsForLogin(rawEmail);
      for (const candidate of candidates) {
        const storedCred = memberCredentials.get(candidate);
        if (!storedCred || storedCred.mustReregister || !storedCred.passwordHash) continue;
        if (verifyPasscodeFlexible(password, storedCred.passwordHash)) {
          verifiedEmail = candidate;
          verifiedName = storedCred.memberName || '';
          break;
        }
      }
      if (!verifiedEmail) {
        res.status(401).json({ error: 'Email atau kata sandi tidak sesuai.' });
        return;
      }
    }
  } else {
    // Option 2: Verify via active session token or visit token matching the email (SettingsView)
    const token = extractRequestAuthToken(req, true);
    if (token) {
      const adminPayload = verifyAppAdminSessionPayload(token);
      if (adminPayload) {
        verifiedEmail = adminPayload.email || getEffectiveAppAdminEmail();
        verifiedName = 'Administrator';
      } else {
        const managerPayload = verifyManagerSessionPayload(token);
        if (managerPayload?.email) {
          verifiedEmail = managerPayload.email.trim().toLowerCase();
          verifiedName = managerPayload.name || '';
        } else {
          const verifiedFb = await resolveVerifiedFirebaseBearer(token);
          if (verifiedFb?.email) {
            verifiedEmail = verifiedFb.email.trim().toLowerCase();
          }
        }
      }
    }
    if (!verifiedEmail) {
      const visitTokenCandidate =
        (typeof body?.visitToken === 'string' ? body.visitToken.trim() : '') ||
        (typeof req.headers['x-sisma-visit-token'] === 'string'
          ? req.headers['x-sisma-visit-token'].trim()
          : '') ||
        getCookieValue(req, VISIT_COOKIE_NAME) ||
        '';
      const verifiedVisit = visitTokenCandidate ? verifyMemberVisitToken(visitTokenCandidate) : null;
      if (verifiedVisit?.email) {
        verifiedEmail = verifiedVisit.email.trim().toLowerCase();
        verifiedName = (verifiedVisit.name || '').trim();
      }
    }
    if (!verifiedEmail) {
      res.status(401).json({
        error: 'Sesi login tidak ditemukan. Masukkan kata sandi untuk mendaftarkan sidik jari.',
      });
      return;
    }
  }

  const isAdminBio = isConfiguredAdminEmailAlias(verifiedEmail);
  const matchedMember = findSharedMemberByIdentity({
    email: verifiedEmail,
    name:
      verifiedName ||
      (typeof body?.displayName === 'string' ? body.displayName.trim() : ''),
  });
  const canonicalEmail = isAdminBio
    ? getEffectiveAppAdminEmail()
    : matchedMember?.email || verifiedEmail;
  const displayName = isAdminBio
    ? 'Administrator'
    : matchedMember?.name ||
      verifiedName ||
      (typeof body?.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 120)
        : canonicalEmail);

  const iatMs = Date.now();
  const createdAt = new Date(iatMs).toISOString();
  const credentialId = `nbs_${crypto.randomBytes(14).toString('base64url')}`;
  const secret = signNativeBiometricToken({
    credentialId,
    email: canonicalEmail,
    displayName,
    iatMs,
  });

  revokedNativeBioIds.delete(credentialId);
  nativeBiometricCredentials.set(credentialId, {
    id: credentialId,
    email: canonicalEmail,
    displayName,
    secretHash: hashNativeBioSecret(secret),
    deviceLabel,
    createdAt,
  });
  await saveNativeBiometricCredentials();

  const bioToken = isAdminBio
    ? issueAppAdminSessionToken(canonicalEmail)
    : issueManagerSessionToken(canonicalEmail, {
        memberId: matchedMember?.id,
        name: displayName,
        position: matchedMember?.position || 'Anggota Majlis',
      });
  if (bioToken) {
    setSessionCookie(req, res, bioToken);
  }
  const visitToken = issueMemberVisitToken(canonicalEmail, displayName);
  setMemberVisitCookie(req, res, visitToken);
  recordAccessLogEvent({
    req,
    email: canonicalEmail,
    memberName: displayName,
    position: isAdminBio ? 'Administrator' : matchedMember?.position,
    eventType: 'KEAMANAN',
    method: 'Sidik Jari',
    platformHint: body?.platform,
    forceAdminFlag: isAdminBio,
    module: 'Autentikasi',
    summary: `Mengaktifkan sidik jari perangkat Android (${deviceLabel})`,
  });

  res.json({
    ok: true,
    credentialId,
    secret,
    email: canonicalEmail,
    displayName,
    createdAt,
    isAdmin: isAdminBio,
    position: isAdminBio ? 'Administrator' : matchedMember?.position || 'Anggota Majlis',
    ...(bioToken ? { token: bioToken } : {}),
    visitToken,
  });
});

app.post('/api/auth/native-biometric/login', authLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    ensureVapidKeysSyncedFromKv(),
    syncAppAdminEmailFromStorage(15_000),
    syncSharedStateFromKv(),
    syncNativeBiometricCredentialsFromKv(),
  ]);

  const body = req.body as {
    credentialId?: unknown;
    secret?: unknown;
    platform?: unknown;
  };
  const credentialId = typeof body?.credentialId === 'string' ? body.credentialId.trim() : '';
  const secret = typeof body?.secret === 'string' ? body.secret.trim() : '';
  if (!credentialId || !secret) {
    res.status(400).json({ error: 'Data sidik jari tidak lengkap.' });
    return;
  }

  if (revokedNativeBioIds.has(credentialId)) {
    res.status(404).json({
      code: 'NO_CREDENTIAL',
      error: 'Data sidik jari sudah dihapus. Silakan daftarkan ulang.',
    });
    return;
  }

  let verifiedEmail = '';
  let verifiedDisplayName = '';

  // Primary: Stateless HMAC-signed token verification (works across Vercel serverless cold starts)
  const statelessPayload = verifyNativeBiometricToken(secret);
  if (statelessPayload && statelessPayload.cid === credentialId && statelessPayload.email) {
    const issuedIso = new Date(
      typeof statelessPayload.iat === 'number' ? statelessPayload.iat : 0
    ).toISOString();
    if (
      hasNewerApprovedResetForMember(
        statelessPayload.email,
        statelessPayload.displayName,
        issuedIso
      )
    ) {
      res.status(401).json({
        code: 'NO_CREDENTIAL',
        error: 'Password akun Anda telah direset. Silakan daftarkan ulang sidik jari.',
      });
      return;
    }
    verifiedEmail = statelessPayload.email.trim().toLowerCase();
    verifiedDisplayName = (statelessPayload.displayName || '').trim();
  } else {
    // Fallback: Legacy stateful record stored in memory/tmp
    const stored = nativeBiometricCredentials.get(credentialId);
    if (!stored) {
      res.status(404).json({
        code: 'NO_CREDENTIAL',
        error: 'Data sidik jari tidak ditemukan di server. Silakan daftarkan ulang.',
      });
      return;
    }

    const expectedBuf = Buffer.from(stored.secretHash, 'hex');
    const providedBuf = Buffer.from(hashNativeBioSecret(secret), 'hex');
    if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      res.status(401).json({
        code: 'NO_CREDENTIAL',
        error: 'Kredensial sidik jari tidak cocok. Silakan daftarkan ulang.',
      });
      return;
    }
    verifiedEmail = stored.email.trim().toLowerCase();
    verifiedDisplayName = stored.displayName;
  }

  const isAdminBio = isConfiguredAdminEmailAlias(verifiedEmail);
  const matchedMember = findSharedMemberByIdentity({
    email: verifiedEmail,
    name: verifiedDisplayName,
  });
  const canonicalEmail = isAdminBio
    ? getEffectiveAppAdminEmail()
    : matchedMember?.email || verifiedEmail;
  const displayName = isAdminBio
    ? 'Administrator'
    : matchedMember?.name || verifiedDisplayName || canonicalEmail;
  const bioToken = isAdminBio
    ? issueAppAdminSessionToken(canonicalEmail)
    : issueManagerSessionToken(canonicalEmail, {
        memberId: matchedMember?.id,
        name: displayName,
        position: matchedMember?.position || 'Anggota Majlis',
      });
  if (bioToken) {
    setSessionCookie(req, res, bioToken);
  }
  const visitToken = issueMemberVisitToken(canonicalEmail, displayName);
  setMemberVisitCookie(req, res, visitToken);
  recordAccessLogEvent({
    req,
    email: canonicalEmail,
    memberName: displayName,
    position: isAdminBio ? 'Administrator' : matchedMember?.position,
    eventType: 'MASUK',
    method: 'Sidik Jari',
    platformHint: body?.platform,
    forceAdminFlag: isAdminBio,
    module: 'Autentikasi',
    summary: 'Berhasil masuk menggunakan sidik jari Android',
  });

  res.json({
    ok: true,
    credentialId,
    email: canonicalEmail,
    displayName,
    isAdmin: isAdminBio,
    position: isAdminBio ? 'Administrator' : matchedMember?.position || 'Anggota Majlis',
    ...(bioToken ? { token: bioToken } : {}),
    visitToken,
  });
});

app.post('/api/auth/native-biometric/remove', authLimiter, async (req: Request, res: Response) => {
  await syncNativeBiometricCredentialsFromKv();
  const body = req.body as { credentialId?: unknown; email?: unknown };
  const credentialId = typeof body?.credentialId === 'string' ? body.credentialId.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (credentialId) {
    revokedNativeBioIds.add(credentialId);
    const existing = nativeBiometricCredentials.get(credentialId);
    if (existing && (!email || existing.email === email)) {
      nativeBiometricCredentials.delete(credentialId);
      await saveNativeBiometricCredentials();
    }
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Real-Time Multi-User Shared State Store (WebSocket + SSE + REST)
// ---------------------------------------------------------------------------
interface SharedOrganizationMeta {
  organizationName: string;
  period: string;
  adminName?: string;
  adminRole?: string;
  adminEmail?: string;
  adminAvatarUrl?: string;
}

interface SharedSismaData {
  activities: unknown[];
  members: unknown[];
  assets: unknown[];
  visitors: unknown[];
  arisan: {
    currentRound: number;
    periodLabel: string;
    contributionAmount: number;
    participants: unknown[];
    expenses?: unknown[];
  };
  sekretarisDocs?: unknown[];
  bendaharaUtamaRecords?: unknown[];
  bendaharaKegiatanRecords?: unknown[];
  paymentSubmissions?: unknown[];
  supportTickets?: unknown[];
  passwordResetRequests?: unknown[];
  qosidahItems?: unknown[];
  auditLogs?: unknown[];
  organization?: SharedOrganizationMeta;
  userAvatars?: Record<string, string>;
}

interface StoredSharedState {
  version: number;
  updatedAt: string;
  data: SharedSismaData;
  tombstones?: Record<string, Record<string, number>>;
}

const SHARED_STATE_FILE = resolveServerDataFile('sisma-shared-state.json');
const KV_SHARED_STATE_KEY = 'sisma:shared_state';
const MAX_COLLECTION_ITEMS = 5000;
const MAX_WS_CLIENTS = 2000;
const MAX_SSE_CLIENTS = 2000;

function isValidSharedData(raw: unknown): raw is SharedSismaData {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Record<string, unknown>;
  if (
    !Array.isArray(candidate.activities) ||
    !Array.isArray(candidate.members) ||
    !Array.isArray(candidate.assets) ||
    !Array.isArray(candidate.visitors)
  ) {
    return false;
  }
  if (
    candidate.activities.length > MAX_COLLECTION_ITEMS ||
    candidate.members.length > MAX_COLLECTION_ITEMS ||
    candidate.assets.length > MAX_COLLECTION_ITEMS ||
    candidate.visitors.length > MAX_COLLECTION_ITEMS
  ) {
    return false;
  }
  if (!candidate.arisan || typeof candidate.arisan !== 'object') return false;
  const arisan = candidate.arisan as Record<string, unknown>;
  if (
    typeof arisan.currentRound !== 'number' ||
    typeof arisan.periodLabel !== 'string' ||
    typeof arisan.contributionAmount !== 'number' ||
    !Array.isArray(arisan.participants) ||
    arisan.participants.length > MAX_COLLECTION_ITEMS
  ) {
    return false;
  }
  if (
    arisan.expenses !== undefined &&
    (!Array.isArray(arisan.expenses) || arisan.expenses.length > MAX_COLLECTION_ITEMS)
  ) {
    return false;
  }
  if (
    candidate.sekretarisDocs !== undefined &&
    (!Array.isArray(candidate.sekretarisDocs) || candidate.sekretarisDocs.length > MAX_COLLECTION_ITEMS)
  ) {
    return false;
  }
  if (
    candidate.bendaharaUtamaRecords !== undefined &&
    (!Array.isArray(candidate.bendaharaUtamaRecords) ||
      candidate.bendaharaUtamaRecords.length > MAX_COLLECTION_ITEMS)
  ) {
    return false;
  }
  if (
    candidate.bendaharaKegiatanRecords !== undefined &&
    (!Array.isArray(candidate.bendaharaKegiatanRecords) ||
      candidate.bendaharaKegiatanRecords.length > MAX_COLLECTION_ITEMS)
  ) {
    return false;
  }
  if (
    candidate.paymentSubmissions !== undefined &&
    (!Array.isArray(candidate.paymentSubmissions) || candidate.paymentSubmissions.length > 500)
  ) {
    return false;
  }
  if (
    candidate.supportTickets !== undefined &&
    (!Array.isArray(candidate.supportTickets) || candidate.supportTickets.length > 500)
  ) {
    return false;
  }
  if (
    candidate.passwordResetRequests !== undefined &&
    (!Array.isArray(candidate.passwordResetRequests) ||
      candidate.passwordResetRequests.length > 500)
  ) {
    return false;
  }
  if (
    candidate.qosidahItems !== undefined &&
    (!Array.isArray(candidate.qosidahItems) || candidate.qosidahItems.length > 500)
  ) {
    return false;
  }
  if (
    candidate.auditLogs !== undefined &&
    (!Array.isArray(candidate.auditLogs) || candidate.auditLogs.length > 500)
  ) {
    return false;
  }
  if (candidate.organization !== undefined) {
    if (!candidate.organization || typeof candidate.organization !== 'object') {
      return false;
    }
    const org = candidate.organization as Record<string, unknown>;
    if (
      typeof org.organizationName !== 'string' ||
      typeof org.period !== 'string' ||
      org.organizationName.length > 160 ||
      org.period.length > 60
    ) {
      return false;
    }
    if (
      (org.adminName !== undefined &&
        (typeof org.adminName !== 'string' || org.adminName.length > 120)) ||
      (org.adminRole !== undefined &&
        (typeof org.adminRole !== 'string' || org.adminRole.length > 120)) ||
      (org.adminEmail !== undefined &&
        (typeof org.adminEmail !== 'string' || org.adminEmail.length > 160)) ||
      (org.adminAvatarUrl !== undefined &&
        (typeof org.adminAvatarUrl !== 'string' || org.adminAvatarUrl.length > 250_000))
    ) {
      return false;
    }
  }
  if (candidate.userAvatars !== undefined) {
    if (
      !candidate.userAvatars ||
      typeof candidate.userAvatars !== 'object' ||
      Array.isArray(candidate.userAvatars)
    ) {
      return false;
    }
    const entries = Object.entries(candidate.userAvatars as Record<string, unknown>);
    if (entries.length > 300) return false;
    for (const [k, v] of entries) {
      if (k.length > 160 || typeof v !== 'string' || v.length > 250_000) {
        return false;
      }
    }
  }
  return true;
}

interface EncryptedDiskEnvelope {
  v: 1;
  alg: 'AES-256-GCM';
  iv: string;
  tag: string;
  ct: string;
}

function getSharedStateEncryptionKey(): Buffer {
  const seed =
    process.env.SISMA_ENCRYPTION_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    process.env.VAPID_PRIVATE_KEY?.trim() ||
    process.env.PUSH_ADMIN_PASSCODE?.trim() ||
    DEFAULT_APP_ADMIN_HASH.hash;
  return crypto
    .createHash('sha256')
    .update(`sisma-shared-state-aes256-gcm-v1:${seed}`)
    .digest();
}

function encryptSharedStateJson(plaintext: string): string {
  const key = getSharedStateEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope: EncryptedDiskEnvelope = {
    v: 1,
    alg: 'AES-256-GCM',
    iv: iv.toString('base64url'),
    tag: tag.toString('base64url'),
    ct: encrypted.toString('base64url'),
  };
  return JSON.stringify(envelope);
}

function decryptSharedStateEnvelope(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const env = raw as Partial<EncryptedDiskEnvelope>;
  if (
    env.v !== 1 ||
    env.alg !== 'AES-256-GCM' ||
    typeof env.iv !== 'string' ||
    typeof env.tag !== 'string' ||
    typeof env.ct !== 'string'
  ) {
    return null;
  }
  const iv = Buffer.from(env.iv, 'base64url');
  const tag = Buffer.from(env.tag, 'base64url');
  const ct = Buffer.from(env.ct, 'base64url');
  if (iv.length !== 12 || tag.length !== 16 || ct.length === 0) return null;
  const key = getSharedStateEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

function loadSharedState(): { snapshot: StoredSharedState; wasPlaintext: boolean } | null {
  try {
    if (!fs.existsSync(SHARED_STATE_FILE)) return null;
    const raw = fs.readFileSync(SHARED_STATE_FILE, 'utf8');
    let parsedRaw = JSON.parse(raw) as unknown;
    let wasPlaintext = true;
    const decryptedJson = decryptSharedStateEnvelope(parsedRaw);
    if (decryptedJson !== null) {
      wasPlaintext = false;
      parsedRaw = JSON.parse(decryptedJson) as unknown;
    }
    const parsed = parsedRaw as Partial<StoredSharedState>;
    if (
      typeof parsed.version === 'number' &&
      parsed.version >= 1 &&
      typeof parsed.updatedAt === 'string' &&
      isValidSharedData(parsed.data)
    ) {
      return {
        wasPlaintext,
        snapshot: {
          version: parsed.version,
          updatedAt: parsed.updatedAt,
          data: parsed.data,
          ...(parsed.tombstones && typeof parsed.tombstones === 'object'
            ? { tombstones: parsed.tombstones }
            : {}),
        },
      };
    }
  } catch {
    // Ignore corrupted state file and allow clean re-seed
  }
  return null;
}

const LEGACY_DEMO_ACTIVITY_TITLES: Record<string, string> = {
  '69276': "Rutinan Pembacaan Maulid Simtudduror & Ta'lim Mingguan",
  '69277': 'Latihan Gabungan Tim Hadrah Hijratulfata',
  '69278': 'Peminjaman Sound System & Karpet Majlis untuk Pengajian Wilayah',
  '69279': 'Penyaluran Infaq Jumat & Santunan Anak Yatim Bulanan',
  '69280': 'Rapat Koordinasi Pengurus & Penjadwalan Safari Maulid',
};

const LEGACY_DEMO_BENDAHARA_UTAMA_TITLES: Record<string, string> = {
  'BU-001': 'Infaq Kotak Amal Rutinan Malam Jumat',
  'BU-002': 'Pembayaran Listrik Sekretariat & Perawatan Sound',
};

const LEGACY_DEMO_BENDAHARA_KEGIATAN_TITLES: Record<string, string> = {
  'BK-001': 'Penerimaan Dana Kas & Infaq Jamaah Rutinan',
  'BK-002': 'Konsumsi Jamaah, Air Mineral & Bukhur Majlis',
  'BK-003': 'Penyaluran Paket Santunan 18 Anak Yatim Binaan',
};

function stripLegacyDemoRecordsFromSharedState(
  snapshot: StoredSharedState
): { snapshot: StoredSharedState; changed: boolean } {
  const now = Date.now();
  const data = snapshot.data;
  const tombstones: Record<string, Record<string, number>> = {
    ...(snapshot.tombstones || {}),
  };
  let changed = false;

  const filterList = (
    list: unknown,
    titlesMap: Record<string, string>,
    tombstoneSection: string
  ) => {
    if (!Array.isArray(list)) return list;
    const removedIds: string[] = [];
    const nextList = list.filter((entry) => {
      if (!entry || typeof entry !== 'object') return true;
      const rec = entry as { id?: unknown; title?: unknown };
      const id = typeof rec.id === 'string' ? rec.id.trim() : '';
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      if (id && title && titlesMap[id] === title) {
        removedIds.push(id);
        return false;
      }
      return true;
    });
    if (removedIds.length > 0) {
      changed = true;
      const sectionMap = { ...(tombstones[tombstoneSection] || {}) };
      for (const id of removedIds) sectionMap[id] = now;
      tombstones[tombstoneSection] = sectionMap;
    }
    return nextList;
  };

  const nextActivities = filterList(
    data.activities,
    LEGACY_DEMO_ACTIVITY_TITLES,
    'activities'
  ) as SharedSismaData['activities'];
  const nextBU = filterList(
    data.bendaharaUtamaRecords,
    LEGACY_DEMO_BENDAHARA_UTAMA_TITLES,
    'bendaharaUtamaRecords'
  ) as SharedSismaData['bendaharaUtamaRecords'];
  const nextBK = filterList(
    data.bendaharaKegiatanRecords,
    LEGACY_DEMO_BENDAHARA_KEGIATAN_TITLES,
    'bendaharaKegiatanRecords'
  ) as SharedSismaData['bendaharaKegiatanRecords'];

  if (!changed) {
    return { snapshot, changed: false };
  }

  return {
    changed: true,
    snapshot: {
      version: snapshot.version + 1,
      updatedAt: new Date(now).toISOString(),
      tombstones,
      data: {
        ...data,
        activities: nextActivities,
        bendaharaUtamaRecords: nextBU,
        bendaharaKegiatanRecords: nextBK,
      },
    },
  };
}

const rawLoadedSharedStateResult = loadSharedState();
const cleanedLoadedSharedState = rawLoadedSharedStateResult
  ? stripLegacyDemoRecordsFromSharedState(rawLoadedSharedStateResult.snapshot)
  : null;
let sharedState: StoredSharedState | null = cleanedLoadedSharedState?.snapshot || null;
if (
  sharedState &&
  (cleanedLoadedSharedState?.changed || rawLoadedSharedStateResult?.wasPlaintext)
) {
  writeSharedStateToDisk(sharedState);
}
let lastFirestoreSharedStateSyncAt = 0;
let lastSharedStateCloudPersistOk: boolean | null = null;

function writeSharedStateToDisk(snapshot: StoredSharedState): void {
  try {
    const tmpFile = `${SHARED_STATE_FILE}.tmp.${process.pid}.${Date.now()}`;
    const encryptedPayload = encryptSharedStateJson(JSON.stringify(snapshot));
    fs.writeFileSync(tmpFile, encryptedPayload, { mode: 0o600 });
    fs.renameSync(tmpFile, SHARED_STATE_FILE);
  } catch {
    // Ignore ephemeral filesystem write errors
  }
}

function buildFirestoreSafeSharedStateJson(snapshot: StoredSharedState): string {
  const full = JSON.stringify(snapshot);
  if (full.length <= 850_000) return full;

  // Strip heavy inline base64 proof images from older payment submissions first
  const slimSubmissions = Array.isArray(snapshot.data.paymentSubmissions)
    ? snapshot.data.paymentSubmissions.map((item) => {
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          if (typeof rec.proofDataUrl === 'string' && rec.proofDataUrl.startsWith('data:')) {
            return { ...rec, proofDataUrl: '' };
          }
        }
        return item;
      })
    : snapshot.data.paymentSubmissions;

  const slimQosidah = Array.isArray(snapshot.data.qosidahItems)
    ? snapshot.data.qosidahItems.map((item) => {
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          if (typeof rec.dataUrl === 'string' && rec.dataUrl.startsWith('data:')) {
            const copy = { ...rec };
            delete copy.dataUrl;
            return copy;
          }
        }
        return item;
      })
    : snapshot.data.qosidahItems;

  const slimSnapshot: StoredSharedState = {
    ...snapshot,
    data: {
      ...snapshot.data,
      paymentSubmissions: slimSubmissions,
      ...(slimQosidah !== undefined ? { qosidahItems: slimQosidah } : {}),
    },
  };
  const slimJson = JSON.stringify(slimSnapshot);
  if (slimJson.length <= 850_000) return slimJson;

  // Second fallback: omit inline base64 avatars from Firestore backup copy while keeping core data intact
  const slimAvatars: Record<string, string> = {};
  if (snapshot.data.userAvatars) {
    for (const [k, v] of Object.entries(snapshot.data.userAvatars)) {
      if (typeof v === 'string' && !v.startsWith('data:') && v.length <= 512) {
        slimAvatars[k] = v;
      }
    }
  }
  const slimOrg = snapshot.data.organization
    ? {
        ...snapshot.data.organization,
        ...(typeof snapshot.data.organization.adminAvatarUrl === 'string' &&
        snapshot.data.organization.adminAvatarUrl.startsWith('data:')
          ? { adminAvatarUrl: '' }
          : {}),
      }
    : undefined;

  const slimFinal: StoredSharedState = {
    ...slimSnapshot,
    data: {
      ...slimSnapshot.data,
      ...(slimOrg ? { organization: slimOrg } : {}),
      ...(Object.keys(slimAvatars).length > 0 ? { userAvatars: slimAvatars } : { userAvatars: undefined }),
    },
  };
  const slimFinalJson = JSON.stringify(slimFinal);
  if (slimFinalJson.length <= 850_000) return slimFinalJson;

  // Third fallback: trim audit logs in the Firestore backup copy so core member/activity/finance data stays under 1MB
  const slimWithLogs: StoredSharedState = {
    ...slimFinal,
    data: {
      ...slimFinal.data,
      auditLogs: Array.isArray(slimFinal.data.auditLogs)
        ? slimFinal.data.auditLogs.slice(0, 60)
        : [],
    },
  };
  const slimWithLogsJson = JSON.stringify(slimWithLogs);
  if (Buffer.byteLength(slimWithLogsJson, 'utf8') <= 850_000) return slimWithLogsJson;

  // Fourth fallback: strip heavy inline base64 data URLs from document/ticket arrays in backup copy only
  const stripInlineDataUrls = (arr?: unknown[]): unknown[] | undefined => {
    if (!Array.isArray(arr)) return arr;
    return arr.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const copy: Record<string, unknown> = { ...(item as Record<string, unknown>) };
      let changed = false;
      for (const [key, val] of Object.entries(copy)) {
        if (typeof val === 'string' && val.startsWith('data:') && val.length > 1024) {
          copy[key] = '';
          changed = true;
        }
      }
      return changed ? copy : item;
    });
  };
  const slimCompact: StoredSharedState = {
    ...slimWithLogs,
    data: {
      ...slimWithLogs.data,
      sekretarisDocs: stripInlineDataUrls(slimWithLogs.data.sekretarisDocs),
      bendaharaUtamaRecords: stripInlineDataUrls(slimWithLogs.data.bendaharaUtamaRecords),
      bendaharaKegiatanRecords: stripInlineDataUrls(slimWithLogs.data.bendaharaKegiatanRecords),
      supportTickets: stripInlineDataUrls(slimWithLogs.data.supportTickets),
      auditLogs: Array.isArray(slimWithLogs.data.auditLogs)
        ? slimWithLogs.data.auditLogs.slice(0, 15)
        : [],
    },
  };
  return JSON.stringify(slimCompact);
}

async function syncSharedStateFromFirestore(maxAgeMs = 15_000): Promise<void> {
  if (!fcmServiceAccount || isAdminFirestoreTemporarilyUnavailable()) return;
  if (maxAgeMs > 0 && lastFirestoreSharedStateSyncAt > 0 && Date.now() - lastFirestoreSharedStateSyncAt < maxAgeMs) {
    return;
  }
  try {
    const { res, errInfo } = await fetchAdminFirestore('documents/server_auth_credentials/shared_state', {
      timeoutMs: 4000,
    });
    lastFirestoreSharedStateSyncAt = Date.now();
    if (!res || !res.ok) {
      if (res && (res.status === 429 || errInfo?.statusCode === 'RESOURCE_EXHAUSTED')) {
        recordNotifFirestoreError('shared_state', errInfo?.safeText || 'HTTP 429 RESOURCE_EXHAUSTED');
      }
      return;
    }
    const docJson = (await res.json()) as {
      fields?: { payload?: { stringValue?: string } };
    };
    const rawStr = docJson?.fields?.payload?.stringValue;
    if (!rawStr) return;
    const remote = JSON.parse(rawStr) as Partial<StoredSharedState>;
    lastFirestoreSharedStateSyncAt = Date.now();
    lastSharedStateCloudPersistOk = true;
    if (
      remote &&
      typeof remote.version === 'number' &&
      remote.version >= 1 &&
      typeof remote.updatedAt === 'string' &&
      isValidSharedData(remote.data)
    ) {
      const localTs = sharedState ? Date.parse(sharedState.updatedAt) : 0;
      const remoteTs = Date.parse(remote.updatedAt);
      const shouldAdopt =
        !sharedState ||
        remote.version > sharedState.version ||
        (remote.version === sharedState.version &&
          Number.isFinite(remoteTs) &&
          remoteTs > localTs);
      if (shouldAdopt) {
        const adopted: StoredSharedState = {
          version: remote.version,
          updatedAt: remote.updatedAt,
          data: remote.data,
          ...(remote.tombstones && typeof remote.tombstones === 'object'
            ? { tombstones: remote.tombstones }
            : {}),
        };
        const cleaned = stripLegacyDemoRecordsFromSharedState(adopted);
        sharedState = cleaned.snapshot;
        writeSharedStateToDisk(sharedState);
        broadcastSharedState(sharedState, 'firestore-sync');
        if (cleaned.changed) {
          void persistSharedStateToFirestore(sharedState);
        }
      }
    }
  } catch {
    // Non-fatal Firestore sync fallback
  }
}

async function persistSharedStateToFirestore(snapshot: StoredSharedState): Promise<boolean> {
  if (!fcmServiceAccount || isAdminFirestoreTemporarilyUnavailable()) return false;
  const payloadStr = buildFirestoreSafeSharedStateJson(snapshot);
  const payloadBytes = Buffer.byteLength(payloadStr, 'utf8');
  if (payloadBytes > 980_000) {
    lastSharedStateCloudPersistOk = false;
    console.warn(
      `[sync] Backup Firestore dilewati: ukuran snapshot (${payloadBytes} byte) melebihi batas 980KB.`
    );
    return false;
  }
  const body = JSON.stringify({
    fields: {
      payload: { stringValue: payloadStr },
      version: { integerValue: String(snapshot.version) },
      updatedAt: { stringValue: snapshot.updatedAt },
    },
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { res, errInfo } = await fetchAdminFirestore(
        'documents/server_auth_credentials/shared_state',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body,
          timeoutMs: 4500,
        }
      );
      if (!res) {
        lastSharedStateCloudPersistOk = false;
        return false;
      }
      if (res.ok) {
        lastFirestoreSharedStateSyncAt = Date.now();
        lastSharedStateCloudPersistOk = true;
        return true;
      }
      if (res.status === 404 && !errInfo?.isDatabaseMissing) {
        const { res: createRes } = await fetchAdminFirestore(
          'documents/server_auth_credentials?documentId=shared_state',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            timeoutMs: 4500,
          }
        );
        if (createRes?.ok) {
          lastFirestoreSharedStateSyncAt = Date.now();
          lastSharedStateCloudPersistOk = true;
          return true;
        }
      }
      const isTransientStatus =
        res.status === 500 || res.status === 502 || res.status === 503 || res.status === 504;
      if (isTransientStatus && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      lastSharedStateCloudPersistOk = false;
      if (!isAdminFirestoreTemporarilyUnavailable()) {
        console.warn(`[sync] Gagal menyimpan backup shared_state ke Firestore (HTTP ${res.status}).`);
      }
      return false;
    } catch (err) {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      lastSharedStateCloudPersistOk = false;
      console.warn(
        '[sync] Kesalahan jaringan saat menyimpan backup shared_state ke Firestore:',
        err instanceof Error ? err.message : 'unknown'
      );
      return false;
    }
  }
  lastSharedStateCloudPersistOk = false;
  return false;
}

async function syncSharedStateFromKv(maxAgeMs = 15_000): Promise<void> {
  if (KV_ENABLED) {
    const remote = await kvGet<Partial<StoredSharedState>>(KV_SHARED_STATE_KEY, maxAgeMs);
    if (
      remote &&
      typeof remote.version === 'number' &&
      remote.version >= 1 &&
      typeof remote.updatedAt === 'string' &&
      isValidSharedData(remote.data)
    ) {
      if (!sharedState || remote.version > sharedState.version) {
        sharedState = {
          version: remote.version,
          updatedAt: remote.updatedAt,
          data: remote.data,
          ...(remote.tombstones && typeof remote.tombstones === 'object'
            ? { tombstones: remote.tombstones }
            : {}),
        };
        broadcastSharedState(sharedState, 'kv-sync');
      }
    }
    return;
  }
  await syncSharedStateFromFirestore(maxAgeMs);
}

function persistSharedState(snapshot: StoredSharedState, skipRemote = false): void {
  writeSharedStateToDisk(snapshot);
  if (!skipRemote) {
    if (KV_ENABLED) {
      void kvSet(KV_SHARED_STATE_KEY, snapshot);
    } else {
      void persistSharedStateToFirestore(snapshot);
    }
  }
}

interface AliveWebSocket extends WebSocket {
  isAlive?: boolean;
}

const syncWsClients = new Set<AliveWebSocket>();
const syncSseClients = new Set<Response>();

function broadcastSharedState(snapshot: StoredSharedState, senderId: string): void {
  const wsPayload = JSON.stringify({
    type: 'state:updated',
    initialized: true,
    version: snapshot.version,
    updatedAt: snapshot.updatedAt,
    senderId,
    data: snapshot.data,
  });

  for (const client of syncWsClients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(wsPayload);
      } catch {
        syncWsClients.delete(client);
      }
    } else if (
      client.readyState === WebSocket.CLOSING ||
      client.readyState === WebSocket.CLOSED
    ) {
      syncWsClients.delete(client);
    }
  }

  const ssePayload = `event: state:updated\ndata: ${wsPayload}\n\n`;
  for (const res of syncSseClients) {
    try {
      res.write(ssePayload);
    } catch {
      syncSseClients.delete(res);
    }
  }
}

function broadcastMemberReminder(reminder: StoredMemberReminder): void {
  const wsPayload = JSON.stringify({
    type: 'reminder:created',
    reminder,
  });

  for (const client of syncWsClients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(wsPayload);
      } catch {
        syncWsClients.delete(client);
      }
    }
  }

  const ssePayload = `event: reminder:created\ndata: ${wsPayload}\n\n`;
  for (const res of syncSseClients) {
    try {
      res.write(ssePayload);
    } catch {
      syncSseClients.delete(res);
    }
  }
}

function broadcastAnnouncement(announcement: StoredAnnouncement): void {
  const wsPayload = JSON.stringify({
    type: 'announcement:created',
    announcement,
  });

  for (const client of syncWsClients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(wsPayload);
      } catch {
        syncWsClients.delete(client);
      }
    }
  }

  const ssePayload = `event: announcement:created\ndata: ${wsPayload}\n\n`;
  for (const res of syncSseClients) {
    try {
      res.write(ssePayload);
    } catch {
      syncSseClients.delete(res);
    }
  }
}

function broadcastAccessLogEntry(entry: AccessLogEntry): void {
  const wsPayload = JSON.stringify({
    type: 'access_log:created',
    entry,
  });

  for (const client of syncWsClients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(wsPayload);
      } catch {
        syncWsClients.delete(client);
      }
    }
  }

  const ssePayload = `event: access_log:created\ndata: ${wsPayload}\n\n`;
  for (const res of syncSseClients) {
    try {
      res.write(ssePayload);
    } catch {
      syncSseClients.delete(res);
    }
  }
}

function broadcastSkPengurus(
  sk: StoredSkKepengurusan | null,
  category: StoredSkCategory = 'sk_kepengurusan',
  deletedId?: string
): void {
  const wsPayload = JSON.stringify({
    type: 'sk:updated',
    sk,
    category,
    ...(deletedId ? { deletedId } : {}),
  });

  for (const client of syncWsClients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(wsPayload);
      } catch {
        syncWsClients.delete(client);
      }
    }
  }

  const ssePayload = `event: sk:updated\ndata: ${wsPayload}\n\n`;
  for (const res of syncSseClients) {
    try {
      res.write(ssePayload);
    } catch {
      syncSseClients.delete(res);
    }
  }
}

function broadcastQosidahUpdate(action: 'upsert' | 'delete', id: string): void {
  const wsPayload = JSON.stringify({
    type: 'qosidah:updated',
    qosidahAction: action,
    qosidahId: id,
  });

  for (const client of syncWsClients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(wsPayload);
      } catch {
        syncWsClients.delete(client);
      }
    }
  }

  const ssePayload = `event: qosidah:updated\ndata: ${wsPayload}\n\n`;
  for (const res of syncSseClients) {
    try {
      res.write(ssePayload);
    } catch {
      syncSseClients.delete(res);
    }
  }
}

function isManagerPushSubscriber(
  subscriber: { label?: string; email?: string; name?: string },
  data: SharedSismaData
): boolean {
  const savedAdminEmail =
    typeof data.organization?.adminEmail === 'string'
      ? normalizeIdentityText(data.organization.adminEmail)
      : '';
  const savedAdminName =
    typeof data.organization?.adminName === 'string'
      ? normalizeNameKey(data.organization.adminName)
      : '';

  const subEmail = normalizeIdentityText(subscriber.email);
  const subName = normalizeNameKey(subscriber.name || subscriber.label);
  const subLabel = normalizeNameKey(subscriber.label);

  const envFirebaseAdminEmail = normalizeIdentityText(
    process.env.VITE_FIREBASE_ADMIN_EMAIL || 'shahrur234@gmail.com'
  );

  if (
    subEmail === envAppAdminEmail ||
    subEmail === envFirebaseAdminEmail ||
    subEmail === 'admin@hijratulfata.org' ||
    subEmail === 'admin@gmail.com' ||
    (Boolean(savedAdminEmail) && subEmail === savedAdminEmail)
  ) {
    return true;
  }
  if (
    subName === 'administrator' ||
    subName === 'admin' ||
    subLabel === 'administrator' ||
    subLabel === 'admin' ||
    (Boolean(savedAdminName) && (subName === savedAdminName || subLabel === savedAdminName))
  ) {
    return true;
  }

  if (Array.isArray(data.members)) {
    for (const item of data.members) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as { id?: unknown; name?: unknown; email?: unknown; position?: unknown };
      const posLower =
        typeof rec.position === 'string' ? rec.position.trim().toLowerCase() : '';
      if (!MANAGER_POSITION_KEYWORDS.some((kw) => posLower.includes(kw))) continue;
      const recEmail = typeof rec.email === 'string' ? rec.email : '';
      const recName = typeof rec.name === 'string' ? rec.name : '';
      const recId = typeof rec.id === 'string' ? rec.id : undefined;
      if (doesSubscriberMatchTarget(subscriber, recEmail, recName, recId)) {
        return true;
      }
    }
  }
  return false;
}

const DISPATCHED_MANAGER_TAGS_FILE = resolveServerDataFile('sisma-dispatched-manager-tags.json');
const KV_DISPATCHED_MANAGER_TAGS_KEY = 'sisma:dispatched_manager_tags';
const dispatchedManagerAlertTags = new Set<string>(
  (() => {
    try {
      if (!fs.existsSync(DISPATCHED_MANAGER_TAGS_FILE)) return [];
      const parsed = JSON.parse(fs.readFileSync(DISPATCHED_MANAGER_TAGS_FILE, 'utf8'));
      return Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === 'string').slice(-300)
        : [];
    } catch {
      return [];
    }
  })()
);

let lastDispatchedTagsSyncAt = 0;

async function syncDispatchedManagerTagsFromStore(maxAgeMs = 10_000): Promise<void> {
  if (
    maxAgeMs > 0 &&
    lastDispatchedTagsSyncAt > 0 &&
    Date.now() - lastDispatchedTagsSyncAt < maxAgeMs
  ) {
    return;
  }
  try {
    const remote = KV_ENABLED
      ? await kvGet<string[]>(KV_DISPATCHED_MANAGER_TAGS_KEY, maxAgeMs)
      : await readServerFirestoreNotifBlob<string[]>('notif_dispatched_manager_tags', maxAgeMs);
    lastDispatchedTagsSyncAt = Date.now();
    if (Array.isArray(remote)) {
      for (const item of remote) {
        if (typeof item === 'string' && item.trim()) {
          dispatchedManagerAlertTags.add(item.trim());
        }
      }
      while (dispatchedManagerAlertTags.size > 300) {
        const first = dispatchedManagerAlertTags.values().next().value;
        if (!first) break;
        dispatchedManagerAlertTags.delete(first);
      }
    }
  } catch {
    // non-fatal
  }
}

function recordDispatchedManagerTag(tag: string): boolean {
  if (!tag) return true;
  if (dispatchedManagerAlertTags.has(tag)) return false;
  dispatchedManagerAlertTags.add(tag);
  while (dispatchedManagerAlertTags.size > 300) {
    const first = dispatchedManagerAlertTags.values().next().value;
    if (!first) break;
    dispatchedManagerAlertTags.delete(first);
  }
  const snapshot = Array.from(dispatchedManagerAlertTags);
  try {
    fs.writeFileSync(DISPATCHED_MANAGER_TAGS_FILE, JSON.stringify(snapshot), 'utf8');
  } catch {
    // non-fatal
  }
  if (KV_ENABLED) {
    void kvSet(KV_DISPATCHED_MANAGER_TAGS_KEY, snapshot);
  } else {
    void writeServerFirestoreNotifBlob('notif_dispatched_manager_tags', snapshot).catch(() => {});
  }
  return true;
}

const SAMPLE_SUPPORT_TICKET_IDS = new Set(['ADU-101', 'ADU-102']);

function computePendingManagerSummary(data: SharedSismaData): {
  pendingQris: number;
  openTickets: number;
  pendingResets: number;
  pendingTotal: number;
  pendingHash: string;
  pendingMessage: string;
} {
  const pendingPaymentItems = Array.isArray(data.paymentSubmissions)
    ? data.paymentSubmissions.filter((p) => (p as { status?: string })?.status === 'Menunggu')
    : [];
  const openTicketItems = Array.isArray(data.supportTickets)
    ? data.supportTickets.filter((raw) => {
        const t = raw as { id?: string; status?: string };
        if (typeof t?.id === 'string' && SAMPLE_SUPPORT_TICKET_IDS.has(t.id)) return false;
        return t?.status !== 'Selesai';
      })
    : [];
  const pendingResetItems = Array.isArray(data.passwordResetRequests)
    ? data.passwordResetRequests.filter((r) => (r as { status?: string })?.status === 'Menunggu')
    : [];

  const pendingQris = pendingPaymentItems.length;
  const openTickets = openTicketItems.length;
  const pendingResets = pendingResetItems.length;
  const pendingTotal = pendingQris + openTickets + pendingResets;

  const idKeys: string[] = [];
  for (const p of pendingPaymentItems) {
    const id = (p as { id?: unknown })?.id;
    idKeys.push(`q:${typeof id === 'string' && id.trim() ? id.trim() : 'item'}`);
  }
  for (const t of openTicketItems) {
    const id = (t as { id?: unknown })?.id;
    idKeys.push(`t:${typeof id === 'string' && id.trim() ? id.trim() : 'item'}`);
  }
  for (const r of pendingResetItems) {
    const id = (r as { id?: unknown })?.id;
    idKeys.push(`r:${typeof id === 'string' && id.trim() ? id.trim() : 'item'}`);
  }
  idKeys.sort();
  const pendingHash =
    pendingTotal > 0
      ? crypto.createHash('sha256').update(idKeys.join('|')).digest('hex').slice(0, 16)
      : '';

  const parts: string[] = [];
  if (pendingQris > 0) parts.push(`${pendingQris} pengajuan iuran QRIS`);
  if (openTickets > 0) parts.push(`${openTickets} tiket pengaduan`);
  if (pendingResets > 0) parts.push(`${pendingResets} permintaan reset password`);
  const pendingMessage =
    parts.length > 0
      ? `Ada ${parts.join(', ')} yang menunggu konfirmasi pengurus.`
      : '';

  return {
    pendingQris,
    openTickets,
    pendingResets,
    pendingTotal,
    pendingHash,
    pendingMessage,
  };
}

function computePendingManagerTotal(data: SharedSismaData): number {
  return computePendingManagerSummary(data).pendingTotal;
}

async function dispatchManagerPushAlert(
  title: string,
  body: string,
  tag: string,
  data: SharedSismaData
): Promise<void> {
  await syncDispatchedManagerTagsFromStore(10_000);
  if (tag && !recordDispatchedManagerTag(tag)) {
    return;
  }
  try {
    await Promise.all([
      ensureVapidKeysSyncedFromKv(),
      syncPushSubscriptionsFromKv(0),
      syncNativePushTokensFromKv(0),
    ]);
    const pendingSummary = computePendingManagerSummary(data);
    const payload = JSON.stringify({
      title,
      body,
      url: '/',
      tag,
      pendingTotal: pendingSummary.pendingTotal,
      pendingHash: pendingSummary.pendingHash,
    });
    const managerWebSubs = Array.from(subscriptions.entries()).filter(([, rec]) =>
      isManagerPushSubscriber(rec, data)
    );
    const removedEndpoints: string[] = [];
    await Promise.all(
      managerWebSubs.map(async ([endpoint, rec]) => {
        try {
          await webpush.sendNotification(rec.subscription, payload, {
            TTL: 86400,
            urgency: 'high',
          });
        } catch (err: unknown) {
          if (isStaleWebPushError(err)) {
            subscriptions.delete(endpoint);
            removedEndpoints.push(endpoint);
          }
        }
      })
    );
    if (removedEndpoints.length > 0) {
      await syncPushSubscriptionsFromKv(0);
      for (const deadEndpoint of removedEndpoints) {
        subscriptions.delete(deadEndpoint);
      }
      await persistPushSubscriptions();
    }
    const managerNativeTokens = Array.from(nativePushTokens.values())
      .filter((rec) => isManagerPushSubscriber(rec, data))
      .map((rec) => rec.token);
    if (managerNativeTokens.length > 0) {
      await sendNativeFcmBroadcast(title, body, '/', managerNativeTokens, tag, {
        tag: tag.slice(0, 120),
        pendingTotal: String(pendingSummary.pendingTotal),
        pendingHash: pendingSummary.pendingHash,
      });
    }
  } catch {
    // Non-fatal push error
  }
}

async function dispatchMemberDecisionReminder(params: {
  targetMemberId?: string;
  targetName: string;
  targetEmail?: string;
  title: string;
  body: string;
}): Promise<void> {
  try {
    const cleanName = params.targetName.trim().slice(0, 120);
    const cleanEmail =
      params.targetEmail && params.targetEmail.trim() && params.targetEmail.trim() !== '-'
        ? params.targetEmail.trim().toLowerCase().slice(0, 160)
        : '';
    if (!cleanName && !cleanEmail) return;

    await Promise.all([
      ensureVapidKeysSyncedFromKv(),
      syncPushSubscriptionsFromKv(0),
      syncNativePushTokensFromKv(0),
      syncMemberRemindersFromKv(0),
    ]);

    const reminderId = `rem-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const payload = JSON.stringify({
      title: params.title,
      body: params.body,
      url: '/',
      tag: `sisma-rem-${reminderId}`,
    });

    const matchingWebSubs = Array.from(subscriptions.entries()).filter(([, rec]) =>
      doesSubscriberMatchTarget(rec, cleanEmail, cleanName, params.targetMemberId)
    );
    let sent = 0;
    const removedEndpoints: string[] = [];
    await Promise.all(
      matchingWebSubs.map(async ([endpoint, rec]) => {
        try {
          await webpush.sendNotification(rec.subscription, payload, {
            TTL: 86400,
            urgency: 'high',
          });
          sent += 1;
        } catch (err: unknown) {
          if (isStaleWebPushError(err)) {
            subscriptions.delete(endpoint);
            removedEndpoints.push(endpoint);
          }
        }
      })
    );
    if (removedEndpoints.length > 0) {
      await syncPushSubscriptionsFromKv(0);
      for (const deadEndpoint of removedEndpoints) {
        subscriptions.delete(deadEndpoint);
      }
      await persistPushSubscriptions();
    }

    const matchingNativeTokens = Array.from(nativePushTokens.values())
      .filter((rec) => doesSubscriberMatchTarget(rec, cleanEmail, cleanName, params.targetMemberId))
      .map((rec) => rec.token);
    if (matchingNativeTokens.length > 0) {
      const nativeRes = await sendNativeFcmBroadcast(
        params.title,
        params.body,
        '/',
        matchingNativeTokens,
        reminderId
      );
      sent += nativeRes.sent;
    }

    const reminder: StoredMemberReminder = {
      id: reminderId,
      ...(params.targetMemberId ? { targetMemberId: params.targetMemberId } : {}),
      targetName: cleanName || cleanEmail,
      ...(cleanEmail ? { targetEmail: cleanEmail } : {}),
      title: params.title,
      body: params.body,
      url: '/',
      sender: 'Pengurus SISMA',
      createdAt: new Date().toISOString(),
      pushSent: sent,
    };
    memberReminders = [reminder, ...memberReminders].slice(0, MAX_MEMBER_REMINDERS);
    await persistMemberReminders();
    broadcastMemberReminder(reminder);
  } catch {
    // Non-fatal push error
  }
}

async function dispatchIncomingStatePushNotifications(
  prevData: SharedSismaData | null,
  nextData: SharedSismaData
): Promise<void> {
  const baseline = prevData ?? {
    activities: [],
    members: [],
    assets: [],
    visitors: [],
    arisan: {
      currentRound: 1,
      periodLabel: '',
      contributionAmount: 0,
      participants: [],
      expenses: [],
    },
    paymentSubmissions: [],
    supportTickets: [],
    passwordResetRequests: [],
  };
  const unseededServer = prevData === null;
  const isRecentSubmission = (iso?: string): boolean => {
    if (!unseededServer) return true;
    if (typeof iso !== 'string' || !iso.trim()) return false;
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return false;
    const ageMs = Date.now() - ts;
    return ageMs >= -60_000 && ageMs <= 5 * 60 * 1000;
  };
  const tasks: Promise<void>[] = [];

  // 1. Pengajuan QRIS baru (untuk Pengurus/Admin) & keputusan status pembayaran (untuk Anggota)
  const prevPayments = new Map<string, { status?: string }>();
  for (const item of baseline.paymentSubmissions ?? []) {
    if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
      prevPayments.set((item as { id: string }).id, item as { status?: string });
    }
  }
  for (const item of nextData.paymentSubmissions ?? []) {
    if (!item || typeof item !== 'object') continue;
    const p = item as {
      id?: string;
      memberName?: string;
      memberEmail?: string;
      memberId?: string;
      amount?: number;
      status?: string;
      category?: string;
      submittedAt?: string;
    };
    if (!p.id) continue;
    const prev = prevPayments.get(p.id);
    if (!prev && p.status === 'Menunggu' && isRecentSubmission(p.submittedAt)) {
      const amtText =
        typeof p.amount === 'number' && p.amount > 0
          ? ` sebesar Rp ${p.amount.toLocaleString('id-ID')}`
          : '';
      tasks.push(
        dispatchManagerPushAlert(
          'Pengajuan Iuran QRIS Baru',
          `${(p.memberName || 'Anggota').slice(0, 60)} mengirim bukti ${p.category || 'iuran'}${amtText}.`,
          `sisma-qris-${p.id}`,
          nextData
        )
      );
    } else if (
      prev &&
      prev.status === 'Menunggu' &&
      (p.status === 'Disetujui' || p.status === 'Ditolak')
    ) {
      tasks.push(
        dispatchMemberDecisionReminder({
          targetMemberId: p.memberId,
          targetName: p.memberName || '',
          targetEmail: p.memberEmail,
          title:
            p.status === 'Disetujui'
              ? 'Pembayaran Iuran Disetujui'
              : 'Pembayaran Iuran Ditolak',
          body:
            p.status === 'Disetujui'
              ? `Bukti pembayaran ${p.category || 'iuran'} Anda telah diverifikasi dan disetujui pengurus.`
              : `Bukti pembayaran ${p.category || 'iuran'} Anda belum dapat disetujui. Silakan cek kembali di aplikasi SISMA.`,
        })
      );
    }
  }

  // 2. Tiket Bantuan baru (untuk Pengurus/Admin) & balasan/status tiket (untuk Anggota)
  const prevTickets = new Map<string, { status?: string; adminReply?: string }>();
  for (const item of baseline.supportTickets ?? []) {
    if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
      prevTickets.set(
        (item as { id: string }).id,
        item as { status?: string; adminReply?: string }
      );
    }
  }
  for (const item of nextData.supportTickets ?? []) {
    if (!item || typeof item !== 'object') continue;
    const t = item as {
      id?: string;
      reporterName?: string;
      reporterEmail?: string;
      title?: string;
      status?: string;
      adminReply?: string;
      createdAt?: string;
    };
    if (!t.id || t.id === 'ADU-101' || t.id === 'ADU-102') continue;
    const prev = prevTickets.get(t.id);
    if (!prev && t.status !== 'Selesai' && isRecentSubmission(t.createdAt)) {
      tasks.push(
        dispatchManagerPushAlert(
          'Tiket Pengaduan Baru',
          `${(t.reporterName || 'Anggota').slice(0, 50)}: ${(t.title || 'Laporan baru').slice(0, 120)}`,
          `sisma-ticket-${t.id}`,
          nextData
        )
      );
    } else if (
      prev &&
      (prev.status !== t.status ||
        (typeof t.adminReply === 'string' && t.adminReply.trim() && t.adminReply !== prev.adminReply))
    ) {
      tasks.push(
        dispatchMemberDecisionReminder({
          targetName: t.reporterName || '',
          targetEmail: t.reporterEmail,
          title: 'Pembaruan Tiket Pengaduan',
          body:
            typeof t.adminReply === 'string' && t.adminReply.trim()
              ? `Pengurus membalas tiket "${(t.title || '').slice(0, 60)}": ${t.adminReply.trim().slice(0, 140)}`
              : `Status tiket "${(t.title || '').slice(0, 80)}" diperbarui menjadi ${t.status || 'Diproses'}.`,
        })
      );
    }
  }

  // 3. Permintaan Reset Password baru (untuk Pengurus/Admin)
  const prevResets = new Set<string>();
  for (const item of baseline.passwordResetRequests ?? []) {
    if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
      prevResets.add((item as { id: string }).id);
    }
  }
  for (const item of nextData.passwordResetRequests ?? []) {
    if (!item || typeof item !== 'object') continue;
    const r = item as {
      id?: string;
      requesterName?: string;
      memberName?: string;
      status?: string;
      requestedAt?: string;
    };
    if (!r.id || prevResets.has(r.id) || r.status !== 'Menunggu') continue;
    if (!isRecentSubmission(r.requestedAt)) continue;
    const who = (r.requesterName || r.memberName || 'Anggota').slice(0, 60);
    tasks.push(
      dispatchManagerPushAlert(
        'Permintaan Reset Password',
        `${who} mengajukan permintaan reset kata sandi akun SISMA.`,
        `sisma-reset-${r.id}`,
        nextData
      )
    );
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks.slice(0, 6));
  }
}

function mergeMemberSafePaymentSubmissions(
  prevList: unknown[],
  incomingList: unknown[]
): unknown[] {
  const prevById = new Map<string, unknown>();
  for (const item of prevList) {
    if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
      prevById.set((item as { id: string }).id, item);
    }
  }
  const appended: unknown[] = [];
  for (const item of incomingList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id || prevById.has(id)) continue;
    const {
      reviewedAt: _ra,
      reviewedBy: _rb,
      previousArrears: _pa,
      remainingArrears: _rem,
      ...rest
    } = rec;
    appended.push({
      ...rest,
      id,
      status: 'Menunggu',
    });
  }
  return [...appended, ...prevList].slice(0, 150);
}

function mergeMemberSafeSupportTickets(
  prevList: unknown[],
  incomingList: unknown[]
): unknown[] {
  const prevById = new Map<string, unknown>();
  for (const item of prevList) {
    if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
      prevById.set((item as { id: string }).id, item);
    }
  }
  const appended: unknown[] = [];
  for (const item of incomingList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id || prevById.has(id)) continue;
    const {
      adminReply: _ar,
      repliedBy: _rb,
      repliedAt: _ra,
      ...rest
    } = rec;
    appended.push({
      ...rest,
      id,
      status: 'Menunggu Tanggapan',
    });
  }
  return [...appended, ...prevList].slice(0, 200);
}

function mergeMemberSafePasswordResetRequests(
  prevList: unknown[],
  incomingList: unknown[]
): unknown[] {
  const incomingById = new Map<string, Record<string, unknown>>();
  for (const item of incomingList) {
    if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
      incomingById.set((item as { id: string }).id, item as Record<string, unknown>);
    }
  }
  const prevIds = new Set<string>();
  const preserved = prevList.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id : '';
    if (!id) return item;
    prevIds.add(id);
    const inc = incomingById.get(id);
    if (rec.status === 'Menunggu' && inc && inc.status === 'Menunggu') {
      return {
        ...rec,
        ...(typeof inc.note === 'string' ? { note: inc.note.slice(0, 300) } : {}),
        ...(typeof inc.requestedAt === 'string' ? { requestedAt: inc.requestedAt } : {}),
      };
    }
    return item;
  });
  const appended: unknown[] = [];
  for (const item of incomingList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id || prevIds.has(id)) continue;
    const {
      reviewedAt: _ra,
      reviewedBy: _rb,
      completedAt: _ca,
      ...rest
    } = rec;
    appended.push({
      ...rest,
      id,
      status: 'Menunggu',
    });
  }
  return [...appended, ...preserved].slice(0, 200);
}

let sharedStateWriteQueue: Promise<void> = Promise.resolve();

function runSerializedSharedStateTask<T>(task: () => Promise<T>): Promise<T> {
  const next = sharedStateWriteQueue.then(task, task);
  sharedStateWriteQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function sanitizeDeletedIdsMap(
  raw: unknown
): Record<string, string[]> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string[]> = {};
  let hasAny = false;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!k || k.length > 64 || !Array.isArray(v)) continue;
    const cleanIds = v
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x.length <= 120)
      .slice(0, 200);
    if (cleanIds.length > 0) {
      out[k] = cleanIds;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

function hasMeaningfulSharedData(data: SharedSismaData): boolean {
  if (data.members.length > 0) return true;
  if (data.activities.length > 0) return true;
  if (data.assets.length > 0) return true;
  if (data.visitors.length > 0) return true;
  if (Array.isArray(data.arisan?.participants) && data.arisan.participants.length > 0) return true;
  if (Array.isArray(data.arisan?.expenses) && data.arisan.expenses.length > 0) return true;
  if (Array.isArray(data.sekretarisDocs) && data.sekretarisDocs.length > 0) return true;
  if (Array.isArray(data.bendaharaUtamaRecords) && data.bendaharaUtamaRecords.length > 0) {
    return true;
  }
  if (Array.isArray(data.bendaharaKegiatanRecords) && data.bendaharaKegiatanRecords.length > 0) {
    return true;
  }
  if (Array.isArray(data.paymentSubmissions) && data.paymentSubmissions.length > 0) return true;
  if (Array.isArray(data.supportTickets) && data.supportTickets.length > 0) return true;
  if (Array.isArray(data.passwordResetRequests) && data.passwordResetRequests.length > 0) {
    return true;
  }
  if (Array.isArray(data.qosidahItems) && data.qosidahItems.length > 0) return true;
  return false;
}

function buildNextSharedStateSnapshot(
  nextData: SharedSismaData,
  seedOnly = false,
  actorToken?: string | null,
  mergeMeta?: {
    baseVersion?: number;
    changedKeys?: string[];
    deletedIds?: Record<string, string[]>;
    replaceAll?: boolean;
  },
  preResolvedPermissions?: SyncActorPermissions
): {
  applied: boolean;
  mergedWithServer?: boolean;
  rejectedSections?: string[];
  snapshot: StoredSharedState;
  prevData: SharedSismaData | null;
} {
  if (seedOnly && sharedState !== null) {
    return { applied: false, snapshot: sharedState, prevData: sharedState.data };
  }
  if (seedOnly && !hasMeaningfulSharedData(nextData)) {
    return {
      applied: false,
      snapshot: sharedState ?? { version: 0, updatedAt: '', data: nextData },
      prevData: sharedState?.data ?? null,
    };
  }
  const prevDataSnapshot = sharedState ? sharedState.data : null;
  const actorPermissions = preResolvedPermissions ?? classifySyncActorPermissions(actorToken);
  const preserveManagerCollections =
    !seedOnly && prevDataSnapshot !== null && !actorPermissions.isManager;
  const preserveProtectedArisan =
    !seedOnly && prevDataSnapshot !== null && actorPermissions.arisanRole !== 'arisan-editor';
  const preserveFullArisan =
    !seedOnly && prevDataSnapshot !== null && !actorPermissions.isManager;
  const preserveProtectedSekretaris =
    !seedOnly &&
    prevDataSnapshot !== null &&
    Array.isArray(prevDataSnapshot.sekretarisDocs) &&
    !actorPermissions.canEditSekretaris;
  const preserveProtectedBendaharaUtama =
    !seedOnly &&
    prevDataSnapshot !== null &&
    Array.isArray(prevDataSnapshot.bendaharaUtamaRecords) &&
    !actorPermissions.canEditBendaharaUtama;
  const preserveProtectedBendaharaKegiatan =
    !seedOnly &&
    prevDataSnapshot !== null &&
    Array.isArray(prevDataSnapshot.bendaharaKegiatanRecords) &&
    !actorPermissions.canEditBendaharaKegiatan;

  const isReplaceAll = Boolean(mergeMeta?.replaceAll && actorPermissions.isManager);
  const baseVersion =
    typeof mergeMeta?.baseVersion === 'number' && Number.isFinite(mergeMeta.baseVersion)
      ? mergeMeta.baseVersion
      : 0;
  const nextVersion = (sharedState?.version ?? 0) + 1;

  const hasConflictMerge =
    !seedOnly &&
    !isReplaceAll &&
    prevDataSnapshot !== null &&
    sharedState !== null &&
    baseVersion > 0 &&
    baseVersion < sharedState.version &&
    Array.isArray(mergeMeta?.changedKeys) &&
    mergeMeta!.changedKeys!.length > 0;
  const explicitChangedSet =
    Array.isArray(mergeMeta?.changedKeys) && mergeMeta!.changedKeys!.length > 0
      ? new Set(mergeMeta!.changedKeys!)
      : null;
  const changedSet = hasConflictMerge ? explicitChangedSet : null;
  const shouldUseIncoming = (key: string) => !changedSet || changedSet.has(key);
  const clientIntendedChange = (key: string) =>
    !explicitChangedSet || explicitChangedSet.has(key);

  const rejectedSections: string[] = [];
  if (preserveManagerCollections && prevDataSnapshot) {
    const checkManagerRejected = (key: keyof SharedSismaData, nextVal: unknown, prevVal: unknown) => {
      if (!clientIntendedChange(key) || !shouldUseIncoming(key)) return;
      try {
        if (JSON.stringify(nextVal) !== JSON.stringify(prevVal)) {
          rejectedSections.push(key);
        }
      } catch {
        rejectedSections.push(key);
      }
    };
    checkManagerRejected('members', nextData.members, prevDataSnapshot.members);
    checkManagerRejected('activities', nextData.activities, prevDataSnapshot.activities);
    checkManagerRejected('assets', nextData.assets, prevDataSnapshot.assets);
    checkManagerRejected('visitors', nextData.visitors, prevDataSnapshot.visitors);
    checkManagerRejected('arisan', nextData.arisan, prevDataSnapshot.arisan);
    if (nextData.qosidahItems !== undefined && prevDataSnapshot.qosidahItems !== undefined) {
      checkManagerRejected('qosidahItems', nextData.qosidahItems, prevDataSnapshot.qosidahItems);
    }
    if (nextData.organization) {
      checkManagerRejected('organization', nextData.organization, prevDataSnapshot.organization);
    }
  }
  if (
    preserveProtectedSekretaris &&
    clientIntendedChange('sekretarisDocs') &&
    shouldUseIncoming('sekretarisDocs') &&
    Array.isArray(nextData.sekretarisDocs) &&
    JSON.stringify(nextData.sekretarisDocs.slice(0, 1000)) !==
      JSON.stringify(prevDataSnapshot.sekretarisDocs ?? [])
  ) {
    rejectedSections.push('sekretarisDocs');
  }
  if (
    preserveProtectedBendaharaUtama &&
    clientIntendedChange('bendaharaUtamaRecords') &&
    shouldUseIncoming('bendaharaUtamaRecords') &&
    Array.isArray(nextData.bendaharaUtamaRecords) &&
    JSON.stringify(nextData.bendaharaUtamaRecords.slice(0, 1000)) !==
      JSON.stringify(prevDataSnapshot.bendaharaUtamaRecords ?? [])
  ) {
    rejectedSections.push('bendaharaUtamaRecords');
  }
  if (
    preserveProtectedBendaharaKegiatan &&
    clientIntendedChange('bendaharaKegiatanRecords') &&
    shouldUseIncoming('bendaharaKegiatanRecords') &&
    Array.isArray(nextData.bendaharaKegiatanRecords) &&
    JSON.stringify(nextData.bendaharaKegiatanRecords.slice(0, 1000)) !==
      JSON.stringify(prevDataSnapshot.bendaharaKegiatanRecords ?? [])
  ) {
    rejectedSections.push('bendaharaKegiatanRecords');
  }

  // Tombstone tracking & cleanup
  const nextTombstones: Record<string, Record<string, number>> = {};
  if (!isReplaceAll && sharedState?.tombstones) {
    const minKeepVersion = Math.max(0, nextVersion - 40);
    for (const [sec, map] of Object.entries(sharedState.tombstones)) {
      if (!map || typeof map !== 'object') continue;
      const freshEntries = Object.entries(map)
        .filter(([, ver]) => typeof ver === 'number' && ver >= minKeepVersion)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 60);
      if (freshEntries.length > 0) {
        nextTombstones[sec] = Object.fromEntries(freshEntries);
      }
    }
  }

  const recordTombstoneIds = (tombstoneKey: string, ids: string[]) => {
    if (isReplaceAll || ids.length === 0) return;
    const map = nextTombstones[tombstoneKey] ?? {};
    for (const id of ids) {
      if (id) map[id] = nextVersion;
    }
    const trimmed = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 60);
    nextTombstones[tombstoneKey] = Object.fromEntries(trimmed);
  };

  const clientDeletedBySection = new Map<string, Set<string>>();
  if (!isReplaceAll && mergeMeta?.deletedIds) {
    for (const [sec, ids] of Object.entries(mergeMeta.deletedIds)) {
      const canModifySection =
        sec === 'sekretarisDocs'
          ? !preserveProtectedSekretaris
          : sec === 'bendaharaUtamaRecords'
            ? !preserveProtectedBendaharaUtama
            : sec === 'bendaharaKegiatanRecords'
              ? !preserveProtectedBendaharaKegiatan
              : sec === 'arisanParticipants' || sec === 'arisanExpenses'
                ? !preserveFullArisan && !preserveProtectedArisan
                : !preserveManagerCollections;
      if (!canModifySection) continue;
      const set = new Set(ids);
      clientDeletedBySection.set(sec, set);
      recordTombstoneIds(sec, ids);
    }
  }

  let mergeModifiedOutput = false;
  const getItemId = (item: unknown): string => {
    if (!item || typeof item !== 'object') return '';
    const id = (item as { id?: unknown }).id;
    return typeof id === 'string' ? id.trim() : '';
  };

  const mergeCollectionArray = (
    sectionKey: string,
    tombstoneKey: string,
    prevArrRaw: unknown[] | undefined,
    incArrRaw: unknown[] | undefined,
    maxLen: number,
    isLocked: boolean
  ): unknown[] => {
    const prevArr = Array.isArray(prevArrRaw) ? prevArrRaw : [];
    const incArr = Array.isArray(incArrRaw) ? incArrRaw : prevArr;
    if (isLocked || (!shouldUseIncoming(sectionKey) && prevDataSnapshot)) {
      return prevArr.slice(0, maxLen);
    }
    if (isReplaceAll || !prevDataSnapshot) {
      return incArr.slice(0, maxLen);
    }

    const incIds = new Set<string>();
    for (const item of incArr) {
      const id = getItemId(item);
      if (id) incIds.add(id);
    }

    // Record implicit deletions when client is pushing from the latest version (no conflict)
    if (!hasConflictMerge && clientIntendedChange(sectionKey)) {
      const removedIds: string[] = [];
      for (const prevItem of prevArr) {
        const pid = getItemId(prevItem);
        if (pid && !incIds.has(pid)) {
          removedIds.push(pid);
        }
      }
      if (removedIds.length > 0) {
        recordTombstoneIds(tombstoneKey, removedIds);
      }
      return incArr.slice(0, maxLen);
    }

    // Conflict merge (baseVersion < serverVersion):
    // 1. Strip incoming items that were deleted on server AFTER baseVersion
    const tombstoneMap = nextTombstones[tombstoneKey] ?? {};
    const filteredIncoming = incArr.filter((item) => {
      const id = getItemId(item);
      if (!id) return true;
      const deletedVer = tombstoneMap[id];
      if (typeof deletedVer === 'number' && deletedVer > baseVersion) {
        mergeModifiedOutput = true;
        return false;
      }
      return true;
    });

    // 2. Preserve server items not in incoming unless the client explicitly deleted them
    const filteredIncIds = new Set<string>();
    for (const item of filteredIncoming) {
      const id = getItemId(item);
      if (id) filteredIncIds.add(id);
    }
    const clientDeleted = clientDeletedBySection.get(tombstoneKey);
    const preservedServerOnly: unknown[] = [];
    for (const prevItem of prevArr) {
      const pid = getItemId(prevItem);
      if (!pid || filteredIncIds.has(pid)) continue;
      if (clientDeleted?.has(pid)) continue;
      const deletedVer = tombstoneMap[pid];
      if (typeof deletedVer === 'number' && deletedVer > baseVersion) continue;
      preservedServerOnly.push(prevItem);
      mergeModifiedOutput = true;
    }

    return [...preservedServerOnly, ...filteredIncoming].slice(0, maxLen);
  };

  const prevOrg = sharedState?.data.organization;
  const incomingOrg =
    preserveManagerCollections || !shouldUseIncoming('organization')
      ? prevOrg
      : nextData.organization;
  const normalizeAdminDisplayName = (rawName?: string): string | undefined => {
    if (typeof rawName !== 'string') return undefined;
    const trimmed = rawName.trim().slice(0, 120);
    if (!trimmed || trimmed.toLowerCase() === 'wais alqorni') {
      return 'Administrator';
    }
    return trimmed;
  };
  const resolvedOrgAdminName =
    typeof incomingOrg?.adminName === 'string'
      ? normalizeAdminDisplayName(incomingOrg.adminName)
      : normalizeAdminDisplayName(prevOrg?.adminName);
  const sanitizedOrg: SharedOrganizationMeta | undefined = incomingOrg
    ? {
        organizationName: incomingOrg.organizationName.trim().slice(0, 160),
        period: incomingOrg.period.trim().slice(0, 60),
        ...(resolvedOrgAdminName !== undefined ? { adminName: resolvedOrgAdminName } : {}),
        ...(typeof incomingOrg.adminRole === 'string'
          ? { adminRole: incomingOrg.adminRole.trim().slice(0, 120) }
          : prevOrg?.adminRole !== undefined
            ? { adminRole: prevOrg.adminRole }
            : {}),
        ...(typeof incomingOrg.adminEmail === 'string'
          ? { adminEmail: incomingOrg.adminEmail.trim().slice(0, 160) }
          : prevOrg?.adminEmail !== undefined
            ? { adminEmail: prevOrg.adminEmail }
            : {}),
        ...(typeof incomingOrg.adminAvatarUrl === 'string'
          ? { adminAvatarUrl: incomingOrg.adminAvatarUrl.slice(0, 250_000) }
          : prevOrg?.adminAvatarUrl !== undefined
            ? { adminAvatarUrl: prevOrg.adminAvatarUrl }
            : {}),
      }
    : prevOrg;

  const prevAvatars = sharedState?.data.userAvatars ?? {};
  let mergedAvatars: Record<string, string> | undefined =
    Object.keys(prevAvatars).length > 0 ? { ...prevAvatars } : undefined;
  if (nextData.userAvatars && typeof nextData.userAvatars === 'object') {
    mergedAvatars = { ...prevAvatars };
    for (const [rawKey, rawVal] of Object.entries(nextData.userAvatars)) {
      const k = rawKey.trim().toLowerCase().slice(0, 160);
      if (k && typeof rawVal === 'string' && rawVal.length <= 250_000) {
        mergedAvatars[k] = rawVal;
      }
    }
    const entries = Object.entries(mergedAvatars);
    if (entries.length > 300) {
      mergedAvatars = Object.fromEntries(entries.slice(-300));
    }
  }

  const resolvedPaymentSubmissions =
    !shouldUseIncoming('paymentSubmissions') && prevDataSnapshot
      ? prevDataSnapshot.paymentSubmissions ?? []
      : Array.isArray(nextData.paymentSubmissions)
        ? preserveManagerCollections
          ? mergeMemberSafePaymentSubmissions(
              prevDataSnapshot.paymentSubmissions ?? [],
              nextData.paymentSubmissions
            )
          : mergeCollectionArray(
              'paymentSubmissions',
              'paymentSubmissions',
              prevDataSnapshot?.paymentSubmissions,
              nextData.paymentSubmissions,
              150,
              false
            )
        : sharedState?.data.paymentSubmissions ?? [];

  const resolvedSupportTickets =
    !shouldUseIncoming('supportTickets') && prevDataSnapshot
      ? prevDataSnapshot.supportTickets ?? []
      : Array.isArray(nextData.supportTickets)
        ? preserveManagerCollections
          ? mergeMemberSafeSupportTickets(
              prevDataSnapshot.supportTickets ?? [],
              nextData.supportTickets
            )
          : mergeCollectionArray(
              'supportTickets',
              'supportTickets',
              prevDataSnapshot?.supportTickets,
              nextData.supportTickets,
              200,
              false
            )
        : sharedState?.data.supportTickets ?? [];

  const resolvedPasswordResetRequests =
    !shouldUseIncoming('passwordResetRequests') && prevDataSnapshot
      ? prevDataSnapshot.passwordResetRequests ?? []
      : Array.isArray(nextData.passwordResetRequests)
        ? preserveManagerCollections
          ? mergeMemberSafePasswordResetRequests(
              prevDataSnapshot.passwordResetRequests ?? [],
              nextData.passwordResetRequests
            )
          : mergeCollectionArray(
              'passwordResetRequests',
              'passwordResetRequests',
              prevDataSnapshot?.passwordResetRequests,
              nextData.passwordResetRequests,
              200,
              false
            )
        : sharedState?.data.passwordResetRequests ?? [];

  const resolvedMembers = mergeCollectionArray(
    'members',
    'members',
    prevDataSnapshot?.members,
    nextData.members,
    MAX_COLLECTION_ITEMS,
    preserveManagerCollections
  );
  const resolvedMemberIds = new Set<string>();
  for (const rawMem of resolvedMembers) {
    if (rawMem && typeof rawMem === 'object') {
      const id = (rawMem as Record<string, unknown>).id;
      if (typeof id === 'string' && id) resolvedMemberIds.add(id);
    }
  }

  const resolvedActivities = mergeCollectionArray(
    'activities',
    'activities',
    prevDataSnapshot?.activities,
    nextData.activities,
    MAX_COLLECTION_ITEMS,
    preserveManagerCollections
  );
  const resolvedAssets = mergeCollectionArray(
    'assets',
    'assets',
    prevDataSnapshot?.assets,
    nextData.assets,
    MAX_COLLECTION_ITEMS,
    preserveManagerCollections
  );
  const resolvedVisitors = mergeCollectionArray(
    'visitors',
    'visitors',
    prevDataSnapshot?.visitors,
    nextData.visitors,
    MAX_COLLECTION_ITEMS,
    preserveManagerCollections
  );
  const resolvedSekretarisDocs =
    prevDataSnapshot?.sekretarisDocs !== undefined || Array.isArray(nextData.sekretarisDocs)
      ? mergeCollectionArray(
          'sekretarisDocs',
          'sekretarisDocs',
          prevDataSnapshot?.sekretarisDocs,
          nextData.sekretarisDocs,
          1000,
          preserveProtectedSekretaris
        )
      : undefined;
  const resolvedBendaharaUtama =
    prevDataSnapshot?.bendaharaUtamaRecords !== undefined ||
    Array.isArray(nextData.bendaharaUtamaRecords)
      ? mergeCollectionArray(
          'bendaharaUtamaRecords',
          'bendaharaUtamaRecords',
          prevDataSnapshot?.bendaharaUtamaRecords,
          nextData.bendaharaUtamaRecords,
          1000,
          preserveProtectedBendaharaUtama
        )
      : undefined;
  const resolvedBendaharaKegiatan =
    prevDataSnapshot?.bendaharaKegiatanRecords !== undefined ||
    Array.isArray(nextData.bendaharaKegiatanRecords)
      ? mergeCollectionArray(
          'bendaharaKegiatanRecords',
          'bendaharaKegiatanRecords',
          prevDataSnapshot?.bendaharaKegiatanRecords,
          nextData.bendaharaKegiatanRecords,
          1000,
          preserveProtectedBendaharaKegiatan
        )
      : undefined;
  const resolvedQosidah =
    !preserveManagerCollections &&
    shouldUseIncoming('qosidahItems') &&
    Array.isArray(nextData.qosidahItems)
      ? mergeCollectionArray(
          'qosidahItems',
          'qosidahItems',
          prevDataSnapshot?.qosidahItems,
          nextData.qosidahItems,
          500,
          false
        )
      : prevDataSnapshot?.qosidahItems;

  const resolvedAuditLogs = (() => {
    const incomingLogs = Array.isArray(nextData.auditLogs) ? nextData.auditLogs : [];
    if (!prevDataSnapshot) {
      return incomingLogs.slice(0, 500);
    }
    const prevLogs = Array.isArray(prevDataSnapshot.auditLogs) ? prevDataSnapshot.auditLogs : [];
    if (preserveManagerCollections) return prevLogs.slice(0, 500);
    const byId = new Map<string, unknown>();
    for (const log of prevLogs) {
      const id = getItemId(log);
      if (id) byId.set(id, log);
    }
    if (shouldUseIncoming('auditLogs')) {
      for (const log of incomingLogs) {
        const id = getItemId(log);
        if (id) byId.set(id, log);
      }
    }
    const mergedLogs = Array.from(byId.values()).sort((a, b) => {
      const ta = Date.parse(String((a as { timestamp?: unknown })?.timestamp || '')) || 0;
      const tb = Date.parse(String((b as { timestamp?: unknown })?.timestamp || '')) || 0;
      return tb - ta;
    });
    if (mergedLogs.length !== incomingLogs.length) mergeModifiedOutput = true;
    return mergedLogs.slice(0, 500);
  })();

  const resolvedArisan =
    (preserveFullArisan || !shouldUseIncoming('arisan')) && prevDataSnapshot
      ? prevDataSnapshot.arisan
      : preserveProtectedArisan && prevDataSnapshot
        ? {
            currentRound: prevDataSnapshot.arisan.currentRound,
            periodLabel: prevDataSnapshot.arisan.periodLabel,
            contributionAmount: prevDataSnapshot.arisan.contributionAmount,
            participants: (() => {
              const prevById = new Map<string, Record<string, unknown>>();
              for (const rawPrev of prevDataSnapshot.arisan.participants) {
                if (rawPrev && typeof rawPrev === 'object') {
                  const rec = rawPrev as Record<string, unknown>;
                  if (typeof rec.id === 'string') prevById.set(rec.id, rec);
                }
              }
              const nextIds = new Set<string>();
              const merged = nextData.arisan.participants.map((rawNext) => {
                if (!rawNext || typeof rawNext !== 'object') return rawNext;
                const rec = rawNext as Record<string, unknown>;
                const id = typeof rec.id === 'string' ? rec.id : '';
                if (id) nextIds.add(id);
                const prevRec = id ? prevById.get(id) : undefined;
                if (prevRec) {
                  return {
                    ...rec,
                    paid: prevRec.paid,
                    ...(prevRec.paymentMethod !== undefined
                      ? { paymentMethod: prevRec.paymentMethod }
                      : {}),
                    ...(prevRec.paidDate !== undefined ? { paidDate: prevRec.paidDate } : {}),
                    ...(prevRec.monthlyChecks !== undefined
                      ? { monthlyChecks: prevRec.monthlyChecks }
                      : {}),
                  };
                }
                return {
                  ...rec,
                  paid: false,
                };
              });
              for (const [id, prevRec] of prevById.entries()) {
                const isDeletedMemberRow =
                  id.startsWith('ARS-') && !resolvedMemberIds.has(id.slice(4));
                if (
                  !nextIds.has(id) &&
                  !isDeletedMemberRow &&
                  (prevRec.paid === true || prevRec.monthlyChecks)
                ) {
                  merged.push(prevRec);
                }
              }
              return merged;
            })(),
            expenses: mergeCollectionArray(
              'arisan',
              'arisanExpenses',
              prevDataSnapshot.arisan.expenses,
              nextData.arisan.expenses,
              MAX_COLLECTION_ITEMS,
              false
            ),
          }
        : {
            currentRound: nextData.arisan.currentRound,
            periodLabel: nextData.arisan.periodLabel,
            contributionAmount: nextData.arisan.contributionAmount,
            participants: mergeCollectionArray(
              'arisan',
              'arisanParticipants',
              prevDataSnapshot?.arisan.participants,
              nextData.arisan.participants,
              MAX_COLLECTION_ITEMS,
              false
            ),
            expenses: mergeCollectionArray(
              'arisan',
              'arisanExpenses',
              prevDataSnapshot?.arisan.expenses,
              nextData.arisan.expenses,
              MAX_COLLECTION_ITEMS,
              false
            ),
          };

  const nextSnapshot: StoredSharedState = {
    version: nextVersion,
    updatedAt: new Date().toISOString(),
    ...(Object.keys(nextTombstones).length > 0 ? { tombstones: nextTombstones } : {}),
    data: {
      activities: resolvedActivities,
      members: resolvedMembers,
      assets: resolvedAssets,
      visitors: resolvedVisitors,
      arisan: resolvedArisan,
      ...(resolvedSekretarisDocs !== undefined ? { sekretarisDocs: resolvedSekretarisDocs } : {}),
      ...(resolvedBendaharaUtama !== undefined
        ? { bendaharaUtamaRecords: resolvedBendaharaUtama }
        : {}),
      ...(resolvedBendaharaKegiatan !== undefined
        ? { bendaharaKegiatanRecords: resolvedBendaharaKegiatan }
        : {}),
      paymentSubmissions: resolvedPaymentSubmissions,
      supportTickets: resolvedSupportTickets,
      passwordResetRequests: resolvedPasswordResetRequests,
      ...(resolvedQosidah !== undefined ? { qosidahItems: resolvedQosidah } : {}),
      auditLogs: resolvedAuditLogs,
      ...(sanitizedOrg ? { organization: sanitizedOrg } : {}),
      ...(mergedAvatars ? { userAvatars: mergedAvatars } : {}),
    },
  };
  return {
    applied: true,
    mergedWithServer:
      hasConflictMerge ||
      mergeModifiedOutput ||
      preserveManagerCollections ||
      preserveProtectedArisan ||
      preserveProtectedSekretaris ||
      preserveProtectedBendaharaUtama ||
      preserveProtectedBendaharaKegiatan,
    ...(rejectedSections.length > 0 ? { rejectedSections } : {}),
    snapshot: nextSnapshot,
    prevData: prevDataSnapshot,
  };
}

async function commitSharedStateAtomically(
  nextData: SharedSismaData,
  senderId: string,
  seedOnly = false,
  actorToken?: string | null,
  mergeMeta?: {
    baseVersion?: number;
    changedKeys?: string[];
    deletedIds?: Record<string, string[]>;
    replaceAll?: boolean;
  }
): Promise<{
  ok: boolean;
  applied: boolean;
  persistedToCloud: boolean;
  mergedWithServer?: boolean;
  rejectedSections?: string[];
  snapshot: StoredSharedState;
  prevData: SharedSismaData | null;
}> {
  const commitResult = await runSerializedSharedStateTask(async () => {
    await Promise.all([
      ensureVapidKeysSyncedFromKv(),
      syncSharedStateFromKv(sharedState ? 1_000 : 0),
    ]);
    const resolvedPermissions = await classifySyncActorPermissionsAsync(actorToken);
    const result = buildNextSharedStateSnapshot(
      nextData,
      seedOnly,
      actorToken,
      mergeMeta,
      resolvedPermissions
    );
    const canUseCloudMirror =
      Boolean(fcmServiceAccount) && !isAdminFirestoreTemporarilyUnavailable();
    if (!result.applied) {
      return {
        ok: true,
        persistedToCloud:
          result.snapshot.version > 0
            ? KV_ENABLED || (canUseCloudMirror && lastSharedStateCloudPersistOk !== false)
            : false,
        shouldNotify: false,
        ...result,
      };
    }
    let persistedToCloud = false;
    if (KV_ENABLED) {
      const persisted = await kvSet(KV_SHARED_STATE_KEY, result.snapshot);
      if (!persisted) {
        return {
          ok: false,
          applied: false,
          persistedToCloud: false,
          shouldNotify: false,
          snapshot: sharedState ?? result.snapshot,
          prevData: result.prevData,
        };
      }
      persistedToCloud = true;
    }
    // Commit to memory + disk and push to all connected members IMMEDIATELY
    // before running slower cloud backup and push notification fan-out.
    sharedState = result.snapshot;
    persistSharedState(result.snapshot, true);
    broadcastSharedState(result.snapshot, senderId);
    if (Array.isArray(result.snapshot.data.qosidahItems)) {
      const nextQosidah = sanitizeStoredQosidahArray(result.snapshot.data.qosidahItems);
      let qosidahChanged = result.prevData?.qosidahItems === undefined;
      if (!qosidahChanged) {
        try {
          qosidahChanged =
            JSON.stringify(nextQosidah) !== JSON.stringify(result.prevData?.qosidahItems);
        } catch {
          qosidahChanged = true;
        }
      }
      if (qosidahChanged) {
        const prevById = new Map(storedQosidahItems.map((x) => [x.id, x]));
        storedQosidahItems = nextQosidah.map((item) => {
          if (!item.dataUrl) {
            const cached = prevById.get(item.id);
            if (cached?.dataUrl && cached.fileName === item.fileName) {
              return { ...item, dataUrl: cached.dataUrl };
            }
          }
          return item;
        });
        broadcastQosidahUpdate('upsert', 'sync');
        void persistQosidahItems(false).catch(() => {});
      }
    }
    if (!KV_ENABLED && canUseCloudMirror) {
      persistedToCloud = await persistSharedStateToFirestore(result.snapshot).catch(
        () => false
      );
    }
    return {
      ok: true,
      persistedToCloud,
      shouldNotify: !seedOnly,
      ...result,
    };
  });

  if (commitResult.shouldNotify) {
    // Run push notifications outside the state mutex so back-to-back edits broadcast instantly
    void dispatchIncomingStatePushNotifications(
      commitResult.prevData,
      commitResult.snapshot.data
    ).catch(() => {});
  }
  return {
    ok: commitResult.ok,
    applied: commitResult.applied,
    persistedToCloud: commitResult.persistedToCloud,
    mergedWithServer: commitResult.mergedWithServer,
    rejectedSections: commitResult.rejectedSections,
    snapshot: commitResult.snapshot,
    prevData: commitResult.prevData,
  };
}

// Fetch authoritative shared state snapshot (supports lightweight ?sinceVersion=<v> polling)
app.get('/api/sync/state', async (req: Request, res: Response) => {
  const sinceRaw = typeof req.query.sinceVersion === 'string' ? Number(req.query.sinceVersion) : NaN;
  const isPollCheck = Number.isFinite(sinceRaw) && sinceRaw > 0;
  await syncSharedStateFromKv(isPollCheck ? 12_000 : 5_000);
  res.setHeader('Cache-Control', 'no-store');
  const cloudBacked = Boolean(
    KV_ENABLED ||
      (fcmServiceAccount &&
        !isAdminFirestoreTemporarilyUnavailable() &&
        lastSharedStateCloudPersistOk === true)
  );
  if (!sharedState) {
    res.json({
      initialized: false,
      cloudBacked,
      version: 0,
      updatedAt: null,
      data: null,
    });
    return;
  }
  if (isPollCheck && sinceRaw >= sharedState.version) {
    res.json({
      initialized: true,
      cloudBacked,
      unchanged: true,
      version: sharedState.version,
      updatedAt: sharedState.updatedAt,
    });
    return;
  }
  res.json({
    initialized: true,
    cloudBacked,
    version: sharedState.version,
    updatedAt: sharedState.updatedAt,
    data: sharedState.data,
  });
});

// Push shared state update via HTTP (also broadcasts to all WS & SSE clients)
app.post('/api/sync/state', syncLimiter, async (req: Request, res: Response) => {
  const body = req.body as {
    clientId?: unknown;
    seedOnly?: unknown;
    baseVersion?: unknown;
    changedKeys?: unknown;
    deletedIds?: unknown;
    replaceAll?: unknown;
    data?: unknown;
  };
  if (!isValidSharedData(body?.data)) {
    res.status(400).json({ error: 'Format data sinkronisasi tidak valid.' });
    return;
  }
  const senderId =
    typeof body.clientId === 'string' && body.clientId.length <= 80
      ? body.clientId
      : 'http-client';
  const seedOnly = body.seedOnly === true;
  const baseVersion =
    typeof body.baseVersion === 'number' && Number.isFinite(body.baseVersion)
      ? body.baseVersion
      : undefined;
  const changedKeys = Array.isArray(body.changedKeys)
    ? body.changedKeys.filter((k): k is string => typeof k === 'string')
    : undefined;
  const deletedIds = sanitizeDeletedIdsMap(body.deletedIds);
  const replaceAll = body.replaceAll === true;
  const bearerToken = extractRequestAuthToken(req, true);

  const { ok, applied, persistedToCloud, mergedWithServer, rejectedSections, snapshot } =
    await commitSharedStateAtomically(body.data, senderId, seedOnly, bearerToken, {
      baseVersion,
      changedKeys,
      deletedIds,
      replaceAll,
    });
  if (!ok) {
    res.status(503).json({
      ok: false,
      persistedToCloud: false,
      error: 'Penyimpanan cloud sedang sibuk. Perubahan disimpan lokal dan akan dicoba ulang otomatis.',
    });
    return;
  }
  const isInitialized = snapshot.version > 0;
  res.json({
    ok: true,
    applied,
    persistedToCloud,
    initialized: isInitialized,
    version: snapshot.version,
    updatedAt: isInitialized ? snapshot.updatedAt : null,
    ...(rejectedSections && rejectedSections.length > 0 ? { rejectedSections } : {}),
    ...(!isInitialized ? { data: null } : !applied || mergedWithServer ? { data: snapshot.data } : {}),
  });
});

// Server-Sent Events (SSE) fallback stream for environments that restrict WebSockets
app.get('/api/sync/stream', async (req: Request, res: Response) => {
  if (IS_VERCEL) {
    res.status(501).json({ error: 'Streaming SSE dinonaktifkan di mode serverless. Gunakan polling HTTP.' });
    return;
  }
  if (syncSseClients.size >= MAX_SSE_CLIENTS) {
    res.status(503).end();
    return;
  }
  await syncSharedStateFromKv();
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const initPayload = JSON.stringify(
    sharedState
      ? {
          type: 'state:init',
          initialized: true,
          version: sharedState.version,
          updatedAt: sharedState.updatedAt,
          data: sharedState.data,
        }
      : {
          type: 'state:init',
          initialized: false,
          version: 0,
          updatedAt: null,
          data: null,
        }
  );
  res.write(`event: state:init\ndata: ${initPayload}\n\n`);

  syncSseClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(keepAlive);
      syncSseClients.delete(res);
    }
  }, 25_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    syncSseClients.delete(res);
  });
});

// ---------------------------------------------------------------------------
// Access Logs API (Append-only immutable log; DELETE/PUT/PATCH strictly forbidden)
// ---------------------------------------------------------------------------
const accessLogVisitLimiter = createRateLimiter(180, 60_000);
const accessLogActivityLimiter = createRateLimiter(600, 60_000);
const accessLogReadLimiter = createRateLimiter(120, 60_000);

app.get('/api/access-logs', accessLogReadLimiter, async (req: Request, res: Response) => {
  const forceFresh = String(req.query.fresh ?? '').trim() === '1';
  await Promise.all([
    syncClaimedAdminHashFromKv(),
    syncSharedStateFromKv(forceFresh ? 0 : 15_000),
    syncAccessLogsFromStorage(forceFresh ? 0 : 5_000),
  ]);
  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).json({
      error: 'Akses ditolak. Diperlukan sesi pengurus atau administrator.',
    });
    return;
  }
  const rawLimitParam = String(req.query.limit ?? '').trim().toLowerCase();
  const returnAll =
    !rawLimitParam || rawLimitParam === 'all' || rawLimitParam === '0';
  const rawLimit = Number(rawLimitParam);
  const rawOffset = Number(req.query.offset);
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;

  const sortedAll = [...accessLogs].sort(
    (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
  );
  const resultLogs = returnAll
    ? sortedAll.slice(offset)
    : sortedAll.slice(
        offset,
        offset + (Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : sortedAll.length)
      );
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    immutable: true,
    logs: resultLogs,
    total: sortedAll.length,
    hasMore: offset + resultLogs.length < sortedAll.length,
  });
});

interface AppPresenceEntry {
  email: string;
  name: string;
  status: 'online' | 'offline';
  lastSeenAt: number;
  platform: string;
}
const appPresenceMap = new Map<string, AppPresenceEntry>();
const PRESENCE_TTL_MS = 6 * 60 * 60 * 1000;
const PRESENCE_ONLINE_WINDOW_MS = 120_000;
const presenceHeartbeatLimiter = createRateLimiter(120, 60_000);
const presenceReadLimiter = createRateLimiter(120, 60_000);

function pruneAppPresenceMap(nowMs: number): void {
  for (const [k, v] of appPresenceMap.entries()) {
    if (nowMs - v.lastSeenAt > PRESENCE_TTL_MS) {
      appPresenceMap.delete(k);
    }
  }
  if (appPresenceMap.size > 500) {
    const sorted = [...appPresenceMap.entries()].sort((a, b) => a[1].lastSeenAt - b[1].lastSeenAt);
    const removeCount = sorted.length - 500;
    for (let i = 0; i < removeCount; i += 1) {
      appPresenceMap.delete(sorted[i][0]);
    }
  }
}

app.post('/api/presence/heartbeat', presenceHeartbeatLimiter, async (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    status?: unknown;
    platform?: unknown;
    visitToken?: unknown;
  };
  const actor = await resolveVerifiedActorFromRequest(req, body);
  if (!actor?.email) {
    res.status(401).json({ ok: false, error: 'Sesi pengguna tidak terverifikasi.' });
    return;
  }
  const nowMs = Date.now();
  const emailKey = actor.email.trim().toLowerCase();
  const status = String(body.status || 'online').trim().toLowerCase() === 'offline' ? 'offline' : 'online';
  appPresenceMap.set(emailKey, {
    email: emailKey,
    name: String(actor.name || '').trim().slice(0, 120),
    status,
    lastSeenAt: nowMs,
    platform: String(body.platform || '').trim().slice(0, 40),
  });
  pruneAppPresenceMap(nowMs);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, status, lastSeenAt: nowMs });
});

app.get('/api/presence/list', presenceReadLimiter, async (req: Request, res: Response) => {
  if (!(await isValidManagerOrAdminRequestAsync(req))) {
    res.status(401).json({
      ok: false,
      error: 'Akses ditolak. Diperlukan sesi pengurus atau administrator.',
    });
    return;
  }
  const nowMs = Date.now();
  pruneAppPresenceMap(nowMs);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    serverTime: nowMs,
    onlineWindowMs: PRESENCE_ONLINE_WINDOW_MS,
    entries: Array.from(appPresenceMap.values()),
  });
});

app.post('/api/access-logs/visit', accessLogVisitLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    syncAppAdminEmailFromStorage(20_000),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(20_000),
    syncAccessLogsFromStorage(15_000),
  ]);
  const body = (req.body || {}) as {
    platform?: unknown;
    visitToken?: unknown;
    credentialTokens?: unknown;
  };

  const actor = await resolveVerifiedActorFromRequest(req, body);
  if (!actor?.email) {
    res.status(401).json({ error: 'Sesi pengguna tidak terverifikasi untuk pencatatan kunjungan.' });
    return;
  }

  let createdEntry: AccessLogEntry | null = null;
  const recorded = recordAccessLogEvent({
    req,
    email: actor.email,
    memberName: actor.name,
    position: actor.position,
    eventType: 'KUNJUNGAN',
    method: 'Sesi Aktif',
    platformHint: body.platform,
    forceAdminFlag: actor.forceAdmin,
    module: 'Sesi Aplikasi',
    summary: 'Mengakses / membuka aplikasi SISMA dengan sesi aktif',
    deferPersist: true,
    onCreated: (entry) => {
      createdEntry = entry;
    },
  });
  await flushAccessLogEntry(createdEntry);

  res.json({ ok: true, recorded, ...(createdEntry ? { entry: createdEntry } : {}) });
});

app.post('/api/access-logs/activity', accessLogActivityLimiter, async (req: Request, res: Response) => {
  await Promise.all([
    syncAppAdminEmailFromStorage(20_000),
    syncMemberCredentialsFromKv(),
    syncSharedStateFromKv(20_000),
    syncAccessLogsFromStorage(15_000),
  ]);
  const body = (req.body || {}) as {
    id?: unknown;
    eventType?: unknown;
    method?: unknown;
    module?: unknown;
    summary?: unknown;
    targetName?: unknown;
    platform?: unknown;
    visitToken?: unknown;
    credentialTokens?: unknown;
  };

  const actor = await resolveVerifiedActorFromRequest(req, body);
  if (!actor?.email) {
    res.status(401).json({ error: 'Sesi pengguna tidak terverifikasi untuk pencatatan aktivitas.' });
    return;
  }

  const validEvents: AccessLogEventType[] = [
    'MASUK',
    'KELUAR',
    'KUNJUNGAN',
    'AKTIVITAS',
    'KEAMANAN',
  ];
  const eventType: AccessLogEventType = validEvents.includes(body.eventType as AccessLogEventType)
    ? (body.eventType as AccessLogEventType)
    : 'AKTIVITAS';
  const validMethods: AccessLogMethod[] = [
    'Password',
    'Google',
    'Sidik Jari',
    'Registrasi',
    'Sesi Aktif',
    'Logout',
    'Ganti Email',
    'Reset Password',
    'Tambah Data',
    'Ubah Data',
    'Hapus Data',
    'Setujui',
    'Tolak',
    'Upload Dokumen',
    'Pengumuman',
    'Backup',
    'Restore',
    'Buka Menu',
    'Sistem',
  ];
  const method: AccessLogMethod = validMethods.includes(body.method as AccessLogMethod)
    ? (body.method as AccessLogMethod)
    : eventType === 'KUNJUNGAN'
      ? 'Buka Menu'
      : eventType === 'MASUK'
        ? 'Google'
        : eventType === 'KELUAR'
          ? 'Logout'
          : 'Ubah Data';

  let createdEntry: AccessLogEntry | null = null;
  const recorded = recordAccessLogEvent({
    req,
    id: typeof body.id === 'string' ? body.id : undefined,
    email: actor.email,
    memberName: actor.name,
    position: actor.position,
    eventType,
    method,
    platformHint: body.platform,
    forceAdminFlag: actor.forceAdmin,
    module: typeof body.module === 'string' ? body.module : undefined,
    summary: typeof body.summary === 'string' ? body.summary : undefined,
    targetName: typeof body.targetName === 'string' ? body.targetName : undefined,
    deferPersist: true,
    onCreated: (entry) => {
      createdEntry = entry;
    },
  });
  await flushAccessLogEntry(createdEntry);

  res.json({ ok: true, recorded, ...(createdEntry ? { entry: createdEntry } : {}) });
});

app.all('/api/access-logs*', (req: Request, res: Response, next) => {
  if (req.method === 'DELETE' || req.method === 'PUT' || req.method === 'PATCH') {
    res.status(405).json({
      error: 'Data Log Kunjungan bersifat permanen dan tidak dapat dihapus atau diubah.',
    });
    return;
  }
  next();
});

// ---------------------------------------------------------------------------
// Frontend Serving (Vite middleware in dev, static dist/ in production)
// ---------------------------------------------------------------------------
async function startServer() {
  const httpServer = http.createServer(app);

  // Dedicated WebSocket server for real-time data synchronization (/ws/sync)
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 5 * 1024 * 1024,
  });

  wss.on('connection', (socket: AliveWebSocket, upgradeReq: http.IncomingMessage) => {
    if (syncWsClients.size >= MAX_WS_CLIENTS) {
      socket.close(1013, 'Server busy');
      return;
    }
    socket.isAlive = true;
    syncWsClients.add(socket);

    const upgradeCookieToken = (() => {
      const host = String(upgradeReq?.headers['x-forwarded-host'] || upgradeReq?.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      const origin = String(upgradeReq?.headers.origin || '').trim();
      if (host && origin) {
        try {
          if (new URL(origin).host.toLowerCase() !== host) return null;
        } catch {
          return null;
        }
      }
      const rawCookie = upgradeReq?.headers.cookie;
      if (!rawCookie) return null;
      for (const part of rawCookie.split(';')) {
        const eqIdx = part.indexOf('=');
        if (eqIdx <= 0) continue;
        if (part.slice(0, eqIdx).trim() === SESSION_COOKIE_NAME) {
          try {
            return decodeURIComponent(part.slice(eqIdx + 1).trim());
          } catch {
            return part.slice(eqIdx + 1).trim();
          }
        }
      }
      return null;
    })();

    socket.on('pong', () => {
      socket.isAlive = true;
    });

    // Send initial authoritative state immediately upon connect (synced from KV if enabled)
    void syncSharedStateFromKv()
      .catch(() => {})
      .finally(() => {
        if (socket.readyState !== WebSocket.OPEN) return;
        try {
          socket.send(
            JSON.stringify(
              sharedState
                ? {
                    type: 'state:init',
                    initialized: true,
                    version: sharedState.version,
                    updatedAt: sharedState.updatedAt,
                    data: sharedState.data,
                  }
                : {
                    type: 'state:init',
                    initialized: false,
                    version: 0,
                    updatedAt: null,
                    data: null,
                  }
            )
          );
        } catch {
          // Ignore immediate disconnect
        }
      });

    socket.on('message', async (rawMessage) => {
      let msg: {
        type?: unknown;
        clientId?: unknown;
        seedOnly?: unknown;
        authToken?: unknown;
        data?: unknown;
      };
      try {
        msg = JSON.parse(rawMessage.toString('utf8'));
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'pong' }));
        }
        return;
      }

      if (msg.type === 'state:request') {
        await syncSharedStateFromKv();
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(
            JSON.stringify(
              sharedState
                ? {
                    type: 'state:init',
                    initialized: true,
                    version: sharedState.version,
                    updatedAt: sharedState.updatedAt,
                    data: sharedState.data,
                  }
                : {
                    type: 'state:init',
                    initialized: false,
                    version: 0,
                    updatedAt: null,
                    data: null,
                  }
            )
          );
        }
        return;
      }

      if (msg.type === 'state:update' && isValidSharedData(msg.data)) {
        const senderId =
          typeof msg.clientId === 'string' && msg.clientId.length <= 80
            ? msg.clientId
            : 'ws-client';
        const seedOnly = msg.seedOnly === true;
        const wsActorToken =
          (typeof msg.authToken === 'string' && msg.authToken.trim()) || upgradeCookieToken || null;
        const wsBaseVersion =
          typeof (msg as { baseVersion?: unknown }).baseVersion === 'number'
            ? ((msg as { baseVersion: number }).baseVersion)
            : undefined;
        const wsChangedKeys = Array.isArray((msg as { changedKeys?: unknown }).changedKeys)
          ? ((msg as { changedKeys: unknown[] }).changedKeys).filter(
              (k): k is string => typeof k === 'string'
            )
          : undefined;
        const wsDeletedIds = sanitizeDeletedIdsMap(
          (msg as { deletedIds?: unknown }).deletedIds
        );
        const wsReplaceAll = (msg as { replaceAll?: unknown }).replaceAll === true;
        const { ok, applied, persistedToCloud, mergedWithServer, rejectedSections, snapshot } =
          await commitSharedStateAtomically(msg.data, senderId, seedOnly, wsActorToken, {
            baseVersion: wsBaseVersion,
            changedKeys: wsChangedKeys,
            deletedIds: wsDeletedIds,
            replaceAll: wsReplaceAll,
          });
        if (
          (!ok || !applied || mergedWithServer) &&
          socket.readyState === WebSocket.OPEN
        ) {
          const isInitialized = snapshot.version > 0;
          socket.send(
            JSON.stringify({
              type: 'state:init',
              initialized: isInitialized,
              persistedToCloud,
              version: snapshot.version,
              updatedAt: isInitialized ? snapshot.updatedAt : null,
              ...(rejectedSections && rejectedSections.length > 0 ? { rejectedSections } : {}),
              data: isInitialized ? snapshot.data : null,
            })
          );
        }
      }
    });

    socket.on('close', () => {
      syncWsClients.delete(socket);
    });

    socket.on('error', () => {
      syncWsClients.delete(socket);
    });
  });

  // Periodic heartbeat to prune stale mobile connections
  const wsHeartbeat = setInterval(() => {
    for (const client of syncWsClients) {
      if (client.isAlive === false) {
        syncWsClients.delete(client);
        client.terminate();
        continue;
      }
      client.isAlive = false;
      try {
        client.ping();
      } catch {
        syncWsClients.delete(client);
      }
    }
  }, 30_000);

  httpServer.on('close', () => {
    clearInterval(wsHeartbeat);
  });

  // Intercept only /ws/sync upgrades so Vite middleware WebSocket remains intact
  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = req.url || '';
    const pathname = reqUrl.split('?')[0];
    if (pathname === '/ws/sync') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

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
    if (!KV_ENABLED && !fcmServiceAccount) {
      console.warn(
        '[sync] PERINGATAN: Penyimpanan cloud server belum dikonfigurasi (FIREBASE_SERVICE_ACCOUNT_JSON tidak ditemukan). Data login manual (Username & Password) hanya tersimpan di disk lokal dan dapat hilang saat deploy ulang atau cold start serverless.'
      );
    }
  });
}

if (!IS_VERCEL) {
  startServer();
}

export default app;
