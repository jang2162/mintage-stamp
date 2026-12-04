# mintage-stamp 계획 6 — 템플릿 편집기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 웹 관리 화면 안에 프로필 문맥의 템플릿 편집기(HTML 캔버스 + 서버 렌더 미리보기)를 만들고, 그에 필요한 템플릿 형식 확장·장별 템플릿·템플릿 판·자산·미리보기 렌더 API 를 더한다.

**Architecture:** core 가 넓힌 레이어 형식, 레이어 → CSS 변환(`layerStyle`), 템플릿 고르기(`templateFor`), 문구 저장 위치(`setTextValue`)를 순수 함수로 갖고 렌더러·서버·웹이 함께 쓴다. 서버는 템플릿을 판 관리하고, 자산을 받고, 저장 안 된 초안을 작업 큐와 같은 렌더 함수로 그려 준다. 웹 편집기는 레이어를 절대 위치 `div` 로 그리고 손잡이 라이브러리로 끌기·크기·회전을 한다.

**Tech Stack:** 기존 + `react-moveable`(또는 같은 급, 구현 쪽 선택 — exact pin, 2주 이상 된 판).

**Spec:** `docs/superpowers/specs/2026-12-04-template-editor-design.md`

## Global Constraints

- 계획 1~5 의 Global Constraints 와 판정은 유효하다. 이전 호환·데이터 이전 없음(배포 전, R49).
- 기존 템플릿은 모두 그대로 유효하다(형식은 넓히기만).
- 레이어 공통 확장: `rotate?: number`(도, 시계 방향, 중심 기준), `opacity?: number`(0–1), `name?: string`, `locked?: boolean`(렌더러 무시). 숨기기 없음.
- `rect.fill`: 색 문자열 또는 `{ type: 'linear', angle: number, stops: { offset: number, color: string }[] }`(stops ≥ 2, offset 0–1).
- 이미지 레이어: `slot` 과 `asset`(sha256) 중 정확히 하나.
- 템플릿 고르기: `shot.template ?? profile.template ?? 프리셋 기본` — core `templateFor` 하나만 쓴다. 지문의 템플릿 해시는 조합마다.
- 문구 저장: 장이 있는 프로필은 언제나 그 장의 `shots[i].vars`(공유 값이면 복사 후), 없는 프로필은 `profile.vars`. 공통 문자열은 프로필의 모든 언어(`profile.locales ?? project.locales`)로 펼치고 고른 언어만 새 값. 전개는 언어 값이 없으면 오류(기본 언어로 내려가지 않음).
- 템플릿 판: `GET` 에 `ETag: "v<N>"`, `PUT` 은 `If-Match` 필수, 새로 만들기는 `If-None-Match: *`, 불일치 412(본문 ApiError + 최상위 `version`), 없으면 428. 이력·되돌리기(옛 판을 새 판으로). 지운 뒤 같은 이름은 판 1부터. `DELETE` 는 `If-Match` 필수, 쓰는 곳이 있으면 409 `template_in_use`(본문 `usedBy`).
- `TemplateInfo.usedBy`: `{ profile: string; shots: string[] | null }[]`.
- 자산: 프로젝트별, 형식 판정은 원본과 같음(PNG·JPEG·WebP·SVG, 20 MiB), 지우기 없음. 응답 헤더는 ②의 blob 헤더 규칙(SVG 내려받기).
- 미리보기 렌더 `POST /api/v1/projects/:p/render`(push, project): 동시 2개, 대기 5초 넘으면 503 `busy`, 한 장 10초 넘으면 504 `render_timeout`, 본문 1 MiB, 캐시 없음, 응답 `image/png` + blob 헤더 규칙. 빠진 원본·문구는 자리표시·빈 글자 + `X-Mintage-Missing: slot:<a>,var:<b>`, 글리프 없음 422 `missing_glyph`, 템플릿 검증 실패 422. 작업 큐와 같은 렌더 함수, 미리보기만 `{ preview: true }`.
- 폰트 파일 `GET /api/v1/fonts/:hash/file`(read, global-read, `Cache-Control: public, max-age=31536000, immutable`).
- `RENDERER_VERSION` 을 `'2'` 로 올린다.
- 웹: 편집기 경로 `/p/:p/templates/:name/edit?profile=&shot=&locale=&device=`. 라우터를 data router(`createBrowserRouter`)로. 편집 기록 100단계. 미리보기는 마지막 변경 0.5초 뒤, 진행 중 요청 취소. 키보드: 화살표 1px·Shift 10px, Delete, Cmd/Ctrl+Z·Shift+Z·D. 회전 Shift=15°, 크기 Shift=비율 유지. 템플릿과 출력 비율 차이 1% 초과 시 경고.
- 웹은 `@mintage/core/light` 만 쓴다(fontkit·sharp·satori 금지 — 기존 번들 테스트가 지킨다). 화면 문구는 한국어, `strings.ts`.
- 라우트·CLI 를 바꾸는 커밋은 `llms.txt` 도 고친다.

## Review Focus

1. **여러 장이 함께 쓰던 문구를 한 장에서 고침** — 그 장만 바뀌고 다른 장·다른 언어는 그대로. → Task 2 `setTextValue forks shared value into the shot only`.
2. **미리보기와 실제 산출물이 다르게 나옴** — 같은 입력이면 렌더 API 와 작업 큐가 같은 바이트. → Task 4 `preview equals generated output bytes`.
3. **저장 중 다른 곳에서 템플릿이나 설정이 바뀜** — 412 에서 편집이 남고, 템플릿만 저장된 부분 실패를 알린다. → Task 5 `partial save keeps config edits and reports what saved`.
4. **회전·그라디언트가 렌더러와 캔버스에서 다르게 해석됨** — `layerStyle` 이 같은 CSS 를 내고, 렌더 결과의 픽셀이 기대 위치에 있다. → Task 1 `rotated rect pixel lands where layerStyle says`.
5. **쓰는 곳이 있는 템플릿을 지움** — 409 이고 템플릿·설정 그대로. → Task 3 `delete template in use is 409 and changes nothing`.

---

## File Structure

| 파일 | 책임 |
| --- | --- |
| `packages/core/src/template/schema.ts` | 넓힌 레이어 형식 |
| `packages/core/src/template/style.ts`(신규) | `layerStyle`, `fillCss`, 순수 글꼴 이름 해석 |
| `packages/core/src/render/template.ts` | `layerStyle` 사용, 자산 이미지, `{ preview }` |
| `packages/core/src/template/select.ts`(신규) | `templateFor` |
| `packages/core/src/config-edit.ts`(신규) | `setTextValue`, `missingInputs` |
| `packages/core/src/expand.ts`, `project-config.ts`, `source-slots.ts` | 장별 템플릿 |
| `apps/server/src/repo/templates.ts`, `repo/assets.ts`(신규), `routes/templates.ts`, `routes/assets.ts`(신규), `routes/render.ts`(신규), `routes/fonts.ts`, `schema.sql`, `repo/projects.ts`(blob 허용 목록) | 서버 |
| `apps/cli/src/commands/template.ts` | 판을 따르는 `template put` |
| `apps/web/src/app.tsx` | data router |
| `apps/web/src/editor/`(신규): `EditorPage.tsx`, `state.ts`(문서·기록·저장), `Canvas.tsx`, `Handles.tsx`, `LayersPanel.tsx`, `PropsPanel.tsx`, `PreviewPane.tsx`, `MissingPanel.tsx`, `fonts.ts` | 편집기 |
| `apps/web/src/pages/Templates.tsx` | 새로 만들기·복제·삭제·장 단위 usedBy |

---

### Task 1: core — 레이어 형식 확장과 `layerStyle`

**Files:**
- Create: `packages/core/src/template/style.ts`, `packages/core/test/template-style.test.ts`
- Modify: `template/schema.ts`, `render/template.ts`, `fonts.ts`(순수 이름 해석 분리), `hash.ts`(`RENDERER_VERSION = '2'`), `index.ts`, `light.ts`, `test/render-template.test.ts`

**Interfaces:**
- Produces:
  - `Layer` 확장(Global Constraints), `Fill = string | LinearGradient`, `LinearGradient = { type: 'linear'; angle: number; stops: { offset: number; color: string }[] }`. 이미지 레이어 `{ type: 'image'; slot: string } | { type: 'image'; asset: string }` + 공통 필드.
  - `StyleContext = { scale: { x: number; y: number }; out: { w: number; h: number }; vars: Record<string, string>; deviceAspect?: number; fontFamilies: (layer: TextLayer) => string[] }`.
  - `layerStyle(layer: Layer, ctx: StyleContext): Record<string, string | number>` — 지금 렌더러가 Satori 요소에 주는 스타일(위치·크기·`{{var}}` 치환한 색·모서리·글자 스타일·기기 프레임) + `transform: rotate(<deg>deg)`, `transformOrigin: 'center'`, `opacity`, 그라디언트는 `backgroundImage: linear-gradient(<angle>deg, <color> <offset%>, ...)`.
  - `resolveFontNames(font: FontRef, locale: string): string[]` — fontkit 없이 이름 목록만(지금 `fonts.ts:79-85` 의 해석을 옮긴다). 글리프 검사는 렌더러에 남는다.
  - `RenderInput` 에 `assets?: Record<string, { bytes: Uint8Array; contentType: string }>`, `preview?: boolean`. `preview` 면 빠진 원본은 회색(`#475569`) 자리표시, 빠진 변수는 빈 글자로 그리고 결과에 `missing: MissingInputs` 를 함께 돌려준다 — 반환형을 `{ png: Uint8Array; missing: MissingInputs }` 로 바꾸고 기존 호출자를 고친다. `preview` 가 아니면 지금처럼 `RenderError`.
  - `light.ts` 에 `layerStyle`, `resolveFontNames`, 새 타입.
- [ ] **Step 1: 실패하는 테스트** — `schema accepts rotate opacity name locked`, `schema rejects image with both slot and asset`, `schema rejects gradient with one stop`, `existing builtin templates still parse`, `layerStyle rotates around center`, `layerStyle gradient css`, `layerStyle substitutes vars in color`, `rotated rect pixel lands where layerStyle says`(Review Focus 4: 회전한 사각형의 한 꼭짓점 근처 픽셀 색), `gradient renders both end colors`, `opacity halves alpha`, `asset image renders`, `preview draws placeholder and reports missing`, `non-preview still throws on missing var`, `light does not import fontkit`.
- [ ] **Step 2: 구현과 통과 확인** — `pnpm vitest run packages/core`, 전체 `pnpm test`(렌더 반환형 변경으로 서버 호출자 수정 포함), typecheck·fmt·lint.
- [ ] **Step 3: 커밋** — `feat(core): 템플릿 레이어 확장과 공용 스타일 계산`

---

### Task 2: core — 장별 템플릿, 문구 저장 위치, 비어 있는 조합

**Files:**
- Create: `packages/core/src/template/select.ts`, `packages/core/src/config-edit.ts`, 테스트
- Modify: `project-config.ts`(`ShotDecl.template?`, 검증), `expand.ts`(조합마다 템플릿·지문), `source-slots.ts`(`requiredSourceSlots`), `template/schema.ts`(`templateSlots`/`templateVars` 호출처), `index.ts`, `light.ts`

**Interfaces:**
- Produces:
  - `templateFor(profile: ProfileConfig, shot: ShotDecl | undefined, preset: Preset): string | undefined`.
  - `setTextValue(config: ProjectConfig, at: { profile: string; shot?: string; locale: string; var: string; value: string }): ProjectConfig` — 새 객체를 돌려준다(입력 불변). 규칙은 Global Constraints.
  - `setShotSource(config, at: { profile: string; shot: string; slot: string }): { config: ProjectConfig; sourceName: string }` — 매핑이 없으면 `<slot>-<shotId>` 를 더한다.
  - `missingInputs(config: ProjectConfig, ctx: { presets: PresetRegistry; templates: Record<string, TemplateDoc>; sources: SourceIndex }, template: string): { profile: string; shot: string | null; locale: string; device: string | null; vars: string[]; slots: string[] }[]` — 그 템플릿을 쓰는 조합 중 값·원본이 빠진 것.
  - `templateUsers(config: ProjectConfig, presets: PresetRegistry, name: string): { profile: string; shots: string[] | null }[]`.
- [ ] **Step 1: 실패하는 테스트** — `shot template overrides profile template`, `fingerprint changes only for the shot whose template changed`, `requiredSourceSlots follows shot template`, `shot template must exist`, `setTextValue forks shared value into the shot only`(Review Focus 1: 다른 장의 값·`profile.vars` 그대로), `setTextValue expands common string to all profile locales`, `setTextValue on profile without shots writes profile vars`, `setShotSource adds slot-shot mapping once`, `missingInputs lists combos lacking a new var`, `templateUsers groups by profile with shot ids`.
- [ ] **Step 2: 구현과 통과 확인** — `pnpm vitest run packages/core`, 전체 `pnpm test`, typecheck·fmt·lint.
- [ ] **Step 3: 커밋** — `feat(core): 장별 템플릿과 문구 저장 위치`

---

### Task 3: server — 템플릿 판·삭제, 자산, 폰트 파일, CLI

**Files:**
- Modify: `apps/server/src/schema.sql`(`template_versions(project, name, version, hash, created_at, token_id, PRIMARY KEY(project,name,version))`, `assets(project, hash, content_type, size, created_at, PRIMARY KEY(project,hash))`), `repo/templates.ts`, `routes/templates.ts`, `repo/projects.ts`(blob 허용 목록에 자산), `routes/fonts.ts`, `routes/common.ts`(ETag·412 헬퍼 재사용), `llms.ts`, `packages/core/src/api.ts`, `apps/cli/src/commands/template.ts`
- Create: `apps/server/src/repo/assets.ts`, `apps/server/src/routes/assets.ts`
- Test: `apps/server/test/templates.test.ts`(신규), `apps/server/test/assets.test.ts`(신규), `apps/cli/test/template.test.ts`

**Interfaces:**
- Consumes: `templateUsers`(Task 2).
- Produces:
  - `GET …/templates/:name` + `ETag`; `PUT …/templates/:name`(If-Match / If-None-Match) → `{ version: number } & ManifestPushResponse`; `GET …/templates/:name/versions` → `{ version, createdAt, tokenName }[]`; `GET …/templates/:name/versions/:v`; `POST …/templates/:name/revert` 본문 `{ version, ifMatch }`; `DELETE …/templates/:name`(If-Match) — 409 `template_in_use` 본문 `{ error, usedBy }`.
  - `TemplateInfo` 에 `version: number`, `usedBy: { profile: string; shots: string[] | null }[]`.
  - `AssetInfo = { hash: string; contentType: string; size: number; createdAt: string; usedBy: string[] }`. `PUT /api/v1/projects/:p/assets`(push, project, 바이트) → `AssetInfo`, 같은 바이트는 200 같은 해시. `GET …/assets` → `AssetInfo[]`.
  - 템플릿 저장 검증: 그 템플릿이 참조하는 `asset` 이 그 프로젝트 자산에 없으면 422.
  - `GET /api/v1/fonts/:hash/file` → 폰트 바이트(내장 포함), 형식에 맞는 `content-type`.
  - CLI `mintage template put <name> <file> [--if-version <n>]`: 기본은 현재 판을 읽어 그 판으로 덮기(없으면 If-None-Match), 출력 `saved template <name> v<N>`.
- [ ] **Step 1: 실패하는 테스트** — `template get has etag`, `put without if-match is 428`, `stale template if-match is 412 with version`, `create with if-none-match`, `versions and revert`, `delete template in use is 409 and changes nothing`(Review Focus 5), `delete unused template then recreate starts at v1`, `template referencing unknown asset is 422`, `asset upload dedupes by hash`, `asset svg served as attachment via project blob`, `project token cannot read other project asset`, `font file route serves bundled font`, `usedBy lists shots`, CLI `template put overwrites current version and prints it`, 라우트 일치(llms).
- [ ] **Step 2: 구현과 통과 확인** — `pnpm vitest run apps/server apps/cli packages/core`, typecheck·fmt·lint.
- [ ] **Step 3: 커밋** — `feat(server): 템플릿 판·삭제와 프로젝트 자산`

---

### Task 4: server — 미리보기 렌더 API

**Files:**
- Create: `apps/server/src/routes/render.ts`, `apps/server/src/render-limit.ts`, `apps/server/test/render.test.ts`
- Modify: `app.ts`, `llms.ts`, 산출물 생성 경로가 렌더 함수를 부르는 곳(같은 입력 조립을 공유하도록 함수 하나로 뽑는다)

**Interfaces:**
- Consumes: `renderTemplate(input)` 의 `{ png, missing }`·`preview`(Task 1), `templateFor`·전개(Task 2), 자산(Task 3).
- Produces:
  - `buildRenderInput(db, blobs, project, combo: { profile; shot?; locale?; device? }, overrides: { template?: TemplateDoc; vars?: Record<string, string> }): Promise<RenderInput>` — 작업 큐와 미리보기가 함께 쓴다.
  - `POST /api/v1/projects/:p/render` 본문 `{ template: TemplateDoc; profile: string; shot?: string; locale?: string; device?: string; vars?: Record<string, string> }` → 200 `image/png`(blob 헤더 규칙) + `X-Mintage-Missing`. 오류 코드는 Global Constraints.
  - `RenderLimiter` — 동시 2, 대기 5초, 시간 10초.
- [ ] **Step 1: 실패하는 테스트** — `preview equals generated output bytes`(Review Focus 2: 같은 조합을 작업 큐로 만든 파일과 렌더 API 결과의 바이트가 같다), `preview uses unsaved template and vars`, `missing source drawn as placeholder with header`, `missing glyph is 422`, `invalid template is 422 with issues`, `third concurrent render waits then 503 after 5s`(가짜 시계/지연 주입), `render over 10s is 504`, `body over 1 MiB is 413`, `read token cannot render`(403), `project token for other project is 403`.
- [ ] **Step 2: 구현과 통과 확인** — `pnpm vitest run apps/server`, 전체 `pnpm test`, typecheck·fmt·lint.
- [ ] **Step 3: 커밋** — `feat(server): 저장 안 된 초안을 그리는 미리보기 API`

---

### Task 5: web — data router, 템플릿 목록, 편집기 상태와 저장

**Files:**
- Modify: `apps/web/src/app.tsx`(`createBrowserRouter`), `pages/Templates.tsx`, `strings.ts`, `queries.ts`
- Create: `apps/web/src/editor/EditorPage.tsx`(뼈대: 위 막대·세 칸 배치·불러오기), `apps/web/src/editor/state.ts`, 테스트

**Interfaces:**
- Consumes: 템플릿·자산·설정 API(Task 3, 계획 4), `templateUsers`·`setTextValue`·`setShotSource`·`templateFor`(Task 2).
- Produces:
  - `EditorState = { template: TemplateDoc; templateVersion: number | null; config: ProjectConfig; configVersion: number; selection: number[]; combo: { profile: string; shot?: string; locale: string; device?: string }; dirty: { template: boolean; config: boolean } }`.
  - `useEditor()` 훅: `apply(change: (s: EditorState) => EditorState, label: string)`, `undo()`, `redo()`(기록 100), `setCombo(combo)`, `save(): Promise<SaveResult>`.
  - `SaveResult = { template: 'saved' | 'skipped' | 'conflict' | 'error'; config: 'saved' | 'skipped' | 'conflict' | 'error'; message?: string }` — 템플릿 먼저, 설정 다음, 각각 `If-Match`.
  - 템플릿 목록: 새 템플릿(이름 + 프리셋 크기), 내장/프로젝트 복제(새 이름), 삭제(409 쓰는 곳 표시), 「편집」 버튼(쓰는 첫 조합으로), 장 단위 usedBy.
  - 편집기 진입: 내장 템플릿 조합이면 「복제해서 편집할까요?」 → 예: 복제 + 그 장(없으면 프로필)의 `template` 을 바꾸는 설정 변경을 `dirty.config` 로 둔 채 편집기, 아니오: 읽기 전용.
  - 떠나기 확인: `useBlocker` + `beforeunload`.
- [ ] **Step 1: 실패하는 테스트** — `undo redo keeps 100 steps`, `text change marks config dirty only`, `layer change marks template dirty only`, `save sends template then config with if-match`, `partial save keeps config edits and reports what saved`(Review Focus 3), `template 412 keeps edits and offers compare`, `leaving with unsaved changes asks`, `builtin template asks to duplicate and switches the shot template`, `templates list shows shot-level usage`, `delete in-use template shows users`.
- [ ] **Step 2: 구현과 통과 확인** — `pnpm vitest run apps/web`, `pnpm build:web`, typecheck·fmt·lint.
- [ ] **Step 3: 커밋** — `feat(web): 편집기 상태·저장과 템플릿 목록`

---

### Task 6: web — 캔버스와 손잡이

**Files:**
- Create: `apps/web/src/editor/Canvas.tsx`, `Handles.tsx`, `fonts.ts`, `snap.ts`, 테스트
- Modify: `apps/web/package.json`(손잡이 라이브러리), `EditorPage.tsx`

**Interfaces:**
- Consumes: `layerStyle`·`resolveFontNames`(Task 1), `useEditor`(Task 5), 폰트 파일 라우트(Task 3), 원본·자산 blob 라우트.
- Produces:
  - 캔버스: 템플릿 `size` 좌표계를 화면에 맞춰 그리기(맞춤·100%·휠/핀치 확대), 레이어마다 `div` + `layerStyle`(ctx 의 vars 는 현재 조합의 값 + 저장 안 된 문구), 이미지 레이어는 원본/자산 blob URL, 빠진 원본은 회색 자리표시.
  - `fonts.ts`: `ensureFonts(families: FontInfo[]): Promise<void>` — `FontFace` API 로 `/api/v1/fonts/:hash/file` 을 등록.
  - 선택(클릭, Shift 다중), 끌기, 크기(Shift 비율), 회전(Shift 15°), 잠긴 레이어는 선택만, `snap(rect, others, canvas): { x?: number; y?: number; guides: Guide[] }`(가장자리·가운데·다른 레이어, 임계값은 구현 쪽).
  - 키보드: 화살표 1px·Shift 10px, Delete, Cmd/Ctrl+Z·Shift+Z·D — 입력란에 포커스가 있을 때는 가로채지 않는다.
  - 비율 경고: 고른 기기 출력 비율과 템플릿 비율 차이 1% 초과.
- [ ] **Step 1: 실패하는 테스트** — `canvas positions layer from layerStyle`, `arrow keys nudge selected layer`, `shift arrow moves 10px`, `keys ignored while typing in a field`, `locked layer cannot move`, `snap to canvas center`, `rotate snaps to 15 degrees with shift`, `aspect warning over 1 percent`, `fonts registered from font file route`.
- [ ] **Step 2: 구현과 통과 확인** — `pnpm vitest run apps/web`, `pnpm build:web`(청크 경고 없음), typecheck·fmt·lint.
- [ ] **Step 3: 커밋** — `feat(web): 편집기 캔버스와 손잡이`

---

### Task 7: web — 레이어·속성 패널, 미리보기, 비어 있는 조합

**Files:**
- Create: `apps/web/src/editor/LayersPanel.tsx`, `PropsPanel.tsx`, `PreviewPane.tsx`, `MissingPanel.tsx`, 테스트
- Modify: `EditorPage.tsx`, `strings.ts`

**Interfaces:**
- Consumes: Task 1~6 전부, 렌더 API(Task 4), 자산 업로드(Task 3), 원본 업로드(기존), `missingInputs`(Task 2).
- Produces:
  - 레이어 목록: 위가 앞, 끌어서 순서(+앞으로/뒤로 버튼), 이름 바꾸기, 잠금, 복제, 삭제, 추가(글자·이미지(자리/자산)·사각형·기기 프레임).
  - 속성: 공통(X·Y·W·H·회전·투명도·잠금), 글자(문구 — `setTextValue` 로 현재 조합, 비면 「이 언어 문구 없음」; 「같은 문구를 쓰는 장」 표시; 변수 이름; 글꼴(`GET /fonts`)·크기·굵기·색·정렬·줄 높이·최대 줄), 사각형(색/선형 그라디언트 편집 — 각도·멈춤점), 이미지(자리/자산 전환, cover/contain, 모서리), 기기 프레임(자리).
  - 이미지 넣기: 캔버스에 파일 끌어 놓기 → 자산 업로드 → 그 위치에 자산 레이어. 「이 장의 캡처 올리기」 → `setShotSource` + 원본 업로드(그 이름·고른 언어).
  - 미리보기: 변경 0.5초 뒤 렌더 API(이전 요청 `AbortController` 취소), 그리는 중·실패 이유·`X-Mintage-Missing` 표시, 좁은 화면에서는 탭.
  - 비어 있는 조합 패널: `missingInputs` 목록, 항목을 누르면 그 조합으로 이동해 그 입력에 포커스. 저장 전 확인 대화상자에도 개수와 「쓰는 곳」.
- [ ] **Step 1: 실패하는 테스트** — `text edit writes only current shot and locale`, `shared text shows which shots share it`, `gradient editor updates fill`, `dropping a file uploads asset and adds layer`, `upload capture maps slot to shot and uploads locale version`, `preview debounces and aborts previous`, `preview shows missing inputs from header`, `missing panel jumps to combo`, `save confirm lists users and missing count`, `reorder by buttons is keyboard reachable`.
- [ ] **Step 2: 구현과 통과 확인** — `pnpm vitest run apps/web`, `pnpm build:web`, typecheck·fmt·lint.
- [ ] **Step 3: 커밋** — `feat(web): 편집기 패널과 서버 렌더 미리보기`

---

### Task 8: 끝에서 끝 확인과 문서

**Files:**
- Modify: `README.md`·`README.ko.md`(편집기 절), `apps/server/src/llms.ts`(최종 점검), `docs/ops/followups.md`(이번에 미룬 것: 자산 정리, 효과(그림자·테두리) 등)
- Test: 전체 + 브라우저

- [ ] **Step 1: 브라우저 끝에서 끝** — 지침(`docs/guideline/browser/00-tool-choice.md`)대로 고른 브라우저로, 빌드한 웹을 내보내는 워크트리 전용 포트 서버에서: 프로젝트에 appstore 프로필(장 2개, 언어 ko·en) → 내장 `appstore-frame` 으로 편집기 열기 → 「복제해서 편집」 → 문구 입력(ko·home) → 기기 레이어 회전 → 그라디언트 배경 → 배지 이미지 끌어 놓기 → 미리보기 갱신 확인 → 저장 → 비어 있는 조합(en 문구) 패널에서 채우고 저장 → 산출물 화면에서 완료 확인 → 2장째에 다른 템플릿 지정 → 1장째 결과 그대로인지. 360px 에서 편집기 탭 전환. 콘솔 오류 0. 스크린샷을 보고서에.
- [ ] **Step 2:** 전체 `pnpm test`(실행 개수), typecheck·fmt:check·lint, `pnpm build:web`, `pnpm --filter mintage-stamp build`.
- [ ] **Step 3: 커밋** — `docs: 템플릿 편집기 사용법과 후속 목록`
