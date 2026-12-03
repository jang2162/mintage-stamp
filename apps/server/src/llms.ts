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

- \`mintage init\`: 프로젝트를 만들고 매니페스트 초안을 둔다.
- \`mintage sync\`: 원본·매니페스트·템플릿을 올리고 산출물이 만들어지길 기다린다.
- \`mintage pull\`: 만들어진 산출물을 프로젝트 안의 정해진 경로로 받는다.
- \`mintage status\`: 산출물별 상태(대기·완료·실패)를 본다.
- \`mintage presets\`: 쓸 수 있는 규격 프리셋 표를 본다.

## API

기준 주소는 ${publicUrl} 이다. 인증은 \`Authorization: Bearer <토큰>\` 이고, 인증 없이 열린 것은 \`GET /api/v1/health\`, \`GET /llms.txt\`, \`GET /\` 뿐이다. 쓰기는 요청 본문이 곧 파일 바이트다.

- \`GET /api/v1/health\`: 인증 없음. \`{ ok, version, api, core, renderer }\`.
- \`POST /api/v1/tokens\`: admin. 토큰 발급(범위 read|push). 201 과 \`{ id, name, scope, token }\`.
- \`DELETE /api/v1/tokens/:id\`: admin. 토큰 폐기. 204.
- \`PUT /api/v1/fonts/:name\`: admin. 글꼴 올리기(ttf/otf/woff, woff2 는 안 된다). 쿼리 \`?weight=400&style=normal\` 은 생략하면 파일의 값을 쓴다.
- \`PUT /api/v1/projects/:p\`: push. 프로젝트 만들기(이미 있으면 그대로).
- \`GET /api/v1/projects/:p/sources\`: read. 원본 목록(자리·언어·해시).
- \`PUT /api/v1/projects/:p/sources/:slot\`: push. 원본 올리기. 쿼리 \`?locale=ko\` 로 언어별 판, 생략하면 공통 판.
- \`GET /api/v1/projects/:p/manifest\`: read. 저장된 매니페스트를 올린 그대로(JSON) 돌려준다. 아직 없으면 404 \`not_found\`.
- \`PUT /api/v1/projects/:p/manifest\`: push. 매니페스트(JSON) 올리기.
- \`PUT /api/v1/projects/:p/templates/:name\`: push. 템플릿(JSON) 올리기.
- \`GET /api/v1/projects/:p/outputs\`: read. 산출물 목록(상태·지문·파일 해시).
- \`GET /api/v1/projects/:p/outputs/:id/files\`: read. 산출물 파일 하나. 쿼리 \`?path=<파일 경로>\` 가 필요하다.
- \`GET /api/v1/blobs/:hash\`: read. 해시로 바이트를 받는다.
- \`GET /api/v1/projects/:p/jobs\`: read. \`{ pending, failed, done }\`. 쿼리 \`?wait=<초>\`(0–60)를 주면 끝날 때까지 그 시간만큼 기다린다.
- \`GET /api/v1/presets\`: read. 프리셋 JSON. \`?format=table\` 이면 text/plain 표.

규칙:

- 프로젝트 이름은 \`^[a-z0-9][a-z0-9-]{0,62}$\`, 자리(slot)·템플릿 이름은 \`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$\`.
- 업로드 한도는 20 MiB. 원본은 PNG·JPEG·WebP·SVG 만(내용의 매직 바이트로 판정한다).
- 직접 지정하는 크기는 한 변 1–8192.
- 지문이 같으면 다시 만들지 않는다. 산출물은 비동기로 만들어지니 \`jobs?wait=\` 로 기다린다.

오류는 항상 \`{ "error": { "code": "...", "message": "..." } }\` 모양이다.

- 400 \`invalid_request\`: 요청 값이 틀렸다.
- 401 \`unauthorized\`: 토큰이 없거나 틀렸다.
- 403 \`forbidden\`: 토큰 범위가 모자란다.
- 404 \`not_found\`: 프로젝트·산출물·토큰·경로가 없다.
- 413 \`payload_too_large\`: 20 MiB 를 넘었다.
- 415 \`unsupported_media\`: 허용하지 않는 파일 형식이다.
- 422 \`invalid_manifest\`, \`invalid_template\`: 매니페스트·템플릿이 규칙에 맞지 않는다. message 에 이유가 있다.
- 500 \`internal\`: 서버 오류.

## 지킬 것

- 받은 산출물(\`mintage pull\` 이 둔 파일)을 손으로 고치지 않는다. 고칠 것은 원본·매니페스트·템플릿이고, 다시 \`mintage sync\` 한다.
- 토큰을 커밋하지 않는다. 로그인 정보는 저장소 밖에 둔다.
`
}
