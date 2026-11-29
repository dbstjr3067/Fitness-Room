import { afterEach, describe, expect, test, vi } from 'vitest';
import { GoogleSignInCanceled, googleSignOut, signInWithGoogle } from './googleSignIn.js';

const api = vi.fn();
vi.mock('../api.js', () => ({ api: (...a) => api(...a) }));

// Like Capacitor's plugin proxy: every property is a native method, `then` too (and a missing one never answers).
const nativeSignIn = vi.fn(async () => ({ idToken: 'jwt' }));
vi.mock('@capacitor/core', () => ({
  registerPlugin: () =>
    new Proxy({}, { get: (_, prop) => (prop === 'signIn' ? nativeSignIn : prop === 'signOut' ? async () => {} : () => new Promise(() => {})) }),
}));

afterEach(() => {
  api.mockReset();
  vi.restoreAllMocks();
});

const plugin = (impl) => async () => ({ signIn: vi.fn(impl), signOut: vi.fn(async () => {}) });

describe('Google login in the app', () => {
  test('nonce → phone account picker → server check → signed-in user', async () => {
    api.mockImplementation(async (path, opts) => {
      if (path === '/auth/google/nonce') return { nonce: 'n-1', clientId: 'web-id' };
      if (path === '/auth/google/native') return { user: { id: 3, displayName: '구글 리프터' }, sent: opts.body };
      throw new Error(path);
    });
    const signIn = vi.fn(async () => ({ idToken: 'jwt' }));
    const user = await signInWithGoogle(async () => ({ signIn }));
    expect(signIn).toHaveBeenCalledWith({ clientId: 'web-id', nonce: 'n-1' });
    expect(api).toHaveBeenLastCalledWith('/auth/google/native', { method: 'POST', body: { idToken: 'jwt', nonce: 'n-1' } });
    expect(user).toEqual({ id: 3, displayName: '구글 리프터' });
  });

  test('the real plugin path: Capacitor\'s proxy is not mistaken for a promise (it used to hang here)', async () => {
    api.mockImplementation(async (path) => (path === '/auth/google/nonce' ? { nonce: 'n-2', clientId: 'web-id' } : { user: { id: 4 } }));
    const user = await Promise.race([signInWithGoogle(), new Promise((_, rej) => setTimeout(() => rej(new Error('hung')), 1000))]);
    expect(nativeSignIn).toHaveBeenCalledWith({ clientId: 'web-id', nonce: 'n-2' });
    expect(user).toEqual({ id: 4 });
    await expect(Promise.race([googleSignOut(), new Promise((_, rej) => setTimeout(() => rej(new Error('hung')), 1000))])).resolves.toBeUndefined();
  });

  test('closing the picker is a quiet cancel; other failures get a clear Korean message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    api.mockResolvedValue({ nonce: 'n', clientId: 'c' });
    const fail = (code, message = '') =>
      signInWithGoogle(
        plugin(async () => {
          throw Object.assign(new Error(message), { code });
        }),
      );
    await expect(fail('CANCELED')).rejects.toBeInstanceOf(GoogleSignInCanceled);
    await expect(fail('NO_ACCOUNT')).rejects.toThrow('Google 계정이 없어요');
    await expect(fail('FAILED', '[28444] Developer console is not set up correctly.')).rejects.toThrow('SHA-1');
    await expect(fail('FAILED', 'boom')).rejects.toThrow('Google 로그인에 실패했습니다');
    expect(api).not.toHaveBeenCalledWith('/auth/google/native', expect.anything());
  });

  test('server errors (e.g. token rejected) reach the login screen as they are', async () => {
    api.mockImplementation(async (path) => {
      if (path === '/auth/google/nonce') return { nonce: 'n', clientId: 'c' };
      throw new Error('Google 로그인을 확인하지 못했습니다. 다시 시도하세요');
    });
    await expect(signInWithGoogle(plugin(async () => ({ idToken: 'x' })))).rejects.toThrow('확인하지 못했습니다');
  });

  test('sign-out never throws', async () => {
    await expect(googleSignOut(async () => ({ signOut: async () => Promise.reject(new Error('x')) }))).resolves.toBeUndefined();
  });
});
