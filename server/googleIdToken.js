// Verifies a Google ID token (a signed JWT) from the Android app's "Sign in with Google".
// Runs in Node and inside the app's WebView, so it only uses standard APIs (WebCrypto, atob, TextDecoder).
// Checks, as Google documents: RS256 signature with one of Google's current public keys, issuer,
// audience (our web client id), expiry, and the one-time nonce the app asked Google to include.

export const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const CLOCK_SKEW_S = 300;

export class IdTokenError extends Error {}

function b64urlBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJson(s) {
  return JSON.parse(new TextDecoder().decode(b64urlBytes(s)));
}

/** Google's signing keys, cached for as long as Google says (Cache-Control max-age, default 1 hour). */
export function createKeyStore(fetchImpl = fetch) {
  let cache = { keys: [], until: 0 };
  const load = async () => {
    const res = await fetchImpl(GOOGLE_CERTS_URL, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`google certs request failed (${res.status})`);
    const body = await res.json();
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers?.get?.('cache-control') || '')?.[1]) || 3600;
    cache = { keys: Array.isArray(body?.keys) ? body.keys : [], until: Date.now() + Math.min(maxAge, 86400) * 1000 };
    return cache.keys;
  };
  return {
    async find(kid) {
      let keys = cache.until > Date.now() ? cache.keys : await load();
      let jwk = keys.find((k) => k.kid === kid);
      if (!jwk && keys === cache.keys) {
        keys = await load(); // keys rotate: look once more before giving up
        jwk = keys.find((k) => k.kid === kid);
      }
      return jwk || null;
    },
  };
}

/**
 * Returns the token's claims when valid, otherwise throws IdTokenError (bad token) or Error (couldn't reach Google).
 * options: { clientId, nonce, keys: createKeyStore(...), now }
 */
export async function verifyGoogleIdToken(idToken, { clientId, nonce, keys, now = Date.now() }) {
  if (typeof idToken !== 'string' || idToken.length > 8000) throw new IdTokenError('not a token');
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new IdTokenError('not a JWT');
  let header;
  let claims;
  let signature;
  try {
    header = b64urlJson(parts[0]);
    claims = b64urlJson(parts[1]);
    signature = b64urlBytes(parts[2]);
  } catch {
    throw new IdTokenError('malformed JWT');
  }
  if (header?.alg !== 'RS256' || typeof header.kid !== 'string') throw new IdTokenError('unexpected algorithm');

  const jwk = await keys.find(header.kid);
  if (!jwk) throw new IdTokenError('unknown signing key');
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, signed))) throw new IdTokenError('bad signature');

  const nowS = Math.floor(now / 1000);
  if (!ISSUERS.includes(claims.iss)) throw new IdTokenError('wrong issuer');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!clientId || !aud.includes(clientId)) throw new IdTokenError('wrong audience');
  if (!(Number(claims.exp) > nowS - CLOCK_SKEW_S)) throw new IdTokenError('expired');
  if (Number(claims.iat) > nowS + CLOCK_SKEW_S) throw new IdTokenError('issued in the future');
  if (nonce !== undefined && claims.nonce !== nonce) throw new IdTokenError('nonce mismatch');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new IdTokenError('no subject');
  return claims;
}
