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
  const targetUrl = new URL('/SISMA.apk', backendOrigin);
  return fetch(targetUrl.toString(), {
    method: context.request.method,
    redirect: 'manual',
  });
}
