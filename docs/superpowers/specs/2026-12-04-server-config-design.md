# 설정의 정본을 서버로 옮기기 — 설계

> 2026-12-04 브레인스토밍 결과. 웹 UI 로 관리되는 서비스로 가는 세 프로젝트 중 첫째다: ① 설정의 정본을 서버로(이 문서) → ② 웹 관리 화면 → ③ 템플릿 편집기. 원 설계는 `docs/superpowers/specs/2026-12-02-mintage-stamp-design.md`.

## 왜 바꾸는가

사용자는 mintage-stamp 를 웹 UI 로 관리하고 싶다. 원본·산출물·설정은 서버(웹)에 저장하고, 각 프로젝트 레포에는 「어느 서버의 어느 프로젝트인지」와 「받은 파일을 어디에 둘지」만 둔다.

지금은 반대다. 프로필의 정본이 레포의 `mintage.json` 이고 `mintage push` 가 서버를 그 파일에 맞춰 덮어쓴다(원 설계 「프로젝트 레포 쪽」). 이대로 웹 UI 를 붙이면 웹에서 고친 프로필이 다음 `push` 에 사라진다. 그래서 웹 UI(프로젝트 ②)보다 먼저 설정이 사는 자리를 옮긴다.

## 목표

- 프로젝트 설정(언어, 프로필, 템플릿 참조)을 서버가 **판 관리되는 설정 문서 하나**로 갖는다. API 로 읽고 통째로 저장하며, 웹 UI(②)와 편집기(③)가 그 위에 올라간다.
- 레포의 `mintage.json` 은 그 레포에만 해당하는 것만 갖는다: 서버 주소, 프로젝트 ID, 캡처 명령, 캡처한 파일을 올릴 원본 자리, 프로필별로 받을 경로.
- CLI 는 설정을 덮어쓰지 않는다. 원본 업로드와 산출물 다운로드만 한다. 설정을 스크립트로 고치는 길(에이전트용)은 따로 둔다.
- 같은 프로젝트를 여러 레포가 각자 다른 경로로 받을 수 있다.

## 하지 않는 것

- 웹 UI 와 템플릿 편집기는 이 프로젝트에 없다(②·③).
- 사용자 계정·권한 모델은 바꾸지 않는다(토큰 범위 `read`/`push`/`admin` 그대로).
- 이전 호환이나 데이터 이전은 두지 않는다. 아직 배포 전이다(`npm publish` 안 함, 서버 운영 데이터 없음).

## 실패로 치는 것

- **두 곳에서 동시에 고친 설정 중 하나가 조용히 사라진다.** 저장은 판 번호가 맞을 때만 된다.
- **반쯤 맞는 설정이 저장된다.** 저장할 때마다 문서 전체를 검증하고, 실패하면 아무것도 바뀌지 않는다.
- **토큰이 레포에 커밋된다.** 레포 설정에는 토큰 자리가 없다. 토큰은 지금처럼 머신의 자격 파일이나 `MINTAGE_TOKEN` 에 둔다.
- **설정에서 이름이 바뀐 프로필을 레포가 조용히 놓친다.** `mintage.json` 의 `outputs` 가 서버에 없는 프로필을 가리키면 `status`·`pull` 이 알린다.

## 갈래 (Approaches)

| 갈래 | 내용 | 대가 | 결정 |
| --- | --- | --- | --- |
| A. 설정 문서 하나를 판 관리하며 통째로 저장 | 프로젝트마다 설정 JSON 하나. 읽고 고쳐 통째로 저장, `If-Match` 로 판 확인. 판 이력 보관 | 프로필 하나를 고쳐도 문서 전체가 오간다(개인 규모에선 문제없음) | **채택** — 지금의 `parseManifest` 검증·재조정을 거의 그대로 살리고, 저장마다 전체가 검증되며, 되돌리기가 쉽다 |
| B. 프로필·언어를 자원별로 저장 | `POST/PUT/DELETE /profiles/:name` 등 | 프로필 사이 검증을 자원마다 지켜야 하고 코드를 많이 갈아엎으며 되돌리기를 따로 만들어야 한다 | 버림 |
| C. 설정을 레포에 계속 둠 | 지금 구조 | 사용자가 원하는 방향과 반대 | 버림 |

## 서버의 설정 문서

### 모양

지금 매니페스트에서 레포 몫(`server`, `capture`, `sources` 의 파일 경로, 프로필의 `out`)을 뺀 것이다.

```json
{
  "locales": ["ko", "en"],
  "defaultLocale": "ko",
  "profiles": {
    "readme-banner": {
      "preset": "github/readme-banner",
      "template": "builtin/banner-basic",
      "locales": ["en"],
      "vars": { "title": "Tote Notes", "brand.background": "#0f172a", "brand.foreground": "#ffffff" }
    },
    "favicon": { "preset": "favicon", "sources": { "icon": "logo" } },
    "appstore": {
      "preset": "appstore",
      "devices": ["iphone-6.9", "ipad-13"],
      "template": "builtin/appstore-frame",
      "shots": [
        { "id": "home", "sources": { "screen": "screen-home" }, "vars": { "title": { "ko": "한눈에 정리", "en": "Everything at a glance" } } }
      ]
    }
  }
}
```

- 프로젝트 ID(slug)는 문서 밖, 경로(`/projects/:p`)가 갖는다.
- 원본 자리는 따로 선언하지 않는다. 프로필이 참조하는 자리 이름(`SLOT_PATTERN`)과 업로드된 원본으로 정해진다. 참조했는데 올라온 적 없는 자리는 지금처럼 그 산출물의 오류로 나온다.
- 템플릿은 지금처럼 `PUT /api/v1/projects/:p/templates/:name` 으로 올리고 `project/<name>` 으로 참조한다. 설정 문서의 `templates` 필드(계획 3 에서 레포 경로를 담던 것)는 없앤다 — 저장된 템플릿 이름 목록으로 참조를 검증한다.
- 검증은 core 의 `parseProjectConfig(json, presets, { templateNames })` 하나가 한다(지금 `parseManifest` 의 서버 몫). 출력 경로 자리표시자 규칙(`{locale}` 등이 있어야 한다)은 경로가 레포로 가므로 여기서 빠지고 CLI 로 간다.

### 판과 저장

- 테이블 `project_configs(project, version, json, created_at, token_id)` — 판은 1 부터, 저장마다 1 씩. 최신 판이 현재 설정이다. `manifests` 테이블은 없앤다.
- 프로젝트를 만들면 판 1 은 `{ "locales": ["en"], "defaultLocale": "en", "profiles": {} }`.

| 메서드·경로 | 범위 | 내용 |
| --- | --- | --- |
| `GET /api/v1/projects/:p/config` | read | 현재 설정 JSON. 헤더 `ETag: "v<판>"` |
| `PUT /api/v1/projects/:p/config` | push | 본문 = 설정 문서 전체. `If-Match: "v<판>"` 필수 — 없으면 428 `precondition_required`, 판이 다르면 412 `version_conflict`(본문에 현재 판 번호). 검증 실패 422 `invalid_config` + `issues`. 성공 200 `{ version, …ManifestPushResponse }` 와 새 `ETag`, 그리고 재조정 |
| `GET /api/v1/projects/:p/config/versions` | read | 판 목록 `[{ version, createdAt, tokenName }]`, 최신 먼저 |
| `GET /api/v1/projects/:p/config/versions/:v` | read | 그 판의 설정 JSON |
| `POST /api/v1/projects/:p/config/revert` | push | 본문 `{ version, ifMatch }` — 옛 판의 내용으로 **새 판**을 만든다(이력은 지우지 않는다). 판 확인·검증·재조정은 PUT 과 같다 |

- `GET/PUT /api/v1/projects/:p/manifest` 는 없앤다.
- 저장된 템플릿을 지우거나 이름을 바꾸는 API 는 이 프로젝트에 없다. 그래서 「설정이 참조하는 템플릿이 사라짐」은 생기지 않는다.

## 산출물의 이름과 경로

경로가 레포로 가므로 서버는 **파일 이름**까지만 안다.

- `OutputFile.path` 는 `OutputFile.name` 으로 바뀐다. 값은 그 산출물 안에서 유일한 파일 이름이다.
  - 템플릿 종류: `OutputSpec.name`(+ 확장자가 없으면 `.` + 형식). 예: `banner.png`, `screenshot.png`.
  - 묶음(파비콘·로고): 생성기가 정한 이름 그대로(`favicon.ico`, `logo-512.png`).
- 입력 지문에서 `outPath` 를 뺀다(계획 2 판정 R19 를 되돌린다 — 경로가 서버 입력이 아니게 되었으므로).
- 산출물 ID(`outputKeyId`)와 `filesFingerprint` 는 그대로다.
- `OutputInfo` 에 경로 풀이에 필요한 값을 서버가 풀어서 넣는다: `bundle: boolean`(묶음 프리셋인지), `localeDir: string | null`(`{locale}` 에 넣을 값 — 프리셋 `localeMap` 을 적용한 것, 언어 축이 없으면 null). CLI 는 내장 프리셋으로 다시 판정하지 않는다(서버와 판이 달라도 서버를 따른다).

## 레포의 `mintage.json`

```json
{
  "$schema": "…(선택)",
  "server": "https://<서버>",
  "project": "tote-notes",
  "capture": "pnpm capture",
  "sources": {
    "screen-home": { "ko": "temp/captures/ko/home.png", "en": "temp/captures/en/home.png" },
    "logo": "brand/logo.svg"
  },
  "outputs": {
    "readme-banner": "docs/images/banner.png",
    "appstore": "fastlane/screenshots/{locale}/{device}-{shot}.png",
    "favicon": "public/"
  }
}
```

- 검증은 core 의 `parseRepoConfig(json)` 가 한다: `project` 는 `PROJECT_PATTERN`, `sources` 키는 `SLOT_PATTERN`, 경로는 지금과 같은 안전 규칙(절대·`..`·`\`·드라이브 문자 거부, R26).
- `sources` 와 `capture` 는 선택이다. 원본을 웹(②)에서만 올리는 프로젝트는 `sources` 가 비어도 된다.
- `outputs` 에 적은 프로필만 그 레포로 받는다. 적지 않은 프로필은 받지 않는다(`status` 가 「이 레포가 받지 않는 프로필」을 한 줄로 알린다).
- **경로 풀이(CLI):**
  - 값이 `/` 로 끝나면 디렉터리다: `<값><파일 이름>`.
  - 아니면 파일 경로 틀이다: 자리표시자 `{locale}`(프리셋 `localeMap` 적용)·`{device}`·`{shot}`·`{name}`(파일 이름에서 확장자를 뺀 것)을 채운다. 묶음 프로필(파일이 여럿)에는 디렉터리만 허용한다.
  - 그 프로필의 산출물이 어떤 축으로 둘 이상이면(서버의 `OutputInfo.key` 로 판단) 그 축의 자리표시자가 있어야 한다. 없으면 그 프로필은 받지 않고 오류(같은 경로를 덮어쓰지 않는다 — 원 설계의 규칙을 CLI 쪽에서 지킨다).
  - 풀린 경로는 지금의 `resolveInside` 를 지난다.
- **받지 않게 된 파일(잠금에는 있는데 이번 대상이 아닌 것):**
  - `outputs` 에서 뺀 프로필, 또는 서버에서 사라진 산출물 → 지금처럼 손대지 않은 파일만 지운다(사용자가 매핑을 뺀 것은 의도다).
  - `outputs` 가 서버에 없는 프로필을 가리킴, 또는 자리표시자가 모자라 오류 → 그 프로필의 기존 파일은 **지우지도 갱신하지도 않고 잠금에 그대로 둔다**(설정 실수로 파일이 사라지지 않게). `pull`·`sync` 는 오류를 출력하고 종료 코드 1.
  - 이 레포가 받지 않는 프로필의 서버 생성 실패는 이 레포의 `pull`·`sync` 종료 코드에 영향을 주지 않는다(`status` 에 한 줄 알림).
- 잠금 파일 `mintage-lock.json` 은 그대로(경로 → `outputId`·`hash`·`filesFingerprint`).

## CLI

| 명령 | 바뀌는 점 |
| --- | --- |
| `mintage init` | 레포 `mintage.json`(새 모양) 뼈대를 쓴다. 서버에 프로젝트가 없으면 만든다(지금처럼 `PUT project`). |
| `mintage push` | **원본 업로드만.** `sources` 의 바뀐 파일만 올린다. 설정·템플릿은 올리지 않는다. |
| `mintage pull` | `outputs` 에 적은 프로필의 파일만, 위 경로 풀이로 받는다. 나머지 규칙(손댄 파일, 부분 실패, 삭제)은 그대로. |
| `mintage sync` | capture → push(원본) → 대기 → pull. 그대로. |
| `mintage status` | `outputs` 가 서버에 없는 프로필을 가리키면 알린다. 서버 설정 판 번호를 한 줄로 보인다. |
| `mintage template put <이름> <파일>` | 프로젝트 템플릿 JSON 을 서버에 올린다(`PUT templates/:name`). 웹 편집기(③) 전까지 템플릿을 올리는 길이다. 설정이 `project/<이름>` 을 참조하려면 먼저 올려야 한다. |
| `mintage config get [--out <파일>]` | 서버 설정을 판 번호와 함께 받는다(`--out` 이면 파일로, `{ "version": N, "config": {…} }`). |
| `mintage config set <파일>` | `config get --out` 이 만든 `{ version, config }` 파일을 받아, **그 안의 `version`** 을 `If-Match` 로 붙여 저장한다(저장 직전에 서버 판을 새로 받아 붙이지 않는다 — 그러면 남의 수정을 덮는다). `version` 없는 맨 문서는 거부(종료 코드 2). 판이 바뀌었으면 412 를 그대로 알리고 종료 코드 2 — 「`config get` 으로 다시 받아 고친 뒤 저장」 안내. 성공하면 바뀐 판 번호와 재조정 결과를 출력한다. |

- `config get/set` 은 웹 UI 가 생기기 전까지 설정을 고치는 길이고, 그 뒤에도 에이전트가 스크립트로 고치는 길이다. 문서 비교 출력(`push` 의 diff)은 `config set` 으로 옮긴다: 저장 전에 서버 현재 판과 파싱한 값으로 비교해 `+`/`-`/`~` 를 출력한다.

## 문서

- `llms.txt`: 설정 API(판·`If-Match`·되돌리기), 바뀐 `mintage.json` 모양, `config get/set`, `OutputFile.name`, 없어진 `manifest` 라우트를 반영한다(라우트 일치 테스트가 지킨다).
- README·README.ko: 빠른 시작의 `mintage.json` 예시와 명령 표를 새 모양으로.
- 원 설계 문서(`2026-12-02-…`)는 판단 기록이라 고치지 않는다. 이 문서가 그것을 대체하는 부분을 첫 줄에 밝혔다.
- `docs/ops/followups.md` 에서 이 변경으로 무의미해진 항목(템플릿 업로드를 매번 다시 함 등 `push` 의 템플릿 관련 항목)을 지운다.

## 내 판단으로 정한 것 (확인 필요)

- 레포 `sources`(캡처 파일 → 원본 자리)는 레포에 남긴다. 사용자가 말한 「레포에 두는 것」 목록에는 없었지만, 캡처 파일의 위치는 레포마다 다르기 때문이다.
- 설정 쓰기 범위는 `push`(지금 매니페스트 쓰기와 같다). 웹 UI 는 ②에서 관리 토큰 세션으로 쓴다.
- `If-Match` 를 필수로 한다(없으면 428). 「마지막에 쓴 사람이 이긴다」를 기본으로 두지 않는다.
- 되돌리기는 옛 판을 새 판으로 복사한다(이력 보존).
- `OutputFile.path` → `OutputFile.name` 으로 이름을 바꾼다(뜻이 바뀌므로 같은 이름을 두지 않는다).
- 묶음 프로필의 `outputs` 값은 디렉터리만 허용한다.
- 이전 호환 없음(배포 전).
- `config set` 은 `config get` 이 남긴 판 번호를 쓴다.
- 템플릿 업로드 CLI `mintage template put` 을 더한다.
- `OutputInfo` 에 `bundle`·`localeDir` 을 더한다(배포 전이라 `API_LEVEL` 은 1 그대로).
- 받지 않게 된 파일의 처리(위 「받지 않게 된 파일」).

## 구현하는 쪽에 맡기는 것

- `parseManifest` 를 `parseProjectConfig`·`parseRepoConfig` 로 나누는 코드 구조와 core 의 `light` 진입점에 무엇을 둘지(CLI 는 `parseRepoConfig`·`parseProjectConfig`·경로 풀이를 쓴다).
- 판 목록의 페이지 나누기(필요하면).
- `{name}` 자리표시자가 필요 없다고 판단되면 빼도 된다(파일 하나짜리 템플릿 출력에서 쓸 일이 드물다).
- 테스트 구성. 단 「판이 다르면 412 이고 아무것도 바뀌지 않는다」, 「`outputs` 에 없는 프로필은 받지 않는다」, 「자리표시자가 모자라면 그 프로필을 받지 않고 오류」 는 테스트로 지킨다.
