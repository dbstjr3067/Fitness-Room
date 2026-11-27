import { useEffect, useState } from 'react';
import { Eye, LogIn, UserPlus } from 'lucide-react';
import { api } from '../../api.js';
import { Card, Pill } from '../../components/ui.jsx';
import { useApp } from '../../state/AppContext.jsx';
import { BRAND_ICONS } from '../../components/BrandIcons.jsx';
import DeviceLoginSheet from './DeviceLoginSheet.jsx';

// Login screen, top to bottom: email + password (green 로그인), GitHub, Google, 회원가입.
// Brand buttons keep each service's own colors and logo.
// Android app: records are stored on the phone. Google uses the phone's own account picker, GitHub a code
// entered on github.com; each is shown only when the app was built with its client id.
const MOBILE = import.meta.env.VITE_LOCAL_BACKEND === 'true';
const PROVIDER_ORDER = ['github', 'google'];

export default function LoginScreen() {
  const { login, register, demoLogin, signedIn, loginError, setLoginError } = useApp();
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [form, setForm] = useState({ email: '', password: '', password2: '', displayName: '', promoOptIn: false });
  const [providers, setProviders] = useState([]);
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deviceLogin, setDeviceLogin] = useState(null); // GitHub code login in the app

  useEffect(() => {
    api('/auth/providers')
      .then((r) => {
        setProviders(r.providers);
        setDemo(r.demo);
      })
      .catch(() => {});
  }, []);

  const run = async (fn) => {
    setBusy(true);
    setLoginError(null);
    try {
      await fn();
    } catch (e) {
      setLoginError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (m) => {
    setMode(m);
    setLoginError(null);
    setForm((f) => ({ ...f, password: '', password2: '' }));
  };

  const onLogin = (e) => {
    e.preventDefault();
    run(() => login(form.email.trim(), form.password));
  };

  const onRegister = (e) => {
    e.preventDefault();
    if (!form.displayName.trim()) {
      setLoginError('사용자명을 입력하세요');
      return;
    }
    if (form.password !== form.password2) {
      setLoginError('비밀번호가 서로 다릅니다');
      return;
    }
    run(() => register(form.email.trim(), form.password, form.displayName.trim(), form.promoOptIn));
  };

  const onSocial = (p) => {
    if (!p.enabled) {
      setLoginError(`${p.label} 로그인이 아직 설정되지 않았습니다 (서버에 앱 키 필요)`);
      return;
    }
    setLoginError(null);
    if (p.mode === 'device') {
      setDeviceLogin(p);
      return;
    }
    if (p.mode !== 'native') {
      window.location.href = `/api/auth/oauth/${p.id}`;
      return;
    }
    run(async () => {
      const { signInWithGoogle, GoogleSignInCanceled } = await import('../../local/googleSignIn.js');
      try {
        signedIn(await signInWithGoogle());
      } catch (e) {
        if (!(e instanceof GoogleSignInCanceled)) throw e;
      }
    });
  };

  // GitHub above Google; the app shows only the logins it was built with (the web lists both).
  const shown = PROVIDER_ORDER.map((id) => providers.find((p) => p.id === id)).filter((p) => p && (!MOBILE || p.enabled));

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // GitHub / Google buttons; `verb` is 로그인하기 or 가입하기 (a first social login makes the account)
  const socialButtons = (verb) =>
    shown.length > 0 && (
      <div className="social-list">
        {shown.map((p) => {
          const Icon = BRAND_ICONS[p.id];
          return (
            <button key={p.id} type="button" className={`social-btn social-${p.id}`} onClick={() => onSocial(p)} disabled={busy}>
              {Icon && (
                <span className="social-mark" aria-hidden="true">
                  <Icon />
                </span>
              )}
              <span>
                {p.label}로 {verb}
              </span>
            </button>
          );
        })}
      </div>
    );

  if (mode === 'register') {
    return (
      <div className="screen-body login">
        <div className="login-head">
          <h2>회원가입</h2>
          <p className="muted">이메일로 체단실 계정을 만듭니다</p>
        </div>
        <Card>
          <form className="form" onSubmit={onRegister}>
            <label>
              <span>이메일</span>
              <input type="email" value={form.email} onChange={set('email')} autoComplete="email" required autoCapitalize="none" />
            </label>
            <label>
              <span>비밀번호</span>
              <input type="password" value={form.password} onChange={set('password')} autoComplete="new-password" required minLength={8} />
            </label>
            <label>
              <span>비밀번호 확인</span>
              <input type="password" value={form.password2} onChange={set('password2')} autoComplete="new-password" required />
            </label>
            <label>
              <span>사용자명</span>
              <input value={form.displayName} onChange={set('displayName')} maxLength={30} required autoComplete="nickname" />
            </label>
            <p className="muted small">비밀번호: 8자 이상</p>
            <label className="check-row">
              <input type="checkbox" checked={form.promoOptIn} onChange={(e) => setForm((f) => ({ ...f, promoOptIn: e.target.checked }))} />
              <span className="small">(선택) 이벤트·새 익스텐션 등 홍보성 알림 수신에 동의합니다</span>
            </label>
            {loginError && <p className="error" role="alert">{loginError}</p>}
            <Pill type="submit" icon={UserPlus} disabled={busy} className="block pill-complete">
              가입하기
            </Pill>
          </form>
        </Card>
        {socialButtons('가입하기')}
        <button type="button" className="link-btn login-switch" onClick={() => switchMode('login')}>
          이미 계정이 있나요? 로그인
        </button>
        {deviceLogin && <DeviceLoginSheet provider={deviceLogin} onClose={() => setDeviceLogin(null)} />}
      </div>
    );
  }

  return (
    <div className="screen-body login">
      <div className="login-head">
        <h2>체단실 시작하기</h2>
        {MOBILE ? (
          <p className="muted">운동 기록은 이 휴대폰에 저장됩니다. 앱에서는 비밀번호를 찾을 수 없으니 꼭 기억해 두세요.</p>
        ) : (
          <p className="muted">운동 기록은 서버에 안전하게 저장됩니다</p>
        )}
      </div>

      <Card>
        <form className="form" onSubmit={onLogin}>
          <label>
            <span>이메일</span>
            <input
              type="text"
              inputMode="email"
              value={form.email}
              onChange={set('email')}
              autoComplete="username"
              required
              autoCapitalize="none"
              placeholder="you@example.com"
            />
          </label>
          <label>
            <span>비밀번호</span>
            <input type="password" value={form.password} onChange={set('password')} autoComplete="current-password" required />
          </label>
          {loginError && <p className="error" role="alert">{loginError}</p>}
          <Pill type="submit" icon={LogIn} disabled={busy} className="block pill-complete">
            로그인
          </Pill>
        </form>
      </Card>

      {socialButtons('로그인하기')}

      <button type="button" className="signup-btn" onClick={() => switchMode('register')}>
        <UserPlus size={16} aria-hidden="true" /> 회원가입
      </button>

      {demo && (
        <button type="button" className="link-btn login-switch" onClick={() => run(demoLogin)} disabled={busy}>
          <Eye size={14} aria-hidden="true" /> 체험 계정으로 둘러보기
        </button>
      )}
      {deviceLogin && <DeviceLoginSheet provider={deviceLogin} onClose={() => setDeviceLogin(null)} />}
    </div>
  );
}
