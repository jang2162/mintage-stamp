# 웹 관리 화면 — 설계

2026-12-04. 웹 UI 로 관리되는 서비스로 가는 세 프로젝트 중 ②. ①(설정의 정본을 서버로, `2026-12-04-server-config-design.md`)은 병합됐다. ③ 템플릿 편집기는 이 프로젝트에 없다.

## 왜

사용자는 여러 프로젝트의 브랜드 에셋(원본·산출물·설정)을 한 서버에서 관리한다. ①로 설정의 정본이 서버로 옮겨졌지만, 지금은 그것을 CLI(`mintage config get/set`, `preset put` …)와 API 로만 다룰 수 있다. 사람이 브라우저에서 보고 고치는 관리 화면이 필요하다. 혼자 쓰는 서비스다.

## 목표

- 브라우저에서 프로젝트·원본·설정(프로필)·산출물·템플릿 목록·프리셋·토큰을 보고 다룬다. 화면은 시안 11장 중 편집기를 뺀 10장이다(시안: 아래 「화면」).
- 레포를 프로젝트에 연결하는 방법(`mintage init --project`)과 `mintage.json` 을 화면이 만들어 준다.
- **토큰을 프로젝트별로 묶는다.** 레포 CI 에 넣는 토큰은 그 프로젝트만 건드린다.
- 서버 하나·컨테이너 하나로 웹과 API 를 함께 낸다.

## 하지 않는 것

- 템플릿 편집기(캔버스)와 템플릿 삭제는 ③.
- 여러 사용자·사용자 계정. 로그인은 관리 토큰 하나다.
- 폰트 관리 화면. 폰트는 지금처럼 API(`PUT /api/v1/fonts/:name`)로 올린다.
- 원본 판 되돌리기 버튼. 판 이력은 보기만 한다(되돌리려면 그 파일을 다시 올린다).
- 옛 토큰·DB 이전. 배포 전이다(R49 와 같다).

## 실패로 치는 것

- **프로젝트 토큰이 다른 프로젝트나 전역 자원을 건드린다.**
- **브라우저에 관리 토큰이 남는다**(localStorage·쿠키 평문). 브라우저에는 세션 쿠키만 남는다.
- **다른 사이트가 로그인된 브라우저로 쓰기 요청을 보낸다(CSRF).**
- **화면이 오래된 설정을 저장해 남의 수정을 덮는다.** 설정·프리셋 저장은 지금처럼 `If-Match` 판 확인을 지난다.
- **에이전트가 루트 주소만 받고 사용법(`/llms.txt`)을 못 찾는다.** 웹 화면이 `/` 를 차지해도 길이 남아야 한다.
- 실수 한 번으로 프로젝트가 지워진다.

## 갈래 (Approaches)

| 갈래 | 무엇 | 판단 |
| --- | --- | --- |
| **A. React + Vite 단일 페이지 앱을 서버가 함께 낸다** | `apps/web` 의 빌드 결과를 Hono 가 `/` 아래에서 정적으로 내보내고, 화면은 기존 `/api/v1` 을 부른다 | **선택.** ③ 편집기가 어차피 브라우저 앱이라 같은 React 위에 얹는다. core 타입·검증을 화면에서 그대로 쓴다. 형제 프로젝트 `wirebound` 와 같은 구성. 대가는 빌드 단계 하나. |
| B. 서버가 HTML 을 그린다(Hono JSX + htmx) | 빌드 없음 | ③ 때문에 화면 기술이 둘로 갈라진다. 산출물 실시간 갱신도 따로 손봐야 한다. |
| C. Next.js·SvelteKit 같은 별도 서버 | — | 컨테이너 하나·쿠키 하나 결정과 맞지 않아 뺐다. |

## 토큰을 프로젝트별로

- `tokens` 에 `project TEXT NULL` 을 더한다. `NULL` = 모든 프로젝트.
- 권한 판정은 범위(`read < push < admin`)와 프로젝트 두 축이다.
  - `/api/v1/projects/:p/…` 라우트: 토큰의 `project` 가 `NULL` 이거나 `:p` 와 같아야 한다. 다르면 403 `forbidden_project`.
  - 전역 쓰기(사용자 프리셋 쓰기·지우기, 폰트 쓰기, 토큰 발급·목록·폐기, 프로젝트 만들기·목록·지우기): `project` 가 `NULL` 인 토큰만(범위는 지금 규칙 그대로). 프로젝트 토큰은 403 `forbidden_project`.
  - 전역 읽기(`GET /presets`·`/presets/…`, `GET /health`, `GET /templates/builtin/:name`, `GET /fonts`): 프로젝트 토큰도 된다(`init` 이 프리셋을 읽는다).
  - **blob:** 지금의 전역 `GET /api/v1/blobs/:hash` 는 모든 프로젝트 토큰(과 세션)만 쓴다. 프로젝트 토큰용으로 `GET /api/v1/projects/:p/blobs/:hash` 를 새로 두고, 그 해시가 그 프로젝트의 원본 판·산출물 파일·템플릿 중 하나일 때만 낸다(아니면 404 — 있다는 사실도 알리지 않는다). CLI `pull` 은 이 프로젝트 경로로 옮긴다. 해시만 알면 다른 프로젝트의 원본을 읽는 길을 막는다.
  - 토큰 발급 범위는 지금처럼 `read`·`push` 뿐이다. 그래서 전역 쓰기(프리셋·폰트·토큰)는 실제로 관리 토큰과 웹 세션만 한다. 모든 프로젝트 `push` 토큰은 프로젝트 만들기(`PUT /api/v1/projects/:p`)를 할 수 있다 — 이 라우트는 경로 모양이 프로젝트 라우트지만 「모든 프로젝트 토큰만」 예외로 다룬다(프로젝트 토큰은 자기 프로젝트도 새로 만들 수 없다 — 이미 있으니 필요 없다).
  - 관리 토큰(`MINTAGE_ADMIN_TOKEN`)과 웹 세션은 `admin` + 모든 프로젝트.
- 토큰 발급 `POST /api/v1/tokens` 본문에 `project?: string` 을 더한다. 없는 프로젝트면 404.
- `last_used_at` 을 둔다(인증이 통과할 때 갱신 — 같은 분 안이면 다시 쓰지 않는다). 토큰 화면의 「마지막 사용」.
- 프로젝트를 지우면 그 프로젝트에 묶인 토큰도 폐기한다.
- 이전 없음: 배포 전이라 `project` 칸이 없던 토큰은 다시 발급한다.

## 웹 로그인과 세션

- `POST /api/v1/session` 본문 `{ token, remember }`. 관리 토큰과 같을 때만(시간 일정 비교, 지금의 `safeEqual`) 세션을 만든다. 그 밖의 토큰으로는 웹에 로그인하지 않는다(웹은 관리 화면이다).
- 세션: `sessions(id_hash TEXT PRIMARY KEY, created_at, expires_at)`. 쿠키에는 무작위 세션 id 만 담고 DB 에는 해시만 둔다. `remember` 면 30일, 아니면 브라우저 세션 쿠키(서버 쪽 만료 12시간).
- 쿠키: `mintage_session`, `HttpOnly`, `SameSite=Strict`, `Path=/`, `PUBLIC_URL` 이 `https` 면 `Secure`.
- `DELETE /api/v1/session` 은 로그아웃(행 삭제·쿠키 제거). `GET /api/v1/session` 은 로그인 여부(화면이 첫 진입에 쓴다).
- **CSRF:** 쿠키로 인증된 요청 중 `GET`·`HEAD` 가 아닌 것은 `Origin` 이 서버 자신(요청 호스트 또는 `PUBLIC_URL`)이어야 하고, 헤더 `X-Mintage-Client: web` 이 있어야 한다. 아니면 403 `csrf`. `Authorization` 헤더 요청(CLI·CI)은 지금 그대로.
- 관리 토큰이 바뀌면(서버 재시작 시 환경 변수가 다르면) 기존 세션을 모두 지운다 — 시작할 때 관리 토큰 해시를 저장해 두고 다르면 `sessions` 를 비운다.
- 로그인 실패를 반복하면 늦춘다: 같은 IP 에서 1분에 10회를 넘으면 429(메모리 카운터, 혼자 쓰는 서버라 충분). IP 는 기본으로 소켓 주소다. 리버스 프록시 뒤면 `MINTAGE_TRUST_PROXY=1` 일 때만 `X-Forwarded-For` 의 맨 오른쪽 값을 쓴다(위조된 앞쪽 값을 믿지 않는다). 배포 가이드에 이 변수를 적는다.

## 새로 필요한 API

화면이 쓰는데 지금 없는 것이다. 모두 `llms.txt` 에 싣는다(라우트 일치 테스트가 지킨다).

| 메서드·경로 | 범위 | 하는 일 |
| --- | --- | --- |
| `GET /api/v1/projects` | read, 모든 프로젝트 토큰 | 프로젝트 목록. 항목: `name`, `configVersion`, 산출물 수 `{ done, pending, failed }`, 원본 자리 수, `updatedAt`(설정·원본·산출물 중 가장 늦은 것). |
| `GET /api/v1/projects/:p` | read | 위 항목 하나 + 최근 작업 10개(`{ outputId, status, error, updatedAt }`). 개요 화면. |
| `DELETE /api/v1/projects/:p` | admin, 모든 프로젝트 | 프로젝트와 설정 판·원본 기록·산출물 기록·템플릿·묶인 토큰을 지운다. 본문 `{ confirm: "<프로젝트 이름>" }` 이 이름과 같아야 한다(아니면 400). blob 은 남긴다(다른 프로젝트와 공유될 수 있다 — 정리는 후속). |
| `GET /api/v1/projects/:p/sources/:slot/versions` | read | 그 자리의 판 이력(언어별): `{ locale, version, hash, contentType, size, updatedAt }[]`, 최신 먼저. 판 기록은 이미 모두 남아 있다(`sources` 의 키가 판까지 포함). `size` 는 저장돼 있지 않아 blob 에서 구한다(또는 업로드 때 저장하도록 칸을 더한다 — 구현 쪽 판단). |
| `DELETE /api/v1/projects/:p/sources/:slot` | push | 그 자리의 모든 언어 판 기록을 지우고 재조정한다(그 원본을 쓰는 산출물은 「원본 없음」 실패가 된다). |
| `GET /api/v1/projects/:p/templates` | read | 프로젝트 템플릿 목록 `{ name, updatedAt, size: [w, h], usedBy: profile[] }` + 내장 템플릿 목록(`builtin: true`). |
| `GET /api/v1/projects/:p/templates/:name` | read | 템플릿 JSON. (`project/` 없이 이름만.) 내장은 `GET /api/v1/templates/builtin/:name`. |
| `GET /api/v1/templates/builtin/:name` | read | 내장 템플릿 JSON. |
| `GET /api/v1/fonts` | read | 폰트 목록 `{ name, weight, style, hash }`(설정 화면의 글꼴 고르기). |
| `GET /api/v1/projects/:p/blobs/:hash` | read | 그 프로젝트가 쓰는 blob 만(위 「blob」). 화면의 미리보기도 이것을 쓴다. |
| `GET /api/v1/tokens` | admin, 모든 프로젝트 | 토큰 목록 `{ id, name, scope, project, createdAt, lastUsedAt }`(해시·평문은 없다). |
| `GET/POST/DELETE /api/v1/session` | — | 위 「웹 로그인과 세션」. |

- 원본·산출물 이미지 미리보기는 `GET /api/v1/projects/:p/blobs/:hash`·`…/outputs/:id/files?name=` 를 쓴다. 세션 쿠키로 인증되므로 `<img src>` 가 그대로 된다. 응답에 `Cache-Control: private, max-age=31536000, immutable`(blob 은 해시 주소라 바뀌지 않는다).
- 업로드는 지금의 `PUT …/sources/:slot`(바이트 본문)을 화면이 그대로 쓴다.

## 웹 화면

시안: `https://claude.ai/artifact/3tXYT5LgYdVYpwj4J3y6Dv`(편집기 장은 ③). 시안의 색·글꼴·배치를 따른다 — 어두운 바탕(`#0F172A`), IBM Plex Sans KR + JetBrains Mono. 강조색은 시안의 초록이 아니라 로고의 청록이고, 색 값의 정본은 `apps/web/src/theme.css` 다.

| 화면 | 경로 | 하는 일 |
| --- | --- | --- |
| 로그인 | `/login` | 관리 토큰 입력, 「30일 유지」. 아래에 `/llms.txt` 안내 한 줄. |
| 프로젝트 목록 | `/` | 카드: 이름, 산출물 상태 수, 설정 판, 마지막 변경. 「새 프로젝트」(이름 입력 → `PUT project`). |
| 개요 | `/p/:p` | 산출물 상태 요약, 최근 작업, 바로가기. |
| 원본 | `/p/:p/sources` | 설정이 참조하는 자리 + 올라와 있는 자리 목록. 자리·언어별로 끌어다 놓아 올리기, 미리보기, 판 이력(펼침), 자리 지우기. 설정이 참조하는데 없는 자리는 「없음」 표시. |
| 설정 · 프로필 | `/p/:p/config` | 언어 목록·기본 언어, 프로필 목록과 프로필 폼(프리셋·템플릿·변수(언어별)·원본 자리 연결·장·기기·크기). 「JSON 으로 보기」 토글로 문서 전체를 직접 고칠 수 있다. 저장은 `If-Match`. 판 이력 패널과 되돌리기. |
| 산출물 | `/p/:p/outputs` | 프로필별 묶음, 미리보기, 상태(완료·생성 중·실패와 이유), 파일 내려받기. 생성 중인 것이 있으면 2초마다 다시 불러와 저절로 바뀐다. |
| 템플릿 | `/p/:p/templates` | 내장·프로젝트 템플릿 목록, 크기, 쓰는 프로필, 미리보기 — 그 템플릿을 쓰는 산출물이 있으면 그 이미지, 없으면 크기만 그린 자리표시(견본 값으로 바로 그리는 렌더 API 는 ③ 편집기와 함께 만든다). 「JSON 파일 올리기」(지금의 `PUT templates/:name`). 편집은 ③. |
| 레포 연결 | `/p/:p/connect` | CLI 4단계와 `mintage.json` 만들기(프로필 체크·경로 고치기·복사·내려받기). 제안 경로는 core 의 `suggestOutputPath`·`profileAxes` 를 그대로 쓴다. |
| 프리셋 | `/presets` | 내장·사용자 프리셋 표, 쓰는 프로필 수, 사용자 프리셋 만들기·고치기·지우기(사용 중이면 지우기 막힘), 내장 템플릿 종류 프리셋 복제(묶음은 복제 불가). 규격표 내보내기(`?format=table`). |
| 토큰 | `/tokens` | 발급(이름·범위 `read`/`push`·프로젝트 또는 「모든 프로젝트」) — 평문은 한 번만 보여 주고 복사 버튼, 목록·마지막 사용·폐기. 시안의 「admin」 선택지는 없다(관리 권한은 관리 토큰과 세션뿐). |

- 공통: 왼쪽 내비게이션(시안), 오류는 서버의 `ApiError` 를 그대로 보여 주고 422 이슈는 그 필드 옆에 붙인다. 412 는 「다른 곳에서 바뀌었어요 — 다시 불러오기」 와 내 변경 보존(다시 불러온 뒤 내 JSON 을 비교해 볼 수 있게).
- 세션이 만료되면(401) 로그인으로 보내고, 로그인 뒤 원래 화면으로 돌아온다.
- 화면 언어는 한국어로 시작한다. 문자열은 한 모듈에 모아 영어를 나중에 더할 수 있게 한다.
- 접근성: 키보드로 모든 조작, 포커스 표시, 색만으로 상태를 나타내지 않는다(아이콘·글자 함께), 폭 360px 까지 무너지지 않는다.

## 서버가 웹을 내보내는 방식

- 빌드한 웹(`apps/web/dist`)을 서버가 정적으로 낸다. 위치는 환경 변수 `MINTAGE_WEB_DIR`(이미지 안 기본값을 둔다). 없으면 웹 없이 API 만 뜬다(테스트·개발).
- 라우팅: `/api/…`, `/llms.txt` 는 지금 그대로. 그 밖의 `GET` 은 파일이 있으면 그 파일, 없으면 `index.html`(앱 라우팅).
- **`/` 의 내용 협상:** 지금의 `prefersText()` 규칙(q 값 비교 — text/markdown·text/plain 을 더 원하면 텍스트, 그 밖과 `Accept` 없음·`*/*` 는 HTML)을 그대로 쓴다. 바뀌는 것은 HTML 쪽 내용뿐이다: 지금의 HTML 안내 페이지 대신 웹 앱 `index.html` 을 낸다. 웹 앱 `index.html` 에 지금 안내 페이지와 같은 `<link rel="alternate" type="text/markdown" href="/llms.txt">` 와 `Link` 헤더를 두고, 로그인 화면과 `index.html` 본문(앱이 그려지기 전)에 안내 한 줄을 둔다(웹 스택 지침 `docs/guideline/web/00-llms-txt.md`). 기존 llms 테스트는 「HTML 이면 웹 앱이고 llms 링크가 있다」 로 고친다.
- 보안 헤더: 웹 응답에 `Content-Security-Policy`(스크립트·스타일은 자기 출처만, 이미지는 자기 출처와 `blob:`/`data:`, 글꼴은 자기 출처 — 글꼴 파일은 웹 빌드에 넣는다, 외부 CDN 없음), `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`.
- Docker: 이미지 빌드가 `apps/web` 을 빌드해 함께 담는다. 컨테이너·포트·볼륨은 그대로(배포 가이드 `docs/guides/deploy.md` 를 함께 고친다).

## 웹 앱 구성

- `apps/web`: React 19, Vite, TypeScript, react-router, TanStack Query(서버 상태·재시도·생성 중 폴링), Tailwind CSS(시안 색·글꼴을 토큰으로). core 는 `@mintage/core/light` 만 쓴다(sharp·satori 를 번들에 넣지 않는다).
- API 클라이언트는 한 모듈: 모든 쓰기 요청에 `X-Mintage-Client: web`, 401 은 로그인으로, `ApiError` 를 그대로 올린다.
- 개발: Vite 개발 서버가 `/api`·`/llms.txt` 를 로컬 서버로 프록시한다.
- 테스트: 화면 로직은 vitest + Testing Library. 서버 쪽 새 API 는 지금처럼 서버 테스트. 끝에서 끝 확인은 빌드한 웹을 서버가 내보내는 상태로 브라우저에서 주요 흐름(로그인 → 프로젝트 만들기 → 원본 올리기 → 프로필 추가·저장 → 산출물 완료 → 토큰 발급 → 레포 연결 JSON)을 본다.

## 내 판단으로 정한 것 (확인 필요)

- 웹 로그인은 관리 토큰으로만. 다른 토큰은 웹에 들어오지 못한다.
- 세션 만료: 「유지」 30일, 아니면 12시간. 로그인 실패 1분 10회 넘으면 429.
- 관리 토큰이 바뀌면 세션을 모두 지운다.
- CSRF 는 `SameSite=Strict` + `Origin` 확인 + `X-Mintage-Client` 헤더 세 겹.
- 프로젝트 삭제는 이름 직접 입력 확인 + 묶인 토큰 폐기, blob 은 남긴다.
- 원본 자리 삭제를 웹에 둔다(push 범위).
- 산출물 「생성 중」 갱신은 2초 폴링(서버 푸시 없이).
- 프로필 폼과 「JSON 으로 보기」 를 함께 둔다(폼이 아직 모르는 필드도 잃지 않게 — 폼은 문서를 읽어 고치고 저장할 때 모르는 필드를 그대로 둔다).
- 화면 언어는 한국어로 시작, 문자열은 한 모듈.
- `GET /api/v1/projects` 는 모든 프로젝트 토큰만(프로젝트 토큰은 다른 프로젝트 이름을 알 필요가 없다).
- 프로젝트 토큰용 blob 라우트를 따로 두고 전역 blob 라우트는 모든 프로젝트 토큰만. CLI `pull` 을 옮긴다.
- 템플릿 미리보기는 산출물이 없으면 자리표시만. 견본 렌더 API 는 ③.
- 로그인 제한의 IP 는 기본 소켓 주소, `MINTAGE_TRUST_PROXY=1` 일 때만 `X-Forwarded-For` 맨 오른쪽.
- 토큰 발급 범위는 `read`/`push` 그대로(admin 토큰 발급 없음).
- `/` 내용 협상은 지금 규칙 그대로, HTML 쪽만 웹 앱으로.

## 구현하는 쪽에 맡기는 것

- 폼 컴포넌트 구성, 상태 관리 세부, 폴더 구조.
- `sessions` 정리 시점(만료된 행을 지우는 때).
- 판 이력이 지금 저장되는 방식에 따라 `…/sources/:slot/versions` 를 만드는 방법(옛 판 기록이 남아 있지 않으면 남기게 바꾼다 — 배포 전이라 이전 없음).
- 테스트 구성. 단 「프로젝트 토큰은 다른 프로젝트·전역 쓰기에 403」, 「쿠키 요청이 다른 Origin 이면 403」, 「관리 토큰이 아닌 토큰으로 로그인 401」, 「프로젝트 삭제는 이름이 다르면 400 이고 아무것도 지우지 않는다」 는 테스트로 지킨다.
