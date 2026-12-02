# mintage-stamp 설계

> 2026-12-02 브레인스토밍 결과. 조사 배경은 Claude Docs 문서 「프로젝트 브랜드 에셋 관리 도구 조사」(https://claude.ai/artifact/UYASk3Bo6srRQc1KyZA1vG).

## 왜 만드는가

여러 개인 프로젝트를 동시에 굴린다. 앱 화면 하나가 바뀌면 README, 소개 페이지, 앱 배포 이미지를 프로젝트마다 손으로 다시 만든다. 그리고 상황(앱 배포, 소개 페이지, 파비콘, GitHub)마다 어떤 크기·형식이 필요한지가 정리돼 있지 않아 매번 다시 찾는다.

mintage-stamp 는 이 두 가지를 푼다.

1. **상황별 규격을 도구가 안다.** 규격은 서버의 내장 프리셋에 있고, 프로젝트는 고르기만 한다.
2. **원본이 바뀌면 필요한 산출물이 다시 만들어진다.** 프로젝트는 CLI 명령 하나로 새 원본을 올리고 갱신된 산출물을 받아 커밋한다.

사용자는 한 사람(소유자)이다. 그 사람의 프로젝트 레포와, 그 레포에서 일하는 코딩 에이전트가 CLI·API 를 부른다.

## 목표

- 프로젝트별로 원본(로고, 심볼, 스크린샷, 배경 등)을 등록·갱신한다.
- 프로젝트별로 산출 프로필(GitHub, 앱스토어, 파비콘, 로고, 소개 페이지, 커스텀)을 정한다.
- 원본·프로필·템플릿·프리셋이 바뀌면 **영향받는 산출물만** 다시 만든다. 이것이 Cloudinary 와 갈리는 차별점이다(Cloudinary 는 named transformation 을 고쳐도 기존 파생 이미지를 다시 만들지 않는다).
- 프로젝트 레포에서 CLI 로 캡처 명령 실행 → 원본 업로드 → 재생성 대기 → 바뀐 산출물 다운로드를 한 번에 한다.
- 상황별 필요한 규격을 사람이 읽을 수 있는 표로 뽑아 볼 수 있다.
- **여러 언어를 처음부터 다룬다.** 앱스토어 스크린샷처럼 언어마다 제목과 화면이 다른 산출물 세트를 한 프로필로 만든다(→ 「다중 언어」).
- 에이전트가 `/llms.txt` 만 읽고 CLI·API 를 쓸 수 있다.

## 하지 않는 것

- **서버가 화면을 캡처하지 않는다.** 캡처는 각 프로젝트의 스크립트가 하고, CLI 는 그 스크립트를 부르기만 한다.
- **산출물을 공개 URL 로 서비스하지 않는다.** README·소개 페이지는 레포에 커밋된 파일을 가리킨다. 서버는 공개되지 않아도 된다.
- 여러 사용자·팀·프로젝트별 권한을 두지 않는다.
- GitHub 소셜 프리뷰 업로드, App Store Connect 업로드를 자동화하지 않는다(GitHub 은 공식 API 가 없다). 파일을 만드는 데까지만 한다.
- 첫 판에는 템플릿 웹 에디터를 만들지 않는다. 길만 열어 둔다(→ 「템플릿」).

## 실패로 치는 것 (동작은 해도)

- **입력이 그대로인데 산출물 바이트가 바뀐다.** 그러면 `pull` 할 때마다 레포에 의미 없는 diff 가 생긴다. 렌더링은 결정적이어야 한다: 같은 입력 → 같은 바이트(PNG 메타데이터의 시각 등 제거).
- **`sync` 가 끝났는데 일부 산출물이 아직 옛것이다.** `sync` 는 관련 작업이 모두 끝난(성공 또는 실패가 확정된) 뒤에만 받는다.
- **규격 프리셋이 틀린 값을 조용히 낸다.** 프리셋 값마다 출처(공식 문서 URL)와 확인한 날짜를 둔다.

## 제약

- 지침 스택: `web`(서비스는 `/llms.txt` 를 내고 루트가 그것을 가리킨다, `docs/guideline/web/00-llms-txt.md`), `container-deploy`(Docker compose 배포, 호스트 경로는 환경 변수, `docs/guideline/container-deploy/`), `mise`·`oxc`·`lefthook`·`public-docs`.
- 런타임: Node 24(`mise.toml`), 패키지 매니저 pnpm.
- Satori 는 폰트로 ttf/otf/woff 만 받는다(woff2 불가).

## 갈래 (Approaches)

| 갈래 | 내용 | 대가 | 결정 |
| --- | --- | --- | --- |
| A. 바뀌면 미리 만드는 서버 | 원본·프로필이 바뀌는 순간 영향받는 산출물을 작업 큐에 넣고 만들어 저장한다. `sync` 는 끝나길 기다렸다 받는다 | 작업 큐와 의존 추적을 만들어야 한다(이것이 차별점이기도 하다) | **채택** |
| B. 받을 때 만드는 서버 | imgproxy 처럼 다운로드 요청 시 그리고 캐시한다 | URL 직접 참조 방식에 맞는 구조인데 그 방식을 버렸다. 첫 `pull` 이 느리고 파비콘 묶음처럼 여러 파일을 한 번에 만드는 산출물과 안 맞는다 | 버림 |
| C. 서버 없이 CLI 만 | 각 레포에서 로컬로 렌더한다 | 원본을 한곳에서 API 로 관리한다는 목적과 어긋난다 | 버림 |

산출물 전달 방식도 둘 중에 골랐다: **레포에 파일로 받아 커밋(채택)** vs 서비스 URL 직접 참조(버림 — 서비스 공개·가용성에 README 가 묶이고, 앱스토어·파비콘은 어차피 파일이 필요하다).

템플릿 방식은 서버 내장(채택) → 프로젝트 업로드 → 웹 에디터로 넓히되, 셋이 같은 형식(레이어 문서)을 쓰게 한다.

## 전체 구조

```
[프로젝트 레포]                                [mintage-stamp 서버]
 mintage.json ─┐
 CLI sync ─────┼─ capture 명령 실행 (프로젝트 스크립트)
               ├─ 원본·프로필 push ──────────▶  저장 → 지문 비교 → 작업 큐
               ├─ 작업 끝날 때까지 대기 ◀────── 작업 상태
               └─ 바뀐 산출물 pull ◀────────── 산출물 (blob)
 mintage-lock.json · 받은 파일 → 사람/CI 가 커밋
```

pnpm 모노레포 하나에 셋을 둔다.

| 패키지 | 역할 |
| --- | --- |
| `packages/core` | 규격 프리셋, 레이어 템플릿 형식과 렌더러, 산출물 생성기(Satori+resvg, sharp, favicon). 서버가 쓰고, 프리셋 표 출력은 CLI 도 쓴다 |
| `apps/server` | HTTP API, 저장, 작업 큐, `/llms.txt` |
| `apps/cli` | 프로젝트 레포에서 도는 `mintage` 명령 |

## 핵심 개념

| 개념 | 설명 |
| --- | --- |
| 프로젝트 | slug 로 식별(`tote-notes`). 원본·프로필·템플릿의 묶음 |
| 원본 (source) | 이름 붙은 자리(slot, 예: `logo`, `logo-dark`, `screen-home`)와 그 자리에 올라간 이미지. 자리는 언어 공통이거나 언어별이다(`screen-home` 의 `ko`·`en`). 올릴 때마다 새 판이 되고 내용 해시를 갖는다. 같은 해시를 다시 올리면 판이 늘지 않는다 |
| 프리셋 (preset) | 서버 내장 규격. 「어디에 쓰는가」(target)와 만들 파일 목록(크기, 형식, 제약: 알파 금지, 최대 장수 등), 출처 URL, 확인 날짜 |
| 템플릿 (template) | 레이어 문서(JSON). 서버 내장이거나 프로젝트가 올린 것 |
| 프로필 (profile) | 프로젝트가 프리셋 하나를 골라 채운 것: 어떤 원본 자리를 쓰는지, 어떤 템플릿과 변수를 쓰는지 |
| 산출물 (output) | 프로필이 만든 파일 하나. 열쇠는 (프로필, 장, 기기, 언어)이고 — 쓰지 않는 축은 비운다 — 내용 해시와 그것을 만든 **입력 지문**을 갖는다 |
| 작업 (job) | 산출물 하나(또는 한 번에 만들어지는 묶음, 예: 파비콘 세트)를 만드는 일 |

### 여러 장을 내는 프로필

앱스토어처럼 한 프로필이 여러 장을 낼 때는 **장(shot) 목록**을 둔다. 장마다 쓰는 원본 자리와 변수(제목 등)를 짝짓는다. 기기 크기도 한 프로필에 여러 개 적을 수 있다. 산출물은 장 × 기기 × 언어마다 하나씩 생기고, 지문도 그 단위로 따로 계산한다 — 한 장의 원본만 바뀌면 그 장만 다시 만든다. 파일 이름은 `out` 의 자리표시자(`{locale}`, `{device}`, `{shot}`)로 정한다.

### 재생성 판정: 입력 지문

산출물마다 입력 지문을 계산한다 — 쓰는 원본들의 해시, 템플릿 내용 해시, 프리셋 판, 프로필 설정, 렌더러 판, 폰트 해시를 정렬해 합친 해시.

무언가 바뀌면(원본 업로드, 프로필·템플릿 수정, 서버 배포로 프리셋·렌더러 판이 바뀜) 그 프로젝트 산출물들의 지문을 다시 계산하고, **저장된 지문과 다른 것만** 작업으로 넣는다. 의존 그래프를 따로 관리하지 않고 지문 비교 하나로 「영향받는 것만」을 얻는다.

## 규격 프리셋

첫 판 프리셋 범위(값은 만들 때 공식 문서로 확인해 출처·날짜와 함께 넣는다):

| target | 산출물 | 비고 |
| --- | --- | --- |
| `favicon` | `.ico`, svg, apple-touch-icon, manifest 아이콘, 넣을 HTML 태그 조각 | `@realfavicongenerator/generate-favicon` |
| `logo` | 크기별 PNG, 라이트/다크 변형 | sharp. 다크 변형은 도구가 색을 바꿔 만들지 않고 `logo-dark` 원본을 쓴다. 없으면 경고하고 건너뛴다(내 판단) |
| `github` | 소셜 프리뷰 1280×640, README 배너 | 템플릿. 레포 반영은 수동 |
| `web` | OG 이미지 1200×630, 소개 페이지 히어로 | 템플릿 |
| `appstore` | iPhone·iPad 스크린샷(디바이스 프레임 + 제목) | 템플릿. png/jpeg, 알파 금지, 1~10장 |
| `custom` | 크기·형식·템플릿을 프로필에서 직접 정함 | |

- 프리셋은 `packages/core` 안의 데이터다. 값을 고치면 서버를 배포하고, 그 프리셋을 쓰는 산출물은 지문이 바뀌어 다시 만들어진다.
- `mintage presets`(CLI)와 `GET /api/v1/presets` 가 상황별 규격표를 낸다. 사람이 「앱 배포엔 뭐가 필요하지」를 찾는 자리다.
- 앱스토어 같은 바뀌는 규격을 어떻게 최신으로 유지할지는 첫 판에서 풀지 않는다: 출처 URL 과 확인 날짜를 두어 사람이 낡은 것을 알아보게 한다.

## 템플릿 (레이어 문서)

템플릿은 코드가 아니라 데이터다. 캔버스 크기와 레이어 목록이고, 레이어마다 종류·위치·크기·스타일·변수 이름을 갖는다.

```json
{
  "size": [1280, 640],
  "layers": [
    { "type": "rect", "fill": "{{brand.background}}" },
    { "type": "image", "slot": "background", "fit": "cover" },
    { "type": "image", "slot": "logo", "x": 80, "y": 80, "w": 160 },
    { "type": "text", "var": "title", "x": 80, "y": 300, "font": "Pretendard", "weight": 700, "size": 64 }
  ]
}
```

- 렌더러가 레이어 문서를 Satori 요소 트리로 바꿔 SVG 를 만들고 resvg 로 PNG 를 만든다. 형식·알파 같은 마무리는 sharp.
- 첫 판 레이어 종류: `rect`, `image`(원본 자리 참조), `text`, `device-frame`(앱스토어용 기기 테두리 이미지 + 화면 자리).
- 같은 형식을 세 곳이 쓴다: 서버 내장 템플릿(첫 판), 프로젝트가 올리는 템플릿(첫 판 API 에 포함), 웹 에디터(나중). 데이터라서 프로젝트 템플릿을 받아도 서버가 남의 코드를 실행하지 않는다.
- 대가: JSX 만큼 자유롭지 않다(조건·반복·복잡한 flex). 부족하면 레이어 종류를 늘린다.
- 폰트는 서버 전역 자산이다. Pretendard 를 기본으로 넣고, API 로 ttf/otf/woff 를 더 올릴 수 있다.
- `text` 레이어의 `font` 는 하나 또는 대체 목록이다(`["Pretendard", "Noto Sans JP"]`). 언어마다 다른 글꼴이 필요하면 언어별로 적을 수 있다(`{ "ja": "Noto Sans JP", "*": "Pretendard" }`). 글자를 그릴 글꼴이 없으면 조용히 두부(□)를 그리지 않고 작업을 실패시킨다.

## 다중 언어

- `mintage.json` 에 프로젝트의 언어 목록(`locales`)과 기본 언어(`defaultLocale`)를 둔다.
- **원본 자리:** 문자열이면 언어 공통, 객체면 언어별이다. 언어별 자리에 그 언어 판이 없으면 공통 판, 그것도 없으면 기본 언어 판을 쓴다. 대체를 썼으면 `status` 와 작업 결과에 표시한다.
- **변수:** 문자열이면 공통, 객체면 언어별이다(`"title": { "ko": "…", "en": "…" }`). 언어별 변수에 그 언어 값이 없으면 작업을 실패시킨다 — 다른 언어 제목이 섞인 스크린샷이 조용히 나가는 것이 더 나쁘다.
- **프로필:** 언어를 타는 프리셋(앱스토어, OG, 배너)은 기본으로 프로젝트의 모든 언어로 만든다. 프로필의 `locales` 로 줄일 수 있다. 언어를 타지 않는 프리셋(파비콘, 로고)은 한 번만 만든다.
- **출력 경로:** 둘 이상의 언어를 내는 프로필의 `out` 에는 `{locale}` 이 있어야 한다. 없으면 `push` 가 거부한다.
- **캡처:** CLI 는 `capture` 명령에 `MINTAGE_LOCALES`(쉼표로 구분) 환경 변수를 넘긴다. 언어별로 찍는 방법은 프로젝트 스크립트가 정한다.
- 언어 코드는 BCP 47(`ko`, `en`, `ja`, `zh-Hans`). 앱스토어 폴더 이름처럼 대상이 다른 코드를 쓰면 프리셋이 바꿔 준다(예: fastlane 의 `en-US`) — 대응표는 프리셋 데이터에 둔다.

## 프로젝트 레포 쪽: `mintage.json` 과 CLI

프로젝트 레포 루트의 `mintage.json` 이 그 프로젝트의 선언이다(설정을 코드로 둔다).

```json
{
  "server": "https://<서버>",
  "project": "tote-notes",
  "capture": "pnpm capture",
  "locales": ["ko", "en"],
  "defaultLocale": "ko",
  "sources": {
    "logo": "brand/logo.svg",
    "screen-home": { "ko": "temp/captures/ko/home.png", "en": "temp/captures/en/home.png" },
    "screen-list": { "ko": "temp/captures/ko/list.png", "en": "temp/captures/en/list.png" }
  },
  "profiles": {
    "readme-banner": {
      "preset": "github/readme-banner",
      "template": "builtin/banner-basic",
      "locales": ["en"],
      "vars": { "title": "Tote Notes", "brand.background": "#0f172a", "brand.foreground": "#ffffff" },
      "out": "docs/images/banner.png"
    },
    "favicon": { "preset": "favicon", "sources": { "icon": "logo" }, "out": "public/" },
    "appstore": {
      "preset": "appstore",
      "devices": ["iphone-6.9", "ipad-13"],
      "template": "builtin/appstore-frame",
      "shots": [
        { "id": "home", "sources": { "screen": "screen-home" }, "vars": { "title": { "ko": "한눈에 정리", "en": "Everything at a glance" } } },
        { "id": "list", "sources": { "screen": "screen-list" }, "vars": { "title": { "ko": "빠른 검색", "en": "Find it fast" } } }
      ],
      "out": "fastlane/screenshots/{locale}/{device}-{shot}.png"
    }
  }
}
```

| 명령 | 하는 일 |
| --- | --- |
| `mintage login` | 서버 주소와 토큰을 머신에 저장 |
| `mintage init` | `mintage.json` 뼈대를 만들고 서버에 프로젝트를 등록 |
| `mintage presets` | 상황별 규격표 출력 |
| `mintage capture` | `capture` 에 적은 프로젝트 명령 실행 |
| `mintage push` | 원본(해시가 바뀐 것만)과 프로필·템플릿 선언을 서버에 올림 |
| `mintage pull` | 서버 산출물 중 잠금 파일과 해시가 다른 것만 `out` 경로에 받음 |
| `mintage sync` | capture → push → 작업 대기 → pull |
| `mintage status` | 로컬 원본이 서버와 다른지, 서버에 더 새 산출물이 있는지, 실패한 작업이 있는지 |

- `mintage-lock.json` 에 받은 산출물의 해시와 입력 지문, 그리고 **CLI 가 쓴 파일 경로**를 남긴다. `mintage.json`·잠금 파일·받은 산출물을 커밋한다. 커밋은 CLI 가 하지 않는다.
- 서버에서 산출물이 사라지면(프로필 삭제, `out` 변경, 장 수 감소) `pull` 은 잠금 파일에 적힌 그 파일을 지운다. 단 디스크의 파일 해시가 잠금 파일과 같을 때만 지우고, 손으로 고친 흔적이 있으면 지우지 않고 알린다(내 판단).
- 프로필의 정본은 `mintage.json` 이다. `push` 가 서버 쪽을 이 선언과 같게 맞춘다(선언에 없는 프로필은 지운다). API 로 직접 고친 프로필은 다음 `push` 에 덮인다 — `push` 가 덮기 전에 무엇이 바뀌는지 출력한다.
- 원본 이미지 자체는 레포에 둘 수도(로고), 캡처 결과처럼 커밋하지 않는 임시 경로에 둘 수도 있다. 서버가 원본의 정본 보관소다.
- 작업이 실패하면 `sync`·`pull` 은 성공한 것만 받고, 실패 목록을 내며 0 이 아닌 코드로 끝난다.

### CLI 배포와 판 맞추기

- CLI 는 npm 에 공개 패키지 `mintage-stamp`(실행 이름 `mintage`)로 배포한다. 2026-12-02 기준 이름이 비어 있다. `packages/core` 는 CLI 에 번들해 따로 배포하지 않는다.
- 각 프로젝트 레포는 `pnpm add -D mintage-stamp` 로 devDependency 에 고정하고 `pnpm exec mintage …` 로 부른다. 공개 레포의 CI 에서도 그대로 설치된다.
- 서버는 `GET /api/v1/health` 에 서버 판과 API 수준을 낸다. CLI 는 자기가 다루는 API 수준 범위를 알고, 범위 밖이면 명령을 시작하기 전에 「CLI 를 올려라/서버를 올려라」를 알리고 멈춘다.

## 서버

- **HTTP:** Hono. API 는 `/api/v1/…`, 인증은 `Authorization: Bearer <토큰>`.
- **토큰:** 사용자 계정 없음. 첫 기동 때 환경 변수로 받은 관리 토큰 하나. 관리 토큰으로 범위를 좁힌 토큰(`read`, `push`)을 발급할 수 있다(CI 용).
- **저장:** SQLite 하나(메타데이터·작업 큐) + 파일 시스템 blob 저장소(내용 해시로 주소를 매김: `<DATA_DIR>/blobs/sha256/ab/cd…`). 원본·산출물·템플릿·폰트 모두 blob.
- **작업 큐:** SQLite 테이블. 서버 프로세스 안의 워커가 동시성 제한(기본 2)으로 처리한다. 서버가 재시작되면 진행 중이던 작업을 다시 큐에 넣는다.
- **기다리기:** `sync` 는 프로젝트의 미완료 작업이 0 이 될 때까지 상태 API 를 long-poll 한다.
- **결정적 렌더링:** PNG 에서 시각·소프트웨어 메타데이터를 뺀다. 같은 입력을 두 번 렌더해 바이트가 같은지 테스트로 지킨다.
- **llms.txt:** `GET /llms.txt` 와 루트의 세 겹 안내(`docs/guideline/web/00-llms-txt.md`). 주소는 설정의 공개 주소로 채운다. 라우트·CLI 를 바꾸는 커밋은 llms.txt 도 고친다. 루트 HTML 은 안내 페이지 정도이고 관리 화면은 첫 판에 없다.

### API 윤곽

| 메서드·경로 | 내용 |
| --- | --- |
| `GET /api/v1/health` | 서버 판, API 수준(인증 없음) |
| `GET /api/v1/presets` | 규격 프리셋 목록 |
| `PUT /api/v1/projects/:p` | 프로젝트 생성·갱신 |
| `PUT /api/v1/projects/:p/sources/:slot` | 원본 업로드(본문 이미지, 언어별 자리면 `?locale=`). 해시가 같으면 판을 늘리지 않음 |
| `PUT /api/v1/projects/:p/manifest` | 프로필·템플릿 선언 일괄 반영(`push`) |
| `GET /api/v1/projects/:p/outputs` | 산출물 목록: 프로필, 파일 이름, 해시, 지문, 상태 |
| `GET /api/v1/projects/:p/outputs/:id/content` | 산출물 파일 |
| `GET /api/v1/projects/:p/jobs?wait=<초>` | 미완료·실패 작업. `wait` 면 0 이 되거나 시간이 될 때까지 대기 |
| `PUT /api/v1/fonts/:name` | 폰트 업로드 |
| `POST /api/v1/tokens` | 범위 토큰 발급(관리 토큰만) |

정확한 요청·응답 모양은 구현 때 정하고 `docs/api/` 와 llms.txt 에 적는다.

## 배포

- Dockerfile + `compose.yaml`. 레포 코드로 빌드하므로 `pull_policy: build`.
- 데이터는 `${DATA_HOST_DIR:?}:/data` 로 받는다. 관리 토큰·공개 주소는 환경 변수(`docs/guideline/container-deploy/01-environment.md`).
- 배포 가이드는 Docker 기준으로 쓴다.

## 내 판단으로 정한 것 (확인 필요)

브레인스토밍에서 사용자가 직접 정하지 않고 설계자가 정한 것이다. 바꾸려면 이 절을 고친다.

- 스택: TypeScript, pnpm 모노레포, Hono, SQLite + 파일 시스템 blob.
- 템플릿을 JSX 가 아니라 레이어 문서(JSON)로 둔다.
- 재생성 판정을 의존 그래프가 아니라 입력 지문 비교로 한다.
- 프로필의 정본은 `mintage.json` 이고 `push` 가 서버를 그것에 맞춘다.
- 토큰: 관리 토큰 하나 + 범위 토큰(`read`, `push`).
- 로고 다크 변형은 별도 원본(`logo-dark`)을 쓴다.
- `pull` 은 손대지 않은 옛 산출물만 지운다.
- 언어별 변수 값이 빠지면 대체하지 않고 실패한다. 언어별 원본은 공통 → 기본 언어 순으로 대체하고 표시한다.

## 구현하는 쪽에 맡기는 것

- 프리셋의 정확한 값(공식 문서에서 확인해 출처와 함께).
- 레이어 문서의 세부 스키마(정렬, 줄바꿈, 그림자 등 스타일 속성의 범위).
- 기기 프레임 이미지를 어디서 구할지(라이선스 확인 필요).
- API 요청·응답의 정확한 모양, 오류 코드.
- 테스트 구성. 단 「결정적 렌더링」과 「지문이 같으면 작업을 만들지 않는다」는 테스트로 지킨다.
