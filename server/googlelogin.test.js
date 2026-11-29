// @vitest-environment node
// Google sign-in in the Android app: ID token verification and login.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { openDb } from './db.js';
import { GOOGLE_CERTS_URL, IdTokenError, createKeyStore, verifyGoogleIdToken } from './googleIdToken.js';

const CLIENT_ID = '1234-web.apps.googleusercontent.com';
const uploadDir = mkdtempSync(join(tmpdir(), 'fr-google-'));

let signingKey; // Google's private key in these tests
let otherKey; // a key Google doesn't publish
let jwks;
let certsCalls;

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
const enc = (obj) => b64url(new TextEncoder().encode(JSON.stringify(obj)));

async function sign(claims, { kid = 'k1', key = signingKey, alg = 'RS256' } = {}) {
  const head = enc({ alg, kid, typ: 'JWT' });
  const body = enc(claims);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`;
}

const nowS = () => Math.floor(Date.now() / 1000);
const claims = (extra = {}) => ({
  iss: 'https://accounts.google.com',
  aud: CLIENT_ID,
  sub: '10769150350006150715113',
  email: 'lifter@gmail.com',
  email_verified: true,
  name: '구글 리프터',
  picture: 'https://lh3.googleusercontent.com/a/x',
  iat: nowS(),
  exp: nowS() + 3600,
  ...extra,
});

const fakeGoogle = vi.fn(async (url) => {
  if (url === GOOGLE_CERTS_URL) {
    certsCalls++;
    return new Response(JSON.stringify(jwks), { status: 200, headers: { 'cache-control': 'public, max-age=20000' } });
  }
  return new Response('{}', { status: 404 });
});

beforeAll(async () => {
  const params = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
  signingKey = await crypto.subtle.generateKey(params, true, ['sign', 'verify']);
  otherKey = await crypto.subtle.generateKey(params, true, ['sign', 'verify']);
  const pub = await crypto.subtle.exportKey('jwk', signingKey.publicKey);
  jwks = { keys: [{ kty: 'RSA', alg: 'RS256', use: 'sig', kid: 'k1', n: pub.n, e: pub.e }] };
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  certsCalls = 0;
  fakeGoogle.mockClear();
});

describe('Google ID token checks', () => {
  const verify = (token, opts = {}) => verifyGoogleIdToken(token, { clientId: CLIENT_ID, keys: createKeyStore(fakeGoogle), ...opts });

  test('a genuine token passes and returns its claims', async () => {
    const c = await verify(await sign(claims({ nonce: 'n1' })), { nonce: 'n1' });
    expect(c).toMatchObject({ sub: '10769150350006150715113', name: '구글 리프터', email: 'lifter@gmail.com' });
  });

  test.each([
    ['another app’s token', { aud: 'someone-else.apps.googleusercontent.com' }],
    ['a different issuer', { iss: 'https://evil.example' }],
    ['an expired token', { exp: nowS() - 3600, iat: nowS() - 7200 }],
    ['a token from the future', { iat: nowS() + 3600 }],
    ['no subject', { sub: '' }],
  ])('rejects %s', async (_name, extra) => {
    await expect(verify(await sign(claims(extra)))).rejects.toBeInstanceOf(IdTokenError);
  });

  test('rejects forged signatures, unknown keys, other algorithms and the wrong nonce', async () => {
    await expect(verify(await sign(claims(), { key: otherKey }))).rejects.toThrow('bad signature');
    await expect(verify(await sign(claims(), { kid: 'unknown' }))).rejects.toThrow('unknown signing key');
    await expect(verify(await sign(claims(), { alg: 'HS256' }))).rejects.toThrow('unexpected algorithm');
    await expect(verify(await sign(claims({ nonce: 'a' })), { nonce: 'b' })).rejects.toThrow('nonce mismatch');
    // a tampered payload with the original signature
    const [h, , s] = (await sign(claims())).split('.');
    await expect(verify(`${h}.${enc(claims({ sub: 'attacker' }))}.${s}`)).rejects.toThrow('bad signature');
    await expect(verify('not-a-token')).rejects.toBeInstanceOf(IdTokenError);
    await expect(verify(null)).rejects.toBeInstanceOf(IdTokenError);
  });

  test("Google's keys are cached, and fetched again when a new key id appears", async () => {
    const keys = createKeyStore(fakeGoogle);
    await verifyGoogleIdToken(await sign(claims()), { clientId: CLIENT_ID, keys });
    await verifyGoogleIdToken(await sign(claims()), { clientId: CLIENT_ID, keys });
    expect(certsCalls).toBe(1);
    await expect(verifyGoogleIdToken(await sign(claims(), { kid: 'rotated' }), { clientId: CLIENT_ID, keys })).rejects.toThrow();
    expect(certsCalls).toBe(2);
  });
});

describe('signing in from the app', () => {
  let db;
  const makeApp = (env = { GOOGLE_CLIENT_ID: CLIENT_ID }, fetchImpl = fakeGoogle) => {
    db = openDb(':memory:');
    return createApp({ db, env: { NODE_ENV: 'test', ...env }, ai: null, uploadDir, socialMode: 'native', fetchImpl });
  };

  test('providers in the app: Google with the client id it needs, GitHub by code', async () => {
    let r = await request(makeApp()).get('/api/auth/providers');
    expect(r.body.providers).toEqual([
      { id: 'google', label: 'Google', enabled: true, mode: 'native', clientId: CLIENT_ID },
      { id: 'github', label: 'GitHub', enabled: false, mode: 'device' },
    ]);
    r = await request(makeApp({})).get('/api/auth/providers');
    expect(r.body.providers[0]).toMatchObject({ enabled: false, clientId: null });
  });

  test('nonce → token → signed in; the same Google account finds the same user', async () => {
    const app = makeApp();
    const agent = request.agent(app);
    const { nonce, clientId } = (await agent.post('/api/auth/google/nonce')).body;
    expect(clientId).toBe(CLIENT_ID);
    const r = await agent.post('/api/auth/google/native').send({ nonce, idToken: await sign(claims({ nonce })) });
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ displayName: '구글 리프터', email: 'lifter@gmail.com', providers: ['google'] });
    expect((await agent.get('/api/auth/me')).body.user.id).toBe(r.body.user.id);

    const again = request.agent(app);
    const n2 = (await again.post('/api/auth/google/nonce')).body.nonce;
    const r2 = await again.post('/api/auth/google/native').send({ nonce: n2, idToken: await sign(claims({ nonce: n2 })) });
    expect(r2.body.user.id).toBe(r.body.user.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM users').get().n).toBe(1);
  });

  test('a nonce works once, must be ours, and must match the token', async () => {
    const app = makeApp();
    const agent = request.agent(app);
    const { nonce } = (await agent.post('/api/auth/google/nonce')).body;
    const token = await sign(claims({ nonce }));
    expect((await agent.post('/api/auth/google/native').send({ nonce, idToken: token })).status).toBe(200);
    // replaying the same token
    expect((await request(app).post('/api/auth/google/native').send({ nonce, idToken: token })).status).toBe(400);
    // a nonce we never issued
    expect((await request(app).post('/api/auth/google/native').send({ nonce: 'made-up', idToken: token })).status).toBe(400);
    // our nonce, but the token was issued for another one
    const n2 = (await request(app).post('/api/auth/google/nonce')).body.nonce;
    const bad = await request(app).post('/api/auth/google/native').send({ nonce: n2, idToken: await sign(claims({ nonce: 'other' })) });
    expect(bad.status).toBe(401);
    expect(bad.body.error).toMatch(/Google 로그인을 확인하지 못했습니다/);
  });

  test("unverified emails aren't stored; Google being unreachable is reported as such", async () => {
    let app = makeApp();
    let agent = request.agent(app);
    let { nonce } = (await agent.post('/api/auth/google/nonce')).body;
    const r = await agent.post('/api/auth/google/native').send({ nonce, idToken: await sign(claims({ nonce, email_verified: false })) });
    expect(r.body.user.email).toBeNull();

    app = makeApp(undefined, vi.fn(async () => {
      throw new TypeError('network down');
    }));
    agent = request.agent(app);
    ({ nonce } = (await agent.post('/api/auth/google/nonce')).body);
    const down = await agent.post('/api/auth/google/native').send({ nonce, idToken: await sign(claims({ nonce })) });
    expect(down.status).toBe(502);
    expect(down.body.error).toMatch(/인터넷 연결/);
  });

  test('not configured, or the web server: no app sign-in routes', async () => {
    expect((await request(makeApp({})).post('/api/auth/google/nonce')).status).toBe(404);
    const web = createApp({ db: openDb(':memory:'), env: { GOOGLE_CLIENT_ID: CLIENT_ID }, ai: null, uploadDir });
    expect((await request(web).post('/api/auth/google/nonce')).status).toBe(404);
    expect((await request(web).get('/api/auth/providers')).body.providers).toEqual([
      { id: 'google', label: 'Google', enabled: false, mode: 'redirect' },
      { id: 'github', label: 'GitHub', enabled: false, mode: 'redirect' },
    ]);
  });
});
