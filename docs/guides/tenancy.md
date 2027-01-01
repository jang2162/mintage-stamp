# 조직 단위의 데이터

서버의 라우트, DB 질의, 마이그레이션, 파일 저장, 작업 줄을 고치는 사람이 지킬 것이다. 조직은 아직 기본 조직(`default`) 하나지만, 데이터와 주소는 조직마다 나뉘어 있다.

## 무엇이 누구 것인가

| 것 | 주인 |
| --- | --- |
| 프로젝트와 그 아래(원본, 설정, 템플릿, 자산, 산출물, 작업), 프로젝트 토큰 | 조직의 프로젝트 |
| 사용자 프리셋(`custom/<이름>`), 올린 글꼴, 모든 프로젝트 토큰 | 조직 |
| 계정과 로그인(`core` 스키마, `@sillplate/auth`), 서버의 상태 값(`meta`), 옮긴 기록(`sqlite_import`) | 서버 |
| 내장 프리셋, 템플릿, 글꼴 | 코드 |

## DB 질의는 `Tenant.run` 안에서만 한다

- 조직 테이블의 질의는 `OrgTx` 를 받는 함수로 `apps/server/src/repo/` 에 둔다. `org_id` 는 `OrgTx` 에서만 온다. 요청이 보낸 값을 쓰지 않는다.
- `run` 하나가 트랜잭션 하나다. 그 안에서 요청 본문을 읽거나, 그림을 만들거나, 다른 `run` 을 부르지 않는다. 연결을 쥔 채라 풀이 마른다.
- 조직을 가로지르는 일(`withSystem`)은 `apps/server/src/system.ts` 에만 둔다. 거기서는 무엇을 할지만 찾고, 읽고 쓰는 것은 그 조직의 `run` 에서 한다.
- 저장할 때는 `lockOrg` → `lockProject`(여럿이면 이름순)의 순서로 잠근다. 프리셋과 글꼴을 고치면 `exclusive`, 읽어서 프로젝트를 고치면 `shared` 다. 순서를 바꾸면 교착이 난다.

## 새 테이블

1. `apps/server/src/pg/migrations/` 에 새 항목을 더한다. 배포한 항목은 고치지 않는다.
2. 조직의 것이면 `org_id uuid NOT NULL` 을 두고, 기본 키와 외래 키에 `org_id` 를 함께 넣고, `core.enable_tenant_rls` 를 부른다.
3. 글자 열은 `COLLATE "C"` 로 둔다. 목록의 순서가 DB 의 언어 설정에 따라 달라지지 않게 한다.
4. 조직의 것이 아니면 `grantAppLogin`(`apps/server/src/pg/migrate.ts`)에 권한을 더하고 시험의 허용 목록에 넣는다.

빠뜨리면 `migrate.test.ts` 와 `isolation.test.ts` 가 실패한다.

## 파일

`BlobStorage.forOrg(orgId)` 로만 얻는다. 폴더는 `<DATA_DIR>/orgs/<orgId>/blobs/` 다. 같은 조직의 프로젝트끼리는 같은 내용의 파일을 나눠 쓰고, 조직끼리는 나누지 않는다. 있는 파일은 고치거나 지우지 않는다. 0.1.0 의 `blobs/` 와 하드 링크로 이어져 있다.

## 라우트

- 조직 데이터의 라우트는 `apps/server/src/app.ts` 의 `ORG_RESOURCES` 에 리소스로 더한다. 새 주소(`/api/v1/orgs/{orgSlug}/<리소스>`)와 옛 주소(`/api/v1/<리소스>`)에 함께 붙고, 조직 확인도 거기서 건다. **`app.get(...)` 으로 바로 붙이지 않는다.** 그런 라우트는 `org` 가 없어 500 이 된다.
- 목록은 `listJson` 이나 `pagedJson`, 오류는 `apiError` 로만 답한다. 두 주소의 모양은 `apps/server/src/http/shape.ts` 가 고른다. 계속 쌓이는 목록은 처음부터 `pagedJson` 을 쓴다.
- 새 기능은 옛 주소에 없어도 되지만, 지금은 `orgs.test.ts` 가 둘의 짝을 확인한다. 옛 주소에 안 붙이려면 그 시험에 예외와 까닭을 적는다.
- 라우트를 더하면 `apps/server/src/llms.ts` 와 시험의 라우트 수(39)를 함께 고친다.

## 작업 줄

`jobs` 테이블이 줄이고 서버 프로세스 하나가 꺼내 돌린다(`apps/server/src/worker.ts`). 만드는 동안에는 연결을 쥐지 않는다. 도중에 죽으면 다음 기동이, DB 가 끊겨 결과를 남기지 못하면 1분 뒤에 다시 돌린다. 그래서 같은 작업이 두 번 돌 수 있다. 결과는 마지막 시도의 것만 남는다.

## 1.0.0 에서 지우는 것

- `apps/server/src/sqlite-import/` 와 `sqlite` 명령, 표본 `apps/server/test/fixtures/0.1.0`
- 옛 주소(`legacyResource`)와 `{ error }` 모양
- 이전 관리자 토큰(`apps/server/src/repo/previous-admin-token.ts`)과 `meta` 의 그 값, `config.ts` 의 `RETIRED`
- 0.3.0 부터 쓰지 않는 테이블 `public.sessions`. 그 전에 지우면 0.2.x 로 되돌릴 수 없다
