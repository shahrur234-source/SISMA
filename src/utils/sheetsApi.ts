import { auth, RESOLVED_FIREBASE_API_KEY } from '../firebase';

/**
 * Klien API Google Sheets (via Google Apps Script Web App) langsung dari sisi client.
 *
 * Menggunakan `import.meta.env.VITE_GAS_WEBAPP_URL` secara langsung di browser tanpa
 * memerlukan proxy atau Runtime Variables di Cloudflare Workers.
 *
 * Aturan CORS Google Apps Script Web App:
 *   - Request GET tidak memakai custom header (Authorization/dll) agar tidak memicu preflight.
 *   - Request POST selalu memakai `Content-Type: text/plain;charset=utf-8` agar menjadi simple request.
 */

const GAS_SESSION_TOKEN_KEY = 'sisma_gas_session_token_v1';
let inMemorySessionToken = (() => {
  if (typeof window === 'undefined') return '';
  try {
    return (
      window.localStorage.getItem(GAS_SESSION_TOKEN_KEY) ||
      window.sessionStorage.getItem(GAS_SESSION_TOKEN_KEY) ||
      ''
    ).trim();
  } catch {
    return '';
  }
})();
let cachedGasConfigured: boolean | null = null;
let cachedGasCheckedAt = 0;
let rawWindowFetch: typeof fetch | null = null;
let bridgeInstalled = false;

export function setSheetsSessionToken(token: string | null | undefined): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  inMemorySessionToken = clean;
  if (typeof window !== 'undefined') {
    try {
      if (clean) {
        window.localStorage.setItem(GAS_SESSION_TOKEN_KEY, clean);
        window.sessionStorage.setItem(GAS_SESSION_TOKEN_KEY, clean);
      } else {
        window.localStorage.removeItem(GAS_SESSION_TOKEN_KEY);
        window.sessionStorage.removeItem(GAS_SESSION_TOKEN_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
}

export function getSheetsSessionToken(): string {
  if (inMemorySessionToken) return inMemorySessionToken;
  if (typeof window !== 'undefined') {
    try {
      const stored = (
        window.localStorage.getItem(GAS_SESSION_TOKEN_KEY) ||
        window.sessionStorage.getItem(GAS_SESSION_TOKEN_KEY) ||
        ''
      ).trim();
      if (stored) {
        inMemorySessionToken = stored;
        return stored;
      }
    } catch {
      // ignore storage errors
    }
  }
  return '';
}

const GAS_URL_STORAGE_KEY = 'sisma_gas_webapp_url_v1';

export function normalizeGasWebAppUrl(rawValue: unknown): string {
  const raw =
    typeof rawValue === 'string'
      ? rawValue
          .trim()
          .replace(/^['"]|['"]$/g, '')
          .trim()
      : '';
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'script.google.com' ||
        parsed.hostname === 'script.googleusercontent.com')
    ) {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

function getBuildTimeGasWebAppUrl(): string {
  const fromImportMeta =
    typeof import.meta !== 'undefined' && import.meta.env
      ? normalizeGasWebAppUrl(import.meta.env.VITE_GAS_WEBAPP_URL)
      : '';
  if (fromImportMeta) return fromImportMeta;

  try {
    const fromDefine =
      typeof __SISMA_GAS_WEBAPP_URL__ === 'string'
        ? normalizeGasWebAppUrl(__SISMA_GAS_WEBAPP_URL__)
        : '';
    if (fromDefine) return fromDefine;
  } catch {
    // ignore if global constant is unavailable
  }

  return '';
}

function getStoredGasWebAppUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return normalizeGasWebAppUrl(window.localStorage.getItem(GAS_URL_STORAGE_KEY));
  } catch {
    return '';
  }
}

export function getDirectGasWebAppUrl(): string {
  return getBuildTimeGasWebAppUrl() || getStoredGasWebAppUrl();
}

export function setRuntimeGasWebAppUrl(rawValue: string): string {
  const normalized = normalizeGasWebAppUrl(rawValue);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(GAS_URL_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(GAS_URL_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
  cachedGasConfigured = null;
  cachedGasCheckedAt = 0;
  if (normalized) {
    installGasFetchBridge();
  }
  return normalized;
}

function getBaseFetch(): typeof fetch {
  if (rawWindowFetch) return rawWindowFetch;
  if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
    return window.fetch.bind(window);
  }
  return fetch.bind(globalThis);
}

async function getCurrentGoogleIdToken(): Promise<string> {
  try {
    const user = auth.currentUser;
    if (!user) return '';
    return await user.getIdToken(false);
  } catch {
    return '';
  }
}

export interface SheetsApiResponse<T = Record<string, unknown>> {
  ok: boolean;
  error?: string;
  unauthorized?: boolean;
  forbidden?: boolean;
  gasConfigured?: boolean;
  [key: string]: unknown;
  data?: T;
}

async function fetchWithTimeout(
  baseFetch: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await baseFetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function sheetsGet<T = Record<string, unknown>>(
  action: string,
  params: Record<string, string | number | boolean | undefined> = {}
): Promise<T & SheetsApiResponse> {
  const directUrl = getDirectGasWebAppUrl();
  const baseFetch = getBaseFetch();
  const query = new URLSearchParams();
  query.set('action', action);
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && String(val) !== '') {
      query.set(key, String(val));
    }
  }
  if (!directUrl) {
    return {
      ok: false,
      error: 'VITE_GAS_WEBAPP_URL belum dikonfigurasi pada build frontend.',
    } as T & SheetsApiResponse;
  }

  const target = directUrl.includes('?')
    ? `${directUrl}&${query.toString()}`
    : `${directUrl}?${query.toString()}`;

  let res: Response;
  try {
    res = await fetchWithTimeout(
      baseFetch,
      target,
      {
        method: 'GET',
        cache: 'no-store',
        redirect: 'follow',
      },
      25_000
    );
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? 'Koneksi ke server Google Sheets melebihi batas waktu. Coba beberapa saat lagi.'
        : 'Gagal terhubung ke server Google Sheets. Periksa koneksi internet Anda.',
    } as T & SheetsApiResponse;
  }
  const text = await res.text();
  try {
    return JSON.parse(text) as T & SheetsApiResponse;
  } catch {
    return {
      ok: false,
      error: `Respons server Google Sheets tidak valid (${res.status}).`,
    } as T & SheetsApiResponse;
  }
}

export async function sheetsPost<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {},
  options?: { googleIdToken?: string; skipAuthToken?: boolean; overrideBearerToken?: string }
): Promise<T & SheetsApiResponse> {
  const directUrl = getDirectGasWebAppUrl();
  if (!directUrl) {
    return {
      ok: false,
      error: 'VITE_GAS_WEBAPP_URL belum dikonfigurasi pada build frontend.',
    } as T & SheetsApiResponse;
  }
  const baseFetch = getBaseFetch();
  const googleIdToken =
    options?.googleIdToken || (options?.skipAuthToken ? '' : await getCurrentGoogleIdToken());
  const sessionToken = options?.skipAuthToken
    ? ''
    : options?.overrideBearerToken || inMemorySessionToken;

  const body = JSON.stringify({
    action,
    token: sessionToken,
    googleIdToken,
    firebaseApiKey: RESOLVED_FIREBASE_API_KEY,
    payload,
  });

  const isUploadAction =
    action === 'sk/save' || action === 'qosidah/save' || action === 'lpjk/save';
  let res: Response;
  try {
    res = await fetchWithTimeout(
      baseFetch,
      directUrl,
      {
        method: 'POST',
        redirect: 'follow',
        // text/plain mencegah OPTIONS preflight pada Google Apps Script Web App
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body,
      },
      isUploadAction ? 60_000 : 35_000
    );
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? 'Permintaan ke server Google Sheets melebihi batas waktu. Coba lagi.'
        : 'Gagal mengirim data ke server Google Sheets. Periksa koneksi internet Anda.',
    } as T & SheetsApiResponse;
  }
  const text = await res.text();
  try {
    const parsed = JSON.parse(text) as T & SheetsApiResponse;
    if (typeof parsed.token === 'string' && parsed.token && action.startsWith('auth/')) {
      setSheetsSessionToken(parsed.token);
    }
    return parsed;
  } catch {
    return {
      ok: false,
      error: `Respons server Google Sheets tidak valid (${res.status}).`,
    } as T & SheetsApiResponse;
  }
}

export async function checkSheetsHealth(force = false): Promise<{
  ok: boolean;
  gasConfigured: boolean;
  fcmConfigured: boolean;
  syncVersion?: string;
}> {
  if (
    !force &&
    cachedGasConfigured !== null &&
    Date.now() - cachedGasCheckedAt < 15_000
  ) {
    return {
      ok: cachedGasConfigured,
      gasConfigured: cachedGasConfigured,
      fcmConfigured: false,
    };
  }
  const directUrl = getDirectGasWebAppUrl();
  if (!directUrl) {
    cachedGasConfigured = false;
    cachedGasCheckedAt = Date.now();
    return { ok: false, gasConfigured: false, fcmConfigured: false };
  }
  try {
    const res = await sheetsGet<{ fcmConfigured?: boolean; syncVersion?: string }>('health');
    cachedGasConfigured = Boolean(res.ok);
    cachedGasCheckedAt = Date.now();
    return {
      ok: Boolean(res.ok),
      gasConfigured: Boolean(res.ok),
      fcmConfigured: Boolean(res.fcmConfigured),
      syncVersion: typeof res.syncVersion === 'string' ? res.syncVersion : undefined,
    };
  } catch {
    cachedGasConfigured = false;
    cachedGasCheckedAt = Date.now();
    return { ok: false, gasConfigured: false, fcmConfigured: false };
  }
}

export async function saveFcmTokenToSheets(input: {
  token: string;
  platform?: string;
  email?: string;
  name?: string;
  memberId?: string;
  label?: string;
}): Promise<{ ok: boolean; matchedMember?: boolean; fcmConfigured?: boolean }> {
  try {
    const res = await sheetsPost<{ matchedMember?: boolean; fcmConfigured?: boolean }>(
      'push/subscribe-native',
      input,
      { skipAuthToken: true }
    );
    return {
      ok: Boolean(res.ok),
      matchedMember: Boolean(res.matchedMember),
      fcmConfigured: Boolean(res.fcmConfigured),
    };
  } catch {
    return { ok: false };
  }
}

function makeJsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function makeFileResponseFromDataUrl(
  dataUrl: string | undefined,
  fallbackMime = 'application/octet-stream'
): Response {
  const raw = typeof dataUrl === 'string' ? dataUrl.trim() : '';
  if (!raw || !raw.startsWith('data:')) {
    return makeJsonResponse({ ok: false, error: 'File dokumen tidak tersedia.' }, 404);
  }
  const commaIdx = raw.indexOf(',');
  if (commaIdx === -1) {
    return makeJsonResponse({ ok: false, error: 'Format file tidak valid.' }, 400);
  }
  const meta = raw.slice(5, commaIdx);
  const payload = raw.slice(commaIdx + 1);
  const mime = meta.split(';')[0]?.trim() || fallbackMime;
  if (meta.includes(';base64')) {
    const bin = atob(payload);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Cache-Control': 'no-store',
      },
    });
  }
  return new Response(decodeURIComponent(payload), {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Cache-Control': 'no-store',
    },
  });
}

function extractAuthHeader(headers?: HeadersInit): string {
  if (!headers) return '';
  if (headers instanceof Headers) {
    const authHdr = headers.get('Authorization') || headers.get('authorization') || '';
    return authHdr.toLowerCase().startsWith('bearer ') ? authHdr.slice(7).trim() : '';
  }
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === 'authorization');
    const val = found?.[1] || '';
    return val.toLowerCase().startsWith('bearer ') ? val.slice(7).trim() : '';
  }
  const rec = headers as Record<string, string>;
  const val = rec.Authorization || rec.authorization || '';
  return val.toLowerCase().startsWith('bearer ') ? val.slice(7).trim() : '';
}

function mapChangedKeyToGasSection(key: string): string {
  if (key === 'profile') return 'organization';
  if (key === 'arisan') return 'arisan';
  return key;
}

async function routeApiRequestDirectlyToGas(
  urlObj: URL,
  init: RequestInit | undefined
): Promise<Response> {
  const pathname = urlObj.pathname;
  const method = (init?.method || 'GET').toUpperCase();
  const bearerFromHeader = extractAuthHeader(init?.headers);
  let bodyObj: Record<string, unknown> = {};
  if (typeof init?.body === 'string' && init.body.trim()) {
    try {
      bodyObj = JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      bodyObj = {};
    }
  }

  const postWithAuth = (action: string, payload: Record<string, unknown>, extra?: { googleIdToken?: string; skipAuthToken?: boolean }) =>
    sheetsPost(action, payload, {
      ...extra,
      overrideBearerToken: bearerFromHeader || undefined,
    });

  // 1. Health
  if (pathname === '/api/health') {
    const res = await sheetsGet('health');
    return makeJsonResponse({ ...res, gasConfigured: Boolean(res.ok) }, res.ok ? 200 : 502);
  }

  // 2. Sync State
  if (pathname === '/api/sync/state' && method === 'GET') {
    const since = urlObj.searchParams.get('sinceVersion') || urlObj.searchParams.get('since') || '';
    const res = await sheetsGet<{
      unchanged?: boolean;
      syncVersion?: string;
      updatedAt?: string;
      state?: Record<string, unknown>;
      data?: Record<string, unknown>;
    }>('state', { since: since || undefined });
    const rawVerStr =
      res.syncVersion !== undefined && res.syncVersion !== null
        ? String(res.syncVersion).trim()
        : '';
    const parsedVer = rawVerStr !== '' ? Number(rawVerStr) : Number.NaN;
    const verNum = Number.isFinite(parsedVer) && parsedVer >= 0 ? parsedVer : 0;
    const serverUpdatedAt =
      typeof res.updatedAt === 'string' && res.updatedAt.trim() ? res.updatedAt.trim() : undefined;
    return makeJsonResponse({
      ok: Boolean(res.ok),
      unchanged: Boolean(res.unchanged),
      version: verNum,
      ...(serverUpdatedAt ? { updatedAt: serverUpdatedAt } : {}),
      persistedToCloud: true,
      data: res.data || res.state,
    });
  }

  if (pathname === '/api/sync/state' && (method === 'POST' || method === 'PUT')) {
    const hasExplicitKeys = Array.isArray(bodyObj.changedKeys);
    const changedKeys = hasExplicitKeys
      ? Array.from(
          new Set(
            (bodyObj.changedKeys as string[])
              .filter((k) => typeof k === 'string' && k.trim().length > 0)
              .map(mapChangedKeyToGasSection)
          )
        )
      : [
          'organization',
          'activities',
          'members',
          'assets',
          'visitors',
          'arisan',
          'sekretarisDocs',
          'bendaharaUtamaRecords',
          'bendaharaKegiatanRecords',
          'paymentSubmissions',
          'supportTickets',
          'passwordResetRequests',
          'qosidahItems',
          'auditLogs',
        ];
    if (hasExplicitKeys && changedKeys.length === 0 && !bodyObj.replaceAll) {
      return makeJsonResponse({
        ok: true,
        applied: true,
        persistedToCloud: true,
      });
    }
    const dataPayload = (bodyObj.data as Record<string, unknown>) || bodyObj;
    const res = await postWithAuth('sync/save', {
      changedSections: changedKeys,
      state: dataPayload,
      deletedIds: bodyObj.deletedIds,
    });
    const rawVerStr =
      res.syncVersion !== undefined && res.syncVersion !== null
        ? String(res.syncVersion).trim()
        : '';
    const parsedVer = rawVerStr !== '' ? Number(rawVerStr) : Number.NaN;
    const verNum = Number.isFinite(parsedVer) && parsedVer >= 0 ? parsedVer : undefined;
    const serverUpdatedAt =
      typeof res.updatedAt === 'string' && res.updatedAt.trim() ? res.updatedAt.trim() : undefined;
    const status = res.unauthorized ? 401 : res.forbidden ? 403 : res.ok ? 200 : 500;
    return makeJsonResponse(
      {
        ok: Boolean(res.ok),
        applied: Boolean(res.ok),
        persistedToCloud: Boolean(res.ok),
        ...(verNum !== undefined ? { version: verNum } : {}),
        ...(serverUpdatedAt ? { updatedAt: serverUpdatedAt } : {}),
        error: res.error,
      },
      status
    );
  }

  // 3. Authentication
  if (pathname === '/api/auth/login' && method === 'POST') {
    const res = await sheetsPost('auth/login', bodyObj, { skipAuthToken: true });
    const u = (res.user as Record<string, unknown> | undefined) || {};
    const status = res.ok ? 200 : 401;
    return makeJsonResponse(
      {
        ...res,
        email: res.email || u.email,
        isAdmin: typeof res.isAdmin === 'boolean' ? res.isAdmin : Boolean(u.isAdmin),
        isManager: typeof res.isManager === 'boolean' ? res.isManager : Boolean(u.isAdmin || u.isManager),
        memberName: res.memberName || u.name,
        position: res.position || u.role,
      },
      status
    );
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    const res = await sheetsPost(
      'auth/register',
      {
        ...bodyObj,
        memberName: bodyObj.memberName || bodyObj.name,
        memberId: bodyObj.memberId || bodyObj.matchedMemberId,
      },
      { skipAuthToken: true }
    );
    const status = res.alreadyExists ? 409 : res.ok ? 200 : 400;
    return makeJsonResponse(
      {
        ...res,
        firestoreRegisteredOk: Boolean(res.ok),
      },
      status
    );
  }

  if (pathname === '/api/auth/google-verify' && method === 'POST') {
    const idTok = String(bodyObj.firebaseIdToken || bodyObj.idToken || '');
    const res = await sheetsPost('auth/google', bodyObj, { googleIdToken: idTok });
    const u = (res.user as Record<string, unknown> | undefined) || {};
    const status = res.ok ? 200 : 401;
    return makeJsonResponse(
      {
        ...res,
        email: res.email || u.email,
        isAdmin: typeof res.isAdmin === 'boolean' ? res.isAdmin : Boolean(u.isAdmin),
        isManager: typeof res.isManager === 'boolean' ? res.isManager : Boolean(u.isAdmin || u.isManager),
        memberName: res.memberName || u.name,
        position: res.position || u.role,
      },
      status
    );
  }

  if (pathname === '/api/auth/session' && method === 'GET') {
    const res = await postWithAuth('auth/session', {});
    const u = (res.user as Record<string, unknown> | undefined) || {};
    return makeJsonResponse(
      {
        ok: Boolean(res.ok),
        authenticated: Boolean(res.authenticated),
        token: bearerFromHeader || inMemorySessionToken || undefined,
        role: u.isAdmin ? 'admin' : u.isManager ? 'manager' : 'member',
        isAdmin: Boolean(u.isAdmin),
        isManager: Boolean(u.isAdmin || u.isManager),
        user: u,
      },
      res.authenticated ? 200 : 401
    );
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const res = await postWithAuth('auth/logout', {});
    setSheetsSessionToken('');
    return makeJsonResponse(res);
  }

  if (pathname === '/api/auth/check-google-eligible' && method === 'POST') {
    const res = await sheetsPost('auth/check-google-eligible', bodyObj, { skipAuthToken: true });
    return makeJsonResponse(res);
  }

  if (pathname === '/api/auth/forgot-password/lookup-phone' && method === 'POST') {
    const res = await sheetsPost('auth/forgot-password/lookup-phone', bodyObj, {
      skipAuthToken: true,
    });
    return makeJsonResponse(res, res.ok ? 200 : res.rateLimited ? 429 : 404);
  }

  if (pathname === '/api/auth/admin/registered-accounts' && method === 'GET') {
    const res = await postWithAuth('registered-accounts/list', {});
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }

  if (pathname === '/api/auth/admin/reset-password' && method === 'POST') {
    const res = await postWithAuth('auth/admin-reset-password', bodyObj);
    const status = res.unauthorized ? 401 : res.forbidden ? 403 : res.ok ? 200 : 400;
    return makeJsonResponse(res, status);
  }

  if (pathname === '/api/auth/change-email' && method === 'POST') {
    const res = await postWithAuth('auth/change-email', bodyObj);
    const status = res.unauthorized ? 401 : res.forbidden ? 403 : res.alreadyExists ? 409 : res.ok ? 200 : 400;
    return makeJsonResponse(res, status);
  }

  // 3b. Mobile Google Handoff (APK / PWA via Chrome)
  if (pathname === '/api/auth/mobile-google/start' && method === 'POST') {
    const res = await sheetsPost('auth/mobile-google/start', bodyObj, { skipAuthToken: true });
    return makeJsonResponse(res, res.ok ? 200 : 400);
  }
  if (pathname === '/api/auth/mobile-google/complete' && method === 'POST') {
    const fbTok = String(bodyObj.firebaseIdToken || '');
    const res = await sheetsPost('auth/mobile-google/complete', bodyObj, {
      googleIdToken: fbTok,
    });
    const status = res.ok ? 200 : res.unauthorized ? 401 : res.forbidden ? 403 : 400;
    return makeJsonResponse(res, status);
  }
  if (pathname === '/api/auth/mobile-google/status' && method === 'POST') {
    const res = await sheetsPost('auth/mobile-google/status', bodyObj, { skipAuthToken: true });
    return makeJsonResponse(res, res.ok ? 200 : res.forbidden ? 403 : 400);
  }
  if (pathname === '/api/auth/mobile-google/exchange' && method === 'POST') {
    const res = await sheetsPost('auth/mobile-google/exchange', bodyObj, { skipAuthToken: true });
    const status = res.ok ? 200 : res.forbidden ? 403 : res.alreadyConsumed ? 409 : 400;
    return makeJsonResponse(res, status);
  }

  // 3c. Biometric & Passkey
  if (pathname === '/api/auth/native-biometric/status' && method === 'GET') {
    const res = await sheetsPost(
      'auth/native-biometric/status',
      {
        credentialId: urlObj.searchParams.get('credentialId') || '',
        email: urlObj.searchParams.get('email') || '',
      },
      { skipAuthToken: true }
    );
    return makeJsonResponse(res);
  }
  if (pathname === '/api/auth/native-biometric/register' && method === 'POST') {
    const res = await postWithAuth('auth/native-biometric/register', bodyObj);
    return makeJsonResponse(res, res.ok ? 200 : res.unauthorized ? 401 : 400);
  }
  if (pathname === '/api/auth/native-biometric/login' && method === 'POST') {
    const res = await sheetsPost('auth/native-biometric/login', bodyObj, { skipAuthToken: true });
    const status = res.ok
      ? 200
      : res.rateLimited
        ? 429
        : res.code === 'NO_CREDENTIAL'
          ? 404
          : res.unauthorized
            ? 401
            : 400;
    return makeJsonResponse(res, status);
  }
  if (pathname === '/api/auth/native-biometric/remove' && method === 'POST') {
    const res = await postWithAuth('auth/native-biometric/remove', bodyObj);
    const status = res.unauthorized ? 401 : res.forbidden ? 403 : res.ok ? 200 : 400;
    return makeJsonResponse(res, status);
  }
  if (pathname === '/api/auth/webauthn/status' && method === 'GET') {
    return makeJsonResponse({ ok: true, hasCredential: false });
  }
  if (pathname.startsWith('/api/auth/webauthn/')) {
    return makeJsonResponse(
      {
        ok: false,
        error: 'Passkey WebAuthn browser belum tersedia pada mode Google Sheets. Gunakan Login Google atau Kata Sandi.',
      },
      400
    );
  }

  // 3d. Lupa Password OTP WhatsApp (langsung ke Google Apps Script)
  if (pathname === '/api/auth/forgot-password/request-otp' && method === 'POST') {
    const res = await sheetsPost('auth/forgot-password/request-otp', bodyObj, {
      skipAuthToken: true,
    });
    const status =
      Number(res.statusCode) ||
      (res.ok ? 200 : res.gatewayNotConfigured ? 503 : res.gatewayError ? 502 : 400);
    return makeJsonResponse(res, status);
  }
  if (pathname === '/api/auth/forgot-password/verify-otp' && method === 'POST') {
    const res = await sheetsPost('auth/forgot-password/verify-otp', bodyObj, {
      skipAuthToken: true,
    });
    const status =
      Number(res.statusCode) ||
      (res.ok ? 200 : res.expired ? 410 : res.tooManyAttempts ? 429 : 400);
    return makeJsonResponse(res, status);
  }
  if (pathname === '/api/auth/forgot-password/reset-password' && method === 'POST') {
    const res = await sheetsPost('auth/forgot-password/reset-password', bodyObj, {
      skipAuthToken: true,
    });
    const status =
      Number(res.statusCode) ||
      (res.ok ? 200 : res.unauthorized ? 401 : res.forbidden ? 403 : 400);
    return makeJsonResponse(res, status);
  }

  // 4. Push & Notifikasi FCM
  if (pathname === '/api/push/announcements' && method === 'GET') {
    return makeJsonResponse(await sheetsGet('announcements'));
  }
  if (pathname === '/api/push/reminders' && method === 'GET') {
    return makeJsonResponse(
      await sheetsGet('reminders', {
        email: urlObj.searchParams.get('email') || '',
        name: urlObj.searchParams.get('name') || '',
        altName: urlObj.searchParams.get('altName') || '',
      })
    );
  }
  if (pathname === '/api/push/summary' && method === 'GET') {
    return makeJsonResponse(
      await sheetsGet('summary', {
        email: urlObj.searchParams.get('email') || '',
        name: urlObj.searchParams.get('name') || '',
        altName: urlObj.searchParams.get('altName') || '',
      })
    );
  }
  if (pathname === '/api/push/public-key' && method === 'GET') {
    const status = await sheetsGet<{
      fcmConfigured?: boolean;
      pushDeviceCount?: number;
      nativeSubscriberCount?: number;
      webSubscriberCount?: number;
      registeredAccountCount?: number;
      subscriberCount?: number;
      deviceCount?: number;
    }>('fcm_status');
    return makeJsonResponse({
      ok: true,
      publicKey: '',
      vapidConfigured: false,
      vapidSource: '',
      fcmConfigured: Boolean(status.fcmConfigured),
      pushDeviceCount: Number(status.pushDeviceCount ?? status.deviceCount ?? 0),
      nativeSubscriberCount: Number(status.nativeSubscriberCount ?? status.deviceCount ?? 0),
      webSubscriberCount: Number(status.webSubscriberCount ?? 0),
      registeredAccountCount: Number(status.registeredAccountCount ?? 0),
      subscriberCount: Number(status.subscriberCount ?? status.pushDeviceCount ?? 0),
      mode: 'fcm-v1-gas',
    });
  }
  if (pathname === '/api/push/subscribe' && method === 'POST') {
    return makeJsonResponse({ ok: false, mode: 'fcm-v1-gas', error: 'Web Push browser belum aktif pada mode Google Sheets langsung.' }, 501);
  }
  if (pathname === '/api/push/unsubscribe' && method === 'POST') {
    return makeJsonResponse({ ok: true });
  }
  if (
    (pathname === '/api/push/admin/login' || pathname === '/api/push/admin/claim') &&
    method === 'POST'
  ) {
    const action =
      pathname === '/api/push/admin/claim' ? 'push/admin/claim' : 'push/admin/login';
    const res = await postWithAuth(action, bodyObj);
    const status = res.ok ? 200 : res.unauthorized ? 401 : res.forbidden ? 403 : 400;
    return makeJsonResponse(res, status);
  }
  if (pathname === '/api/push/admin/status' && method === 'GET') {
    const hasAuth = Boolean(bearerFromHeader || inMemorySessionToken || auth.currentUser);
    if (hasAuth) {
      const authStatus = await postWithAuth('push/admin/status', {});
      if (authStatus.ok) {
        return makeJsonResponse({
          ...authStatus,
          configured: true,
          authenticated: true,
          vapidConfigured: false,
          vapidSource: '',
        });
      }
    }
    const status = await sheetsGet<{
      fcmConfigured?: boolean;
      deviceCount?: number;
      memberTokenCount?: number;
      pushDeviceCount?: number;
      nativeSubscriberCount?: number;
      webSubscriberCount?: number;
      registeredAccountCount?: number;
      subscriberCount?: number;
    }>('fcm_status');
    const pushCount = Number(
      status.pushDeviceCount ?? status.memberTokenCount ?? status.deviceCount ?? 0
    );
    return makeJsonResponse({
      ok: true,
      configured: true,
      authenticated: false,
      vapidConfigured: false,
      vapidSource: '',
      fcmConfigured: Boolean(status.fcmConfigured),
      deviceCount: Number(status.deviceCount || 0),
      pushDeviceCount: pushCount,
      nativeSubscriberCount: Number(status.nativeSubscriberCount ?? pushCount),
      webSubscriberCount: Number(status.webSubscriberCount ?? 0),
      registeredAccountCount: Number(status.registeredAccountCount ?? 0),
      subscriberCount: Number(status.subscriberCount ?? pushCount),
      devices: [],
    });
  }
  if (pathname === '/api/push/apk-link' && method === 'GET') {
    return makeJsonResponse(await sheetsGet('apk_link'));
  }
  if (pathname === '/api/push/subscribe-native' && method === 'POST') {
    return makeJsonResponse(await postWithAuth('push/subscribe-native', bodyObj, { skipAuthToken: true }));
  }
  if (pathname === '/api/push/ack' && method === 'POST') {
    const res = await postWithAuth('push/ack', bodyObj, { skipAuthToken: true });
    return makeJsonResponse(res, res.rateLimited ? 429 : 200);
  }
  if (pathname === '/api/push/broadcast' && method === 'POST') {
    const res = await postWithAuth('push/broadcast', bodyObj);
    const fcmObj =
      res.fcm && typeof res.fcm === 'object'
        ? (res.fcm as {
            sent?: number;
            failed?: number;
            configured?: boolean;
            targetCount?: number;
            lastError?: string;
          })
        : null;
    const normalized = {
      ...res,
      sent: Number(res.sent ?? fcmObj?.sent ?? 0),
      failed: Number(res.failed ?? fcmObj?.failed ?? 0),
      fcmConfigured:
        typeof res.fcmConfigured === 'boolean'
          ? res.fcmConfigured
          : typeof fcmObj?.configured === 'boolean'
            ? fcmObj.configured
            : undefined,
      targetCount: Number(res.targetCount ?? fcmObj?.targetCount ?? 0),
      lastError: fcmObj?.lastError || '',
      announcements: Array.isArray(res.announcements)
        ? res.announcements
        : res.announcement
          ? [res.announcement]
          : undefined,
    };
    return makeJsonResponse(normalized, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }
  if (pathname === '/api/push/remind-member' && method === 'POST') {
    const res = await postWithAuth('push/remind-member', bodyObj);
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }
  if (pathname === '/api/push/test' && method === 'POST') {
    const res = await postWithAuth('push/test', bodyObj);
    return makeJsonResponse(res, res.unauthorized ? 401 : 200);
  }
  if (pathname === '/api/push/announcements/delete' && method === 'POST') {
    const res = await postWithAuth('push/announcement-delete', bodyObj);
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }
  if (pathname.startsWith('/api/push/announcements/') && method === 'DELETE') {
    const id = decodeURIComponent(pathname.slice('/api/push/announcements/'.length));
    const res = await postWithAuth('push/announcement-delete', { id });
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }
  if (pathname === '/api/push/cancel-member' && method === 'POST') {
    const res = await postWithAuth('push/cancel-member', bodyObj);
    const status = res.unauthorized ? 401 : res.forbidden ? 403 : res.ok ? 200 : 400;
    return makeJsonResponse(res, status);
  }

  // 4b. Ekstraksi struk QRIS
  if (pathname === '/api/payments/extract-receipt' && method === 'POST') {
    return makeJsonResponse({
      ok: false,
      detected: false,
      error: 'Nominal belum terbaca otomatis. Silakan ketik jumlah yang dibayar secara manual.',
    });
  }

  // 5. SK, Qosidah, LPJK, Access Logs
  if (pathname === '/api/sk-pengurus' && method === 'GET') {
    const category = urlObj.searchParams.get('category') || '';
    const id = urlObj.searchParams.get('id') || '';
    const q: Record<string, string> = {};
    if (category) q.category = category;
    if (id) q.id = id;
    return makeJsonResponse(await sheetsGet('sk', q));
  }
  if (pathname === '/api/sk-pengurus/file' && method === 'GET') {
    const category = urlObj.searchParams.get('category') || 'sk_kepengurusan';
    const id = urlObj.searchParams.get('id') || '';
    const q: Record<string, string> = {};
    if (category) q.category = category;
    if (id) q.id = id;
    const res = await sheetsGet<{
      sk?: { dataUrl?: string; mimeType?: string } | null;
      items?: Record<string, { dataUrl?: string; mimeType?: string } | null>;
    }>('sk', q);
    const targetDoc =
      id && res.sk
        ? res.sk
        : (res.items && res.items[category]) ||
          (category === 'sk_kepengurusan' ? res.sk : null);
    return makeFileResponseFromDataUrl(targetDoc?.dataUrl, targetDoc?.mimeType || 'application/pdf');
  }
  if (pathname === '/api/sk-pengurus' && (method === 'POST' || method === 'PUT')) {
    const res = await postWithAuth('sk/save', bodyObj);
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }
  if (pathname === '/api/sk-pengurus' && method === 'DELETE') {
    const category =
      urlObj.searchParams.get('category') ||
      (typeof bodyObj.category === 'string' ? bodyObj.category : '') ||
      'sk_kepengurusan';
    const id =
      urlObj.searchParams.get('id') ||
      (typeof bodyObj.id === 'string' ? bodyObj.id : '') ||
      '';
    const res = await postWithAuth('sk/delete', id ? { category, id } : { category });
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }

  if (pathname === '/api/qosidah' && method === 'GET') {
    return makeJsonResponse(await sheetsGet('qosidah'));
  }
  if (pathname === '/api/qosidah' && method === 'POST') {
    const res = await postWithAuth('qosidah/save', bodyObj);
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }
  if (pathname.startsWith('/api/qosidah/') && pathname.endsWith('/file') && method === 'GET') {
    const id = decodeURIComponent(
      pathname.slice('/api/qosidah/'.length, pathname.length - '/file'.length)
    );
    const res = await sheetsGet<{ items?: Array<{ id?: string; dataUrl?: string; mimeType?: string }> }>(
      'qosidah'
    );
    const item = (res.items || []).find((x) => x.id === id);
    return makeFileResponseFromDataUrl(item?.dataUrl, item?.mimeType || 'audio/mpeg');
  }
  if (pathname.startsWith('/api/qosidah/') && (method === 'PUT' || method === 'PATCH')) {
    const id = decodeURIComponent(pathname.slice('/api/qosidah/'.length));
    const res = await postWithAuth('qosidah/save', { ...bodyObj, id });
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }
  if (pathname.startsWith('/api/qosidah/') && method === 'DELETE') {
    const id = decodeURIComponent(pathname.slice('/api/qosidah/'.length));
    const res = await postWithAuth('qosidah/delete', { id });
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }

  if (pathname === '/api/lpjk' && method === 'GET') {
    return makeJsonResponse(await sheetsGet('lpjk'));
  }
  if (pathname === '/api/lpjk' && method === 'POST') {
    const res = await postWithAuth('lpjk/save', bodyObj);
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }
  if (pathname.startsWith('/api/lpjk/') && pathname.endsWith('/file') && method === 'GET') {
    const id = decodeURIComponent(
      pathname.slice('/api/lpjk/'.length, pathname.length - '/file'.length)
    );
    const fileRes = await sheetsGet<{
      dataUrl?: string;
      mimeType?: string;
      fileName?: string;
      notFound?: boolean;
    }>('lpjk_file', { id });
    if (fileRes.ok && fileRes.dataUrl) {
      return makeFileResponseFromDataUrl(fileRes.dataUrl, fileRes.mimeType || 'application/pdf');
    }
    if (fileRes.notFound) {
      return makeJsonResponse(
        { ok: false, error: fileRes.error || 'File PDF LPJK tidak ditemukan.' },
        404
      );
    }
    const listRes = await sheetsGet<{ items?: Array<{ id?: string; dataUrl?: string; mimeType?: string }> }>(
      'lpjk'
    );
    const item = (listRes.items || []).find((x) => x.id === id);
    return makeFileResponseFromDataUrl(item?.dataUrl, item?.mimeType || 'application/pdf');
  }
  if (pathname.startsWith('/api/lpjk/') && method === 'DELETE') {
    const id = decodeURIComponent(pathname.slice('/api/lpjk/'.length));
    const res = await postWithAuth('lpjk/delete', { id });
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }

  if (pathname === '/api/ekinerja/config' && method === 'GET') {
    return makeJsonResponse(await sheetsGet('ekinerja_config'));
  }
  if (pathname === '/api/ekinerja/config' && method === 'POST') {
    const res = await postWithAuth('ekinerja/config/save', bodyObj);
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }
  if (pathname === '/api/profile/avatar' && method === 'POST') {
    const res = await postWithAuth('profile/avatar/save', bodyObj);
    const status = res.unauthorized ? 401 : res.forbidden ? 403 : res.ok ? 200 : 400;
    return makeJsonResponse(res, status);
  }

  if (pathname === '/api/access-logs' && method === 'GET') {
    const res = await postWithAuth('access-logs/list', {
      limit: Number(urlObj.searchParams.get('limit') || '1000'),
      offset: Number(urlObj.searchParams.get('offset') || '0'),
    });
    return makeJsonResponse(res, res.unauthorized ? 401 : res.forbidden ? 403 : 200);
  }
  if (pathname === '/api/access-logs/activity' || pathname === '/api/access-logs/visit') {
    const logs = Array.isArray(bodyObj.logs)
      ? bodyObj.logs
      : [{ id: `LOG-${Date.now()}`, ...bodyObj }];
    return makeJsonResponse(
      await postWithAuth('access-logs/append', { logs }, { skipAuthToken: true })
    );
  }
  if (pathname === '/api/presence/heartbeat' && method === 'POST') {
    const res = await postWithAuth('presence/heartbeat', bodyObj);
    const status = res.unauthorized ? 401 : res.forbidden ? 403 : res.ok ? 200 : 400;
    return makeJsonResponse(res, status);
  }
  if (pathname === '/api/presence/list' && method === 'GET') {
    const res = await postWithAuth('presence/list', {});
    const status = res.unauthorized ? 401 : res.forbidden ? 403 : res.ok ? 200 : 400;
    return makeJsonResponse(res, status);
  }

  return makeJsonResponse(
    {
      ok: false,
      error: `Endpoint ${method} ${pathname} tidak tersedia pada mode langsung Google Sheets.`,
    },
    404
  );
}

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const directUrl = getDirectGasWebAppUrl();
  if (directUrl && typeof window !== 'undefined') {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    try {
      const resolved = new URL(rawUrl, window.location.origin);
      if (resolved.origin === window.location.origin && resolved.pathname.startsWith('/api/')) {
        return await routeApiRequestDirectlyToGas(resolved, init);
      }
    } catch {
      // pass through to original fetch
    }
  }
  return getBaseFetch()(input, init);
}

/**
 * Mengaktifkan bridge client-side agar pemanggilan `fetch('/api/...')`
 * langsung dikirim ke `import.meta.env.VITE_GAS_WEBAPP_URL` tanpa melewati Worker runtime.
 * Menggunakan Object.defineProperty dalam try/catch agar aman di browser/WebView yang
 * mendefinisikan `window.fetch` sebagai getter-only.
 */
export function installGasFetchBridge(): boolean {
  if (typeof window === 'undefined' || bridgeInstalled) {
    return Boolean(getDirectGasWebAppUrl());
  }
  const directUrl = getDirectGasWebAppUrl();
  if (!directUrl) return false;

  const nativeFetch =
    typeof window.fetch === 'function'
      ? window.fetch
      : typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function'
        ? globalThis.fetch
        : null;
  if (!nativeFetch) return false;

  rawWindowFetch = nativeFetch.bind(window);

  const wrappedFetch: typeof fetch = (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => apiFetch(input, init);

  let patched = false;
  const targets: Array<Record<string, unknown>> = [window as unknown as Record<string, unknown>];
  if (typeof globalThis !== 'undefined' && globalThis !== (window as unknown as typeof globalThis)) {
    targets.push(globalThis as unknown as Record<string, unknown>);
  }

  for (const target of targets) {
    try {
      const ownDesc = Object.getOwnPropertyDescriptor(target, 'fetch');
      const proto = Object.getPrototypeOf(target);
      const protoDesc = proto ? Object.getOwnPropertyDescriptor(proto, 'fetch') : undefined;
      const desc = ownDesc || protoDesc;

      if (!ownDesc || ownDesc.configurable) {
        Object.defineProperty(target, 'fetch', {
          value: wrappedFetch,
          writable: true,
          configurable: true,
          enumerable: desc ? Boolean(desc.enumerable) : true,
        });
        patched = true;
        continue;
      }

      if (ownDesc.writable) {
        target.fetch = wrappedFetch;
        patched = true;
      }
    } catch {
      // Abaikan jika target.fetch bersifat read-only / non-configurable;
      // pemanggilan eksplisit lewat apiFetch tetap berjalan normal.
    }
  }

  bridgeInstalled = patched;
  return patched;
}
