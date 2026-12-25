# SaaS 준비 구조: 조사와 계획

mintage-stamp 를 sillplate(`@sillplate/*`) 규칙에 맞춰, 셀프호스트로 쓰는 지금의 기능과 데이터를 지키면서 나중에 SaaS 로도 운영할 수 있는 구조로 바꾸는 계획이다. 이 문서는 1단계(조사와 계획)의 결과이고 코드는 바꾸지 않았다.

기준: mintage-stamp `88654fe`, sillplate `main` 의 `d7035ce`. 곧 나올 config 0.2.0, db 0.2.0, http 0.2.1, testing 0.1.2, telemetry 0.1.1 을 전제로 한다. 2026-12-25 에 npm 에 있는 것은 그 앞의 버전이다.

먼저 계획한 다른 서비스의 문서를 본보기로 따랐다. **[공통]** 은 그 문서와 같은 것이고 **[앱]** 은 이 저장소에만 맞는 것이다. 다르게 한 것은 「본보기와 다르게 하는 것」 에 까닭과 함께 모았다.

## 판정

**일부 바꿈이다. 다만 저장 계층은 다시 쓴다.** 언어, 런타임, 웹 프레임워크(Hono)는 요구 안에 있다. DB 가 SQLite 라 큰 일은 셋이다.

1. **저장 계층의 재작성.** `apps/server/src/repo/` 11개 파일과 그것을 부르는 라우트, 재조정, 작업 줄이 모두 동기 호출(`node:sqlite`)이다. PostgreSQL 은 비동기다. 지금은 「동기라서 다른 요청이 끼지 않는다」 는 것이 동시 저장을 막아 주는데, 이 보장이 사라지므로 잠금을 새로 정한다.
2. **자료 옮기기.** 이미 쓰는 서버의 SQLite 를 한 번의 업그레이드로 PostgreSQL 에 옮긴다.
3. **새 API 주소.** 39개 라우트를 `/api/v1/orgs/{orgSlug}/…` 에도 낸다. 옛 답은 이미 봉투 없는 객체라, 달라지는 것은 목록과 오류의 모양뿐이다.

렌더러(`packages/core`)와 화면의 구성은 바꾸지 않는다.

**릴리스는 하나(0.2.0)다.** 본보기는 둘로 나누지만 여기서는 나눌 까닭이 없다. PostgreSQL 의 테이블이 모두 새것이라 처음부터 `NOT NULL` 과 RLS 를 걸 수 있고, 0.1.0 은 PostgreSQL 을 쓰지 않는다.

## 확정된 규칙

주인이 확정했다(2026-12-25).

| 규칙 | 값 |
| --- | --- |
| 조직이 없는 동안 기존 데이터의 `org_id` | `00000000-0000-7000-8000-000000000001`. 코드는 `DEFAULT_ORG_ID`, `DEFAULT_ORG_SLUG` 를 쓴다 |
| 주소의 `{orgSlug}` | `default` 만 받고 나머지는 404 |
| 옛 API 주소 | 다음 메이저 버전(1.0.0)까지 새 주소와 함께 받는다 |
| DB | PostgreSQL 로 완전히 옮긴다. SQLite 와 함께 지원하지 않는다. 직접 설치하는 서버에도 PostgreSQL 을 함께 둔다 |
| DB 모드 | `roles` 로 시작한다 |

## 조사 결과

### 기술 구성

| 항목 | 지금 | 근거 |
| --- | --- | --- |
| 언어, 모듈 | TypeScript, ESM. 묶지 않고 Node 의 타입 제거로 소스를 바로 돌린다 | `tsconfig.base.json`, `Dockerfile` |
| 런타임 | Node 24.21.0, pnpm 10.0.0 | `mise.toml` |
| 웹 프레임워크 | Hono 4.13.23, `@hono/node-server` 2.1.11, zod 4.6.7 | `apps/server/package.json`, `apps/server/src/app.ts` |
| DB | SQLite. `node:sqlite` 의 `DatabaseSync` 하나, WAL, 외래 키 켬 | `apps/server/src/db.ts` |
| 마이그레이션 | 도구가 없다. `schema.sql` 한 번과 `PRAGMA user_version = 1` | `apps/server/src/db.ts`, `apps/server/src/schema.sql` |
| 로그인 | 환경 변수의 관리 토큰 하나. 웹은 그것으로 로그인해 세션 쿠키 `mintage_session` 을 받는다. API 토큰 `ms_…` 은 해시만 저장한다. 사용자는 없다 | `apps/server/src/auth.ts`, `apps/server/src/routes/session.ts`, `apps/server/src/routes/tokens.ts` |
| 화면 | React 와 `@develma/ui`. API 서버가 같은 출처에서 낸다 | `apps/web`, `apps/server/src/web.ts` |
| CLI | `mintage-stamp@0.1.0`. npm 에 공개했다 | `apps/cli` |
| 이미지, compose, CI | 있다. 이미지는 저장소 코드로 빌드하고 UID 1000 으로 돈다. 컨테이너 포트는 8080 | `Dockerfile`, `compose.yaml`, `.github/workflows/` |

### 환경 변수

정본은 `apps/server/src/config.ts` 다.

| 지금 이름 | 필수, 기본값 | 바꾼 뒤 | 옛 이름 |
| --- | --- | --- | --- |
| `MINTAGE_ADMIN_TOKEN` | 필수, 32자 이상 | 그대로. 비밀로 선언해 `_FILE` 로도 받는다 | 필요 없음 |
| `MINTAGE_PUBLIC_URL` | 필수 | `PUBLIC_URL`(core) | 별칭으로 받고 경고한다 |
| `PORT` | `8080` | `3000`(core 의 기본값) | 이름은 같다 |
| `MINTAGE_DATA_DIR` | `/data` | 그대로 | 필요 없음 |
| `MINTAGE_WORKERS` | `2`(1~8) | 그대로 | 필요 없음 |
| `MINTAGE_TRUST_PROXY` | `0` | 그대로. `true`, `false` 도 받는다 | 필요 없음 |
| `MINTAGE_WEB_DIR` | 없음(API 만) | 그대로 | 필요 없음 |
| (없음) | | `DATABASE_URL`(필수), `DATABASE_POOL_MAX`, `MIGRATE_ON_START`, `DEPLOYMENT_MODE`, `HOST`, `LOG_LEVEL`, `LOG_FORMAT`, `TELEMETRY_DISABLED`, `OTEL_*` | |

compose 가 채우는 값(앱은 읽지 않는다)

| 이름 | 지금 | 바꾼 뒤 |
| --- | --- | --- |
| `DATA_HOST_DIR` | 필수 | 그대로 |
| `MINTAGE_PORT` | `8080`(호스트 포트) | 그대로. 컨테이너 쪽만 3000 이 된다 |
| `POSTGRES_PASSWORD` | 없음 | **필수(비밀)** |
| `MINTAGE_APP_DB_USER`, `MINTAGE_APP_DB_PASSWORD` | 없음 | 선택. 앱 전용 DB 로그인을 쓸 때 |

- **프론트엔드 빌드 시점 값은 없다.** `VITE_*` 와 `import.meta.env` 를 쓰지 않고 주소는 모두 같은 출처의 상대 경로다. `apps/web/vite.config.ts` 의 `MINTAGE_DEV_API_PORT` 는 개발 서버의 프록시만 정한다.
- CLI: `MINTAGE_SERVER`, `MINTAGE_TOKEN`, `MINTAGE_DEBUG`, `XDG_CONFIG_HOME`, 그리고 캡처 명령에 넘기는 `MINTAGE_LOCALES`. 사용자 기계의 것이라 바꾸지 않는다. 서버를 띄우는 셸에 있으면 접두어가 같아 「모르는 변수」 경고가 나온다. 뜨는 데 지장은 없다.

### 테이블

모두 `apps/server/src/schema.sql` 이 만든다. 12개 가운데 10개가 조직 데이터다.

| 테이블 | 조직 데이터 | 까닭 |
| --- | --- | --- |
| `projects` | 예 | 조직이 갖는 최상위. 기본 키가 `slug` 다 |
| `sources`, `template_versions`, `assets`, `project_configs`, `outputs` | 예 | 프로젝트 아래의 것 |
| `jobs` | 예 | 생성 작업. ADR-0002 가 작업에 조직을 요구한다 |
| `fonts`, `custom_presets` | 예 | 지금은 서버 전체가 나눠 쓴다. 「나눠 쓰는 것의 주인」 에서 정한다 |
| `tokens` | 예 | 사람이 아니라 프로젝트나 「모든 프로젝트」 에 묶인다. 프로젝트가 조직의 것이므로 토큰도 그렇다 |
| `sessions`, `meta` | 아니오 | 관리 토큰의 웹 세션과 그 토큰의 해시. 서버 하나에 하나다 |

### DB 밖의 데이터

| 종류 | 있는가 | 지금의 자리 |
| --- | --- | --- |
| 파일 | 있다 | `<DATA_DIR>/blobs/sha256/<2자>/<2자>/<해시>`. 원본, 산출물, 템플릿 JSON, 자산, 올린 글꼴이 모두 한 저장소에 내용의 해시로 있다. 지우지 않는다(`apps/server/src/blobs.ts`) |
| 오브젝트 스토리지 | 없다 | |
| 백그라운드 작업 | 있다 | `jobs` 테이블과 한 프로세스 안의 `JobQueue`(`apps/server/src/worker.ts`). 뜰 때 `running` 을 `queued` 로 되돌린다 |
| 메모리의 상태 | 있다 | 로그인 실패 횟수(IP 별), 미리보기 렌더의 동시성, 글꼴 캐시 하나(`render-input.ts` 의 `fontCache`), `jobs?wait` 를 깨우는 듣는 이 |
| 실시간 채널, 외부 호출 | 없다 | `jobs?wait` 는 한 요청이 60초까지 기다리는 방식이다 |
| 사용자 기계 | 있다 | CLI 의 `credentials.json`, 저장소의 `mintage.json` 과 `mintage-lock.json`. 서버의 격리와 무관하다 |

### API 주소와 부르는 쪽

메서드와 주소의 짝으로 세어 48개다. 조직 데이터가 42개(토큰 3개 포함), 로그인이 3개, 상태가 1개, 안내(`/`, `/llms.txt`)가 2개다.

| 주소(`/api/v1` 아래) | 수 | 부르는 쪽 |
| --- | --- | --- |
| `projects`, `projects/{p}` 와 그 아래의 `sources`, `config`, `templates`, `assets`, `render`, `outputs`, `blobs`, `jobs` | 27 | 웹, CLI, 에이전트 |
| `fonts` | 3 | 웹 |
| `presets`, `presets/custom/{name}` | 7 | 웹, CLI |
| `templates/builtin/{name}` | 1 | 웹 |
| `blobs/{hash}` | 1 | 모든 프로젝트 토큰을 가진 쪽 |
| `tokens` | 3 | 웹, 운영자의 `curl` |
| `session` | 3 | 웹 |
| `health` | 1 | CLI(명령마다 먼저 부른다), 컨테이너의 상태 확인 |

- 주소를 만드는 자리는 웹의 `apps/web/src/api.ts` 한 곳, CLI 의 `project.ts`, `client.ts`, `commands/` 아래 7개 파일이다.
- 저장소 밖에서 부르는 것은 공개한 CLI 0.1.0, 에이전트, CI 다. 정본 안내는 `/llms.txt`(`apps/server/src/llms.ts`)다.
- **CLI 0.1.0 이 기대는 것:** `GET /api/v1/health` 의 `api` 가 숫자 `1` 인 것, 목록이 배열인 것, 오류가 `{ error: { code, message, issues } }` 인 것, 412·409·405·422 의 상태와 `preset_breaks_config`.
- 웹훅이나 밖으로 나가는 연동은 없다.

## sillplate 요구와 다른 점

| 요구 | 지금 | 할 일 |
| --- | --- | --- |
| TypeScript ESM, Node 24, Hono 어댑터 | 맞는다 | 없다 |
| PostgreSQL 16 이상 | SQLite | 2~5단계 |
| 설정을 스키마로 검증 | 손으로 쓴 검증. 첫 오류만 보인다 | 1단계 |
| `serve`, `migrate`, `migrate status`, `config check` | `main.ts` 하나 | 2단계 |
| `org_id`, RLS, `withTenant` | 없다 | 2, 4, 5단계 |
| 작업에 조직이 있고 작업자가 `withTenant` 안에서 돈다 | 없다 | 5단계 |
| 파일은 `orgs/{orgId}/` 아래 | `blobs/` 바로 아래 | 6단계 |
| `/health` 는 살아 있음, `/ready` 는 준비됨 | `/api/v1/health` 하나 | 7단계 |
| `/api/v1/orgs/{orgSlug}/…`, RFC 9457, `{ data, nextCursor }` | `/api/v1/…`, `{ error }`, 배열 | 8단계 |
| 포트 3000, 비루트 `node` | 포트 8080, 비루트 `node` | 10단계 |

ADR 과 일부러 다르게 두는 것이다.

- **기본 키를 UUIDv7 로 바꾸지 않는다.** 지금의 키(`slug`, 자리와 언어와 판, 이름)를 그대로 두고 앞에 `org_id` 만 붙인다. 이름을 바꾸는 기능이 없고, API 와 CLI 의 식별자가 이 이름이다. 키를 바꾸면 옮긴 결과를 곧바로 견줄 수 없다. 이름 바꾸기를 만들 때 다시 본다.
- **좁은 오류 코드와 422 를 그대로 쓴다.** ADR-0006 「세부 코드와 사람에게 보일 문구」 가 이미 공개한 좁은 `code` 를 허용한다.
- **`Idempotency-Key`, 요청 한도 헤더, OpenAPI 는 넣지 않는다.** core 가 줄 것이다. 동시 수정은 이미 `ETag` 와 `If-Match` 로 막고 있다.

## 팀 모델인가 개인 모델인가

**개인 모델을 제안한다(`personalOrg: auto`).** saas-guidelines 「적용 기준」 의 질문은 「여러 사용자가 같은 데이터를 함께 보거나 편집하는가」 다.

- 처음 설계가 「사용자는 한 사람」, 「여러 사용자·팀·프로젝트별 권한을 두지 않는다」 고 정했다(`2026-12-02-mintage-stamp-design.md`).
- 담당자, 댓글, 검토처럼 사람끼리 주고받는 기능이 없다. 결과는 사용자의 저장소에 파일로 커밋되고, 함께 보는 일은 거기서 일어난다.
- 판을 확인하는 저장(`If-Match`)이 있지만, 지금 막는 것은 한 사람의 화면과 CLI 와 에이전트가 서로 덮어쓰는 일이다.

팀이 쓰게 되면 모델을 바꾸지 않고 팀 애드온을 붙인다(같은 절). 한도로 관리할 자원은 저장 공간과 생성 횟수다. 지금 만드는 것은 어느 모델이든 같으므로 답을 기다리지 않는다.

## 본보기와 다르게 하는 것

| 본보기 | 여기 | 까닭 |
| --- | --- | --- |
| 릴리스를 둘로 나눈다 | 하나다 | 그 규칙은 데이터가 있는 PostgreSQL 테이블과, 새 스키마에서 도는 앞 버전의 코드를 위한 것이다. 둘 다 없다 |
| `org_id` 를 기본값으로 넣고 나중에 없앤다 | 처음부터 `NOT NULL` 이고 기본값이 없다 | 위와 같다. 빠뜨린 쓰기가 바로 오류가 된다 |
| `core.grant_tenant_access` 로 권한을 먼저 준다 | 쓰지 않는다 | `core.enable_tenant_rls` 를 처음부터 부른다 |
| 되돌려도 DB 를 그대로 쓴다 | 옛 버전과 옛 SQLite 파일로 돌아간다 | 0.1.0 은 PostgreSQL 을 모른다 |
| 감싼 옛 주소, 새 모양을 돌려주는 핸들러 | 응답 도우미가 두 모양 가운데 하나를 고른다 | 오류 대부분이 이미 `apiError` 하나를 지난다. 1.0.0 에서 지우는 자리는 똑같이 한 파일이다 |
| 새 CLI 가 404 의 모양으로 옛 서버를 알아본다 | `health` 에 더한 값으로 알아본다 | CLI 가 이미 명령마다 `health` 를 먼저 부른다 |
| `deploy/compose/` 에 둔다 | 루트의 `compose.yaml` 을 고친다 | 이미 떠 있는 서버의 배포 설정과 override 파일이 이 자리와 서비스 이름 `mintage` 를 가리킨다 |
| `registerCore` 대신 연결부를 직접 쓴다 | `mountCore` 를 그대로 쓴다 | Hono 는 404 처리기를 나중 것이 이긴다 |
| 자기 풀을 남긴다 | `createDb` 의 시간 제한을 쓴다 | db 0.2.0 이 연결 5초, 질의 30초 제한을 준다 |

## 결정과 까닭

### PostgreSQL 스키마 [앱]

Kysely 0.29 와 그 `Migrator` 를 쓴다. sillplate 의 `withTenant` 가 Kysely 를 받고, 지금은 ORM 이 없어 다른 것을 고를 까닭이 없다. 마이그레이션은 `0001-init` 하나이고 기록은 `public.kysely_migration` 이다.

| 테이블 | 기본 키 | 그 밖 |
| --- | --- | --- |
| `projects` | `(org_id, slug)` | |
| `sources` | `(org_id, project, slot, locale, version)` | 넣은 순서 `seq`(identity) |
| `template_versions` | `(org_id, project, name, version)` | |
| `assets` | `(org_id, project, hash)` | |
| `project_configs` | `(org_id, project, version)` | |
| `outputs` | `(org_id, project, id)` | |
| `jobs` | `(id)`(identity) | `(org_id, project, output_id)` 인덱스, `queued` 만의 부분 인덱스 |
| `fonts` | `(org_id, name, weight, style)` | |
| `custom_presets` | `(org_id, name)` | |
| `tokens` | `(id)` | `unique (org_id, hash)` |
| `sessions`, `meta` | 지금 그대로 | `org_id` 없음 |
| `sqlite_import` | | 옮긴 기록 한 줄. `org_id` 없음 |

- 프로젝트를 가리키는 외래 키는 모두 `(org_id, project) → projects (org_id, slug)` 다. **[공통]** RLS 는 외래 키 검사를 막지 못하므로 조직을 넣은 키가 막는다. 지금 외래 키가 없는 `jobs` 에도 건다.
- **글자 열은 `COLLATE "C"` 로 만든다.** SQLite 는 바이트 순서로 정렬하고 PostgreSQL 이미지의 기본은 언어 순서다. 그대로 두면 `-`, `/`, 대문자가 든 이름의 목록 순서가 바뀐다.
- **JSON 은 `text` 로 둔다.** 설정은 「받은 형태로 저장」 하고, 재조정은 `expanded_json` 을 글자로 견줘 바뀐 것을 찾는다. `jsonb` 는 키의 순서를 바꾼다. 파일 목록 안을 찾는 질의 하나만 `files_json::jsonb` 로 바꿔 읽는다.
- 시각은 `timestamptz` 다. 지금 값이 모두 밀리초까지의 ISO 글자라 잃는 것이 없다.
- `sources` 의 판 목록은 시각이 같으면 `rowid` 로 줄을 세운다. PostgreSQL 에는 없으므로 `seq` 를 둔다.
- 작업을 꺼내는 부분 인덱스만 `org_id` 로 시작하지 않는다. 모든 조직에서 가장 오래된 것을 찾는 시스템 작업의 것이다.

### `withTenant` 의 모양 [공통]

```ts
export type Tenant = {
  orgId: string
  run<T>(work: (trx: Transaction<OrgDatabase>) => Promise<T>): Promise<T>
}
```

- 라우트와 작업은 풀이 아니라 `Tenant` 를 받는다. DB 타입을 둘로 나눠 풀은 `sessions`, `meta` 만 알고, 조직 테이블은 `run` 이 주는 `trx` 에만 있다. 감싸지 않은 조직 질의는 타입 검사에서 걸린다.
- `run` 안에서 요청 본문을 읽거나, 그림을 만들거나, `jobs?wait` 처럼 기다리지 않는다. 풀을 다시 쓰지도 않는다.
- 예외 하나: 재조정은 `run` 안에서 템플릿 JSON 을 디스크에서 읽는다. 몇 KB 이고 지금도 저장과 한 트랜잭션이어야 하는 일이다.
- 운영 이미지의 앱이 어떤 로그인으로 뜨든, **서버 시험은 언제나 `createTestAppLogin` 의 로그인으로 돌린다.** 빠뜨린 질의가 권한 오류로 드러난다.

### 동시 저장을 막는 잠금 [앱]

지금은 트랜잭션이 동기라 겹칠 수 없다. PostgreSQL 에서는 두 저장이 함께 돌아 판 번호가 부딪치거나, 지운 프리셋을 쓰는 설정이 저장될 수 있다.

| 하는 일 | 잡는 것(이 순서) |
| --- | --- |
| 프로젝트를 고치는 저장(원본, 설정, 템플릿, 자산)과 재조정 | 조직의 공유 잠금 → 그 프로젝트의 줄 `FOR UPDATE` |
| 프리셋과 글꼴의 저장, 삭제 | 조직의 배타 잠금 → 쓰는 프로젝트의 줄(이름순) |
| 생성 결과의 기록 | 그 프로젝트의 줄 `FOR UPDATE` |
| 작업 꺼내기 | 그 작업의 줄 `FOR UPDATE SKIP LOCKED` |

- 조직의 잠금은 트랜잭션이 끝나면 풀리는 `pg_advisory_xact_lock` 이다. 프리셋은 새로 만들 때 잠글 줄이 없어 줄 잠금으로는 모자란다.
- **잠근 뒤에 읽는다.** 프리셋 목록과 글꼴의 해시는 지금 트랜잭션 밖에서 읽는 자리가 있다(`routes/common.ts` 의 `reconcileDeps`). 모두 안으로 옮긴다.
- 프로젝트를 확인한 뒤 그사이 지워졌으면 외래 키 오류로 500 이 난다. 쓰는 쪽은 줄을 잠글 때 없으면 404 로 답한다.

### 작업 줄 [앱]

core 의 작업 큐가 아직 없으므로 지금의 `jobs` 테이블과 `JobQueue` 를 PostgreSQL 로 옮긴다. 새 라이브러리는 들이지 않는다. core 의 큐(pg-boss)가 나오면 바꾼다는 것을 코드에 적는다.

- **꺼내기:** 모든 조직에서 가장 오래된 `queued` 하나를 `FOR UPDATE SKIP LOCKED` 로 골라 `running` 으로 바꾸고 바로 커밋한다. 조직을 가로지르는 일이라 `withSystem` 을 쓴다.
- **돌리기:** 꺼낸 줄의 `org_id` 로 `Tenant` 를 만들고, 그 뒤의 읽기와 기록은 모두 그 안에서 한다. 그림을 만드는 동안에는 연결을 쥐지 않는다. 그래서 `MINTAGE_WORKERS=8` 이어도 풀이 마르지 않는다.
- **`withSystem` 을 쓰는 자리는 셋뿐이다.** 작업 꺼내기, 끊긴 작업 되돌리기, 뜰 때 재조정할 프로젝트의 목록. 한 파일(`apps/server/src/system.ts`)에 모으고, 다른 파일이 부르면 실패하는 시험을 둔다.
- **서버는 한 번에 한 프로세스만 돈다(ADR-0010 「조직 폴더는 한 프로세스만 쓴다」).** 뜰 때 전용 연결로 세션 advisory lock 을 잡는다. 앞 프로세스가 끝나기를 60초까지 기다리고, 못 잡으면 까닭을 말하고 끝난다. 프로세스가 죽으면 저절로 풀린다. 이 연결이 끊기면 새 작업을 꺼내지 않고 다시 잡는다.

도중에 꺼졌을 때

| 경우 | 동작 |
| --- | --- |
| 정상 종료(SIGTERM) | 지금과 같다. 새로 꺼내지 않고 도는 작업을 끝낸다. `stop_grace_period` 를 30초로 늘린다 |
| 강제 종료, 서버가 죽음 | 다음에 뜰 때 잠금을 잡은 뒤 `running` 을 모두 `queued` 로 되돌려 다시 돈다. 결과는 결정적이라 두 번 만들어도 같다 |
| 도는 동안 DB 가 끊김 | 결과를 기록하지 못한 작업이 `running` 으로 남는다. 지금은 재시작해야 풀린다. 5초마다 도는 확인이 **자기가 돌리고 있지 않은 `running`** 을 `queued` 로 되돌리게 한다 |
| 늦게 도착한 옛 결과 | 기록할 때 지문, `running`, 시도 횟수(`attempts`)가 꺼낼 때와 같은지 본다. 다르면 버린다 |

되풀이해서 서버를 죽이는 작업의 횟수 제한은 넣지 않는다. 지금도 없고, 실패로 닫으면 입력을 바꾸기 전에는 다시 돌릴 길이 없다. core 의 큐로 옮길 때 정한다.

### 나눠 쓰는 것의 주인 [앱]

| 나눠 쓰는 것 | 주인 | 뜻 |
| --- | --- | --- |
| 올린 글꼴, 사용자 프리셋(`custom/<이름>`) | **조직** | 같은 조직의 모든 프로젝트가 쓴다. 다른 조직은 같은 이름을 따로 가진다. 고치면 그 조직의 프로젝트만 재조정한다 |
| 내장 프리셋, 내장 템플릿, 번들 글꼴 | 없음(코드) | 모든 조직이 같은 것을 읽는다 |
| 「모든 프로젝트」 토큰 | 조직 | 그 조직의 모든 프로젝트다. 서버의 모든 조직이 아니다 |
| 관리 토큰과 웹 세션 | 서버 | 조직이 하나인 동안 기본 조직의 모든 것을 한다. 바꾸지 않는다 |
| `GET /blobs/{hash}` | 조직 | 그 조직의 폴더에서만 찾는다 |

글꼴 캐시(`fontCache`)는 하나뿐이고 열쇠에 조직이 없다. 조직 ID 를 열쇠에 넣는다.

토큰의 확인은 **기본 조직의 `run` 안에서** 해시로 찾는다. 조직이 하나라 이것으로 충분하고, 토큰 테이블을 RLS 에서 빼지 않아도 된다. 조직이 여럿이 될 때는 core 의 `api-tokens` 가 대신한다.

### blob 폴더 [공통 규칙, 안쪽 구조는 앱]

```text
<DATA_DIR>/orgs/<orgId>/blobs/sha256/<2자>/<2자>/<해시>
```

본보기의 이미지 폴더와 같은 방식을 그대로 쓸 수 있다. 두 저장소 모두 내용의 해시가 이름이고, 임시 파일에 쓴 뒤 이름을 바꿔 넣으며, 있는 파일을 고치지 않는다.

- `BlobStore` 를 바로 만들지 않고 `blobs.forOrg(orgId)` 로만 얻는다. UUID 가 아니면 던진다. core 의 `storage.forTenant(ctx)` 가 나오면 바꿔 끼운다.
- **같은 조직의 프로젝트끼리는 지금처럼 한 파일을 나눠 쓴다. 조직끼리는 나누지 않는다.** 나누면 이런 위험이 있다.
  - 조직을 지울 때 남이 쓰는 파일을 지우거나, 아무도 쓰지 않는 파일을 못 지운다. 조직을 가로질러 세는 일이 생긴다.
  - 이미 있는 파일은 쓰기를 건너뛰므로, 올리는 데 걸린 시간으로 남이 그 그림을 가졌는지 짐작할 수 있다.
  - 조직마다의 사용량과 내보내기가 맞지 않는다.
  - 대가는 조직 수만큼의 디스크다. 지금은 조직이 하나라 0 이다.
- 옛 자리에서 새 자리로 **하드 링크**를 만든다. 용량이 늘지 않고 옛 폴더가 그대로 남아 0.1.0 으로 되돌릴 수 있다. 하드 링크가 안 되는 파일 시스템이면 남은 공간을 보고 복사하고, 모자라면 아무것도 하지 않고 멈춘다.

### SQLite 를 PostgreSQL 로 옮기기 [앱]

**`migrate` 하나가 다 한다.** core 마이그레이션, 서비스 마이그레이션, blob 잇기, SQLite 옮기기의 순서다. compose 에서는 `docker compose up -d` 한 번이다. 마이그레이션 훅의 `pending` 이 옮기지 않은 SQLite 도 세므로, 옮기기 전에는 서버가 뜨지 않는다.

옮기는 순서

1. `<DATA_DIR>/mintage.sqlite` 와 `-wal` 을 임시 폴더에 복사해 **사본을 연다.** 원본은 읽기만 한다. 강제로 꺼진 서버의 `-wal` 에만 남은 저장도 사본에서 읽힌다.
2. **먼저 다 살핀다.** 하나라도 걸리면 PostgreSQL 에 쓰지 않고 모두 말한 뒤 멈춘다.
   - 스키마 판이 1 이고 모든 테이블과 열이 0.1.0 과 같은가. **0.1.0 전에 만든 개발용 DB 도 판이 1 이라 열까지 견준다.**
   - `foreign_key_check` 가 비었는가. 시각이 올바른가. PostgreSQL 이 담지 못하는 글자(NUL)가 없는가.
   - PostgreSQL 의 조직 테이블이 비었는가.
3. `sessions`, `meta`, 순번의 시작값을 넣는다. 다시 해도 되는 것들이다. 이 덕분에 웹에 다시 로그인하지 않아도 된다.
4. 한 트랜잭션(`withTenant`, 기본 조직)에서 10개 테이블을 넣고, **그 안에서 다시 읽어 견준 뒤** `sqlite_import` 에 기록하고 커밋한다. 다르면 모두 되돌린다.
5. `<DATA_DIR>/sqlite-import.json` 을 남긴다.

견주는 방법

- **테이블마다 줄 수와 내용의 해시**를 두 DB 에서 같은 방법으로 셈해 견준다. 줄은 키 순서로, 값은 같은 꼴의 글자로 바꿔 SHA-256 을 낸다. 표로 찍고 `sqlite_import` 에도 남긴다.
- DB 가 가리키는 blob 이 새 폴더에 모두 있는지 본다. 옛 폴더에도 없던 것은 이번에 잃은 것이 아니므로 경고만 하고 목록을 낸다.
- **서버를 처음 띄웠을 때 재조정이 넣는 작업이 0개여야 한다.** 지문은 원본, 템플릿, 프리셋, 글꼴의 해시에서 나오므로 하나라도 잘못 옮겨지면 작업이 생긴다.
- 손으로 부르는 명령을 둔다. `mintage-server sqlite check` 는 2번만 하고 아무것도 쓰지 않는다. `mintage-server sqlite compare --blobs` 는 옮긴 직후에 다시 견주고 blob 의 내용까지 해시로 확인한다. 서버가 뜬 뒤에는 값이 달라지는 것이 정상이다.

잘못 쓰는 것을 막는 장치

| 일어날 수 있는 일 | 막는 법 |
| --- | --- |
| 옮기는 동안이나 그 뒤에 옛 서버가 SQLite 에 더 썼다 | 끝날 때와 새 서버가 뜰 때 원본이 옮긴 때와 같은지 본다. 내용이 다르면 뜨지 않고 다시 옮기는 법을 말한다 |
| 0.1.0 으로 되돌려 쓰다가 다시 올렸다 | 위와 같다. 조용히 옛 PostgreSQL 자료로 뜨지 않는다 |
| 몇 달 뒤 PostgreSQL 볼륨을 잃어 빈 DB 로 떴다 | `sqlite-import.json` 이 있는데 DB 에 기록이 없으면 옮기지 않고 멈춘다. 옛 SQLite 를 지금 자료인 듯 되살리지 않는다 |
| 옮기다가 꺼졌다 | 조직 테이블은 한 트랜잭션이라 반만 남지 않는다. 다시 돌린다 |

SQLite 를 읽는 코드는 `apps/server/src/sqlite-import/` 에만 두고 1.0.0 에서 지운다. 0.x 어느 버전으로든 0.1.0 에서 바로 올릴 수 있다. 옛 파일은 어떤 명령도 지우지 않는다.

### 새 주소와 옛 주소 [공통]

조직 데이터 39개를 `/api/v1/orgs/{orgSlug}/…` 에 두고 뒷부분은 지금과 같게 한다. 쓰는 이름(`projects`, `fonts`, `presets`, `templates`, `blobs`)은 core 예약 이름과 겹치지 않는다. **로그인 3개와 토큰 3개는 지금 주소와 모양을 그대로 둔다.** core 의 `auth`, `api-tokens` 가 대신할 것이다.

| | 새 주소 | 옛 주소 |
| --- | --- | --- |
| 하나 | 객체 그대로 | 객체 그대로(같다) |
| 목록(10개) | `{ "data": […], "nextCursor": … }` | 배열 |
| 오류 | `application/problem+json` | `{ "error": { code, message, issues } }` |
| 헤더 | | `Deprecation`, `Link: …; rel="successor-version"` |

- 같은 라우트 함수를 두 앞부분에 등록한다. 목록과 오류는 `apps/server/src/http/shape.ts` 의 도우미만 만들고, 그 도우미가 어느 앞부분인지 보고 모양을 고른다. 오류를 직접 쓰는 네 자리(`version_conflict`, `template_in_use`, `preset_in_use`, `preset_breaks_config`)도 이 도우미로 옮긴다.
- 옛 주소는 언제나 기본 조직이다.
- **계속 쌓이는 목록 넷(설정 판, 템플릿 판, 원본 판, 자산)은 새 주소에서 처음부터 나눠 준다.** 기본 50, 최대 200. 웹은 끝까지 따라가 지금과 같은 화면을 보인다. 나머지 여섯은 늘 `nextCursor: null` 이다.
- 옛 `GET /api/v1/health` 는 그대로 둔다. `api: 1` 도 바꾸지 않는다. 바꾸면 CLI 0.1.0 이 모든 명령에서 멈춘다.

오류 코드는 이렇게 옮긴다. 나머지(`version_conflict`, `precondition_required`, `forbidden_project`, `csrf`, `confirm_mismatch`, `invalid_config`, `invalid_preset`, `invalid_template`, `invalid_sources`, `invalid_combo`, `preset_breaks_config`, `preset_in_use`, `template_in_use`, `missing_glyph`, `render_failed`, `render_timeout`, `payload_too_large`, `unsupported_media`, `method_not_allowed`)는 상태와 이름을 그대로 쓴다.

| 옛 코드 | 새 코드 |
| --- | --- |
| 400 `invalid_request` | 400 `validation_failed` |
| 401 `unauthorized` | 401 `unauthenticated` |
| 403 `forbidden` | 403 `permission_denied` |
| 503 `busy` | 503 `unavailable`, `reason: "busy"` |
| 500 `internal` | 500 `internal_error` |
| `http_error` | `bad_request` |

지금의 한국어 문구는 `userMessage` 에 싣는다. 칸마다의 문구(`issues`)는 `errors[]` 에 자리가 없다. `errors[].message` 는 영어여야 하기 때문이다. 그때까지 확장 필드 `issues` 에 지금 모양 그대로 싣는다(「sillplate 에 필요한 것」).

### 조직 확인을 빠뜨리지 않게 하기 [Hono 공통]

Hono 에서는 조직 전체에 미들웨어를 걸 수 없어 리소스마다 건다. 빠뜨리면 아무 말 없이 열린다. **빠뜨리면 열리는 것이 아니라 실패하게 만들고, 시험으로 한 번 더 잡는다.**

1. **조직 데이터에 닿는 길이 `c.get('tenant')` 하나다.** 이것을 넣는 것은 조직 확인 미들웨어와 옛 주소의 기본 조직 미들웨어뿐이다. 빠뜨린 라우트는 `tenant` 가 없어 500 이 된다. 앱 전체의 의존성(`deps`)에서 풀과 `BlobStore` 를 뺀다.
2. **리소스는 `orgResource(이름, 라우트)` 로만 만든다.** 이 함수가 로그인 확인, 조직 확인을 차례로 건 서브앱을 돌려준다. 로그인하지 않으면 slug 와 상관없이 401, `default` 가 아니면 404 다.
3. **시험이 `app.routes` 에서 새 주소의 라우트를 모두 뽑아 하나씩 부른다.**
   - `default` 에 실제로 있는 프로젝트, 글꼴, 프리셋을 `other` 로 부르면 모두 404 `not_found` 이고, 없는 리소스의 404 와 본문이 같다(`requestId` 제외).
   - 토큰 없이 부르면 모두 401 이다.
   - 라우트 수가 39 이고 옛 주소의 것과 짝이 맞는다. 새 라우트를 한쪽에만 더하면 실패한다. 0개를 뽑고 통과하는 일도 막는다.
4. **시험이 스스로 잡아내는지 본다.** 미들웨어를 일부러 뺀 앱을 만들어 위 시험이 실패하는지 확인한다.
5. 라우트를 다 붙인 뒤 `checkRoutes(app)` 로 예약 경로를 검사한다.

### 설정에서 다르게 하는 것

- **`TRUST_PROXY` 는 넣지 않고 `MINTAGE_TRUST_PROXY` 를 그대로 쓴다. [Hono 공통]** core 의 값은 프록시의 주소 목록이고 지금 값은 켬과 끔이라 별칭으로 이을 수 없다. `1` 을 넘기면 주소가 아니라며 뜨지 않는다. Hono 에는 이 목록을 읽어 줄 곳도 없어, 넣으면 적어도 아무 효과가 없는 변수가 된다. `coreBase.omit({ TRUST_PROXY: true })` 로 뺀다.
- **`SECRET_ENCRYPTION_KEYS` 는 아직 넣지 않는다. [공통]** 원문이 다시 필요한 값을 DB 에 저장하지 않는다. 넣으면 쓰지 않는 필수 변수가 생긴다.
- **`DEPLOYMENT_MODE=cloud` 면 뜨지 않는다. [공통]** 조직 기능 없이 클라우드로 띄우면 모든 고객이 기본 조직 하나에 모인다.
- **루트의 `.env.example` 은 손으로 쓴 채 둔다.** compose 가 채우는 값의 목록이라 앱의 스키마와 다르다. 컨테이너 없이 띄울 때의 예시(`apps/server/.env.example`)와 `docs/guides/configuration.md` 를 스키마에서 만든다. compose 가 넘기는 이름이 스키마에 모두 있는지는 시험으로 본다.

### CLI 의 호환 [CLI 가 있는 저장소 공통]

| | 0.1.0 서버 | 0.2.0 서버 |
| --- | --- | --- |
| 0.1.0 CLI | 된다 | 된다. 옛 주소를 쓴다 |
| 0.2.0 CLI | 안 된다. 서버를 올리라고 말한다 | 된다. 새 주소를 쓴다 |

- 새 서버의 `health` 에 `orgPaths: true` 를 더한다. 새 CLI 는 이것이 없으면 지금의 「the server is older; upgrade the server」 로 멈춘다. 0.1.0 CLI 는 모르는 값을 무시한다.
- **서버를 먼저 올리고 CLI 를 나중에 낸다.** npm 은 누구나 언제든 최신을 받으므로, 서버 배포 문서가 나간 뒤에 태그를 민다.
- `mintage.json`, `mintage-lock.json`, `credentials.json`, 명령과 종료 코드는 바뀌지 않는다.
- CLI 는 `@sillplate/*` 를 가져오지 않는다. 묶음에 `commander` 와 `zod` 만 들 수 있게 하는 지금의 검사가 이것을 지킨다.

### 이미지와 compose

- 서비스는 셋이다. `postgres` → `migrate`(한 번 돌고 끝남) → `mintage`. **앱의 서비스 이름은 `app` 이 아니라 `mintage` 로 남긴다.** 서버에만 있는 override 파일이 이 이름을 가리킨다.
- 컨테이너 포트는 3000 이다. 프록시가 컨테이너의 8080 을 가리키고 있으면 함께 바꾼다. 같은 때에 바꿀 수 없으면 override 에서 `PORT: 8080` 을 주면 옛 포트로 뜬다. 상태 확인은 `PORT` 를 읽는다.
- `PUBLIC_URL` 이 없으면 `MINTAGE_PUBLIC_URL` 을 쓴다. 비밀번호는 주소에 넣지 않고 `PGPASSWORD` 로 넘긴다.
- PostgreSQL 은 17 이다. 본보기와 같다. 시험은 `@sillplate/testing` 이 띄우는 16 에서, 이미지 확인은 17 에서 돌아 두 판을 다 본다. DB 는 이름 있는 볼륨이다.
- `migrate` 와 `mintage` 가 모두 `/data` 를 붙인다. 하나는 옮기고 하나는 blob 을 읽는다.
- 묶지 않고 소스를 돌리는 지금의 방식, `pull_policy: build`, UID 1000 은 그대로다. Helm 은 넣지 않는다.
- 서버 명령의 이름은 `mintage-server` 다. `mintage` 는 사용자가 까는 CLI 다.

## 단계

단계마다 `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` 를 통과하고 따로 커밋한다. 실행된 시험 수를 함께 적는다. 지금 시험 파일에 적힌 `test`, `it` 은 737개다(core 211, server 217, cli 131, web 178). 소스에서 센 정의의 수이고 돌려 본 수가 아니다.

> **`main` 에는 10단계까지 끝난 뒤 한 번에 병합한다.** 5단계부터 서버는 PostgreSQL 이 있어야 뜨는데 compose 는 10단계에서 바뀐다. `main` 을 따라 배포하는 서버가 있으면 중간 병합이 곧 장애다.

옛 주소를 부르는 지금의 API 시험은 기대값을 고치지 않고 남긴다. **CLI 0.1.0 과의 계약이 그대로인지 보는 시험이 된다.** 바꾸는 것은 DB 를 준비하는 부분뿐이다.

### 0. 0.1.0 의 표본 [공통]

- **하는 일:** 바꾸기 전에 0.1.0 서버로 지어낸 자료를 만들어 `mintage.sqlite` 와 `blobs/` 를 남긴다. 두 프로젝트가 나눠 쓰는 그림, 올린 글꼴, 쓰이는 프리셋, 되돌린 템플릿, 폐기한 토큰, 실패한 산출물, `queued` 와 `running` 작업, `-` 와 대문자가 섞인 이름, 같은 시각에 올린 원본을 담는다. `-wal` 이 남은 것과 열이 빠진 옛 개발용 DB 도 만든다. 서버 주소를 받아 핵심 루프(프로젝트 만들기, 올리기, 설정, 생성, 받기)를 도는 스크립트를 쓴다.
- **파일:** `apps/server/test/fixtures/0.1.0/`, `scripts/make-fixture.mjs`, `scripts/core-loop.mjs`(모두 새 파일)
- **위험:** 뒤로 미루면 옛 스키마의 표본을 다시 만들기 번거롭다. 운영 자료를 쓰지 않는다.
- **검증:** 표본으로 0.1.0 서버가 뜨고 루프가 끝까지 돈다. npm 에서 받은 CLI 0.1.0 으로도 돈다.

### 1. 설정 [공통]

- **하는 일:** `loadConfig` 를 `@sillplate/config` 로 바꾼다. `MINTAGE_PUBLIC_URL` 을 별칭으로 받는다.
- **파일:** `apps/server/src/config.ts`, `apps/server/src/app.ts`, `apps/server/src/main.ts`, `apps/server/src/auth.ts`, `apps/server/src/routes/session.ts`, `apps/server/src/routes/llms.ts`, `apps/server/package.json`, `scripts/gen-config.ts`, `apps/server/.env.example`, `docs/guides/configuration.md`(셋 다 새 파일), `apps/server/test/config.test.ts`, `package.json`, `pnpm-lock.yaml`
- **위험:** 지금 뜨던 설정이 안 뜨는 것. 특히 `MINTAGE_TRUST_PROXY=1`, 끝에 `/` 가 붙은 주소, 빈 값.
- **검증:** 옛 이름만으로 뜨고 경고가 남는다. 틀린 값 여럿이 한 번에 나온다. `config check` 가 관리 토큰을 가린다. 문서를 다시 만들어도 차이가 없다. `pnpm why @sillplate/config` 가 한 벌이다.

### 2. PostgreSQL 스키마와 서버 명령 [공통, 테이블은 앱]

- **하는 일:** `0001-init` 과 `runMigrations` 훅, `mintage-server` 의 `serve`, `migrate`, `migrate status`, `config check`. 시험용 DB 를 준비한다. 이 단계의 `serve` 는 아직 SQLite 를 쓴다.
- **시험용 DB:** 컨테이너를 한 번만 띄워 마이그레이션한 본을 만들고, 시험마다 `CREATE DATABASE … TEMPLATE` 으로 복제한다. 앱 로그인도 본에 한 번 만들어 함께 쓴다. `TEST_DATABASE_URL` 이 있으면 컨테이너를 띄우지 않는다. core 와 웹의 시험은 DB 없이 돌게 vitest 프로젝트를 나눈다.
- **파일:** `apps/server/src/cli.ts`, `apps/server/src/instrument.ts`, `apps/server/src/pg/client.ts`, `apps/server/src/pg/migrate.ts`, `apps/server/src/pg/types.ts`, `apps/server/src/pg/migrations/0001-init.ts`, `apps/server/test/global-setup.ts`, `apps/server/test/migrate.test.ts`, `apps/server/test/cli.test.ts`, `docker/dev/compose.yaml`(모두 새 파일), `apps/server/package.json`, `vitest.config.ts`, `package.json`
- **위험:** `pnpm test` 와 pre-push 훅에 Docker 가 필요해진다. 시험 시간이 는다. 첫 `migrate` 의 로그인이 DB 모드를 굳힌다.
- **검증:** 빈 DB 에서 `migrate` 가 되고 두 번째는 할 일이 없다. `roles` 와 `single` 에서 다 된다. 밀린 것이 있으면 앱이 시작을 거부한다. 「격리 시험」 의 테이블 시험이 통과한다. 앞뒤 `pnpm test` 의 시간을 잰다.

### 3. SQLite 옮기기 [앱]

- **하는 일:** 「SQLite 를 PostgreSQL 로 옮기기」 의 살피기, 옮기기, 견주기와 `sqlite check`, `sqlite compare`. blob 잇기는 6단계에서 더한다.
- **파일:** `apps/server/src/sqlite-import/`(새 폴더. 0.1.0 의 `schema.sql` 사본을 함께 둔다), `apps/server/src/pg/migrate.ts`, `apps/server/src/cli.ts`, 새 `apps/server/test/sqlite-import.test.ts`
- **위험:** 오류 없이 값이 조금 다르게 옮겨지는 것. 시각, NULL 과 빈 글자, 정렬, 큰 JSON 이 의심할 자리다.
- **검증:** 표본의 테이블마다 줄 수와 해시가 같다. **한 줄을 일부러 바꾸면 견주기가 실패하고 PostgreSQL 이 빈 채로 남는다.** `-wal` 만의 저장이 옮겨진다. 열이 빠진 DB, NUL 이 든 이름, 비어 있지 않은 PostgreSQL 에서 까닭을 말하고 멈춘다. 옮긴 뒤 원본 파일의 해시가 앞과 같다. 도중에 끊고 다시 돌려도 된다. 두 모드에서 다 된다.

### 4. 저장 계층 [공통 모양, 양은 앱]

- **하는 일:** `repo/` 를 Kysely 와 `Tenant` 로 다시 쓴다. 옛 것 옆에 새로 만들어 이 단계까지는 서버가 그대로 돈다.
- **파일:** `apps/server/src/tenant.ts`, `apps/server/src/system.ts`, `apps/server/src/pg/repo/`(모두 새 파일), 새 `apps/server/test/repo.test.ts`, 새 `apps/server/test/isolation.test.ts`
- **위험:** SQLite 와 PostgreSQL 의 차이. 여러 인자의 `MAX`, `INSERT OR IGNORE`, `json_each`, `rowid`, `COUNT` 와 `bigint` 가 글자로 오는 것.
- **검증:** 표본을 옮긴 DB 에서 옛 함수와 새 함수의 결과가 모두 같은지 한 시험으로 견준다. 목록의 순서까지 본다. 이 시험은 옛 함수를 지우는 5단계에서 함께 없앤다. 「격리 시험」 의 저장 계층 부분이 통과한다.

### 5. 서버를 PostgreSQL 로 [앱]

- **하는 일:** 라우트, 재조정, 렌더 입력, 작업 줄을 새 저장 계층과 잠금으로 바꾸고 `node:sqlite` 를 `sqlite-import/` 밖에서 없앤다. 한 프로세스 잠금을 넣는다.
- **파일:** `apps/server/src/reconcile.ts`, `apps/server/src/render-input.ts`, `apps/server/src/worker.ts`, `apps/server/src/auth.ts`, `apps/server/src/main.ts`, `apps/server/src/app.ts`, `apps/server/src/routes/`(`health.ts`, `llms.ts` 밖의 모두), `apps/server/src/testing.ts`, `apps/server/src/db.ts`, `apps/server/src/schema.sql`, `apps/server/src/repo/`(셋 다 지운다), 새 `apps/server/src/server-lock.ts`, `apps/server/test/`(DB 준비), `apps/cli/test/helpers/server.ts`, 새 `apps/server/test/concurrency.test.ts`
- **위험:** 가장 크다.
  - 동기일 때 저절로 막히던 겹침이 드러나는 것. `await` 를 빠뜨려 트랜잭션 밖에서 도는 질의도 같다.
  - 잠그는 순서가 어긋나 교착이 나는 것.
  - 요청마다 왕복이 느는 것. 로그인 확인, 프로젝트 확인, 본문이 각각 트랜잭션이다.
- **검증:** 지금의 서버와 CLI 시험이 기대값을 고친 것 없이 모두 통과한다. 앱 로그인으로 돈다. 같은 판에 두 저장을 함께 보내면 하나는 412 다. 프리셋을 지우는 것과 그것을 쓰는 설정 저장을 함께 보내 어긋난 상태가 남지 않는지 본다. 작업 도중에 프로세스를 죽이거나 DB 를 끊었다 이어도 산출물이 `pending` 에 머물지 않는다. 두 번째 서버는 뜨지 않는다. **표본을 옮긴 뒤 처음 뜰 때 재조정이 넣는 작업이 0개다**(표본에 원래 밀려 있던 것 제외).

### 6. blob 폴더 [공통 규칙]

- **하는 일:** `blobs.forOrg(orgId)` 와 새 폴더. `migrate` 가 옛 폴더를 하드 링크로 잇는다.
- **파일:** `apps/server/src/blobs.ts`, 새 `apps/server/src/blobs-relocate.ts`, `apps/server/src/pg/migrate.ts`, `apps/server/src/cli.ts`, `apps/server/src/render-input.ts`, `apps/server/src/worker.ts`, `apps/server/src/routes/`, `apps/server/test/blobs.test.ts`, 새 `apps/server/test/blobs-relocate.test.ts`
- **위험:** 옮기다 멈추거나 디스크가 차는 것. 옛 폴더를 지우지 않으므로 잃는 것은 없다.
- **검증:** 표본의 모든 blob 이 새 자리에서 읽히고 해시가 이름과 같다. 끊고 다시 돌려도 된다. 하드 링크가 안 되는 경우와 공간이 모자란 경우를 흉내 낸다. 조직 A 의 저장소로 조직 B 의 해시를 읽으면 없다. 임시 파일(`.tmp`)은 잇지 않는다.

### 7. 상태 확인과 공개 설정 [공통]

- **하는 일:** `mountCore` 로 `/health`, `/ready`, `/api/config`, 요청 ID 를 넣는다. `/ready` 는 서비스 마이그레이션도 본다. 로그를 `@sillplate/telemetry` 로 바꾼다.
- **파일:** `apps/server/src/app.ts`, `apps/server/src/main.ts`, `apps/server/src/web.ts`, `apps/server/src/cli.ts`, `apps/server/test/health.test.ts`, `apps/server/test/web.test.ts`
- **위험:** `mountCore` 의 오류 처리기가 옛 주소의 오류 모양까지 바꾸는 것. 옛 주소의 서브앱에는 자기 `onError` 를 달고, 404 는 주소를 보고 모양을 고른다.
- **검증:** DB 가 멈추면 `/ready` 가 몇 초 안에 503 이고 `/health` 는 200 이다. 옛 주소의 404 와 500 이 지금 모양 그대로다. `/api/v1/health` 의 답이 `api: 1` 을 지킨다. 화면 주소는 여전히 `index.html` 이다.

### 8. 새 API 주소 [공통, 표는 앱]

- **하는 일:** 「새 주소와 옛 주소」 와 「조직 확인을 빠뜨리지 않게 하기」.
- **파일:** `apps/server/src/http/shape.ts`, `apps/server/src/http/org.ts`(둘 다 새 파일), `apps/server/src/auth.ts`, `apps/server/src/app.ts`, `apps/server/src/routes/`, `packages/core/src/api.ts`, 새 `apps/server/test/orgs.test.ts`, 새 `apps/server/test/shape.test.ts`
- **위험:** 옛 답이 달라지는 것. `requireScope` 를 로그인 확인과 권한 확인으로 나누다 검사의 순서가 바뀌는 것.
- **검증:** 39개 라우트의 두 답을 옮기는 표대로 견준다. 조직 확인 시험 다섯 가지. 나눠 준 목록을 끝까지 따라가면 옛 목록과 같다. 옛 주소에 `Deprecation` 이 있다. `checkRoutes` 가 통과한다.

### 9. 웹, CLI, 안내 [앱]

- **하는 일:** 웹과 CLI 가 새 주소를 쓴다. `/llms.txt` 와 사용자 문서를 고친다.
- **파일:** `apps/web/src/api.ts`, `apps/web/src/queries.ts`, 오류 모양을 읽는 화면(`pages/Config.tsx`, `pages/Presets.tsx`, `pages/Templates.tsx`, `pages/Login.tsx`, `editor/state.ts`, `editor/EditorPage.tsx`), `apps/web/test/fake-api.tsx`, `apps/web/test/`, `apps/cli/src/client.ts`, `apps/cli/src/project.ts`, `apps/cli/src/commands/`, `apps/cli/test/`, `apps/server/src/llms.ts`, `docs/manual/en/`, `docs/manual/ko/`
- **위험:** 오류 본문의 자리(`body.error.issues`, `body.usedBy`, `body.version`)를 읽는 화면을 빠뜨리는 것. 가짜 API 로 도는 웹 시험은 서버와 어긋나도 통과한다.
- **검증:** `git grep` 으로 웹과 CLI 에 옛 조직 주소가 남지 않는다. 가짜 API 의 답 모양을 서버의 실제 답과 견준다. **npm 에서 받은 CLI 0.1.0 을 새 서버에 붙여 모든 명령을 돌린다.** 새 CLI 가 0.1.0 서버에서 서버를 올리라고 말한다. `pnpm release:pack` 이 통과한다.

### 10. 이미지, compose, CI, 배포 문서 [공통]

- **하는 일:** 「이미지와 compose」, CI 에 이미지 확인 잡, 백업과 옮기기의 안내.
- **파일:** `Dockerfile`, `.dockerignore`, `compose.yaml`, `.env.example`, `.github/workflows/ci.yml`, `docs/guides/deploy.md`(「0.1.0 이전에 만든 개발용 데이터」 절을 지운다), 새 `docs/guides/tenancy.md`, 새 `docs/ops/postgres-cutover.md`(끝나면 지운다), `docs/ops/followups.md`, `docs/manual/en/how-to/deploy-server.md`, `docs/manual/en/configuration.md`, `docs/manual/en/troubleshooting.md` 와 그 한국어판, `README.md`, `README.ko.md`, `CHANGELOG.md`, `.ruler/90-reference.md`, `apps/server/package.json`, `apps/cli/package.json`
- **위험:** override 파일이 있는 서버에서 앱이 `postgres` 를 못 찾는 것(「Komodo 로 올린 서버에서 바꿀 것」). 텔레메트리의 의존성으로 이미지가 커지는 것.
- **검증**
  - 빈 폴더에서 `up -d --wait` 뒤 `/health`, `/ready`, `/api/config` 가 200 이고 루프가 끝까지 돈다.
  - **0.1.0 이미지로 표본을 띄운 폴더에 새 compose 를 올려 업그레이드하고, 0.1.0 으로 되돌리고, 다시 올린다.** 「지금의 데이터를 옮기고 되돌리기」 의 명령을 그대로 친다.
  - 옛 `.env`(`MINTAGE_PUBLIC_URL` 만 있는 것)에 `POSTGRES_PASSWORD` 만 더해도 뜬다. 프록시 네트워크만 있는 override 를 흉내 내 문서의 고친 파일로 뜨는지 본다.
  - 비밀번호에 `@`, `/`, `:`, `$` 가 있어도 된다. 프로세스가 UID 1000 이다. 앱 전용 DB 로그인으로도 루프가 돈다. amd64 와 arm64 를 빌드한다.

**여기까지가 0.2.0 이다.** 바뀐 환경 변수와 API, 적용 절차, 남은 일을 CHANGELOG 에 정리한다.

## 격리 시험 [공통]

- **정책 없는 테이블 찾기:** `public` 에서 `org_id` 가 있는데 RLS, `FORCE`, `tenant_isolation` 가운데 하나라도 없는 테이블이 있으면 실패한다.
- **분류하지 않은 테이블 찾기:** `org_id` 가 없는 테이블은 허용 목록(`sessions`, `meta`, `sqlite_import`, Kysely 의 기록 둘)에 있어야 한다.
- **조직 A 에서 조직 B 를 건드리기:** 10개 테이블마다 읽기, 고치기, 지우기는 0줄이고 넣기와 조직 옮기기는 거절된다. 목록은 DB 에서 읽어 새 테이블이 저절로 들어온다.
- **다른 조직의 프로젝트를 가리키기:** 외래 키가 거절한다.
- **두 모드:** `roles` 와 `single` 에서 모두 돌린다.
- **나눠 쓰는 것:** 조직 둘이 같은 이름의 프리셋과 글꼴을 가져도 섞이지 않고, 한쪽을 고쳐도 다른 쪽에 작업이 생기지 않는다.
- **작업:** 조직 둘의 작업을 함께 돌려 각자의 폴더와 테이블에만 결과가 남는지 본다.
- **blob:** 조직 A 의 저장소로 조직 B 의 해시를 읽으면 없다.
- **API:** 시험이 조직 확인을 바꿔 끼워 다른 조직으로 부르면 기본 조직의 프로젝트, 프리셋, 글꼴, blob 이 모두 404 다.

## 지금의 데이터를 옮기고 되돌리기

운영 자료는 이 작업에서 열지 않는다. 아래는 10단계의 `docs/ops/postgres-cutover.md` 로 옮겨 명령까지 적는다. 실제 적용은 사람이 한다.

### 옮기기

1. **서버를 멈춘다.** 옛 컨테이너가 남아 있으면 옮기는 동안 쓴 것을 잃는다.
2. `DATA_HOST_DIR` 전체를 다른 디스크에 복사한다. 하드 링크는 백업이 아니다.
3. `.env` 에 `POSTGRES_PASSWORD` 를 더하고 새 코드를 받는다.
4. (권장) `docker compose run --rm migrate sqlite check` 로 걸리는 것이 없는지 본다.
5. `docker compose up -d --build --wait` 를 돌린다. `migrate` 가 옮기고 견준 뒤 서버가 뜬다.
6. `migrate` 의 로그에서 테이블마다의 표를, 서버의 로그에서 재조정이 넣은 작업 수를 본다. `/ready`, 웹 로그인, 산출물 하나, `mintage status` 를 확인한다.

`migrate` 가 실패하면 서버는 뜨지 않는다. PostgreSQL 에는 반만 옮겨진 것이 없고 옛 파일은 그대로다. 까닭을 고치고 다시 올리거나 0.1.0 으로 돌아간다.

### 되돌리기

0.1.0 의 코드로 돌아가 다시 띄운다. 옛 `mintage.sqlite` 와 `blobs/` 가 제자리에 있어 **옮기기 직전의 상태로 바로 뜬다.** 이미지를 저장소 코드로 빌드하므로 옛 커밋을 가리키게 한다.

- **옮긴 뒤에 바꾼 것은 0.1.0 에 없다.** 새 원본, 설정, 템플릿, 토큰이 그렇다. PostgreSQL 볼륨은 지우지 않고 두면 다시 볼 수 있다. 원본과 산출물은 저장소에도 있어 CLI 로 다시 올리면 된다.
- 그래서 옮긴 직후에 확인하고, 되돌릴지는 그날 정한다.
- 되돌렸다가 다시 올릴 때는 PostgreSQL 의 볼륨과 `sqlite-import.json` 을 지우고 처음부터 옮긴다. 지우지 않으면 새 서버가 뜨지 않고 이 순서를 말한다. 볼륨을 지우기 전에 `pg_dump` 를 뜬다.

### 옮긴 뒤의 백업

`DATA_HOST_DIR` 만 복사하던 방법으로는 이제 모자란다. **DB 를 먼저 뜨고 폴더를 나중에 복사한다.** blob 은 지우지 않고 DB 보다 먼저 쓰이므로, 이 순서면 서버를 멈추지 않아도 덤프가 가리키는 파일이 모두 있다. 복원할 때는 역할 셋을 먼저 만든다(sillplate 서비스 시작 가이드 「백업과 복원」).

옛 `mintage.sqlite` 와 `blobs/` 는 새 버전이 자리 잡은 뒤 사람이 옮기거나 지운다. 하드 링크라 옛 `blobs/` 를 지워도 새 폴더의 파일은 남는다.

### Komodo 로 올린 서버에서 바꿀 것

서버의 실제 값은 보지 않았다. 아래는 이 저장소의 compose 와 `container-deploy` 규칙에서 나온 것이다.

| 순서 | 할 일 | 하지 않으면 |
| --- | --- | --- |
| 1 | `main` 에 병합하기 전에 Webhook 과 자동 갱신이 켜져 있는지 보고 끈다 | 준비 전에 배포가 돈다. `POSTGRES_PASSWORD` 가 없어 실패한다 |
| 2 | Komodo Variables 에 비밀번호를 Secret 으로 만들고 Stack Environment 에 `POSTGRES_PASSWORD=[[…]]` 를 더한다 | compose 가 시작하지 않는다 |
| 3 | Environment 의 `MINTAGE_PUBLIC_URL` 을 `PUBLIC_URL` 로 바꾼다. 급하지 않다 | 경고만 나온다. 1.0.0 에서 없어진다 |
| 4 | **override 파일에서 `mintage` 의 `networks` 를 바꿔 두었으면 `default` 도 목록에 넣는다** | 앱이 `postgres` 를 못 찾아 뜨지 않는다 |
| 5 | 프록시가 가리키는 컨테이너 포트를 8080 에서 3000 으로 바꾼다. 나중에 바꾸려면 override 에 `PORT: 8080` 을 준다 | 프록시가 502 를 낸다 |
| 6 | Stack 설정의 `ignore_services` 에 `migrate` 를 넣는다 | 할 일을 마치고 끝난 컨테이너 때문에 Stack 이 비정상으로 보일 수 있다 |
| 7 | Stack 을 멈추고, `DATA_HOST_DIR` 을 백업하고, Deploy 한다 | 옮기는 동안 쓴 것을 잃는다 |
| 8 | 위 「옮기기」 의 6번을 확인하고 1번에서 끈 것을 되돌린다 | |
| 9 | 며칠 뒤 앱 전용 DB 로그인으로 바꾼다. SQL 과 권한은 배포 문서에 적는다 | 앱이 슈퍼유저로 돌아 RLS 를 우회한다. 조직이 하나인 동안은 새는 것이 없다 |

- **Stack 의 이름을 바꾸지 않는다.** compose 프로젝트의 이름이 볼륨 이름의 앞부분이라, 바꾸면 빈 PostgreSQL 볼륨이 새로 생긴다. 이때 `sqlite-import.json` 이 옛 자료로 뜨는 것을 막는다.
- 되돌릴 때는 Stack 이 가리키는 커밋을 0.1.0 으로 두고 Deploy 한다. override 와 프록시 포트도 함께 되돌린다. `default` 네트워크는 남아 있어도 된다.

## 주인이 정할 것

추천안대로 가면 답을 기다리지 않고 구현할 수 있다. 운영 서버를 옮기기 전까지 정하면 된다.

**0.1.0 으로 되돌리면 옮긴 뒤에 바꾼 것을 잃는 것을 받아들일까?** 추천은 예다. PostgreSQL 에서 SQLite 로 되옮기는 도구를 만들면 잃지 않지만, 옮기는 도구만큼의 코드와 시험이 한 번의 사고를 위해 더 든다. 대신 옮긴 날에 확인을 끝내고, 원본은 저장소에서 다시 올린다.

## sillplate 에 필요한 것

막힌 것은 없다. 앞의 것이 급하다.

| # | 필요한 것 | 까닭 | 그때까지의 길 |
| --- | --- | --- | --- |
| 1 | ADR-0010 에 「다른 DB 에서 옮겨 오는 서비스」 | 「데이터가 있는 테이블을 바꾸는 순서」 는 PostgreSQL 에 이미 있는 테이블만 다룬다. 테이블이 새것이면 릴리스를 나누지 않고 처음부터 RLS 를 켜도 된다는 것이 적혀 있어야 한다 | 이 문서의 까닭을 따른다 |
| 2 | `errors[]` 의 칸마다 현지어를 실을 자리(예: `errors[].userMessage`) | 오류 하나에 칸이 여럿이면 `userMessage` 하나로 모자란다. `errors[].message` 는 영어다. 이 앱의 설정, 프리셋, 템플릿 오류가 모두 이 모양이다 | 확장 필드 `issues` |
| 3 | Hono 에서 `TRUST_PROXY` 로 클라이언트 IP 를 구하는 함수 | 검증은 core 가 하는데 읽는 것은 Fastify 뿐이다. Hono 앱은 저마다 헤더를 해석하게 된다. 틀리면 로그인 제한을 피할 수 있다 | `MINTAGE_TRUST_PROXY` 를 남긴다 |
| 4 | Hono 의 조직 리소스 도우미와, 조직 확인을 빠뜨린 라우트를 찾는 시험 도구 | 리소스마다 거는 것이 규칙이라 Hono 저장소마다 같은 함수와 시험을 만든다 | `orgResource` 와 시험을 직접 쓴다 |
| 5 | 한 프로세스만 돌게 하는 잠금 | ADR-0010 「조직 폴더는 한 프로세스만 쓴다」 가 요구하는데 도우미가 없다. 파일을 쓰는 서비스마다 필요하다 | 세션 advisory lock 을 직접 잡는다 |
| 6 | 앱 전용 DB 로그인을 compose 에서 만드는 길 | 지금은 사람이 SQL 을 쳐야 한다. 직접 설치하는 사람은 대개 하지 않는다 | 배포 문서에 SQL 을 적는다 |
| 7 | `createTestDatabase` 가 본 DB 를 복제하는 선택지 | 시험마다 DB 를 만드는 저장소에서 마이그레이션을 매번 돌리면 느리다 | SQL 로 직접 복제한다 |
| 8 | 작업 큐의 조직 규칙. 여러 조직에서 꺼낼 때의 순서와 공평함, 끊긴 작업의 횟수 제한 | 지금은 먼저 들어온 순서라 한 조직이 줄을 다 채울 수 있다 | 조직이 하나라 문제가 없다. core 의 큐를 만들 때 |

지침 서버의 `sillplate` 스택은 r49 기준으로 db 0.1.x 를 말한다. 0.2.0 이 나온 뒤 고칠 문장은 sillplate 쪽에 이미 정리돼 있어 여기 더할 것이 없다.

## 순서가 얽히는 다른 일

이 계획에 넣지 않지만 같은 파일을 건드린다.

- **화면 점검과 `@develma/ui` 갱신:** 9단계와 함께 하지 않는다. 9단계는 `api.ts`, `queries.ts` 와 오류를 읽는 화면 몇 곳만 고친다. 화면 일은 그 앞이나 뒤에 통째로 둔다.
- **스키마 그림을 그리는 도구의 적용:** 2단계 뒤에 한다. 그 전의 스키마는 SQLite 다.
- **다른 저장소가 이 서버를 쓰는 일:** 0.1.0 의 CLI 로 지금 시작해도 된다. 새 서버에서도 그대로 돈다.
- **sillplate 의 새 버전:** 1단계 전에 npm 에 있어야 한다. 0단계는 기다리지 않고 할 수 있다.
- **CLI 0.2.0 의 공개:** npm 의 Trusted Publishing 등록이 먼저다(`docs/guides/releasing.md` 「아직 남은 설정」).

## 나중에 사람이 확인할 것

- 운영 서버의 `mintage.sqlite` 가 0.1.0 의 스키마와 같은지. `sqlite check` 가 말해 준다. `docs/ops/followups.md` 에도 남아 있는 일이다.
- override 파일의 내용(네트워크, 포트, 볼륨), 프록시가 가리키는 포트, Webhook 과 자동 갱신이 켜져 있는지.
- `DATA_HOST_DIR` 의 파일 시스템에서 하드 링크가 되는지, 남은 공간.
- `/api/v1/health` 를 보는 감시가 있는지. DB 까지 보려면 `/ready` 로 바꾼다.
- 옛 주소를 직접 부르는 스크립트와 CI 가 어디에 있는지. 1.0.0 전에 옮긴다.
- 새 백업(`pg_dump` 와 폴더)을 실제로 한 번 복원해 보았는지.
- 1.0.0 을 언제 낼지. 옛 주소, `MINTAGE_PUBLIC_URL`, SQLite 를 읽는 코드가 그때 없어진다.

## 범위 밖으로 남는 일

sillplate 의 인증과 조직이 나온 뒤에 한다.

- `core.organization` 에 기본 조직을 넣고 `org_id` 에 외래 키를 건다.
- 관리 토큰 로그인을 없애고 `MINTAGE_ADMIN_TOKEN` 을 첫 관리자의 비밀번호로 한 번만 받는다(ADR-0007 「기존 관리자 토큰 방식에서 옮기기」). 관리 토큰으로 API 를 부르던 스크립트는 API 토큰으로 바꾼다.
- `tokens` 를 core 의 `api-tokens` 로 옮긴다. 지금 토큰에는 만든 사람이 없어 누구에게 묶을지 정해야 한다.
- `{orgSlug}` 를 실제 조직으로 풀고, 웹 주소와 `mintage.json` 에 조직을 더한다.
- `registerTenantData` 로 내보내기, 가져오기, 삭제, 사용량을 등록한다. 가리키는 줄이 없는 blob 을 걷는 기능도 그때 함께 만든다.
- 작업 줄을 core 의 큐로 바꾼다. 미리보기 렌더의 동시성도 조직마다 나눈다.

## 확인한 것과 추정한 것

**읽고 확인했다**

- 이 저장소의 서버 소스 전체, 스키마, CLI 의 주소와 오류 처리, 웹의 API 계층, 배포 파일, CI, 사용자 문서의 배포와 설정.
- sillplate `main` 의 ADR 0002, 0004, 0005, 0006, 0010, 0007 의 관리자 토큰 절, 서비스 시작 가이드, 템플릿, config, db, http, testing 의 소스. 지침 서버의 `sillplate` 스택(r49).
- 글꼴의 해시는 정렬한 뒤 지문에 들어가, 목록의 순서가 달라져도 지문이 바뀌지 않는 것(`packages/core/src/hash.ts`).
- `MINTAGE_TRUST_PROXY=1` 을 core 의 `TRUST_PROXY` 로 넘기면 거절되는 것(sillplate 의 `packages/config/src/trust-proxy.ts`).
- Komodo 의 Stack 설정에 `ignore_services` 가 있고 끝나는 초기화 컨테이너를 위한 것이라는 점([Komodo 문서](https://komo.do/docs/deploy/compose)의 검색 결과).

**작은 스크립트로 돌려 확인했다**

- SQLite 의 본체와 `-wal` 을 복사해 열면 `-wal` 에만 있는 저장이 읽히고 원본이 바뀌지 않는 것(Node 24.21.0).
- Hono 4.13.23 에서 리소스 서브앱의 미들웨어가 목록 주소(`/projects`)에도 걸리는 것, 서브앱의 `onError` 가 그 서브앱에만 쓰이는 것, `app.routes` 에서 등록한 주소를 모두 뽑을 수 있는 것.

**추정이다. 돌려 보지 않았고 해당 단계에서 확인한다**

- 옮기는 데 걸리는 시간과 자료의 크기(3단계에서 표본을 부풀려 잰다).
- 요청마다의 왕복이 화면과 CLI 의 속도에 주는 영향(5단계).
- 묶지 않은 소스에서 `--import` 진입점과 텔레메트리 훅이 도는 것(2, 7단계).
- `docker compose up` 이 옛 컨테이너를 언제 멈추는지. 그래서 먼저 멈추라고 적고, 원본이 바뀌었는지도 본다(10단계).
- 0.2.0 으로 나올 sillplate 패키지가 지금 `main` 의 소스와 같은 것.
- 운영 서버에 관한 모든 것. 접근하지 않았다.

## 구현하며 달라진 것

단계를 만들며 바꾼 것이다. 위의 본문과 다르면 여기가 맞다.

- **SQLite 를 옮기는 트랜잭션은 `withTenant` 가 아니라 `withSystem` 이다.** 세션과 서버의 상태 값까지 12개 테이블을 한 트랜잭션에 담는다. 그래야 하나라도 다를 때 PostgreSQL 이 정말로 빈 채로 남는다. 첫 마이그레이션이 `app_system` 에 필요한 권한을 준다.
- 그래서 `withSystem` 을 부르는 파일은 둘이다: `system.ts` 와 `sqlite-import/import.ts`. 시험이 이 목록을 지킨다.
- 원본이 바뀌었는지는 두 단계로 본다. 파일 바이트의 해시가 같으면 그대로고, 다르면 내용의 해시를 비교한다. 도구로 열어 보기만 한 것은 바뀐 것으로 치지 않는다.
- `mintage-server sqlite check` 는 PostgreSQL 에 연결하지 않는다. DB 를 준비하기 전에 미리 볼 수 있다. 가리키는 blob 이 없는 것도 이때 경고한다.
- 서버는 5단계까지 SQLite 로 돌므로 `DATABASE_URL` 없이도 뜬다. 옮기지 않았거나 SQLite 가 바뀌었을 때 시작을 막는 `assertMigrated` 는 만들어 시험했고, `serve` 가 부르는 것은 5단계다.
- 만료된 세션은 확인할 때마다가 아니라 로그인할 때 지운다. 확인은 읽기만 한다.
- `docs/ops/postgres-cutover.md` 는 3단계에서 만들었다. 맨 앞이 옮긴 날의 확인 목록과 백업의 순서다.

5~10단계

- **DB 로그인을 compose 가 만들고 권한까지 준다.** 앱이 처음부터 권한이 적은 `mintage_app` 으로 뜬다. 로그인은 둘이지만 비밀번호는 `POSTGRES_PASSWORD` 하나를 함께 쓴다. 서비스가 넷(`grant` 가 더 있다)이다. 「Komodo 로 올린 서버에서 바꿀 것」 의 9번은 없어졌다. 마지막 순서는 `docs/ops/postgres-cutover.md` 다.
- 이미지는 `migrate` 하나만 빌드한다.
- compose 의 컨테이너 포트는 0.1.0 과 같은 8080 으로 남기고 `mintage` 에 `networks: [default]` 를 적는다. 쓰던 override 파일과 프록시를 고치지 않고 올라간다. 이미지의 기본값은 3000 이다.
- **환경 변수는 이름 하나만 받는다(주인 결정, 2026-12-25).** `MINTAGE_PUBLIC_URL` 은 `PUBLIC_URL` 로 바뀌었고 옛 이름이 보이면 서버가 뜨지 않는다. 되돌릴 때는 옛 이름을 다시 적는다. 옛 API 주소를 1.0.0 까지 받는 것은 그대로다.
- blob 은 SQLite 를 살핀 다음, DB 에 넣기 전에 잇는다. 걸리는 자료면 폴더에도 손대지 않는다. 코드는 1.0.0 에서 함께 지우도록 `sqlite-import/` 에 있다.
- `migrate` 와 서버는 데이터 폴더에 쓸 수 없으면 DB 를 건드리기 전에 멈추고 `chown` 을 알려 준다.
- 끊긴 작업은 서버가 뜰 때뿐 아니라 도는 동안에도 다시 넣는다. DB 가 끊겨 결과를 남기지 못한 작업이 재시작 전까지 `pending` 에 머물지 않게 한다. 1분을 기다린 뒤에 한다.
- 조직에 닿는 길의 이름은 `c.get('tenant')` 가 아니라 `c.get('org')` 다. `Tenant` 에 파일 저장소를 더한 것이다.
- `/ready` 는 요청의 풀이 아닌 자기 연결 둘을 쓴다. SQLite 가 바뀌었는지는 시작할 때만 본다. 파일 전체를 읽는 일이라 5초마다 할 수 없다.
- 웹과 CLI 는 오류를 core 의 `readApiError` 로 읽어 옛 모양과 같은 값으로 다룬다. 그래서 오류를 읽는 화면은 고치지 않았다.
- `packages/core` 와 `apps/web` 의 버전은 0.1.0 그대로다. 밖에 나가지 않는 값이다.

sillplate 에 필요한 것으로 더한 것

| # | 필요한 것 | 까닭 | 그때까지의 길 |
| --- | --- | --- | --- |
| 9 | `errorToProblem` 이나 `HTTPException` 을 옮기는 함수를 `@sillplate/http` 에서 내보내기 | 옛 주소와 새 주소의 오류 모양을 고르려면 `mountCore` 의 `onError` 를 바꿔야 한다. 그러면 프레임워크 오류를 옮기는 규칙을 앱이 다시 쓴다 | 4xx 를 `bad_request` 로 직접 옮긴다 |
| 10 | 상태 확인 전용 연결을 만드는 도우미 | `dbReadiness` 에 요청의 풀을 주면 풀이 가득 찼을 때 준비되지 않은 것으로 답한다. 저장소마다 짧은 제한의 풀을 따로 만든다 | `openProbe` 를 직접 쓴다 |
| 11 | 서비스 마이그레이션의 남은 수를 `dbReadiness` 가 받기 | core 의 것만 본다. 서비스의 것이 남아도 준비됐다고 답한다 | `/ready` 의 `migrations` 를 직접 만든다 |
| 12 | 앱 로그인에 줄 권한의 목록을 넘기는 `grantAppLogin` | 6번의 compose 구성을 두 저장소가 같은 모양으로 만들었다. 권한을 주는 명령도 거의 같다 | 저장소마다 `grant-app-login` 을 만든다 |
| 13 | 로거가 `err` 밖의 자리에 든 Error 를 풀기 | pino 는 빈 객체로 남긴다. 오류 둘을 함께 남기면 하나를 잃는다 | `log.ts` 에서 바꿔 넘긴다 |

6번은 compose 의 `configs` 와 `grant` 서비스로 풀었다. sillplate 의 배포 본보기에 넣을 만하다.
