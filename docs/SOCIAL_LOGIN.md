# 로그인 설정 (이메일 · GitHub · Google)

체단실 로그인 화면은 위에서부터 **이메일+비밀번호 → GitHub로 로그인하기 → Google로 로그인하기 → 회원가입** 순입니다.

- **이메일**: 따로 설정할 것이 없습니다. 회원가입에서 이메일·비밀번호(8자 이상)·사용자명(필수)으로 계정을 만들고, 같은 칸에 예전 아이디를 넣어도 로그인됩니다.
  메일 발송 서비스가 없어 **이메일 인증과 비밀번호 찾기(재설정 메일)는 아직 지원하지 않습니다.**
- **GitHub**: GitHub OAuth App 하나를 등록합니다(아래 GitHub 절).
- **Google**: Google Cloud 프로젝트에 클라이언트 두 개를 만듭니다(아래 Google 절). 웹과 Android 앱이 같은 프로젝트를 씁니다.

설정하지 않은 공급자는 웹에서는 버튼을 눌렀을 때 "아직 설정되지 않았습니다"를 보여 주고, 앱에서는 버튼이 숨겨집니다.

---

# GitHub 로그인

| 어디서 | 로그인 모습 | 필요한 값 |
|---|---|---|
| 웹 (서버) | GitHub 페이지로 갔다가 돌아옴 | 서버 환경변수 `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |
| Android 앱 | 앱이 짧은 코드를 보여 주고, 휴대폰 브라우저의 github.com/login/device 에 입력 | `.env.mobile.local`의 `VITE_GITHUB_CLIENT_ID` (같은 Client ID) |

앱은 GitHub의 기기 로그인(Device Flow)을 씁니다. 비밀 키가 필요 없는 방식이라 앱에는 Client ID만 들어갑니다.

1. GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**
2. Application name: 체단실, Homepage URL: `{PUBLIC_URL}`
3. Authorization callback URL: `{PUBLIC_URL}/api/auth/oauth/github/callback`
   (로컬 개발은 `http://localhost:3000/api/auth/oauth/github/callback`)
4. 만든 뒤 설정 화면에서 **Enable Device Flow** 를 체크하고 저장 (앱 로그인에 필요)
5. **Client ID** → 서버 `GITHUB_CLIENT_ID`, 앱 `VITE_GITHUB_CLIENT_ID`
6. **Generate a new client secret** → 서버 `GITHUB_CLIENT_SECRET` (앱에는 넣지 않습니다)

---

# Google 로그인

| 어디서 | 로그인 모습 | 필요한 값 |
|---|---|---|
| 웹 (서버) | Google 페이지로 갔다가 돌아옴 | 서버 환경변수 `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (웹 클라이언트) |
| Android 앱 | 휴대폰의 Google 계정 선택 창이 바로 뜸 | `.env.mobile.local`의 `VITE_GOOGLE_CLIENT_ID` (같은 웹 클라이언트 ID) + Google에 앱 등록(패키지 이름·SHA-1) |

앱은 Android 기본 기능(Credential Manager의 "Google로 로그인")을 씁니다. Google이 서명한 로그인 토큰을 받아
앱 안의 서버가 Google 공개 키로 서명·발급자·대상·만료·일회용 값(nonce)을 확인한 뒤 로그인합니다.
앱에는 비밀 키가 들어가지 않습니다.

---

## 1. 프로젝트와 동의 화면

1. [Google Cloud Console](https://console.cloud.google.com/)에서 새 프로젝트를 만듭니다.
2. **Google 인증 플랫폼(OAuth 동의 화면)** 을 설정합니다.
   - 앱 이름: 체단실, 사용자 지원 이메일·개발자 연락처: 본인 이메일
   - 대상: **외부**
   - 데이터 접근(범위): `openid`, `email`, `profile` — 기본 범위라 별도 심사가 필요 없습니다.
   - **테스트 사용자**에 로그인할 Google 계정을 추가합니다. 테스트 상태에서는 등록한 계정만 로그인할 수 있고,
     모두에게 열려면 앱을 **게시**합니다.

## 2. 클라이언트 두 개 만들기

**웹 애플리케이션** 클라이언트 (웹 로그인 + 앱이 받는 토큰의 대상)

- 유형: **웹 애플리케이션**
- 승인된 리디렉션 URI: `{PUBLIC_URL}/api/auth/oauth/google/callback`
  (예: `https://fit.example.com/api/auth/oauth/google/callback`, 로컬 개발은 `http://localhost:3000/api/auth/oauth/google/callback`)
- 발급된 **클라이언트 ID** → 서버 `GOOGLE_CLIENT_ID`, 앱 `VITE_GOOGLE_CLIENT_ID`
- 발급된 **보안 비밀** → 서버 `GOOGLE_CLIENT_SECRET` (앱에는 넣지 않습니다)

**Android** 클라이언트 (Google이 이 앱을 알아보게 하는 등록. 코드에 넣는 값은 없음)

- 유형: **Android**
- 패키지 이름: `com.cheodansil.app`
- SHA-1 인증서 지문 (현재 릴리스 서명 키):

  ```
  7E:EC:2C:32:BD:7F:AB:8F:8A:3D:E9:74:4A:5D:D2:AB:0E:22:5C:F9
  ```

  다른 키로 서명한 APK(예: 디버그 빌드)를 쓰면 그 키의 SHA-1도 따로 등록해야 합니다.
  확인 방법: `keytool -list -v -keystore android/cheodansil-release.jks -alias <별칭>`

## 3. 앱(APK) 빌드

프로젝트 루트에 `.env.mobile.local` 파일을 만듭니다 (git에 올라가지 않음).

```
VITE_GOOGLE_CLIENT_ID=1234-abcd.apps.googleusercontent.com
VITE_GITHUB_CLIENT_ID=Ov23liAbCdEf12345678
```

그다음 평소처럼 빌드합니다 (`npm run apk:release`). 값을 넣지 않은 공급자는 앱 로그인 화면에 버튼이 나타나지 않습니다.

## 앱에서 로그인하는 모습

1. 내 계정 → **Google로 로그인하기**
2. 휴대폰의 Google 계정 선택 창이 아래에서 올라옵니다. 계정을 고르고 계속을 누릅니다.
3. 바로 로그인됩니다. 다음부터 같은 계정을 고르면 같은 체단실 계정으로 들어갑니다.

| 안내 문구 | 원인 |
|---|---|
| 이 휴대폰에 Google 계정이 없어요 | 휴대폰 설정에 Google 계정이 없음 |
| 이 앱이 Google에 등록되지 않았습니다 (패키지 이름·SHA-1 확인) | Android 클라이언트의 패키지 이름이나 SHA-1이 실제 APK와 다름 |
| Google 로그인을 확인하지 못했습니다 | 토큰의 대상이 `VITE_GOOGLE_CLIENT_ID`와 다름(웹 클라이언트 ID가 아닌 값을 넣었을 때 등) |

참고: 앱의 기록은 그 휴대폰에만 저장됩니다. 다른 휴대폰에서 같은 Google 계정으로 로그인하면 그 휴대폰에는 새 빈 계정이 만들어집니다.
