function resolveBackendOrigin(env) {
  const raw = typeof env?.BACKEND_ORIGIN === 'string' ? env.BACKEND_ORIGIN.trim() : '';
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export async function onRequest(context) {
  const backendOrigin = resolveBackendOrigin(context.env);
  if (!backendOrigin) {
    return new Response('BACKEND_ORIGIN belum diatur.', { status: 503 });
  }

  const incomingUrl = new URL(context.request.url);
  const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, backendOrigin);

  const headers = new Headers(context.request.headers);
  headers.set('x-forwarded-host', incomingUrl.host);
  headers.set('x-forwarded-proto', incomingUrl.protocol.replace(':', ''));
  headers.delete('host');

  try {
    return await fetch(targetUrl.toString(), {
      method: context.request.method,
      headers,
    });
  } catch {
    return new Response('Gagal menyambungkan WebSocket backend.', { status: 502 });
  }
}
