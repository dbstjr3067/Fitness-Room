// fetch() for the in-app server's requests to Google during login (its public signing keys).
// Requests to other sites from the WebView can be blocked by CORS, so on the phone they go through
// Capacitor's native HTTP instead. Elsewhere (tests, browser preview) the normal fetch is used.

/** Form bodies are sent as text; native HTTP returns parsed JSON or text, rebuilt here into a Response. */
export function makeNativeFetch(http, fallback = globalThis.fetch) {
  return async function nativeFetch(url, init = {}) {
    const target = String(url);
    if (!http || !/^https:\/\//i.test(target)) return fallback(url, init);
    const headers = { ...(init.headers || {}) };
    const body = init.body === undefined || init.body === null ? undefined : String(init.body);
    const r = await http.request({
      url: target,
      method: init.method || 'GET',
      headers,
      data: body,
      responseType: 'text',
      connectTimeout: 10000,
      readTimeout: 10000,
    });
    const text = typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? null);
    const outHeaders = { 'Content-Type': 'application/json' };
    for (const [k, v] of Object.entries(r.headers || {})) {
      if (/^cache-control$/i.test(k) && typeof v === 'string') outHeaders['Cache-Control'] = v;
    }
    return new Response(text, { status: r.status, headers: outHeaders });
  };
}

/** Native HTTP when running inside the Android app, otherwise the browser's fetch. */
export async function appFetch() {
  try {
    const { Capacitor, CapacitorHttp } = await import('@capacitor/core');
    if (Capacitor.isNativePlatform()) return makeNativeFetch(CapacitorHttp);
  } catch {
    // not inside Capacitor
  }
  return (...args) => globalThis.fetch(...args);
}
