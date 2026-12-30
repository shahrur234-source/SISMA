import { auth } from '../firebase';

/**
 * Klien API Google Sheets (via Google Apps Script Web App).
 *
 * Jalur komunikasi:
 *   - Di Cloudflare Workers (`https://sisma.shahrur234.workers.dev`): otomatis memakai
 *     proxy same-origin `/api/gas` (worker.js meneruskan ke `env.GAS_WEBAPP_URL` tanpa CORS).
 *   - Bila `VITE_GAS_WEBAPP_URL` diset (mis. uji lokal tanpa Worker), klien memanggil URL
 *     Web App Google Apps Script secara langsung dengan `Content-Type: text/plain;charset=utf-8`
 *     agar tidak memicu preflight OPTIONS CORS.
 */

let inMemorySessionToken = '';
let cachedGasConfigured: boolean | null = null;
let cachedGasCheckedAt = 0;

export function setSheetsSessionToken(token: string | null | undefined): void {
  inMemorySessionToken = typeof token === 'string' ? token.trim() : '';
}

export function getSheetsSessionToken(): string {
  return inMemorySessionToken;
}

export function getDirectGasWebAppUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_GAS_WEBAPP_URL
      ? String(import.meta.env.VITE_GAS_WEBAPP_URL).trim()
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

export async function sheetsGet<T = Record<string, unknown>>(
  action: string,
  params: Record<string, string | number | boolean | undefined> = {}
): Promise<T & SheetsApiResponse> {
  const directUrl = getDirectGasWebAppUrl();
  const baseUrl = directUrl || '/api/gas';
  const query = new URLSearchParams();
  query.set('action', action);
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && String(val) !== '') {
      query.set(key, String(val));
    }
  }
  const target = baseUrl.includes('?') ? `${baseUrl}&${query.toString()}` : `${baseUrl}?${query.toString()}`;
  const res = await fetch(target, {
    method: 'GET',
    cache: 'no-store',
    redirect: 'follow',
    headers: {
      Accept: 'application/json',
      ...(inMemorySessionToken ? { Authorization: `Bearer ${inMemorySessionToken}` } : {}),
    },
  });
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
  options?: { googleIdToken?: string; skipAuthToken?: boolean }
): Promise<T & SheetsApiResponse> {
  const directUrl = getDirectGasWebAppUrl();
  const googleIdToken =
    options?.googleIdToken || (options?.skipAuthToken ? '' : await getCurrentGoogleIdToken());
  const sessionToken = options?.skipAuthToken ? '' : inMemorySessionToken;

  const body = JSON.stringify({
    action,
    token: sessionToken,
    googleIdToken,
    payload,
  });

  const headers: Record<string, string> = directUrl
    ? {
        // text/plain mencegah OPTIONS preflight pada Google Apps Script Web App
        'Content-Type': 'text/plain;charset=utf-8',
        Accept: 'application/json',
      }
    : {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        ...(googleIdToken ? { 'X-Google-Id-Token': googleIdToken } : {}),
      };

  const res = await fetch(directUrl || '/api/gas', {
    method: 'POST',
    redirect: 'follow',
    headers,
    body,
  });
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
  try {
    const directUrl = getDirectGasWebAppUrl();
    const res = directUrl
      ? await sheetsGet<{ fcmConfigured?: boolean; syncVersion?: string }>('health')
      : await fetch(`/api/health?_t=${Date.now()}`, { cache: 'no-store' }).then((r) =>
          r.json() as Promise<SheetsApiResponse & { fcmConfigured?: boolean; syncVersion?: string }>
        );
    const gasConfigured =
      Boolean(directUrl) || res.gasConfigured === true || res.backend === 'google-sheets-gas';
    cachedGasConfigured = Boolean(res.ok && gasConfigured);
    cachedGasCheckedAt = Date.now();
    return {
      ok: Boolean(res.ok),
      gasConfigured,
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
