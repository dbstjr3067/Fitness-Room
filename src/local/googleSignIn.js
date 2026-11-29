// Google login in the Android app: the phone's own Google account picker (GoogleSignInPlugin.java),
// then the in-app server verifies the returned ID token. A one-time nonce ties the token to this request.
import { api } from '../api.js';

// A Capacitor plugin is a Proxy that turns ANY property into a native call, `then` included. Returned from an
// async function as is, it looks like a promise: `await` calls a native "then" that never answers and the
// login hangs with no picker. So hand out a plain object with just the two methods.
let plugin = null;
async function googlePlugin() {
  if (!plugin) {
    const { registerPlugin } = await import('@capacitor/core');
    const native = registerPlugin('GoogleSignIn');
    plugin = { signIn: (opts) => native.signIn(opts), signOut: () => native.signOut() };
  }
  return plugin;
}

/** Thrown when the user closed the account picker: not an error worth showing. */
export class GoogleSignInCanceled extends Error {}

function messageFor(e) {
  const msg = String(e?.message || '');
  if (e?.code === 'NO_ACCOUNT') return '이 휴대폰에 Google 계정이 없어요. 휴대폰 설정에서 Google 계정을 추가해 주세요';
  // Google answers this when the app's package name / signing key (SHA-1) isn't registered for the client.
  if (/28444|developer console/i.test(msg)) return '이 앱이 Google에 등록되지 않았습니다 (패키지 이름·SHA-1 확인)';
  if (/network|7:/i.test(msg)) return '인터넷 연결을 확인한 뒤 다시 시도하세요';
  return 'Google 로그인에 실패했습니다. 잠시 후 다시 시도하세요';
}

/** Returns the signed-in user, or throws GoogleSignInCanceled / Error(Korean message). */
export async function signInWithGoogle(native = googlePlugin) {
  const { nonce, clientId } = await api('/auth/google/nonce', { method: 'POST' });
  let idToken;
  try {
    ({ idToken } = await (await native()).signIn({ clientId, nonce }));
  } catch (e) {
    if (e?.code === 'CANCELED') throw new GoogleSignInCanceled();
    console.error('[google]', e?.code, e?.message);
    throw new Error(messageFor(e));
  }
  const r = await api('/auth/google/native', { method: 'POST', body: { idToken, nonce } });
  return r.user;
}

/** On logout: forget the chosen account so the picker asks again next time. */
export async function googleSignOut(native = googlePlugin) {
  try {
    await (await native()).signOut();
  } catch {
    // not available (web preview) or nothing to clear
  }
}
