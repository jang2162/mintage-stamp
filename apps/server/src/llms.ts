import { PROJECT_PATTERN, SLOT_PATTERN } from '@mintage/core'

/**
 * 에이전트용 사용 안내(llms.txt). 라우트·인증·CLI 를 바꾸는 커밋은 이 본문도 같이 고친다.
 * API 절의 `METHOD /경로` 목록은 test/llms.test.ts 가 앱에 등록된 라우트와 맞춰 본다.
 */
export function llmsText(publicUrl: string): string {
  return `# mintage-stamp
> 브랜드 에셋(앱 아이콘, 파비콘, OG 이미지 등)을 원본 한 벌과 템플릿에서 규격별로 만들어 내는 자체 호스팅 서비스다. 프로젝트의 에이전트와 CLI 가 원본을 업로드하고, 만들어진 산출물을 받아 간다.

## 준비

- 서비스 주소: ${publicUrl}
- CLI 설치: 쓰는 프로젝트에서 \`pnpm add -D mintage-stamp\` 를 돌리고, 명령은 \`pnpm exec mintage\` 로 부른다(Node.js 24 이상). npm 의 \`mintage\` 는 다른 프로젝트의 패키지다. 설치하지 않은 채 \`npx mintage\` 나 \`pnpm dlx mintage\` 를 돌리면 그것을 받는다.
- 로그인: \`mintage login\` 에 주소(${publicUrl})와 토큰을 넣는다.
- 토큰은 관리자가 웹에 로그인해 토큰 화면(${publicUrl}/tokens)에서 발급한다. 값은 그때 한 번만 보인다. 토큰이 없으면 사람에게 요청한다. 토큰으로 새 토큰을 만들 수는 없다.
- 토큰 범위: \`read\`(조회. 화면에서는 「읽기」), \`push\`(read + 원본·프로젝트 설정·템플릿 쓰기. 「업로드」), \`admin\`(push + 글꼴·사용자 프리셋 관리·프로젝트 삭제. 「관리자」, 모든 프로젝트에만 발급한다).
- 0.2.x 의 관리자 토큰(\`MINTAGE_ADMIN_TOKEN\`)은 서버를 0.3.0 으로 올린 날부터 90일 동안 더 통한다. 그 뒤로는 401 이고 메시지가 만료를 알린다. 그 전에 새 토큰으로 바꾼다.
- 토큰 프로젝트: 프로젝트 토큰은 그 프로젝트의 \`/api/v1/orgs/:orgSlug/projects/:p/…\` 와 전역 읽기(프리셋·내장 템플릿·글꼴 목록과 글꼴 파일 조회)만 된다. 다른 프로젝트, 전역 쓰기(프리셋·글꼴·토큰), 프로젝트 목록·만들기·삭제, 전역 \`GET /api/v1/orgs/:orgSlug/blobs/:hash\` 는 403 \`forbidden_project\` 이고, 이것들은 모든 프로젝트 토큰만 된다.

## 주요 사용법

프로젝트 설정(언어·프로필·템플릿 참조)의 정본은 서버에 있다(아래 API 의 \`config\`). 저장소의 \`mintage.json\` 은 그 저장소 몫만 갖는다: \`server\`(주소), \`project\`(프로젝트 ID), \`capture\`(선택, 캡처 명령), \`sources\`(선택, 슬롯 → 저장소 파일 경로. 값은 경로 하나이거나 \`{ "<언어>": "<경로>" }\`), \`outputs\`(프로필 이름 → 받을 경로). 토큰을 적는 칸은 없다. \`outputs\` 에 적은 프로필만 받는다. 값이 \`/\` 로 끝나면 디렉터리(\`<값><파일 이름>\`), 아니면 파일 경로 틀로 \`{locale}\`(산출물의 \`localeDir\`)·\`{device}\`·\`{shot}\`·\`{name}\`(파일 이름에서 확장자를 뺀 것)을 채운다. 묶음 프로필(\`bundle: true\`)은 디렉터리만 된다. 산출물이 언어·기기·장 중 한 축으로 둘 이상이면 그 축의 자리표시자가 있어야 하고, 없으면 그 프로필은 받지 않고 오류다.

명령은 \`mintage.json\` 이 있는 디렉터리(또는 그 아래)에서 실행한다. \`mintage.json\` 은 현재 디렉터리에서 위로 git 루트까지 찾는다. 서버 주소는 \`--server\` > \`mintage.json\` 의 \`server\` > 환경 변수 \`MINTAGE_SERVER\` > 마지막으로 \`mintage login\` 한 서버 순이고, 토큰은 \`MINTAGE_TOKEN\` > \`mintage login\` 이 저장한 자격 파일 순이다. 대부분의 명령은 \`--json\` 으로 기계용 JSON 을 stdout 에 낸다. 종료 코드는 0 성공, 1 실행 실패(실패한 산출물·네트워크·서버 오류), 2 사용법·설정·검증 오류이거나 서버의 API 버전이 다를 때다.

- \`mintage login\`: 서버 주소(\`--server\`)와 토큰을 받아 저장소 밖 자격 파일에 저장하고, 그 서버를 기본 서버로 둔다. \`--token-stdin\` 이면 토큰을 stdin 에서 읽는다.
- \`mintage init\`: 저장소를 서버 프로젝트에 연결한다(\`--project <id>\`, 생략하면 디렉터리 이름. 없으면 만든다 — 만들기는 모든 프로젝트 \`push\` 토큰이 필요하다). 서버의 산출물 목록으로 \`outputs\` 에 제안 경로를 채운 \`mintage.json\` 을 쓴다. 아직 산출물이 없는 프로필(원본이 없어 전개되지 않음)은 넣지 않고 \`no outputs yet: <이름들>\` 로 알린다. \`mintage.json\` 이 이미 있으면 2 로 거부한다.
- \`mintage config\`: 서버 설정을 버전 번호와 함께 다룬다. \`config get [--out <파일>]\` 은 \`{ "version": N, "config": {…} }\` 를 stdout 이나 저장소 안 파일로 낸다. \`config set <파일>\` 은 그 파일의 \`version\` 을 \`If-Match\` 로 붙여 저장한다 — 저장 전에 서버 현재 버전과 비교한 \`+ profile\`/\`- profile\`/\`~ profile\`/\`~ <필드>\` 줄을 내고, 성공하면 \`saved version N\` 과 재조정 요약을 낸다. \`version\` 이 없는 파일은 2, 그사이 버전이 바뀌었으면(412) 아무것도 저장하지 않고 2 — 다시 \`config get --out\` 으로 받아 수정한 뒤 저장한다.
- \`mintage template\`: \`template put <이름> <파일> [--if-version <N>]\` 로 저장소의 템플릿 JSON 을 \`project/<이름>\` 으로 업로드한다. 저장소 파일이 정본이라 기본은 서버의 현재 버전을 읽어 그 버전으로 덮고(없으면 새로 만든다), \`--if-version\` 을 주면 서버가 그 버전일 때만 저장한다(다르면 412 로 아무것도 저장하지 않고 2). 성공하면 \`saved template <이름> v<N>\`(현재 버전과 같은 내용이면 버전을 늘리지 않는다). 설정이 \`project/<이름>\` 을 가리키려면 먼저 업로드해야 한다. 서버가 거부하면(422) 이슈 줄과 2.
- \`mintage capture\`: \`mintage.json\` 의 \`capture\` 명령(원본 화면 캡처 등)을 실행한다.
- \`mintage push\`: \`mintage.json\` 의 \`sources\` 중 바뀐 원본만 업로드한다. 서버 설정은 바꾸지 않는다. 산출물은 서버가 비동기로 만든다.
- \`mintage pull\`: \`outputs\` 에 적은 프로필의 산출물을 그 경로로 받고 \`mintage-lock.json\` 을 갱신한다. 받은 뒤 손으로 수정한 파일은 서버 쪽이 그대로면 두고, 서버에 새 버전이 있으면 덮는다. 둘 다 경고를 남긴다. \`outputs\` 에서 뺀 프로필이나 서버에서 사라진 산출물의 파일은 손대지 않은 것만 삭제한다. \`outputs\` 가 서버에 없는 프로필을 가리키거나(\`unknown profile <이름>\`) 자리표시자가 모자라면 그 프로필의 기존 파일을 삭제하지도 갱신하지도 않고 잠금에 둔 채 \`error: outputs.<이름>: …\` 를 내고 1 로 끝난다. 서버에서 생성이 실패한 산출물(\`outputs\` 에 적은 프로필의 것만)이 있으면 나머지를 다 받은 뒤 그 목록(id 와 오류)을 내고 1 로 끝난다. 이 저장소가 받지 않는 프로필의 실패는 종료 코드에 들지 않는다.
- \`mintage sync\`: capture → push → 생성 완료 대기 → pull 을 한 번에 한다(\`--no-capture\`, \`--timeout <초>\`). 종료 코드 규칙은 pull 과 같다.
- \`mintage status\`: 로컬 원본·받은 파일을 서버와 비교한다(바뀐 원본, 대기·실패 산출물, 받을 것). 첫 줄은 서버 설정의 버전(\`config v<버전>\`)이다. \`outputs\` 가 서버에 없는 프로필을 가리키면 오류 줄을 낸다. 로컬에 없는 원본, 이 저장소가 받지 않는 프로필(\`not pulled by this repo: <이름들>\`)과 그 생성 실패(\`failed (not pulled by this repo): …\`)는 안내로만 내고 1 의 이유로 세지 않는다. 최신이면 0, 아니면 1.
- \`mintage presets\`: 쓸 수 있는 규격 프리셋 표를 본다. 서버가 정해져 있으면 서버의 표(내장 + 사용자 프리셋), 아니면 내장만 보이고 stderr 에 \`built-in presets only (no server configured)\` 를 낸다.
- \`mintage preset\`: 사용자 프리셋(\`custom/<name>\`, admin 토큰)을 다룬다. \`preset get <id> [--out <파일>]\` 은 \`{ "version": N, "preset": {…} }\`(내장은 버전 없이 \`{ "preset": {…} }\` — 템플릿 종류 프리셋을 복제해 업로드할 수 있는 모양. 내장 묶음 프리셋은 복제할 수 없어 2)를 낸다. \`preset put <name> <파일>\` 은 파일의 \`version\` 이 있으면 \`If-Match\`, 없으면 새로 만들기(\`If-None-Match: *\`)로 업로드하고 \`saved custom/<name> v<N>\` 과 프로젝트별 재생성 수를 낸다. 버전이 다르면(412)·내장 이름(405)·검증 실패나 쓰는 프로젝트 설정이 깨짐(422)은 2. \`preset rm <name>\` 은 쓰는 프로필이 있으면(409) 그 목록을 내고 2.

CLI 는 커밋하지 않는다. 받은 파일과 \`mintage-lock.json\` 은 사람이(또는 에이전트가) 커밋한다.

## API

기준 주소는 ${publicUrl} 이다. CLI·CI·에이전트의 인증은 \`Authorization: Bearer <토큰>\` 이다. 인증 없이 열린 것은 \`GET /api/v1/health\`, \`GET /api/config\`, \`GET /llms.txt\`, \`GET /\` 와 사람의 로그인(\`/api/auth/…\`)뿐이다. 새로 설치한 서버는 사람이 초기 설정(${publicUrl}/setup)을 마칠 때까지 \`/api/v1/\` 이 모두 401 이다.

웹 화면은 계정으로 로그인해 받은 쿠키로 인증한다. 에이전트는 쓰지 않는다. \`Authorization\` 헤더가 있으면 쿠키는 보지 않는다. 쿠키로 인증한 쓰기 요청이 다른 사이트의 화면에서 왔으면 403 \`csrf\` 다.

원본·자산·글꼴 업로드는 요청 본문이 파일 바이트 그대로이고, 설정·템플릿·사용자 프리셋·토큰 발급·버전 복원은 JSON 본문(\`content-type: application/json\`)이다.

조직 데이터의 주소는 \`/api/v1/orgs/:orgSlug/…\` 이고 \`:orgSlug\` 는 현재 \`default\` 하나다. 다른 값이면 404 다. 목록은 \`{ "data": [...], "nextCursor": null }\` 모양이다. 아래에서 목록을 \`[{ … }]\` 로 적은 것은 \`data\` 의 내용이다. 「나눠 준다」 고 적은 목록은 쿼리 \`?limit=<1–200>\`(기본 50)과 \`?cursor=\` 를 받고, \`nextCursor\` 가 null 이 아니면 그 값을 \`cursor\` 로 되보내 다음 쪽을 받는다. 나머지 목록은 늘 모두 준다.

0.1.0 의 주소(\`orgs/:orgSlug\` 를 뺀 \`/api/v1/projects/…\` 등)는 1.0.0 까지 함께 받는다. 목록은 배열이고 오류는 \`{ "error": { "code", "message", "issues"? } }\` 다. 새로 만드는 것은 아래 주소를 쓴다.

- \`GET /health\`: 인증 없음. 서버가 살아 있으면 \`{ "status": "ok" }\`. DB 는 보지 않는다.
- \`GET /ready\`: 인증 없음. DB 와 마이그레이션까지 준비됐으면 200, 아니면 503.
- \`GET /api/config\`: 인증 없음. 화면에 필요한 공개 설정 \`{ deploymentMode, publicUrl, auth }\`. \`auth.setup.required\` 가 true 면 사람이 아직 계정을 만들지 않은 서버다.
- \`GET /api/v1/health\`: 인증 없음. \`{ ok, version, api, core, renderer, orgPaths }\`. \`orgPaths: true\` 면 위의 조직 주소를 받는 서버다.
- \`POST /api/auth/setup/check\`: 사람의 초기 설정. 본문 \`{ "key" }\`. 서버 로그의 설정 키가 맞으면 200.
- \`POST /api/auth/setup\`: 사람의 초기 설정. 조직 이름과 첫 관리자 계정을 만들고 로그인한다. 한 번만 된다.
- \`POST /api/auth/sign-in\`: 사람의 로그인. 본문 \`{ "login", "password" }\`. 200 과 쿠키. 틀리면 401, 너무 많이 틀리면 429 와 \`Retry-After\`. 200 이어도 \`status\` 가 \`signed_in\` 이 아니면 2단계 인증이 남은 것이고 로그인하지 않았다.
- \`POST /api/auth/sign-in/second-factor\`, \`POST /api/auth/passkeys/sign-in/options\`, \`POST /api/auth/passkeys/sign-in\`: 사람의 2단계 인증과 패스키 로그인. 화면에서만 쓴다.
- \`POST /api/auth/sign-out\`: 로그아웃. 204.
- \`GET /api/auth/session\`: 쿠키. 로그인한 사람 \`{ user, expiresAt }\`. 로그인하지 않았으면 401.
- \`POST /api/auth/change-password\`: 쿠키. 본문 \`{ "currentPassword", "newPassword" }\`. 다른 브라우저의 로그인이 모두 끊긴다. 204.
- \`GET /api/auth/security\`, \`POST /api/auth/confirm\`, \`POST /api/auth/totp/setup\`, \`POST /api/auth/totp\`, \`POST /api/auth/totp/remove\`, \`POST /api/auth/passkeys/options\`, \`POST /api/auth/passkeys\`, \`POST /api/auth/passkeys/remove\`, \`POST /api/auth/recovery-codes\`: 쿠키. 로그인한 사람의 인증 앱, 패스키, 복구 코드. 화면에서만 쓴다.
- \`POST /api/auth/recover/check\`: 복구 링크의 키를 확인한다. 본문 \`{ "key" }\`.
- \`POST /api/auth/recover\`: 복구 링크로 비밀번호를 새로 정한다. 본문 \`{ "key", "password" }\`. 204.
- \`GET /api/v1/tokens\`: admin, 모든 프로젝트. 폐기하지 않은 토큰 목록 \`[{ id, name, scope, project, createdAt, lastUsedAt, expiresAt }]\`(해시·평문은 없다). \`expiresAt\` 은 0.2.x 의 관리자 토큰(\`id\` 가 \`previous-admin-token\`)에만 있고 나머지는 null 이다. \`project\` 가 null 이면 모든 프로젝트 토큰, \`lastUsedAt\` 은 인증을 통과한 마지막 시각(분 단위로 갱신, 쓴 적이 없으면 null).
- \`POST /api/v1/tokens\`: 웹에 로그인한 관리자만. 토큰으로 부르면 admin 이어도 403 이고, 0.2.x 의 관리자 토큰만 만료될 때까지 된다. 토큰 발급(범위 read|push|admin, 선택 \`project\`. admin 은 \`project\` 를 받지 않는다). 없는 프로젝트면 404. 201 과 \`{ id, name, scope, project, token }\`.
- \`DELETE /api/v1/tokens/:id\`: 위와 같은 사람만. 토큰 폐기. 204.
- \`GET /api/v1/orgs/:orgSlug/fonts/:hash/file\`: read. 글꼴 목록의 \`hash\` 로 글꼴 파일 바이트를 받는다(번들 글꼴 포함). \`content-type\` 은 파일 형식(\`font/otf\`·\`font/ttf\`·\`font/woff\`·\`font/woff2\`·\`font/collection\`, 알 수 없는 형식이면 \`application/octet-stream\`), \`Cache-Control: private, max-age=31536000, immutable\`. 해시가 64자 16진수가 아니면 400, 없으면 404.
- \`GET /api/v1/orgs/:orgSlug/fonts\`: read. 글꼴 목록 \`[{ name, weight, style, hash, builtin }]\`. 렌더러에 든 번들 글꼴(Pretendard, \`builtin: true\`) 다음 업로드한 글꼴(\`builtin: false\`)이고, \`hash\` 는 번들 글꼴이면 null 일 수 있다.
- \`PUT /api/v1/orgs/:orgSlug/fonts/:name\`: admin, 모든 프로젝트. 글꼴 업로드(ttf/otf/woff, woff2 는 안 된다). 쿼리 \`?weight=400&style=normal\` 은 생략하면 파일의 값을 쓴다.
- \`GET /api/v1/orgs/:orgSlug/projects\`: read, 모든 프로젝트. 프로젝트 요약 목록(이름순) \`[{ name, configVersion, outputs: { done, pending, failed }, sourceSlots, updatedAt }]\`. \`sourceSlots\` 는 원본이 있는 슬롯 수, \`updatedAt\` 은 설정 버전·원본·산출물 중 가장 늦은 시각.
- \`GET /api/v1/orgs/:orgSlug/projects/:p\`: read. 그 프로젝트의 요약에 \`recentJobs: [{ outputId, status, error, updatedAt }]\`(최근 작업 10개, 최신 먼저. \`status\` 는 \`queued\`·\`running\`·\`done\`·\`failed\`·\`superseded\`)를 더한 것.
- \`PUT /api/v1/orgs/:orgSlug/projects/:p\`: push, 모든 프로젝트(프로젝트 토큰은 자기 프로젝트라도 403 \`forbidden_project\`). 프로젝트 만들기(이미 있으면 그대로). 새로 만들면 설정 버전 1 \`{ "locales": ["en"], "defaultLocale": "en", "profiles": {} }\` 을 함께 만든다. \`{ slug }\`.
- \`DELETE /api/v1/orgs/:orgSlug/projects/:p\`: admin, 모든 프로젝트. 프로젝트와 그 설정 버전·원본 기록·산출물·작업·템플릿·묶인 프로젝트 토큰을 한 번에 삭제한다. 본문 \`{ "confirm": "<프로젝트 이름>" }\` 이 이름과 같아야 하고, 아니면 400 \`confirm_mismatch\` 로 아무것도 삭제하지 않는다. blob 은 남는다. 204.
- \`GET /api/v1/orgs/:orgSlug/projects/:p/sources\`: read. 원본 목록. 항목은 \`{ slot, locale, hash, version, contentType, updatedAt }\`(공통 원본의 locale 은 \`*\`).
- \`PUT /api/v1/orgs/:orgSlug/projects/:p/sources/:slot\`: push. 원본 업로드. 쿼리 \`?locale=ko\` 로 언어별 원본, 생략하면 공통 원본. 새 버전이면 201 과 \`created: true\`, 최신 버전과 같은 바이트면 버전을 늘리지 않고 200 과 \`created: false\`. 나머지 필드는 원본 목록 항목과 같다.
- \`GET /api/v1/orgs/:orgSlug/projects/:p/sources/:slot/versions\`: read. 그 슬롯의 모든 언어와 버전 \`[{ locale, version, hash, contentType, size, updatedAt }]\`, 최신 먼저(\`size\` 는 바이트 수), 나눠 준다. 업로드한 적 없는 슬롯은 빈 목록.
- \`DELETE /api/v1/orgs/:orgSlug/projects/:p/sources/:slot\`: push. 그 슬롯의 모든 언어와 버전을 삭제하고 재조정한다 — 그 원본을 쓰던 산출물은 원본 없음으로 실패한다. 200 과 설정 저장의 재조정 요약 \`{ outputs, queued, unchanged, failed, removed }\`. 없는 슬롯이면 404.
- \`GET /api/v1/orgs/:orgSlug/projects/:p/config\`: read. 현재 설정 \`{ version, config }\` 과 헤더 \`ETag: "v<버전>"\`.
- \`PUT /api/v1/orgs/:orgSlug/projects/:p/config\`: push. 본문은 설정 문서 전체(JSON). 헤더 \`If-Match: "v<버전>"\` 가 필요하다 — 없으면 428 \`precondition_required\`, 버전이 현재 버전과 다르면 412 \`version_conflict\`(본문 \`version\` 과 \`ETag\` 에 현재 버전), 검증 실패는 422 \`invalid_config\`. 실패하면 아무것도 바뀌지 않는다. 성공하면 새 버전을 만들고 재조정한 뒤 200 과 \`{ version, outputs, queued, unchanged, failed, removed }\`(새 버전, 산출물 수, 새로 만들 것, 그대로인 것, 전개에 실패한 것, 삭제된 것), 헤더 \`ETag\` 는 새 버전.
- \`GET /api/v1/orgs/:orgSlug/projects/:p/config/versions\`: read. 버전 목록 \`[{ version, createdAt, tokenName }]\`, 최신 버전 먼저, 나눠 준다. \`tokenName\` 은 저장한 토큰의 이름이고 관리자 토큰이면 null.
- \`GET /api/v1/orgs/:orgSlug/projects/:p/config/versions/:v\`: read. 그 버전의 \`{ version, config }\`. 없으면 404.
- \`POST /api/v1/orgs/:orgSlug/projects/:p/config/revert\`: push. 본문 \`{ "version": <이전 버전>, "ifMatch": "\\"v<현재 버전>\\"" }\`. 이전 버전의 내용으로 **새 버전**을 만든다(버전 기록은 남는다). 버전 확인·검증·재조정·응답은 설정 \`PUT\` 과 같다(\`ifMatch\` 가 없으면 428).
- \`GET /api/v1/orgs/:orgSlug/projects/:p/templates\`: read. 내장 템플릿(이름순) 다음 프로젝트 템플릿(이름순) \`[{ name, builtin, size: [w, h], updatedAt, version, usedBy }]\`. \`name\` 은 \`builtin/\`·\`project/\` 없는 이름, \`size\` 는 템플릿의 캔버스 크기(적지 않았거나 읽지 못하면 \`[0, 0]\`), \`updatedAt\` 은 내장이면 null, \`version\` 은 현재 버전(내장은 0), \`usedBy\` 는 현재 설정에서 그 템플릿을 쓰는 곳 \`[{ profile, shots }]\` 이다 — 템플릿은 장의 \`template\` → 프로필의 \`template\` → 프리셋의 기본 템플릿 순으로 고르고, 장이 없는 프로필은 \`shots: null\`, 장이 있으면 그 템플릿을 쓰는 장 id 목록이다.
- \`GET /api/v1/orgs/:orgSlug/projects/:p/templates/:name\`: read. 프로젝트 템플릿 \`project/<name>\` 현재 버전의 JSON(업로드한 내용을 정규화한 것)과 헤더 \`ETag: "v<버전>"\`. 없으면 404.
- \`GET /api/v1/orgs/:orgSlug/templates/builtin/:name\`: read. 내장 템플릿 \`builtin/<name>\` 의 JSON. 없으면 404.
- \`PUT /api/v1/orgs/:orgSlug/projects/:p/templates/:name\`: push. 템플릿(JSON) 저장. 만들기는 헤더 \`If-None-Match: *\`(이미 있으면 412), 수정은 \`If-Match: "v<버전>"\`(버전이 다르거나 템플릿이 없으면 412), 둘 다 없으면 428 \`precondition_required\`. 검증 실패와, 이미지 레이어의 \`asset\` 이 이 프로젝트 자산에 없으면 422 \`invalid_template\`(\`issues\` 의 경로 예: \`layers.0.asset\`). 색 값(\`fill\`·그라데이션 \`stops[].color\`·글자 \`color\`)은 \`#hex\`(3·4·6·8자리), 숫자 인수만 받는 \`rgb()\`·\`rgba()\`·\`hsl()\`·\`hsla()\`, CSS 이름 색, \`transparent\` 만 받고 그 밖은 422 다. \`{{var}}\` 가 든 색은 치환한 값에 같은 규칙을 적용한다 — 맞지 않으면 작업은 실패하고 미리보기는 그 변수를 누락된 문구처럼 알린다. 프로필 \`background\` 와 사용자 프리셋의 \`frame.color\` 도 같은 규칙이다. 실패하면 아무것도 바뀌지 않는다. 성공하면 새 버전을 만들고(현재 버전과 같은 내용이면 버전을 늘리지 않는다) 재조정한 뒤 201(새로 만듦)·200(수정함)과 \`{ version, outputs, queued, unchanged, failed, removed }\`, 헤더 \`ETag\` 는 새 버전. 설정에서는 \`project/<name>\` 으로 가리키고, 설정이 참조하기 전에 먼저 업로드해야 한다(업로드한 적 없는 이름을 가리키면 설정 저장이 422).
- \`GET /api/v1/orgs/:orgSlug/projects/:p/templates/:name/versions\`: read. 버전 목록 \`[{ version, createdAt, tokenName }]\`, 최신 버전 먼저, 나눠 준다. 없는 템플릿은 빈 목록.
- \`GET /api/v1/orgs/:orgSlug/projects/:p/templates/:name/versions/:v\`: read. 그 버전의 템플릿 JSON. 없으면 404.
- \`POST /api/v1/orgs/:orgSlug/projects/:p/templates/:name/revert\`: push. 본문 \`{ "version": <이전 버전>, "ifMatch": "\\"v<현재 버전>\\"" }\`. 이전 버전의 내용으로 **새 버전**을 만든다(버전 기록은 남는다). 버전 확인·검증·재조정·응답은 템플릿 \`PUT\` 과 같다(\`ifMatch\` 가 없으면 428).
- \`DELETE /api/v1/orgs/:orgSlug/projects/:p/templates/:name\`: push. 헤더 \`If-Match: "v<버전>"\` 가 필요하다(없으면 428, 다르면 412). 현재 설정에서 그 템플릿을 \`template\` 으로 가리키는 프로필·장이 있으면(프리셋 종류와 무관하게) 409 \`template_in_use\` 이고 본문 \`usedBy: [{ profile, shots }]\` 에 쓰는 곳을 싣는다(아무것도 삭제하지 않는다). 삭제하면 버전 기록도 함께 삭제하고 204 — 같은 이름으로 다시 만들면 버전 1부터다.
- \`GET /api/v1/orgs/:orgSlug/projects/:p/assets\`: read. 프로젝트 자산(템플릿의 이미지 레이어가 \`asset\` 으로 가리키는 이미지) 목록 \`[{ hash, contentType, size, createdAt, usedBy }]\`, 업로드한 순서, 나눠 준다. \`usedBy\` 는 현재 버전이 그 자산을 쓰는 프로젝트 템플릿 이름이다.
- \`PUT /api/v1/orgs/:orgSlug/projects/:p/assets\`: push. 자산 업로드. 본문은 이미지 바이트 그대로이고 형식 판정·한도는 원본과 같다. 새 자산이면 201, 이미 업로드한 바이트면 200 이고 둘 다 목록 항목과 같은 모양이다(같은 바이트는 같은 \`hash\`). 자산은 삭제하지 않는다. 바이트는 \`GET /api/v1/orgs/:orgSlug/projects/:p/blobs/:hash\` 로 받는다.
- \`POST /api/v1/orgs/:orgSlug/projects/:p/render\`: push. 저장하지 않은 템플릿 초안을 고른 조합의 실제 원본·문구로 그려 그 산출물 한 장을 돌려준다(편집기 미리보기). 본문 \`{ template, profile, shot?, locale?, device?, vars?, sources? }\` — \`template\` 은 템플릿 JSON, \`vars\` 는 아직 저장하지 않은 문구로 저장된 값을 덮는다. \`sources\` 는 \`{ <슬롯>: <원본 이름> }\` 로, 아직 저장하지 않은 그 조합의 원본 매핑(장이 있으면 그 장, 없으면 프로필)으로 저장된 매핑을 이 요청에서만 덮는다. 원본은 이 프로젝트에 업로드한 것에서만 찾고, 없으면 누락된 원본이다. 슬롯과 원본 이름이 원본 이름 규칙(\`[A-Za-z0-9][A-Za-z0-9._-]{0,127}\`)에 맞지 않으면 422 \`invalid_sources\`(\`issues\` 경로는 \`sources.<슬롯>\`). 빼먹은 축(\`shot\`·\`locale\`·\`device\`)은 그 프로필의 첫 값이다. 크기·형식·배경은 그 조합의 실제 산출물과 같고 작업 큐와 같은 렌더로 그려 같은 입력이면 같은 바이트다. 200 은 이미지 바이트(\`content-type\` 은 출력 형식, 보통 \`image/png\`)에 blob 응답과 같은 보안 헤더와 \`Cache-Control: no-store\`. 누락된 원본은 회색 자리표시, 누락된 문구는 빈 글자로 그리고(색으로 쓰는 변수의 값이 색 규칙에 맞지 않으면 그 색은 빼고 그린다) 헤더 \`X-Mintage-Missing: slot:<슬롯>,var:<변수>\` 로 알린다(이름은 \`encodeURIComponent\` 로 퍼센트 인코딩하므로 받는 쪽은 \`decodeURIComponent\` 로 푼다. 누락된 것이 없으면 헤더가 없다). 템플릿 검증 실패·이 프로젝트에 없는 자산은 422 \`invalid_template\`(\`issues\` 경로는 \`template.\` 으로 시작), 고를 수 없는 조합은 422 \`invalid_combo\`, 글꼴에 없는 글자는 422 \`missing_glyph\`(어느 글자·어느 글꼴), 그 밖에 그릴 수 없으면 422 \`render_failed\`. 동시에 2장까지 그리고 넘치면 기다리며, 5초 안에 차례가 오지 않으면 503 \`unavailable\`(\`reason: "busy"\`), 한 장이 10초를 넘으면 504 \`render_timeout\`. 본문은 1 MiB 까지(넘으면 413). 결과는 캐시하지 않는다.
- \`GET /api/v1/orgs/:orgSlug/projects/:p/outputs\`: read. 산출물 목록. 항목은 \`{ id, key, status, bundle, localeDir, format, fingerprint, files, filesFingerprint, notes, error, updatedAt }\`, \`files\` 의 항목은 \`{ name, hash, contentType, size }\`. 서버는 파일 이름(\`name\`, 그 산출물 안에서 유일)까지만 알고 저장소 경로는 CLI 가 \`mintage.json\` 의 \`outputs\` 로 푼다. \`bundle\` 은 파일이 여럿인 묶음 프리셋인지, \`localeDir\` 은 \`{locale}\` 에 넣을 값(프리셋 \`localeMap\` 적용, 언어 축이 없으면 null), \`format\` 은 템플릿 출력의 형식(묶음이면 null)이다.
- \`GET /api/v1/orgs/:orgSlug/projects/:p/outputs/:id/files\`: read. 산출물 파일 하나. 쿼리 \`?name=<파일 이름>\` 이 필요하다. \`:id\` 는 \`profile/shot/device/locale\` 꼴이라 \`/\` 가 들어 있으니 \`encodeURIComponent\` 로 인코딩해 넣는다(그대로 넣으면 404).
- \`GET /api/v1/orgs/:orgSlug/projects/:p/blobs/:hash\`: read. 해시로 바이트를 받는다. 그 프로젝트의 원본(모든 버전)·산출물 파일·템플릿(모든 버전)·자산의 해시일 때만 내고, 아니면 blob 이 있어도 404 다. \`content-type\` 은 그 원본·파일·자산의 형식(템플릿은 \`application/json\`). \`mintage pull\` 이 이것을 쓴다.
- \`GET /api/v1/orgs/:orgSlug/blobs/:hash\`: read, 모든 프로젝트. 해시로 바이트를 받는다(\`application/octet-stream\`). 프로젝트 토큰은 위 프로젝트 경로를 쓴다.
- \`GET /api/v1/orgs/:orgSlug/projects/:p/jobs\`: read. \`{ pending, failed, done }\`(\`failed\` 의 항목은 \`{ outputId, error }\`, \`done\` 은 \`pending === 0\`). 쿼리 \`?wait=<초>\`(0–60)를 주면 끝날 때까지 그 시간만큼 기다린다. 서버가 종료 중이면 기한 전에 \`done: false\` 로 돌아오니 다시 묻는다.
- \`GET /api/v1/orgs/:orgSlug/presets\`: read. 내장 + 사용자 프리셋 목록. 항목은 프리셋 전체에 \`builtin\`(코드에 든 읽기 전용 프리셋인지)과 \`usedBy: [{ project, profile }]\`(현재 설정 버전에서 이 프리셋을 쓰는 프로필. 프로젝트 토큰에는 그 프로젝트 것만)을 더한 것이다. \`?format=table\` 이거나 \`Accept: text/plain\` 이면 text/plain 규격표.
- \`GET /api/v1/orgs/:orgSlug/presets/:id\`: read. 프리셋 하나(목록 항목과 같은 모양). \`github/social-preview\` 처럼 \`/\` 가 든 id 는 \`encodeURIComponent\` 로 인코딩해 넣는다. 없으면 404.
- \`PUT /api/v1/orgs/:orgSlug/presets/:id\`: 내장 프리셋은 읽기 전용이라 405 \`method_not_allowed\`(\`Allow: GET\`). 수정하려면 내용을 복제해 사용자 프리셋으로 만든다.
- \`DELETE /api/v1/orgs/:orgSlug/presets/:id\`: 내장 프리셋은 삭제할 수 없어 405 \`method_not_allowed\`.
- \`GET /api/v1/orgs/:orgSlug/presets/custom/:name\`: read. 사용자 프리셋 \`custom/<name>\` 의 \`{ version, preset }\` 과 헤더 \`ETag: "v<버전>"\`. \`preset\` 은 그대로 \`PUT\` 본문으로 다시 보낼 수 있다.
- \`PUT /api/v1/orgs/:orgSlug/presets/custom/:name\`: admin, 모든 프로젝트. 본문은 프리셋 정의(JSON): \`{ title, localized, outputs: [{ name, width, height, format, alpha }], devices?: { <이름>: { title, width, height, frame?: { radius, bezel, color } } }, defaultTemplate?, constraints?: { minCount?, maxCount? }, localeMap?: { <언어>: "<폴더 이름>" }, sources?: [{ url, checkedAt }] }\`. 알 수 없는 키(\`id\`·\`kind\`·\`version\`·\`target\` 포함)는 422 \`invalid_preset\`. 템플릿 종류만 만들 수 있다(\`kind\` 는 서버가 \`template\` 으로 정한다). 만들기는 헤더 \`If-None-Match: *\`(이미 있으면 412), 수정은 \`If-Match: "v<버전>"\`(버전이 다르면 412), 둘 다 없으면 428. 수정하면 저장 전에 이 프리셋을 쓰는 프로젝트의 현재 설정을 새 프리셋으로 다시 검증한다 — 하나라도 실패하면 422 \`preset_breaks_config\` 이고 본문 \`projects: [{ project, issues }]\` 에 프로젝트별 이유를 싣는다. 성공하면 쓰는 프로젝트만 재조정하고 201(새로 만듦)·200(수정함)과 \`{ version, projects: [{ project, queued }] }\`, 헤더 \`ETag\` 는 새 버전. 실패하면 아무것도 바뀌지 않는다. 제목·출처·\`localeMap\` 만 바꾸면 산출물을 다시 만들지 않는다. \`defaultTemplate\` 은 저장 때 검사하지 않고 전개 때 해석한다 — 알 수 없는 템플릿이면 그 산출물이 실패한다.
- \`DELETE /api/v1/orgs/:orgSlug/presets/custom/:name\`: admin, 모든 프로젝트. 헤더 \`If-Match: "v<버전>"\` 가 필요하다(없으면 428, 다르면 412). 어느 프로젝트의 현재 설정이든 이 프리셋을 쓰면 409 \`preset_in_use\` 이고 본문 \`usedBy: [{ project, profile }]\` 에 쓰는 곳을 싣는다. 삭제하면 204.

규칙:

- 프로젝트 이름은 \`${PROJECT_PATTERN.source}\`, 슬롯(slot)·템플릿 이름·사용자 프리셋 이름(\`custom/<name>\` 의 name)·프리셋의 출력 이름과 기기 이름은 \`${SLOT_PATTERN.source}\`.
- 사용자 프리셋은 모든 프로젝트가 함께 쓰는 전역 자원이다. 설정에서는 \`"preset": "custom/<name>"\` 으로 가리킨다. 버전 번호만 있고 버전 기록은 없다.
- 설정 문서는 \`{ locales, defaultLocale?, profiles: { <이름>: { preset, template?, locales?, devices?, sources?, vars?, shots?, background?, size?, format? } } }\` 이다. 알 수 없는 키(저장소 몫인 프로필의 \`out\`, 최상위의 \`server\`·\`project\`·\`sources\`·\`templates\` 등)는 422 다. 프로필 이름과 슬롯 이름은 슬롯 규칙을 따른다.
- \`mintage.json\` 의 경로(\`sources\`·\`outputs\`)는 저장소 기준 상대 경로다. 절대 경로·\`..\`·\`\\\`·드라이브 문자는 CLI 가 거부한다.
- blob 응답(\`…/blobs/:hash\`)은 해시 주소라 바뀌지 않는다: \`Cache-Control: private, max-age=31536000, immutable\`.
- blob·산출물 파일 응답(\`…/blobs/:hash\`, \`…/outputs/:id/files\`)은 \`Content-Security-Policy: default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox\` 와 \`X-Content-Type-Options: nosniff\` 를 갖는다. SVG·HTML 은 \`Content-Disposition: attachment\` 로 다운로드다. 모든 응답에 \`nosniff\` 가 붙는다.
- 업로드 한도는 20 MiB. 원본과 자산은 PNG·JPEG·WebP·SVG 만(내용의 매직 바이트로 판정한다).
- 직접 지정하는 크기(\`custom\` 프로필의 \`size\`, 사용자 프리셋의 출력·기기 크기)는 한 변 1–8192.
- 지문이 같으면 다시 만들지 않는다. 산출물은 비동기로 만들어지니 \`jobs?wait=\` 로 기다린다.
- 산출물의 \`files\` 는 마지막으로 성공한 생성의 결과다. 입력이 바뀌어 \`pending\` 이거나 생성이 \`failed\` 여도 이전 파일이 남아 있다. \`files\` 를 만든 지문은 \`filesFingerprint\` 이고(아직 만든 적이 없으면 null), \`fingerprint\` 와 같은 것은 \`status: done\` 일 때뿐이다. 받은 파일의 지문으로는 \`filesFingerprint\` 를 기록한다.

조직 주소의 오류는 \`application/problem+json\`(RFC 9457)이다: \`{ "type", "title", "status", "code", "requestId", "userMessage" }\`. \`code\` 로 분기하고 사람에게는 \`userMessage\` 를 보인다. 422 는 \`issues: [{ path, message }]\` 로 틀린 위치(예: \`profiles.banner.preset\`)마다 이유를 싣는다. 412 \`version_conflict\` 는 현재 버전 \`version\` 을 함께 싣는다(사용자 프리셋·템플릿이 없으면 0). 토큰(\`/api/v1/tokens\`)의 오류는 \`{ "error": { "code", "message" } }\` 이고, 아래에서 괄호 안의 이름을 쓴다. 로그인(\`/api/auth/…\`)의 오류도 \`application/problem+json\` 이다.

- 400 \`validation_failed\`(\`invalid_request\`): 요청 값이 틀렸다.
- 400 \`confirm_mismatch\`: 프로젝트 삭제의 \`confirm\` 이 프로젝트 이름과 다르다.
- 401 \`unauthenticated\`(\`unauthorized\`): 토큰이 없거나 틀렸다(웹 세션이 없거나 만료됐다).
- 403 \`permission_denied\`(\`forbidden\`): 토큰 범위가 모자란다.
- 403 \`forbidden_project\`: 프로젝트 토큰으로 다른 프로젝트나 모든 프로젝트 토큰만 되는 경로를 불렀다.
- 403 \`csrf\`: 세션 쿠키로 인증한 쓰기 요청이 다른 사이트의 화면에서 왔다.
- 404 \`not_found\`: 조직·프로젝트·설정 버전·슬롯·산출물·템플릿·템플릿 버전·글꼴 파일·토큰·프리셋·경로가 없다.
- 405 \`method_not_allowed\`: 내장 프리셋에 쓰려 했다.
- 409 \`preset_in_use\`: 삭제하려는 사용자 프리셋을 어떤 프로젝트 설정이 쓴다. \`usedBy\` 에 쓰는 곳이 있다.
- 409 \`template_in_use\`: 삭제하려는 프로젝트 템플릿을 현재 설정의 프로필·장이 쓴다. \`usedBy\` 에 쓰는 곳이 있다.
- 412 \`version_conflict\`: \`If-Match\` 의 버전이 현재 설정·프리셋·템플릿 버전과 다르거나, \`If-None-Match: *\` 로 만들려는 프리셋·템플릿이 이미 있다. 다시 받아 수정한 뒤 저장한다.
- 413 \`payload_too_large\`: 20 MiB 를 넘었다.
- 415 \`unsupported_media\`: 허용하지 않는 파일 형식이다.
- 422 \`invalid_config\`, \`invalid_template\`, \`invalid_preset\`: 설정·템플릿·프리셋이 규칙에 맞지 않는다. \`issues\` 에 위치별 이유가 있다.
- 422 \`preset_breaks_config\`: 수정한 프리셋으로는 그것을 쓰는 프로젝트 설정이 검증에 실패한다. \`projects\` 에 프로젝트별 \`issues\` 가 있다.
- 428 \`precondition_required\`: 설정·템플릿 저장·버전 복원, 프리셋 수정, 프리셋·템플릿 삭제에 \`If-Match\` 가 없다(프리셋·템플릿 만들기는 \`If-None-Match: *\`).
- 429 \`too_many_attempts\`: 웹 로그인 실패가 1분에 10번을 넘었다. 1분 뒤 다시 한다.
- 500 \`internal_error\`(\`internal\`): 서버 오류.

## 지킬 것

- 받은 산출물(\`mintage pull\` 이 둔 파일)을 손으로 수정하지 않는다. 수정할 것은 원본·서버 설정·템플릿이고, 다시 \`mintage sync\` 한다.
- 토큰을 커밋하지 않는다. 로그인 정보는 저장소 밖에 둔다(\`mintage.json\` 에는 토큰을 적는 칸이 없다).
- 설정·사용자 프리셋·템플릿은 \`If-Match\` 없이 덮어쓰지 않는다. 412 를 받으면 현재 버전을 다시 받아 수정한 뒤 저장한다.
`
}
