// Google login.
// - Web: OAuth 2.0 authorization code (redirect). Enabled when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set.
// - Android app: the phone's own "Sign in with Google" (Credential Manager) returns a signed ID token for the
//   web client id; the in-app server verifies it with Google's public keys (server/googleIdToken.js).
//   Enabled when GOOGLE_CLIENT_ID is set (no secret in the app).

export const PROVIDERS = {
  google: {
    label: 'Google',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    profileUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile',
    parseProfile: (p) => ({ id: p.sub, name: p.name, email: p.email_verified === false ? null : p.email, avatar: p.picture }),
  },
};

export function providerConfig(env, id) {
  if (typeof id !== 'string' || !Object.hasOwn(PROVIDERS, id)) return null;
  const p = PROVIDERS[id];
  const key = id.toUpperCase();
  const clientId = env[`${key}_CLIENT_ID`];
  const clientSecret = env[`${key}_CLIENT_SECRET`];
  return { ...p, id, clientId, clientSecret, enabled: Boolean(clientId && clientSecret) };
}

export function callbackUrl(env, id) {
  const base = (env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '');
  return `${base}/api/auth/oauth/${id}/callback`;
}

export function authorizeUrl(cfg, { redirectUri, state }) {
  const url = new URL(cfg.authorizeUrl);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('state', state);
  if (cfg.scope) url.searchParams.set('scope', cfg.scope);
  return url.toString();
}

const FETCH_TIMEOUT_MS = 10000;

function timeoutSignal() {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(FETCH_TIMEOUT_MS) : undefined;
}

// Provider data is untrusted: keep only non-empty strings, trimmed and length-capped.
function text(v, max) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

export function cleanProfile(p) {
  const id = typeof p?.id === 'number' && Number.isFinite(p.id) ? String(p.id) : text(p?.id, 200);
  if (!id) throw new Error('profile has no id');
  const avatar = text(p.avatar, 1000);
  return {
    id,
    name: text(p.name, 30),
    email: text(p.email, 200),
    avatar: avatar && /^https?:\/\//i.test(avatar) ? avatar : null,
  };
}

export async function fetchProfile(cfg, { code, state, redirectUri, fetchImpl = fetch }) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code,
    redirect_uri: redirectUri,
    state,
  });
  const tokenRes = await fetchImpl(cfg.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
    signal: timeoutSignal(),
  });
  const token = await tokenRes.json();
  if (!tokenRes.ok || typeof token?.access_token !== 'string' || !token.access_token) {
    throw new Error(`token exchange failed (${tokenRes.status})`);
  }
  return fetchUserProfile(cfg, token.access_token, fetchImpl);
}

export async function fetchUserProfile(cfg, accessToken, fetchImpl = fetch) {
  const profileRes = await fetchImpl(cfg.profileUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'User-Agent': 'fitness-room',
    },
    signal: timeoutSignal(),
  });
  if (!profileRes.ok) throw new Error(`profile request failed (${profileRes.status})`);
  return cleanProfile(cfg.parseProfile((await profileRes.json()) || {}));
}
