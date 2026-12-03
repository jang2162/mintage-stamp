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
- 토큰 범위: \`read\`(조회), \`push\`(read + 원본·매니페스트·템플릿 쓰기), \`admin\`(push + 글꼴·토큰 관리, 관리자 토큰 하나).

## 주요 사용법

명령은 \`mintage.json\` 이 있는 디렉터리(또는 그 아래)에서 실행한다. \`mintage.json\` 은 현재 디렉터리에서 위로 git 루트까지 찾는다. 서버 주소는 \`--server\` > \`mintage.json\` 의 \`server\` > 환경 변수 \`MINTAGE_SERVER\` 순이고, 토큰은 \`MINTAGE_TOKEN\` > \`mintage login\` 이 저장한 자격 파일 순이다. 대부분의 명령은 \`--json\` 으로 기계용 JSON 을 stdout 에 낸다. 종료 코드는 0 성공, 1 실행 실패(실패한 산출물·네트워크·서버 오류), 2 사용법·설정·검증 오류이거나 서버의 API 판이 다를 때다.

- \`mintage login\`: 서버 주소(\`--server\`)와 토큰을 받아 저장소 밖 자격 파일에 저장한다. \`--token-stdin\` 이면 토큰을 stdin 에서 읽는다.
- \`mintage init\`: \`mintage.json\` 초안을 두고 서버에 프로젝트를 만든다(\`--project <slug>\`, 생략하면 디렉터리 이름).
- \`mintage capture\`: \`mintage.json\` 의 \`capture\` 명령(원본 화면 캡처 등)을 실행한다.
- \`mintage push\`: 원본·템플릿·\`mintage.json\` 을 올린다. 산출물은 서버가 비동기로 만든다.
- \`mintage pull\`: 만들어진 산출물을 \`out\` 경로로 받고 \`mintage-lock.json\` 을 갱신한다. 받은 뒤 손으로 고친 파일은 서버 쪽이 그대로면 두고, 서버에 새 판이 있으면 덮는다. 둘 다 경고를 남긴다. 서버에서 생성이 실패한 산출물이 있으면 나머지를 다 받은 뒤 그 목록(id 와 오류)을 내고 1 로 끝난다.
- \`mintage sync\`: capture → push → 생성 완료 대기 → pull 을 한 번에 한다(\`--no-capture\`, \`--timeout <초>\`).
- \`mintage status\`: 로컬 원본·받은 파일을 서버와 견준다(바뀐 원본, 대기·실패 산출물, 받을 것). 로컬에 없는 원본은 \`not present locally (run mintage capture)\` 안내로만 내고 1 의 이유로 세지 않는다. 최신이면 0, 아니면 1.
- \`mintage presets\`: 쓸 수 있는 규격 프리셋 표를 본다(서버 없이 된다).

CLI 는 커밋하지 않는다. 받은 파일과 \`mintage-lock.json\` 은 사람이(또는 에이전트가) 커밋한다.

## API

기준 주소는 ${publicUrl} 이다. 인증은 \`Authorization: Bearer <토큰>\` 이고, 인증 없이 열린 것은 \`GET /api/v1/health\`, \`GET /llms.txt\`, \`GET /\` 뿐이다. 원본·글꼴 올리기는 요청 본문이 파일 바이트 그대로이고, 매니페스트·템플릿·토큰 발급은 JSON 본문(\`content-type: application/json\`)이다.

- \`GET /api/v1/health\`: 인증 없음. \`{ ok, version, api, core, renderer }\`.
- \`POST /api/v1/tokens\`: admin. 토큰 발급(범위 read|push). 201 과 \`{ id, name, scope, token }\`.
- \`DELETE /api/v1/tokens/:id\`: admin. 토큰 폐기. 204.
- \`PUT /api/v1/fonts/:name\`: admin. 글꼴 올리기(ttf/otf/woff, woff2 는 안 된다). 쿼리 \`?weight=400&style=normal\` 은 생략하면 파일의 값을 쓴다.
- \`PUT /api/v1/projects/:p\`: push. 프로젝트 만들기(이미 있으면 그대로). \`{ slug }\`.
- \`GET /api/v1/projects/:p/sources\`: read. 원본 목록. 항목은 \`{ slot, locale, hash, version, contentType, updatedAt }\`(공통 판의 locale 은 \`*\`).
- \`PUT /api/v1/projects/:p/sources/:slot\`: push. 원본 올리기. 쿼리 \`?locale=ko\` 로 언어별 판, 생략하면 공통 판. 새 판이면 201 과 \`created: true\`, 최신 판과 같은 바이트면 판을 늘리지 않고 200 과 \`created: false\`. 나머지 필드는 원본 목록 항목과 같다.
- \`GET /api/v1/projects/:p/manifest\`: read. 저장된 매니페스트를 올린 그대로(JSON) 돌려준다. 아직 없으면 404 \`not_found\`.
- \`PUT /api/v1/projects/:p/manifest\`: push. 매니페스트(JSON) 올리기. 200 과 \`{ outputs, queued, unchanged, failed, removed }\`(산출물 수, 새로 만들 것, 그대로인 것, 전개에 실패한 것, 지워진 것).
- \`PUT /api/v1/projects/:p/templates/:name\`: push. 템플릿(JSON) 올리기. \`{ id, name, hash, created }\`, 같은 내용이면 \`created: false\`. 매니페스트에서는 \`project/<name>\` 으로 가리키고, 그 이름을 매니페스트의 \`templates\`(이름 → 템플릿 파일 경로)에 선언해야 한다(없으면 422).
- \`GET /api/v1/projects/:p/outputs\`: read. 산출물 목록. 항목은 \`{ id, key, status, fingerprint, files, filesFingerprint, notes, error, updatedAt }\`, \`files\` 의 항목은 \`{ path, hash, contentType, size }\`.
- \`GET /api/v1/projects/:p/outputs/:id/files\`: read. 산출물 파일 하나. 쿼리 \`?path=<파일 경로>\` 가 필요하다. \`:id\` 는 \`profile/shot/device/locale\` 꼴이라 \`/\` 가 들어 있으니 \`encodeURIComponent\` 로 인코딩해 넣는다(그대로 넣으면 404).
- \`GET /api/v1/blobs/:hash\`: read. 해시로 바이트를 받는다.
- \`GET /api/v1/projects/:p/jobs\`: read. \`{ pending, failed, done }\`(\`failed\` 의 항목은 \`{ outputId, error }\`, \`done\` 은 \`pending === 0\`). 쿼리 \`?wait=<초>\`(0–60)를 주면 끝날 때까지 그 시간만큼 기다린다. 서버가 종료 중이면 기한 전에 \`done: false\` 로 돌아오니 다시 묻는다.
- \`GET /api/v1/presets\`: read. 프리셋 JSON. \`?format=table\` 이면 text/plain 표.

규칙:

- 프로젝트 이름은 \`${PROJECT_PATTERN.source}\`, 자리(slot)·템플릿 이름은 \`${SLOT_PATTERN.source}\`.
- 매니페스트의 \`out\` 은 레포 기준 상대 경로다. 절대 경로·\`..\`·\`\\\`·드라이브 문자는 422 로 거부된다.
- 업로드 한도는 20 MiB. 원본은 PNG·JPEG·WebP·SVG 만(내용의 매직 바이트로 판정한다).
- 직접 지정하는 크기는 한 변 1–8192.
- 지문이 같으면 다시 만들지 않는다. 산출물은 비동기로 만들어지니 \`jobs?wait=\` 로 기다린다.
- 산출물의 \`files\` 는 마지막으로 성공한 생성의 결과다. 입력이 바뀌어 \`pending\` 이거나 생성이 \`failed\` 여도 옛 파일이 남아 있다. \`files\` 를 만든 지문은 \`filesFingerprint\` 이고(아직 만든 적이 없으면 null), \`fingerprint\` 와 같은 것은 \`status: done\` 일 때뿐이다. 받은 파일의 지문으로는 \`filesFingerprint\` 를 기록한다.

오류는 항상 \`{ "error": { "code": "...", "message": "..." } }\` 모양이다. 422 는 \`error.issues: [{ path, message }]\` 로 틀린 자리(예: \`profiles.banner.out\`)마다 이유를 싣는다.

- 400 \`invalid_request\`: 요청 값이 틀렸다.
- 401 \`unauthorized\`: 토큰이 없거나 틀렸다.
- 403 \`forbidden\`: 토큰 범위가 모자란다.
- 404 \`not_found\`: 프로젝트·매니페스트·산출물·토큰·경로가 없다.
- 413 \`payload_too_large\`: 20 MiB 를 넘었다.
- 415 \`unsupported_media\`: 허용하지 않는 파일 형식이다.
- 422 \`invalid_manifest\`, \`invalid_template\`: 매니페스트·템플릿이 규칙에 맞지 않는다. \`issues\` 에 자리별 이유가 있다.
- 500 \`internal\`: 서버 오류.

## 지킬 것

- 받은 산출물(\`mintage pull\` 이 둔 파일)을 손으로 고치지 않는다. 고칠 것은 원본·매니페스트·템플릿이고, 다시 \`mintage sync\` 한다.
- 토큰을 커밋하지 않는다. 로그인 정보는 저장소 밖에 둔다.
`
}
