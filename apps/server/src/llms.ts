import { PROJECT_PATTERN, SLOT_PATTERN } from '@mintage/core'

/**
 * 에이전트용 사용 안내(llms.txt). 라우트·인증·CLI 를 바꾸는 커밋은 이 본문도 같이 고친다.
 * API 절의 `METHOD /경로` 목록은 test/llms.test.ts 가 앱에 등록된 라우트와 맞춰 본다.
 */
export function llmsText(publicUrl: string): string {
  return `# mintage-stamp
> 브랜드 에셋(앱 아이콘, 파비콘, OG 이미지 등)을 원본 한 벌과 템플릿에서 규격별로 만들어 내는 자체 호스팅 서비스다. 프로젝트의 에이전트와 CLI 가 원본을 올리고, 만들어진 산출물을 받아 간다.

## 준비

- 서비스 주소: ${publicUrl}
- CLI 설치: \`pnpm add -D mintage-stamp\`
- 로그인: \`mintage login\` 에 주소(${publicUrl})와 토큰을 넣는다.
- 토큰은 관리자가 \`POST ${publicUrl}/api/v1/tokens\` 로 발급한다(범위 \`read\` 또는 \`push\`, 본문 \`{"name": "...", "scope": "push"}\`). 응답의 \`token\` 은 그때 한 번만 보인다.
- 토큰 범위: \`read\`(조회), \`push\`(read + 원본·프로젝트 설정·템플릿 쓰기), \`admin\`(push + 글꼴·토큰 관리, 관리자 토큰 하나).

## 주요 사용법

프로젝트 설정(언어·프로필·템플릿 참조)의 정본은 서버에 있다(아래 API 의 \`config\`). 레포의 \`mintage.json\` 은 그 레포 몫만 갖는다: \`server\`(주소), \`project\`(프로젝트 ID), \`capture\`(선택, 캡처 명령), \`sources\`(선택, 원본 자리 → 레포 파일 경로. 값은 경로 하나이거나 \`{ "<언어>": "<경로>" }\`), \`outputs\`(프로필 이름 → 받을 경로). 토큰 자리는 없다. \`outputs\` 에 적은 프로필만 받는다. 값이 \`/\` 로 끝나면 디렉터리(\`<값><파일 이름>\`), 아니면 파일 경로 틀로 \`{locale}\`(산출물의 \`localeDir\`)·\`{device}\`·\`{shot}\`·\`{name}\`(파일 이름에서 확장자를 뺀 것)을 채운다. 묶음 프로필(\`bundle: true\`)은 디렉터리만 된다. 산출물이 언어·기기·장 중 한 축으로 둘 이상이면 그 축의 자리표시자가 있어야 하고, 없으면 그 프로필은 받지 않고 오류다.

명령은 \`mintage.json\` 이 있는 디렉터리(또는 그 아래)에서 실행한다. \`mintage.json\` 은 현재 디렉터리에서 위로 git 루트까지 찾는다. 서버 주소는 \`--server\` > \`mintage.json\` 의 \`server\` > 환경 변수 \`MINTAGE_SERVER\` 순이고, 토큰은 \`MINTAGE_TOKEN\` > \`mintage login\` 이 저장한 자격 파일 순이다. 대부분의 명령은 \`--json\` 으로 기계용 JSON 을 stdout 에 낸다. 종료 코드는 0 성공, 1 실행 실패(실패한 산출물·네트워크·서버 오류), 2 사용법·설정·검증 오류이거나 서버의 API 판이 다를 때다.

- \`mintage login\`: 서버 주소(\`--server\`)와 토큰을 받아 저장소 밖 자격 파일에 저장한다. \`--token-stdin\` 이면 토큰을 stdin 에서 읽는다.
- \`mintage init\`: \`mintage.json\` 초안을 두고 서버에 프로젝트를 만든다(\`--project <slug>\`, 생략하면 디렉터리 이름).
- \`mintage capture\`: \`mintage.json\` 의 \`capture\` 명령(원본 화면 캡처 등)을 실행한다.
- \`mintage push\`: \`mintage.json\` 의 \`sources\` 중 바뀐 원본만 올린다. 서버 설정은 바꾸지 않는다. 산출물은 서버가 비동기로 만든다.
- \`mintage pull\`: \`outputs\` 에 적은 프로필의 산출물을 그 경로로 받고 \`mintage-lock.json\` 을 갱신한다. 받은 뒤 손으로 고친 파일은 서버 쪽이 그대로면 두고, 서버에 새 판이 있으면 덮는다. 둘 다 경고를 남긴다. 서버에서 생성이 실패한 산출물이 있으면 나머지를 다 받은 뒤 그 목록(id 와 오류)을 내고 1 로 끝난다.
- \`mintage sync\`: capture → push → 생성 완료 대기 → pull 을 한 번에 한다(\`--no-capture\`, \`--timeout <초>\`).
- \`mintage status\`: 로컬 원본·받은 파일을 서버와 견준다(바뀐 원본, 대기·실패 산출물, 받을 것). 로컬에 없는 원본은 \`not present locally (run mintage capture)\` 안내로만 내고 1 의 이유로 세지 않는다. 최신이면 0, 아니면 1.
- \`mintage presets\`: 쓸 수 있는 규격 프리셋 표를 본다(서버 없이 된다).

CLI 는 커밋하지 않는다. 받은 파일과 \`mintage-lock.json\` 은 사람이(또는 에이전트가) 커밋한다.

## API

기준 주소는 ${publicUrl} 이다. 인증은 \`Authorization: Bearer <토큰>\` 이고, 인증 없이 열린 것은 \`GET /api/v1/health\`, \`GET /llms.txt\`, \`GET /\` 뿐이다. 원본·글꼴 올리기는 요청 본문이 파일 바이트 그대로이고, 설정·템플릿·토큰 발급·되돌리기는 JSON 본문(\`content-type: application/json\`)이다.

- \`GET /api/v1/health\`: 인증 없음. \`{ ok, version, api, core, renderer }\`.
- \`POST /api/v1/tokens\`: admin. 토큰 발급(범위 read|push). 201 과 \`{ id, name, scope, token }\`.
- \`DELETE /api/v1/tokens/:id\`: admin. 토큰 폐기. 204.
- \`PUT /api/v1/fonts/:name\`: admin. 글꼴 올리기(ttf/otf/woff, woff2 는 안 된다). 쿼리 \`?weight=400&style=normal\` 은 생략하면 파일의 값을 쓴다.
- \`PUT /api/v1/projects/:p\`: push. 프로젝트 만들기(이미 있으면 그대로). 새로 만들면 설정 판 1 \`{ "locales": ["en"], "defaultLocale": "en", "profiles": {} }\` 을 함께 만든다. \`{ slug }\`.
- \`GET /api/v1/projects/:p/sources\`: read. 원본 목록. 항목은 \`{ slot, locale, hash, version, contentType, updatedAt }\`(공통 판의 locale 은 \`*\`).
- \`PUT /api/v1/projects/:p/sources/:slot\`: push. 원본 올리기. 쿼리 \`?locale=ko\` 로 언어별 판, 생략하면 공통 판. 새 판이면 201 과 \`created: true\`, 최신 판과 같은 바이트면 판을 늘리지 않고 200 과 \`created: false\`. 나머지 필드는 원본 목록 항목과 같다.
- \`GET /api/v1/projects/:p/config\`: read. 현재 설정 \`{ version, config }\` 과 헤더 \`ETag: "v<판>"\`.
- \`PUT /api/v1/projects/:p/config\`: push. 본문은 설정 문서 전체(JSON). 헤더 \`If-Match: "v<판>"\` 가 필요하다 — 없으면 428 \`precondition_required\`, 판이 현재 판과 다르면 412 \`version_conflict\`(본문 \`version\` 과 \`ETag\` 에 현재 판), 검증 실패는 422 \`invalid_config\`. 실패하면 아무것도 바뀌지 않는다. 성공하면 새 판을 만들고 재조정한 뒤 200 과 \`{ version, outputs, queued, unchanged, failed, removed }\`(새 판, 산출물 수, 새로 만들 것, 그대로인 것, 전개에 실패한 것, 지워진 것), 헤더 \`ETag\` 는 새 판.
- \`GET /api/v1/projects/:p/config/versions\`: read. 판 목록 \`[{ version, createdAt, tokenName }]\`, 최신 판 먼저. \`tokenName\` 은 저장한 토큰의 이름이고 관리자 토큰이면 null.
- \`GET /api/v1/projects/:p/config/versions/:v\`: read. 그 판의 \`{ version, config }\`. 없으면 404.
- \`POST /api/v1/projects/:p/config/revert\`: push. 본문 \`{ "version": <옛 판>, "ifMatch": "\\"v<현재 판>\\"" }\`. 옛 판의 내용으로 **새 판**을 만든다(이력은 남는다). 판 확인·검증·재조정·응답은 설정 \`PUT\` 과 같다(\`ifMatch\` 가 없으면 428).
- \`PUT /api/v1/projects/:p/templates/:name\`: push. 템플릿(JSON) 올리기. \`{ id, name, hash, created }\`, 같은 내용이면 \`created: false\`. 설정에서는 \`project/<name>\` 으로 가리키고, 설정이 참조하기 전에 먼저 올려야 한다(올라온 적 없는 이름을 가리키면 설정 저장이 422).
- \`GET /api/v1/projects/:p/outputs\`: read. 산출물 목록. 항목은 \`{ id, key, status, bundle, localeDir, format, fingerprint, files, filesFingerprint, notes, error, updatedAt }\`, \`files\` 의 항목은 \`{ name, hash, contentType, size }\`. 서버는 파일 이름(\`name\`, 그 산출물 안에서 유일)까지만 알고 레포 경로는 CLI 가 \`mintage.json\` 의 \`outputs\` 로 푼다. \`bundle\` 은 파일이 여럿인 묶음 프리셋인지, \`localeDir\` 은 \`{locale}\` 에 넣을 값(프리셋 \`localeMap\` 적용, 언어 축이 없으면 null), \`format\` 은 템플릿 출력의 형식(묶음이면 null)이다.
- \`GET /api/v1/projects/:p/outputs/:id/files\`: read. 산출물 파일 하나. 쿼리 \`?name=<파일 이름>\` 이 필요하다. \`:id\` 는 \`profile/shot/device/locale\` 꼴이라 \`/\` 가 들어 있으니 \`encodeURIComponent\` 로 인코딩해 넣는다(그대로 넣으면 404).
- \`GET /api/v1/blobs/:hash\`: read. 해시로 바이트를 받는다.
- \`GET /api/v1/projects/:p/jobs\`: read. \`{ pending, failed, done }\`(\`failed\` 의 항목은 \`{ outputId, error }\`, \`done\` 은 \`pending === 0\`). 쿼리 \`?wait=<초>\`(0–60)를 주면 끝날 때까지 그 시간만큼 기다린다. 서버가 종료 중이면 기한 전에 \`done: false\` 로 돌아오니 다시 묻는다.
- \`GET /api/v1/presets\`: read. 프리셋 JSON. \`?format=table\` 이면 text/plain 표.

규칙:

- 프로젝트 이름은 \`${PROJECT_PATTERN.source}\`, 자리(slot)·템플릿 이름은 \`${SLOT_PATTERN.source}\`.
- 설정 문서는 \`{ locales, defaultLocale?, profiles: { <이름>: { preset, template?, locales?, devices?, sources?, vars?, shots?, background?, size?, format? } } }\` 이다. 모르는 키(레포 몫인 프로필의 \`out\`, 최상위의 \`server\`·\`project\`·\`sources\`·\`templates\` 등)는 422 다. 프로필 이름과 원본 자리 이름은 자리 규칙을 따른다.
- \`mintage.json\` 의 경로(\`sources\`·\`outputs\`)는 레포 기준 상대 경로다. 절대 경로·\`..\`·\`\\\`·드라이브 문자는 CLI 가 거부한다.
- 업로드 한도는 20 MiB. 원본은 PNG·JPEG·WebP·SVG 만(내용의 매직 바이트로 판정한다).
- 직접 지정하는 크기는 한 변 1–8192.
- 지문이 같으면 다시 만들지 않는다. 산출물은 비동기로 만들어지니 \`jobs?wait=\` 로 기다린다.
- 산출물의 \`files\` 는 마지막으로 성공한 생성의 결과다. 입력이 바뀌어 \`pending\` 이거나 생성이 \`failed\` 여도 옛 파일이 남아 있다. \`files\` 를 만든 지문은 \`filesFingerprint\` 이고(아직 만든 적이 없으면 null), \`fingerprint\` 와 같은 것은 \`status: done\` 일 때뿐이다. 받은 파일의 지문으로는 \`filesFingerprint\` 를 기록한다.

오류는 항상 \`{ "error": { "code": "...", "message": "..." } }\` 모양이다. 422 는 \`error.issues: [{ path, message }]\` 로 틀린 자리(예: \`profiles.banner.preset\`)마다 이유를 싣는다. 412 \`version_conflict\` 는 \`error\` 옆에 현재 판 \`version\` 을 함께 싣는다.

- 400 \`invalid_request\`: 요청 값이 틀렸다.
- 401 \`unauthorized\`: 토큰이 없거나 틀렸다.
- 403 \`forbidden\`: 토큰 범위가 모자란다.
- 404 \`not_found\`: 프로젝트·설정 판·산출물·토큰·경로가 없다.
- 412 \`version_conflict\`: \`If-Match\` 의 판이 현재 설정 판과 다르다. 다시 받아 고친 뒤 저장한다.
- 413 \`payload_too_large\`: 20 MiB 를 넘었다.
- 415 \`unsupported_media\`: 허용하지 않는 파일 형식이다.
- 422 \`invalid_config\`, \`invalid_template\`: 설정·템플릿이 규칙에 맞지 않는다. \`issues\` 에 자리별 이유가 있다.
- 428 \`precondition_required\`: 설정 저장·되돌리기에 \`If-Match\` 가 없다.
- 500 \`internal\`: 서버 오류.

## 지킬 것

- 받은 산출물(\`mintage pull\` 이 둔 파일)을 손으로 고치지 않는다. 고칠 것은 원본·서버 설정·템플릿이고, 다시 \`mintage sync\` 한다.
- 토큰을 커밋하지 않는다. 로그인 정보는 저장소 밖에 둔다(\`mintage.json\` 에는 토큰 자리가 없다).
- 설정은 \`If-Match\` 없이 덮어쓰지 않는다. 412 를 받으면 현재 판을 다시 받아 고친 뒤 저장한다.
`
}
