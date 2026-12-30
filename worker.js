/**
 * Cloudflare Worker untuk SISMA (https://sisma.shahrur234.workers.dev)
 *
 * Arsitektur Biaya Nol:
 *   - Static assets (dist/) dilayani langsung dari Cloudflare Workers Assets.
 *   - Semua permintaan `/api/*` diteruskan ke Google Apps Script Web App
 *     (`env.GAS_WEBAPP_URL`) yang memakai Google Sheets sebagai database
 *     dan FCM v1 HTTP API untuk notifikasi latar belakang Android.
 *
 * Variabel environment yang perlu diisi di Cloudflare Dashboard:
 *   - GAS_WEBAPP_URL : URL deployment Web App Google Apps Script (`https://script.google.com/macros/s/.../exec`)
 *   - ALLOWED_ORIGIN : (opsional) default https://sisma.shahrur234.workers.dev
 */

function jsonRes(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}

function getGasUrl(env) {
  const raw = String(env.GAS_WEBAPP_URL || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol !== 'https:' ||
      !(
        parsed.hostname === 'script.google.com' ||
        parsed.hostname === 'script.googleusercontent.com'
      )
    ) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

async function callGasGet(gasUrl, params) {
  const target = new URL(gasUrl);
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && String(v) !== '') {
      target.searchParams.set(k, String(v));
    }
  }
  const res = await fetch(target.toString(), {
    method: 'GET',
    redirect: 'follow',
    headers: { Accept: 'application/json' },
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, error: 'Respons Google Apps Script bukan JSON valid.', status: res.status };
  }
}

async function callGasPost(gasUrl, body) {
  const res = await fetch(gasUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, error: 'Respons Google Apps Script bukan JSON valid.', status: res.status };
  }
}

function extractBearer(request) {
  const auth = request.headers.get('Authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

/**
 * Menerjemahkan endpoint REST `/api/*` (Web, Desktop, dan Android APK
 * `SismaNotificationChecker.java`) ke action Google Apps Script.
 */
async function handleApiRequest(request, env, url) {
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const gasUrl = getGasUrl(env);

  // /api/health SELALU mengembalikan JSON (tidak pernah jatuh ke index.html)
  if (pathname === '/api/health') {
    if (!gasUrl) {
      return jsonRes({
        ok: true,
        backend: 'google-sheets-gas',
        gasConfigured: false,
        message: 'Worker aktif. Isi variabel GAS_WEBAPP_URL di Cloudflare Workers untuk menghubungkan Google Sheets.',
        timestamp: new Date().toISOString(),
      });
    }
    const gasHealth = await callGasGet(gasUrl, { action: 'health' });
    return jsonRes({
      ...gasHealth,
      gasConfigured: true,
      worker: 'sisma-cloudflare-worker',
    }, gasHealth.ok === false ? 502 : 200);
  }

  if (!gasUrl) {
    return jsonRes(
      {
        ok: false,
        gasConfigured: false,
        error: 'GAS_WEBAPP_URL belum diatur di Cloudflare Workers.',
      },
      503
    );
  }

  const token = extractBearer(request);
  const googleIdToken = (request.headers.get('X-Google-Id-Token') || '').trim();

  // Endpoint langsung generic proxy untuk sheetsApi.ts
  if (pathname === '/api/gas') {
    if (method === 'GET') {
      const params = {};
      for (const [k, v] of url.searchParams.entries()) {
        params[k] = v;
      }
      const data = await callGasGet(gasUrl, params);
      return jsonRes(data, data.ok === false ? 400 : 200);
    }
    if (method === 'POST') {
      const body = await readJsonBody(request);
      const data = await callGasPost(gasUrl, {
        action: body.action,
        token: body.token || token,
        googleIdToken: body.googleIdToken || googleIdToken,
        payload: body.payload || {},
      });
      return jsonRes(data, data.unauthorized ? 401 : data.forbidden ? 403 : 200);
    }
    return jsonRes({ ok: false, error: 'Method tidak didukung' }, 405);
  }

  // --- Pemetaan kompatibel REST /api/* (Web + Android SismaNotificationChecker.java) ---
  if (pathname === '/api/sync/state' && method === 'GET') {
    const data = await callGasGet(gasUrl, {
      action: 'state',
      since: url.searchParams.get('since') || '',
    });
    return jsonRes(data);
  }
  if (pathname === '/api/sync/state' && (method === 'POST' || method === 'PUT')) {
    const body = await readJsonBody(request);
    const data = await callGasPost(gasUrl, {
      action: 'sync/save',
      token,
      googleIdToken,
      payload: body,
    });
    return jsonRes(data, data.unauthorized ? 401 : data.forbidden ? 403 : 200);
  }

  if (pathname === '/api/push/announcements' && method === 'GET') {
    return jsonRes(await callGasGet(gasUrl, { action: 'announcements' }));
  }
  if (pathname === '/api/push/reminders' && method === 'GET') {
    return jsonRes(
      await callGasGet(gasUrl, {
        action: 'reminders',
        email: url.searchParams.get('email') || '',
        name: url.searchParams.get('name') || '',
      })
    );
  }
  if (pathname === '/api/push/summary' && method === 'GET') {
    return jsonRes(await callGasGet(gasUrl, { action: 'summary' }));
  }
  if (pathname === '/api/push/public-key' && method === 'GET') {
    const status = await callGasGet(gasUrl, { action: 'fcm_status' });
    return jsonRes({
      ok: true,
      publicKey: '',
      fcmConfigured: Boolean(status.fcmConfigured),
      mode: 'fcm-v1-gas',
    });
  }
  if (pathname === '/api/push/admin/status' && method === 'GET') {
    const status = await callGasGet(gasUrl, { action: 'fcm_status' });
    return jsonRes({
      ok: true,
      configured: true,
      authenticated: Boolean(token || googleIdToken),
      fcmConfigured: Boolean(status.fcmConfigured),
      deviceCount: Number(status.deviceCount || 0),
      devices: status.devices || [],
    });
  }
  if (pathname === '/api/push/apk-link' && method === 'GET') {
    return jsonRes(await callGasGet(gasUrl, { action: 'apk_link' }));
  }
  if (pathname === '/api/push/subscribe-native' && method === 'POST') {
    const body = await readJsonBody(request);
    return jsonRes(
      await callGasPost(gasUrl, {
        action: 'push/subscribe-native',
        token,
        googleIdToken,
        payload: body,
      })
    );
  }
  if (pathname === '/api/push/ack' && method === 'POST') {
    const body = await readJsonBody(request);
    return jsonRes(
      await callGasPost(gasUrl, { action: 'push/ack', token, googleIdToken, payload: body })
    );
  }
  if (pathname === '/api/push/broadcast' && method === 'POST') {
    const body = await readJsonBody(request);
    const data = await callGasPost(gasUrl, {
      action: 'push/broadcast',
      token,
      googleIdToken,
      payload: body,
    });
    return jsonRes(data, data.unauthorized ? 401 : data.forbidden ? 403 : 200);
  }
  if (pathname === '/api/push/remind-member' && method === 'POST') {
    const body = await readJsonBody(request);
    const data = await callGasPost(gasUrl, {
      action: 'push/remind-member',
      token,
      googleIdToken,
      payload: body,
    });
    return jsonRes(data, data.unauthorized ? 401 : data.forbidden ? 403 : 200);
  }
  if (pathname === '/api/push/test' && method === 'POST') {
    const body = await readJsonBody(request);
    const data = await callGasPost(gasUrl, {
      action: 'push/test',
      token,
      googleIdToken,
      payload: body,
    });
    return jsonRes(data, data.unauthorized ? 401 : 200);
  }
  if (pathname === '/api/push/announcements/delete' && method === 'POST') {
    const body = await readJsonBody(request);
    const data = await callGasPost(gasUrl, {
      action: 'push/announcement-delete',
      token,
      googleIdToken,
      payload: body,
    });
    return jsonRes(data, data.unauthorized ? 401 : data.forbidden ? 403 : 200);
  }
  if (pathname === '/api/push/cancel-member' && method === 'POST') {
    const body = await readJsonBody(request);
    const data = await callGasPost(gasUrl, {
      action: 'push/cancel-member',
      token,
      googleIdToken,
      payload: body,
    });
    return jsonRes(data, data.unauthorized ? 401 : data.forbidden ? 403 : 200);
  }

  // --- Auth endpoints ---
  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(request);
    const data = await callGasPost(gasUrl, { action: 'auth/login', payload: body });
    return jsonRes(data, data.ok ? 200 : 401);
  }
  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await readJsonBody(request);
    const data = await callGasPost(gasUrl, { action: 'auth/register', payload: body });
    return jsonRes(data, data.ok ? 200 : 400);
  }
  if (pathname === '/api/auth/google-verify' && method === 'POST') {
    const body = await readJsonBody(request);
    const data = await callGasPost(gasUrl, {
      action: 'auth/google',
      googleIdToken: body.idToken || googleIdToken,
      payload: body,
    });
    return jsonRes(data, data.ok ? 200 : 401);
  }
  if (pathname === '/api/auth/session' && method === 'GET') {
    const data = await callGasPost(gasUrl, {
      action: 'auth/session',
      token,
      googleIdToken,
    });
    return jsonRes(data, data.authenticated ? 200 : 401);
  }
  if (pathname === '/api/auth/logout' && method === 'POST') {
    return jsonRes(await callGasPost(gasUrl, { action: 'auth/logout', token }));
  }
  if (pathname === '/api/auth/check-google-eligible' && method === 'POST') {
    const body = await readJsonBody(request);
    return jsonRes(await callGasPost(gasUrl, { action: 'auth/check-google-eligible', payload: body }));
  }
  if (pathname === '/api/auth/admin/registered-accounts' && method === 'GET') {
    return jsonRes(await callGasGet(gasUrl, { action: 'registered_accounts' }));
  }
  if (pathname === '/api/auth/admin/reset-password' && method === 'POST') {
    const body = await readJsonBody(request);
    const data = await callGasPost(gasUrl, {
      action: 'auth/admin-reset-password',
      token,
      googleIdToken,
      payload: body,
    });
    return jsonRes(data, data.unauthorized ? 401 : data.forbidden ? 403 : 200);
  }
  if (pathname === '/api/auth/change-email' && method === 'POST') {
    const body = await readJsonBody(request);
    const data = await callGasPost(gasUrl, {
      action: 'auth/change-email',
      token,
      googleIdToken,
      payload: body,
    });
    return jsonRes(data, data.unauthorized ? 401 : 200);
  }

  // --- SK, Qosidah, LPJK, Access Logs ---
  if (pathname === '/api/sk-pengurus' && method === 'GET') {
    return jsonRes(await callGasGet(gasUrl, { action: 'sk' }));
  }
  if (pathname === '/api/sk-pengurus' && (method === 'POST' || method === 'PUT')) {
    const body = await readJsonBody(request);
    return jsonRes(await callGasPost(gasUrl, { action: 'sk/save', token, googleIdToken, payload: body }));
  }
  if (pathname === '/api/sk-pengurus' && method === 'DELETE') {
    return jsonRes(await callGasPost(gasUrl, { action: 'sk/delete', token, googleIdToken }));
  }

  if (pathname === '/api/qosidah' && method === 'GET') {
    return jsonRes(await callGasGet(gasUrl, { action: 'qosidah' }));
  }
  if (pathname === '/api/qosidah' && method === 'POST') {
    const body = await readJsonBody(request);
    return jsonRes(await callGasPost(gasUrl, { action: 'qosidah/save', token, googleIdToken, payload: body }));
  }
  if (pathname.startsWith('/api/qosidah/') && (method === 'PUT' || method === 'PATCH')) {
    const id = decodeURIComponent(pathname.slice('/api/qosidah/'.length));
    const body = await readJsonBody(request);
    return jsonRes(await callGasPost(gasUrl, { action: 'qosidah/save', token, googleIdToken, payload: { ...body, id } }));
  }
  if (pathname.startsWith('/api/qosidah/') && method === 'DELETE') {
    const id = decodeURIComponent(pathname.slice('/api/qosidah/'.length));
    return jsonRes(await callGasPost(gasUrl, { action: 'qosidah/delete', token, googleIdToken, payload: { id } }));
  }

  if (pathname === '/api/lpjk' && method === 'GET') {
    return jsonRes(await callGasGet(gasUrl, { action: 'lpjk' }));
  }
  if (pathname === '/api/lpjk' && method === 'POST') {
    const body = await readJsonBody(request);
    return jsonRes(await callGasPost(gasUrl, { action: 'lpjk/save', token, googleIdToken, payload: body }));
  }
  if (pathname.startsWith('/api/lpjk/') && method === 'DELETE') {
    const id = decodeURIComponent(pathname.slice('/api/lpjk/'.length));
    return jsonRes(await callGasPost(gasUrl, { action: 'lpjk/delete', token, googleIdToken, payload: { id } }));
  }

  if (pathname === '/api/access-logs' && method === 'GET') {
    return jsonRes(
      await callGasGet(gasUrl, {
        action: 'access_logs',
        limit: url.searchParams.get('limit') || '1000',
        offset: url.searchParams.get('offset') || '0',
      })
    );
  }
  if (pathname === '/api/access-logs/activity' || pathname === '/api/access-logs/visit') {
    const body = await readJsonBody(request);
    return jsonRes(
      await callGasPost(gasUrl, {
        action: 'access-logs/append',
        token,
        googleIdToken,
        payload: { logs: Array.isArray(body.logs) ? body.logs : [{ id: `LOG-${Date.now()}`, ...body }] },
      })
    );
  }

  return jsonRes(
    {
      ok: false,
      error: `Endpoint ${method} ${pathname} tidak tersedia pada backend Google Apps Script.`,
    },
    404
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApiRequest(request, env, url);
      } catch (err) {
        return jsonRes(
          {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          },
          500
        );
      }
    }
    // Layani file statis React/Vite dari ./dist (SPA fallback otomatis ke index.html)
    if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }
    return new Response('Assets binding tidak ditemukan.', { status: 500 });
  },
};
