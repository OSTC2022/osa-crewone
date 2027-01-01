## 요약

`SG`·`MY`·`PH` 글로벌 첫 크루를 받기 전 필수 P0 세트를 한 번에 적용했습니다. **KR(한국어) 기존 화면·문구·메일은 100% 그대로**이고, `crewone_country` 쿠키가 SG·MY·PH(로케일 `en`)일 때만 영문으로 분기합니다.

### 1. 이메일 인증·비밀번호 재설정 메일 & Auth API 오류 영문화
- `lib/mailer.ts` — `buildEmailVerificationEmail` / `buildPasswordResetEmail` 에 `locale?: "ko" | "en"` 추가(기본 `ko`).
  - `en`: 제목 `[CrewOne] Your sign-up verification code` / `[CrewOne] Reset your password`, 본문·HTML 전체 영문(한글 0건), 요청 시각은 UTC 표기, 문의처 `contact@crewone.co.kr`.
  - `ko`: 기존 제목·본문·HTML 1글자도 변경 없음(테스트로 deepEqual 검증).
- `lib/i18n/api-messages.ts` (신규 순수 모듈) — 인증 API 메시지 ko/en 사전 + `requestLocale(request)` + `localizeRateLimitResponse`.
- 5개 라우트(`send-email-code` · `verify-email-code` · `login` · `forgot-password` · `crews/lookup`)가 `crewone_country` 쿠키 로케일로 오류·안내 메시지를 분기하고, 429 레이트리밋 응답도 `en` 이면 문구만 영문화(헤더·retryAfter 유지). `ko` 문자열은 기존 원문과 100% 동일.

### 2. 소셜 신규 가입(`Google`·`Kakao`) `country`·`time_zone` 저장
- `app/api/auth/oauth/complete/route.ts` — 요청 body 의 검증된 `country` 우선, 없으면 `crewone_country` 쿠키, 기본 `KR`. `crew_members` insert 에 `country`·`time_zone` 을 함께 저장합니다(069 적용 완료 전제).
  - `SG` → `Asia/Singapore` · `MY` → `Asia/Kuala_Lumpur` · `PH` → `Asia/Manila` · `KR` → `Asia/Seoul`
- `lib/i18n/countries.ts` — `resolveSignupCountry`, `signupCountryMeta` 순수 헬퍼 추가.
- `components/oauth-complete-view.tsx` — 현재 국가(`useI18n().country`)를 body 로 전달.

### 3. 이용약관·개인정보처리방침 영문판
- `components/legal/terms-en.tsx` (신규) — English Terms of Service 12개 조항(약관 원문과 조항별 대응, 스팸 제한 수치·Garmin·VDOT 고지 그대로 반영).
- `components/legal/privacy-en.tsx` (신규) — English Privacy Policy 10개 섹션(수집 항목 표·비공개 원칙·보존/파기·처리위탁·Garmin 원칙) + **SG PDPA 2012 / MY PDPA 2010 / PH Data Privacy Act 2012** 기본 권리·현지 감독기관(PDPC·Personal Data Protection Commissioner·NPC)·문의처 `contact@crewone.co.kr` 안내(법률 자문 대체 아님을 명시).
- `app/(site)/terms/page.tsx` · `app/(site)/privacy/page.tsx` — `generateMetadata` + `getRequestLocale()` 분기. `en` 은 영문 컴포넌트, `ko` 는 기존 한국어 원문 JSX 그대로.

### 4. `/en` SEO · `<html lang>` · `hreflang` · 영문 OG · sitemap
- `app/layout.tsx` — async RootLayout, 요청 로케일에 맞춰 `<html lang="en">` ↔ `<html lang="ko">`, 영문 메타(title/description/keywords/OG `en_US`/Twitter)·JSON-LD `inLanguage: "en-US"`.
- `app/(site)/en/page.tsx` — `alternates.languages` (`ko` `/` · `en` `/en` · `x-default` `/`) + 영문 OG/Twitter 이미지 `/brand/crewone-og-en.png`.
- `public/brand/crewone-og-en.png` (신규 1200×630) — 기존 한국어 OG 와 같은 브랜드 톤의 영문 공유 카드("The home of running crews · CrewOne · Crew boards · Shared calendars · Weekly runs · Races").
- `app/sitemap.ts` — `/en` 추가, 홈 ↔ `/en` hreflang(`ko`·`en`·`x-default`) 상호 연결.
- `proxy.ts` — `/en` 첫 방문(국가 쿠키 없음) 시 `crewone_country=SG` 기본 쿠키 저장 → 같은 요청부터 `lang="en"`·영문 헤더/푸터. 기존 `?from=` 초대 first-touch 쿠키 로직 유지.

### 5. `/cal/[token]` 메타데이터 시간대 일치
- `generateMetadata` 가 `todayKstDateKey()` 대신 본문과 같은 `crewone_country` 쿠키 → `todayDateKeyForCountry(visitorCountry)` 로 "오늘"을 계산해 `getRsvpWeek(token, todayKey)` 캐시까지 동일. 자정 경계에서 미리보기와 본문이 어긋나지 않음. `en` 방문자는 OG `locale: en_US`.

## 검증
- `npx tsc --noEmit` 통과
- `npm run lint` — 0 errors (기존 warnings 44건 그대로)
- `npm run test:unit` — **1042 tests / 1042 pass** (신규 `scripts/global-p0.test.mjs` 20건 포함: EN 메일 한글 0건, ko 메일 원문 유지, SG/MY/PH/KR 국가·시간대 매핑, Auth API EN/KO 분기, 429 영문화, 영문 약관·개인정보 한글 0건, hreflang·OG·sitemap·cal 시간대)
- `npm run build` 통과
- 로컬 `next start` 실측: `/en` 첫 방문 → 200 · `<html lang="en">` · `og:locale=en_US` · `og:image=…/crewone-og-en.png` · `hreflang ko/en/x-default` · `Set-Cookie crewone_country=SG`, `/terms`·`/privacy` SG 쿠키 → 영문/무쿠키 → 한국어 원문, Auth API 5곳 SG/MY/PH 영문·KR 한국어 응답 확인.

## 건드리지 않은 파일
- `components/crew-console.tsx`, `app/api/admin/members/route.ts` (병렬 `feat/admin-console-country-filter` 작업 충돌 방지 — 변경 없음)
