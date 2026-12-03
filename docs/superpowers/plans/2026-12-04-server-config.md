# mintage-stamp 계획 4 — 설정의 정본을 서버로 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 프로젝트 설정(언어·프로필)을 서버의 판 관리 문서로 옮기고, 사용자 프리셋을 서버에서 관리하게 하며, 레포 `mintage.json` 은 서버·프로젝트·캡처·원본 경로·받을 경로만 갖게 하고, CLI 를 그에 맞게 고친다(`init --project` 로 레포 연결 포함).

**Architecture:** core 의 `parseManifest` 를 서버 몫 `parseProjectConfig` 와 레포 몫 `parseRepoConfig` 로 나누고, 출력 경로를 전개·생성·지문에서 뺀다(파일 이름까지만). 서버는 `project_configs` 판 테이블과 `If-Match` 저장 API 를 갖고 기존 재조정을 그대로 돈다. CLI 는 서버가 풀어 준 `bundle`·`localeDir` 와 레포의 `outputs` 틀로 경로를 만든다.

**Tech Stack:** 기존 그대로(Node 24.21, TypeScript 7, Hono, `node:sqlite`, commander, vitest).

**Spec:** `docs/superpowers/specs/2026-12-04-server-config-design.md`

## Global Constraints

- 계획 1~3 의 Global Constraints 와 판정은 유효하다. 단 **R19(출력 경로를 지문에 넣기)는 되돌린다.**
- 이전 호환·데이터 이전 없음(배포 전). `API_LEVEL` 은 1 그대로.
- 설정 저장은 `If-Match: "v<판>"` 필수: 없으면 428 `precondition_required`, 다르면 412 `version_conflict`(본문에 현재 판), 검증 실패 422 `invalid_config`. 실패하면 아무것도 바뀌지 않는다.
- 새 프로젝트의 판 1 = `{ "locales": ["en"], "defaultLocale": "en", "profiles": {} }`.
- 되돌리기는 옛 판의 내용으로 **새 판**을 만든다.
- 설정 쓰기 범위는 `push`, 읽기는 `read`.
- 레포 `mintage.json` 에 토큰 자리는 없다.
- `OutputFile.path` → `OutputFile.name`(그 산출물 안에서 유일한 파일 이름). `OutputInfo` 에 `bundle: boolean`, `localeDir: string | null` 을 더한다.
- 경로 풀이: 값이 `/` 로 끝나면 디렉터리(`<값><파일 이름>`), 아니면 틀(`{locale}`=localeDir, `{device}`, `{shot}`, `{name}`=확장자 뺀 파일 이름). 묶음 프로필은 디렉터리만. 축이 둘 이상인데 자리표시자가 없으면 그 프로필은 받지 않고 오류.
- 받지 않게 된 파일: `outputs` 에서 뺀 프로필·서버에서 사라진 산출물 → 손대지 않은 파일만 지운다. 서버에 없는 프로필을 가리킴·자리표시자 부족 → 기존 파일을 지우지도 갱신하지도 않고 잠금에 둔 채 종료 코드 1. 이 레포가 받지 않는 프로필의 생성 실패는 이 레포 종료 코드에 영향 없음.
- 라우트·CLI 를 바꾸는 커밋은 `llms.txt` 도 고친다(라우트 일치 테스트).
- 사용자 프리셋: 전역, 이름 `custom/<name>`, `kind: 'template'` 만, 크기 한 변 1–8192, 판 번호만(이력 없음). 쓰기 `admin`, 읽기 `read`. 만들기 `If-None-Match: *`, 고치기·지우기 `If-Match` 필수(428/412). 내장 이름에 쓰기는 405. 사용 중 삭제는 409 `preset_in_use`, 쓰는 프로젝트 설정을 깨는 수정은 422 `preset_breaks_config` — 둘 다 아무것도 바뀌지 않는다.
- 서버의 모든 설정 검증·전개는 내장 + 사용자 프리셋을 합친 레지스트리를 쓴다(`builtinPresets` 를 직접 넘기는 곳이 남으면 안 된다).
- 제안 경로 규칙(`suggestOutputPath`)은 core 하나에 두고 CLI `init` 과 웹(②)이 함께 쓴다.

## Review Focus

1. **동시에 고친 설정** — 판 3 을 받은 두 곳 중 뒤에 저장한 쪽은 412 이고 설정·판·작업이 그대로다. → Task 2 `stale If-Match is 412 and changes nothing`.
2. **프로필 이름을 서버에서 바꾼 뒤 `pull`** — 옛 이름을 가리키는 `outputs` 는 오류로 알리고, 그 경로의 기존 파일은 남는다. → Task 5 `renamed profile keeps old files`.
3. **두 레포가 같은 프로젝트를 다른 경로로 받음** — 각 레포의 잠금·파일이 서로 영향을 주지 않는다. → Task 5 `two repos different paths`.
4. **`config set` 파일에 판 번호가 없음** — 저장하지 않고 종료 코드 2. → Task 4 `config set requires version`.
5. **설정이 아직 올라오지 않은 프로젝트 템플릿을 참조** — 422 이고, `template put` 뒤에는 저장된다. → Task 2 `config referencing missing template is 422`, Task 4 `template put then config set`.
6. **쓰는 프리셋을 지움** — 409 이고 프리셋·설정·산출물이 그대로다. → Task 3 `delete preset in use is 409`.
7. **프리셋 크기를 고침** — 그 프리셋을 쓰는 프로젝트의 산출물만 다시 만들고, 제목만 고치면 아무것도 다시 만들지 않는다. → Task 3 `preset size change requeues only users`, `preset title change requeues nothing`.
8. **고친 프리셋이 어떤 프로젝트 설정을 깨뜨림**(기기 삭제 등) — 422 이고 아무것도 바뀌지 않는다. → Task 3 `preset edit breaking a config is 422`.

---

## File Structure

| 파일 | 책임 |
| --- | --- |
| `packages/core/src/project-config.ts` | `ProjectConfig`·`ProfileConfig` 타입, `parseProjectConfig` |
| `packages/core/src/repo-config.ts` | `RepoConfig` 타입, `parseRepoConfig` |
| `packages/core/src/output-path.ts` | `resolveOutputPath` (레포 경로 풀이) |
| `packages/core/src/manifest.ts` | 삭제(내용은 위 둘로 옮김) |
| `packages/core/src/expand.ts`, `generate/index.ts`, `generate/types.ts`, `api.ts`, `light.ts`, `index.ts` | 경로 제거·이름 변경·새 필드 |
| `apps/server/src/schema.sql`, `repo/configs.ts`(신규), `repo/manifests.ts`(삭제), `routes/config.ts`(신규), `routes/manifest.ts`(삭제), `reconcile.ts`, `routes/outputs.ts`, `llms.ts` | 서버 |
| `apps/cli/src/project.ts`, `commands/{init,push,pull,status,sync}.ts`, `commands/config.ts`·`commands/template.ts`(신규), `config-diff.ts`(← `manifest-diff.ts`), `plan-pull.ts`, `cli.ts` | CLI |
| `packages/core/src/presets/custom.ts` | `parsePresetDef`, `mergeRegistry` |
| `packages/core/src/output-path.ts` | `suggestOutputPath` 도 여기 |
| `apps/server/src/repo/presets.ts`, `routes/presets.ts` | 사용자 프리셋 저장·API |
| `apps/cli/src/commands/preset.ts` | `preset get/put/rm`, `presets` 서버 목록 |
| `README.md`, `README.ko.md`, `docs/ops/followups.md` | 문서 |

---

### Task 1: core — 설정 분리와 경로 제거

**Files:**
- Create: `packages/core/src/project-config.ts`, `repo-config.ts`, `output-path.ts`
- Delete: `packages/core/src/manifest.ts`(테스트 `manifest.test.ts` 는 `project-config.test.ts`·`repo-config.test.ts` 로 나눠 옮긴다)
- Modify: `expand.ts`, `generate/index.ts`, `generate/types.ts`, `api.ts`, `light.ts`, `index.ts`, `test/fixtures/manifest.example.json` → `project-config.example.json` + `repo-config.example.json`, 영향받는 테스트(expand·generate·e2e)
- Test: `packages/core/test/{project-config,repo-config,output-path}.test.ts`

**Interfaces:**
- Produces:
  - `type ProfileConfig` = 지금 `ProfileDecl` 에서 `out` 을 뺀 것. `type ProjectConfig = { locales: string[]; defaultLocale: string; profiles: Record<string, ProfileConfig> }`.
  - `parseProjectConfig(json: unknown, presets: PresetRegistry, opts: { templateNames: string[] }): ProjectConfig` — 지금 `parseManifest` 의 규칙 중 서버 몫 전부(언어, 프리셋·기기, 장, 빈 축, custom 크기 1–8192, 원본 자리 이름 `SLOT_PATTERN`, `project/<name>` 은 `templateNames` 안에 있어야 함 — path `profiles.<p>.template`). 출력 경로·자리표시자 규칙은 없다. 엄격(모르는 키 거부). 실패는 `ConfigError`(`issues`).
  - `type RepoConfig = { server: string; project: string; capture?: string; sources: Record<string, Localized<string>>; outputs: Record<string, string> }`, `parseRepoConfig(json: unknown): RepoConfig` — `$schema` 허용, `project` `PROJECT_PATTERN`, `sources` 키 `SLOT_PATTERN`, 모든 경로 R26 규칙, `outputs` 키는 프로필 이름 규칙(`SLOT_PATTERN`), 빈 `sources`/`outputs` 허용. 실패는 `ConfigError`.
  - `expandProject(project: ProjectConfig, sources: SourceIndex, ctx: ExpandContext): ExpandedOutput[]` (← `expandManifest`), `expandProfile(name, project, sources, ctx)`. `ExpandedOutput` 에서 `outPath` 를 빼고 `bundle: boolean`(`preset.kind !== 'template'`), `localeDir: string | null`(`key.locale` 에 `preset.localeMap` 적용, 없으면 null)을 더한다. 지문 settings 에서 `outPath` 를 뺀다.
  - `generateOutput` 의 `GeneratedFile.name` = 파일 이름만: 템플릿은 `output.name` + (확장자 없으면 `.${format}`), 묶음은 생성기 이름.
  - `api.ts`: `OutputFile = { name: string; hash: string; contentType: string; size: number }`, `OutputInfo` 에 `bundle: boolean`, `localeDir: string | null`. 새 타입 `ConfigResponse = { version: number; config: ProjectConfig }`, `ConfigSaveResponse = { version: number } & ManifestPushResponse`, `ConfigVersionInfo = { version: number; createdAt: string; tokenName: string | null }`. (`ManifestPushResponse` 는 이름 그대로 둔다.)
  - `resolveOutputPath(pattern: string, file: { name: string }, out: { key: OutputKey; bundle: boolean; localeDir: string | null }, axes: { locale: boolean; device: boolean; shot: boolean }): { path: string } | { error: string }` — 스펙의 경로 풀이 규칙. `axes` 는 그 프로필이 해당 축으로 둘 이상인지(CLI 가 같은 프로필의 산출물들에서 센다).
  - `suggestOutputPath(profile: string, info: { bundle: boolean; format: string; axes: { locale: boolean; device: boolean; shot: boolean } }): string` — 스펙 「레포 연결」 규칙(묶음 `assets/<p>/`, 축 없음 `assets/<p>.<형식>`, 축 있음 `assets/<p>/{locale}/{device}-{shot}.<형식>` 중 있는 축만). 결과는 `resolveOutputPath` 를 통과해야 한다(테스트로 지킨다).
  - `light.ts` 에 `parseRepoConfig`, `parseProjectConfig`, `resolveOutputPath`, `suggestOutputPath`, `ConfigError` 와 새 타입을 더하고 `parseManifest` 를 뺀다.
- [ ] **Step 1: 실패하는 테스트** — `project config rejects out key`(옛 `out` 이 있으면 모르는 키 이슈), `project template must exist in templateNames`, `repo config parses spec example`, `repo config rejects unsafe output path`, `resolveOutputPath`: 디렉터리(`public/` + `favicon.ico` → `public/favicon.ico`), 틀(`fastlane/screenshots/{locale}/{device}-{shot}.png` + localeDir `en-US` → `fastlane/screenshots/en-US/iphone-6.9-home.png`), 묶음에 파일 틀 → error, 언어 축 둘 이상인데 `{locale}` 없음 → error, `{name}` 치환. `fingerprint ignores output paths`(같은 설정이면 지문이 경로와 무관). `suggestOutputPath` 세 경우 + 「제안 경로는 resolveOutputPath 로 오류 없이 풀린다」. 기존 e2e 는 이름 집합 단언을 파일 이름 기준으로 고친다.
- [ ] **Step 2: 구현과 통과 확인** — `pnpm vitest run packages/core`, 전체 `pnpm test` 는 서버·CLI 가 아직 옛 API 를 써서 깨질 수 있다 — **이 태스크는 core 만 통과시키고, 서버·CLI 컴파일 오류는 Task 2~5 에서 고친다**(보고서에 깨진 파일 목록을 적는다). `pnpm vitest run packages/core` 실행 개수를 보고.
- [ ] **Step 3: 커밋** — `refactor(core): 설정을 서버 몫과 레포 몫으로 나누고 출력 경로를 뺀다`

---

### Task 2: server — 판 관리 설정 API

**Files:**
- Modify: `apps/server/src/schema.sql`(manifests 제거, `project_configs` 추가; `user_version` 1 그대로 — 배포 전), `reconcile.ts`, `routes/outputs.ts`, `routes/projects.ts`, `app.ts`, `llms.ts`, `testing.ts`
- Create: `apps/server/src/repo/configs.ts`, `apps/server/src/routes/config.ts`
- Delete: `apps/server/src/repo/manifests.ts`, `apps/server/src/routes/manifest.ts`
- Test: `apps/server/test/config.test.ts`, 기존 서버 테스트 갱신

**Interfaces:**
- Consumes: `parseProjectConfig`, `expandProject`, `ConfigResponse`, `ConfigSaveResponse`, `ConfigVersionInfo`(Task 1).
- Produces:
  - `project_configs(project TEXT, version INTEGER, json TEXT, created_at TEXT, token_id TEXT NULL, PRIMARY KEY(project, version))`.
  - `repo/configs.ts`: `current(db, project): { version; json } | null`, `insert(db, project, json, tokenId): number`(다음 판), `list(db, project): ConfigVersionInfo[]`, `get(db, project, version)`.
  - `PUT /api/v1/projects/:p` 가 프로젝트를 새로 만들 때 판 1 을 함께 만든다(같은 트랜잭션).
  - 라우트(스펙 표 그대로): `GET/PUT /api/v1/projects/:p/config`, `GET …/config/versions`, `GET …/config/versions/:v`, `POST …/config/revert`(본문 `{ version: number; ifMatch: string }`). `PUT` 의 판 확인·삽입·재조정은 한 트랜잭션(판 확인과 삽입 사이에 다른 저장이 끼지 않는다). 성공 응답 `ConfigSaveResponse` + `ETag`. `templateNames` 는 저장된 프로젝트 템플릿 이름.
  - `GET outputs` 가 `OutputFile.name`, `bundle`, `localeDir` 를 낸다. 파일 다운로드 라우트는 `?name=` 로 바뀐다(`GET /api/v1/projects/:p/outputs/:id/files?name=`).
  - 재조정은 현재 판의 설정으로 돈다. 설정이 없던 옛 프로젝트는 없다(배포 전).
- [ ] **Step 1: 실패하는 테스트** — `new project has version 1 default config`, `get returns etag`, `put without if-match is 428`, `stale If-Match is 412 and changes nothing`(Review Focus 1: 설정·판 수·작업 수 그대로), `invalid config is 422 and changes nothing`, `config referencing missing template is 422`(Review Focus 5), `put bumps version and reconciles`(응답 `queued`), `versions list newest first`, `revert creates a new version with old content`, `revert with stale ifMatch is 412`, `read token cannot put config`(403), `manifest routes are gone`(404), 라우트 일치 테스트(llms).
- [ ] **Step 2: 구현과 통과 확인** — `pnpm vitest run apps/server`, `pnpm vitest run packages/core`. llms.txt 의 API·응답 모양·`mintage.json` 설명을 새 모양으로.
- [ ] **Step 3: 커밋** — `feat(server): 판 관리 설정 API 로 매니페스트를 대체`

---

### Task 3: 사용자 프리셋 — core 검증과 서버 API

**Files:**
- Create: `packages/core/src/presets/custom.ts`, `apps/server/src/repo/presets.ts`
- Modify: `packages/core/src/index.ts`·`light.ts`(새 export), `apps/server/src/schema.sql`(`custom_presets`), `routes/presets.ts`, `routes/config.ts`(Task 2 의 검증이 합친 레지스트리를 쓰게), `reconcile.ts`, `llms.ts`
- Test: `packages/core/test/custom-preset.test.ts`, `apps/server/test/presets.test.ts`

**Interfaces:**
- Consumes: `Preset`, `PresetRegistry`, `parseProjectConfig`, `expandProject`(Task 1), 설정 저장·재조정(Task 2).
- Produces:
  - `type PresetDef = Omit<Preset, 'id' | 'kind' | 'version' | 'target'>`. `parsePresetDef(json: unknown): PresetDef` — 엄격, `outputs` 한 개 이상, 각 크기 한 변 1–8192, 형식 `png`/`jpeg`, `devices` 선택(키 `SLOT_PATTERN`), `constraints.minCount ≤ maxCount`, `localeMap` 값은 비지 않은 문자열, `sources[].url` 은 http(s). 실패는 `ConfigError`.
  - `toPreset(name: string, def: PresetDef, version: number): Preset`(`id: 'custom/' + name`, `kind: 'template'`, `target: 'custom'`).
  - `mergeRegistry(builtin: PresetRegistry, custom: Preset[]): PresetRegistry` — `custom/` 로 시작하지 않는 id 가 오면 throw.
  - 서버 `custom_presets(name TEXT PRIMARY KEY, version INTEGER, json TEXT, updated_at TEXT)`. `repo/presets.ts`: `list`, `get`, `insert`, `update(name, json, expectedVersion)`, `remove(name, expectedVersion)`. 서버 전역 `presetRegistry(db): PresetRegistry`(요청마다 DB 에서 합친다 — 캐시는 두지 않는다).
  - `usedBy(db, id): { project: string; profile: string }[]` — 모든 프로젝트의 현재 설정 판에서 `profiles.*.preset === id` 를 찾는다.
  - 라우트는 스펙 표 그대로(`GET /presets`, `GET /presets/:id`, `GET/PUT/DELETE /presets/custom/:name`). `PUT`/`DELETE` 는 한 트랜잭션에서: 판 확인 → (수정이면) 새 레지스트리로 `usedBy` 프로젝트들의 현재 설정을 `parseProjectConfig` 로 다시 검증(하나라도 실패하면 422 `preset_breaks_config`, 본문 `{ projects: [{ project, issues }] }`) → 저장 → 그 프로젝트들만 재조정. 응답 `{ version, projects: [{ project, queued }] }`.
  - 서버의 설정 저장·재조정·되돌리기는 `presetRegistry(db)` 를 쓴다(Task 2 에서 `builtinPresets` 를 넘긴 자리를 모두 바꾼다).
- [ ] **Step 1: 실패하는 테스트** — core: `preset def rejects unknown key`, `preset def rejects size over 8192`, `mergeRegistry rejects non-custom id`. 서버: `create custom preset with If-None-Match`, `create existing is 412`, `put without If-Match is 428`, `builtin name write is 405`, `read token cannot write preset`(403), `config can use custom preset`(설정 저장 → 산출물 전개), `preset size change requeues only users`(Review Focus 7: 다른 프로젝트 작업 수 그대로), `preset title change requeues nothing`, `preset edit breaking a config is 422`(Review Focus 8: 기기 삭제, 프리셋·설정 그대로), `delete preset in use is 409`(Review Focus 6), `delete unused preset`, `list shows builtin flag and usedBy`, `text/plain table includes custom presets`, 라우트 일치(llms).
- [ ] **Step 2: 구현과 통과 확인** — `pnpm vitest run packages/core apps/server`(실행 개수 보고). llms.txt 에 프리셋 API 와 오류 코드.
- [ ] **Step 3: 커밋** — `feat(server): 사용자 프리셋 저장과 관리 API`

---

### Task 4: CLI — 레포 연결(init), push, config, template, preset

**Files:**
- Modify: `apps/cli/src/project.ts`, `commands/{init,push}.ts`, `cli.ts`; `manifest-diff.ts` → `config-diff.ts`
- Create: `apps/cli/src/commands/{config,template,preset}.ts`
- Test: `apps/cli/test/{project,commands-basic,push,config,template}.test.ts`

**Interfaces:**
- Consumes: `parseRepoConfig`, `parseProjectConfig`, `suggestOutputPath`, `RepoConfig`, `ConfigResponse`, `ConfigSaveResponse`(Task 1·2), 프리셋 API(Task 3).
- Produces:
  - `loadProject(cwd): { root; repo: RepoConfig; raw: unknown }`(옛 `manifest` 필드 대신 `repo`).
  - `mintage init [--server <url>] [--project <id>]`: 레포를 프로젝트에 연결한다. `--server` 가 없으면 자격 파일의 기본 서버, `--project` 가 없으면 지금처럼 디렉터리 이름. 서버에 프로젝트가 없으면 만든다(`PUT project`, 지금처럼 멱등). 그다음 `GET outputs` 를 프로필별로 묶어 `bundle`·형식·축을 세고 `suggestOutputPath` 로 `outputs` 를 채운 `{ server, project, sources: {}, outputs: {…} }` 를 쓴다. 산출물이 없는 프로필은 넣지 않고 `no outputs yet: <names>` 한 줄. `mintage.json` 이 이미 있으면 지금처럼 거부.
  - `mintage presets [--server]`: 서버가 정해지면(옵션·`mintage.json`·자격 파일 기본 서버) `GET /presets` 의 규격표(text/plain), 아니면 내장 표와 `built-in presets only (no server configured)` 한 줄.
  - `mintage preset get <id> [--out <파일>]`: 사용자 프리셋은 `{ "version": N, "preset": {…} }`, 내장은 `{ "preset": {…} }`(판 없음). `mintage preset put <name> <파일>`: 파일이 `{ version?, preset }`; `version` 이 있으면 `If-Match`, 없으면 `If-None-Match: *`. 412/422/405 는 이슈 줄과 종료 2(422 `preset_breaks_config` 는 프로젝트별 이슈). 성공하면 `saved custom/<name> v<N>` 과 프로젝트별 재생성 수. `mintage preset rm <name>`: 먼저 `GET` 으로 판을 받아 `If-Match` 로 지운다(한 사람용 도구라 판 경합은 412 로 알리기만), 409 는 `usedBy` 를 출력하고 종료 2.
  - `mintage push`: 원본만(설정·템플릿 업로드와 diff 출력 제거). `--json` 은 `{ uploaded }`.
  - `mintage template put <이름> <파일> [--server]`: 파일 JSON 을 `PUT templates/:name`(이름 `SLOT_PATTERN`, 파일은 `resolveInside`). 422 는 이슈 줄과 종료 2.
  - `mintage config get [--out <파일>] [--json] [--server]`: `ConfigResponse` 를 받는다. `--out` 이면 `{ "version": N, "config": {…} }` 를 2칸 들여쓰기로 원자적 저장(레포 안 경로만), 아니면 stdout.
  - `mintage config set <파일> [--server]`: 파일을 읽어 `version` 이 정수가 아니면 종료 2(`config file has no version; run mintage config get --out <file>`). `config` 를 core `parseProjectConfig` 로 먼저 검증하지 않는다(템플릿 이름을 모르므로 서버가 검증). 저장 전에 `GET config` 와 파싱한 값으로 비교해 `+ profile x` / `- profile y` / `~ profile z` / `~ locales` 출력(`config-diff.ts`), 그다음 `If-Match: "v<version>"` 으로 `PUT`. 412 → 종료 2 + hint `run mintage config get --out <file>, edit, then set again`. 성공 → `saved version N` + 재조정 요약 한 줄.
- [ ] **Step 1: 실패하는 테스트** — `init writes new shape`, `push uploads sources only`(서버 설정 판이 바뀌지 않음), `config get --out writes version and config`, `config set requires version`(Review Focus 4), `config set prints diff then saves`(판 +1), `config set stale version exits 2 with hint`(다른 저장 뒤 옛 파일로 set), `template put then config set`(Review Focus 5: 템플릿 전 set → 2, put 뒤 set → 0), `template put invalid json exits 2`, `init connects to existing project and suggests outputs`(서버에 프로젝트·설정·원본을 만든 뒤 init → `outputs` 에 제안 경로, 프로젝트 설정 판 그대로), `init lists profiles without outputs`, `presets lists custom presets from server`, `presets offline shows built-in note`, `preset put create then update`, `preset put stale version exits 2`, `preset rm in use exits 2 with usedBy`.
- [ ] **Step 2: 구현과 통과 확인** — `pnpm vitest run apps/cli`(pull·status·sync 테스트는 Task 5 에서 고친다 — 이 태스크에서 깨지면 보고서에 목록).
- [ ] **Step 3: 커밋** — `feat(cli): 레포 설정 모양과 config·template 명령`

---

### Task 5: CLI — pull·status·sync 경로 풀이

**Files:**
- Modify: `apps/cli/src/plan-pull.ts`, `commands/{pull,status,sync}.ts`
- Test: `apps/cli/test/{pull,status,sync}.test.ts`

**Interfaces:**
- Consumes: `resolveOutputPath`, `OutputInfo`(`bundle`, `localeDir`, `files[].name`), `RepoConfig.outputs`(Task 1·4).
- Produces:
  - `planPull(outputs: OutputInfo[], repo: RepoConfig, lock: LockFile | null, disk)` — 먼저 프로필별로 서버 산출물을 묶어 축 수를 세고(`axes`), `repo.outputs` 의 각 프로필을 처리한다:
    - 서버에 그 프로필의 산출물이 없음 → `errors` 에 `unknown profile <name>` 을 넣고, 잠금에서 그 프로필 산출물 ID 로 기록된 경로는 `keepLocked`(지우지도 갱신하지도 않음).
    - `resolveOutputPath` 오류 → 같은 처리(`errors` + `keepLocked`).
    - 그 밖 → 지금의 download/keep/keepModified/overwriteModified 규칙.
    - 잠금에 있는데 이번 대상이 아니고 `keepLocked` 도 아닌 경로 → 지금의 삭제 규칙(손대지 않은 것만).
    - 같은 경로가 둘 → `errors`.
  - `PullPlan` 에 `keepLocked: string[]` 추가. `pull` 은 `errors` 가 있으면 끝에 출력하고 종료 1. 서버 실패 산출물은 **`repo.outputs` 에 있는 프로필의 것만** 실패로 센다.
  - `status`: 서버 설정 판(`GET config` 의 `version`)을 첫 줄에 `config v<N>`. `outputs` 가 서버에 없는 프로필을 가리키면 오류 줄. 이 레포가 받지 않는 프로필은 `not pulled by this repo: <names>` 한 줄(정보). 받지 않는 프로필의 실패는 정보 줄.
  - `sync`: 변경 없음(push 가 원본만 올리게 바뀐 것을 따른다). 종료 코드 규칙은 pull 과 같다.
- [ ] **Step 1: 실패하는 테스트** — `planPull` 단위: 디렉터리·틀 경로, `unknown profile keeps locked files`, `placeholder error keeps locked files`, `removed mapping deletes untouched files`, `failures of unmapped profiles do not fail pull`. 실제 서버로: `renamed profile keeps old files`(Review Focus 2: `config set` 으로 프로필 이름을 바꾼 뒤 pull → 종료 1, 옛 파일 존재, 잠금 그대로), `two repos different paths`(Review Focus 3: 같은 프로젝트를 두 임시 레포가 다른 `outputs` 로 받음 → 각자 파일·잠금, 한쪽 pull 이 다른 쪽에 영향 없음), `status shows config version and unpulled profiles`, `sync end to end with new shape`.
- [ ] **Step 2: 구현과 통과 확인** — 전체 `pnpm test`(이제 전부 통과해야 한다, 실행 개수 보고), `typecheck`, `fmt:check`, `lint`, `pnpm --filter mintage-stamp build` 와 `package.test`.
- [ ] **Step 3: 커밋** — `feat(cli): 레포 outputs 로 경로를 풀어 받기`

---

### Task 6: 문서와 마무리

**Files:**
- Modify: `README.md`, `README.ko.md`, `apps/server/src/llms.ts`(Task 2~5 뒤 최종 점검), `docs/ops/followups.md`, `docs/guides/deploy.md`(설정 API 한 줄이 필요하면)
- Test: 기존 llms 라우트 일치·사용법 테스트

- [ ] **Step 1:** README 두 판의 빠른 시작을 새 흐름으로: 서버에 프로젝트·설정(`mintage config get/set` 또는 앞으로의 웹 UI) → 레포 `mintage.json`(스펙 예시) → `mintage sync`. 명령 표에 `config get/set`, `template put`, `preset get/put/rm`, `init --project`(레포 연결). 「레포 연결」 절: `login` → `init --project <id>` → `mintage.json` 다듬기 → `sync`, CI 는 `MINTAGE_TOKEN`. `push` 설명을 「원본 업로드」로.
- [ ] **Step 2:** `llms.txt` 사용법 절이 실제 명령·옵션과 같은지(사용법 테스트가 있으면 갱신).
- [ ] **Step 3:** `docs/ops/followups.md` 에서 무의미해진 항목을 지운다: 「템플릿을 매번 다시 올린다(T5#2)」, 「템플릿 업로드 경로에 테스트가 없다(T5#1)」(Task 4 가 테스트를 더한다). 그 밖의 항목은 그대로.
- [ ] **Step 4:** 전체 `pnpm test`·`typecheck`·`fmt:check`·`lint`, 실행 개수 보고.
- [ ] **Step 5: 커밋** — `docs: 서버 설정 흐름으로 README·llms·후속 목록 갱신`
