# 남은 일과 미룬 지적

계획 1~5(core·server·CLI·설정의 정본을 서버로·웹 관리 화면)를 병합하면서 리뷰가 「나중에」로 넘긴 것과 배포 전에 사람이 할 일이다. 처리한 항목은 지우고, 다 처리하면 문서째 지운다.

출처 표기: `T<n>#<m>` 은 계획 3 의 Task n 리뷰의 m번째 Minor, 「최종」은 계획 3 최종 리뷰. `P4-T<n>#<m>` 은 계획 4 의 Task n 리뷰의 m번째 Minor. 계획 1·2 의 미룬 Minor 는 각 계획의 최종 리뷰가 병합 전에 고칠 것을 걸러 낸 뒤 기록이 지워져 여기에 없다.

## 배포 전에 사람이 정하거나 할 일

- [ ] `npm publish` — 패키지 `mintage-stamp` 0.1.0. 외부 공개라 사람이 한다.
- [ ] GitHub 릴리스 점검 — About, CHANGELOG, npm 에서 설치해 보기, 라이트/다크 화면(`docs/guideline/public-docs/07-release-check.md`).
- [ ] 배포 가이드 영어판 — 영어 README 가 한국어 `docs/guides/deploy.md` 를 가리킨다(판정 R38).
- [ ] **`MINTAGE_TOKEN` 의 전달 범위를 정한다.** 지금은 `MINTAGE_TOKEN` 이 있으면 `mintage.json` 의 `server` 가 가리키는 어떤 호스트에도 그 토큰을 보낸다. CI 에서 `mintage.json` 을 바꾸는 PR 로 토큰을 빼낼 수 있는 경로다. 스펙이 정한 우선순위의 결과라 리뷰어가 판정하지 않았다. 최소한 README 의 Configuration 절에 경고 한 줄, 더 나아가 토큰을 허용된 origin 에만 보내는 설정을 검토한다.

## 첫 0.1.x 에서 먼저 고칠 것

- [ ] 서버가 200 인데 본문이 JSON 이 아니면 `unexpected: Unexpected token '<'` 가 난다(T2#1, `apps/cli/src/client.ts`). 잘못된 `--server` 의 가장 흔한 모습이다 — 「JSON 이 아닌 응답: 주소가 mintage 서버인지 확인」 으로 바꾼다.
- [ ] 내려받은 바이트의 sha256 불일치 경로에 테스트가 없다(T6#3). 「서버 해시와 같을 때만 쓴다」 전역 제약을 지키는 유일한 줄이다.

## 웹 관리 화면(계획 5)에서 미룬 것

출처 표기: `P5-T<n>` 은 계획 5 의 Task n 리뷰, `R<n>` 은 그 계획의 판정.

- [ ] 사용자에게 보이는 검증 문구의 언어를 한꺼번에 정한다. `ConfigError`·`parseRepoConfig` 의 이슈 문구는 한국어라 영어 CLI 오류에 섞이고(P4-T5#4), core 의 경로·검증 오류(`resolveOutputPath`, zod 이슈)는 영어라 웹의 한국어 안내 아래에 그대로 나온다(R66·R67). core 가 오류를 코드로 내고 CLI·웹이 각자 번역하게 바꾼다.
- [ ] 글꼴 CSS 를 줄인다 — fontsource 의 `@font-face` 를 woff2 만, 쓰는 굵기만 남긴다. 지금은 첫 로드에 gzip 약 150 kB 가 더 든다(R62).
- [ ] `MINTAGE_WEB_DIR` 을 시작할 때 검사하지 않는다 — 잘못된 경로여도 서버가 뜨고, 화면 요청이 들어올 때에야 `index.html` 을 읽지 못해 모든 화면이 500 이다(P5-T4#1, 최종 M6). 이미지가 값을 정해 두므로 개발 환경에서만 걸린다.
- [ ] 설정 화면 JSON 보기에서 문서를 `null` 로 바꾸면 저장이 서버 문서를 보낸다(P5-T7#1, 최종 M4). `draft ? draft.doc : server?.data.config` 로.
- [ ] 초안 없이 JSON 보기를 연 채 서버 판이 다른 무효화로 다시 불려지면 낡은 글자가 새 기준 판 위에 올라갈 수 있다(P5-T7#3, 최종 M5). `server.etag` 가 바뀌면 글자를 다시 만든다.
- [ ] 프로젝트를 지워도 blob 은 남는다(전역 제약). 어느 프로젝트·글꼴도 가리키지 않는 blob 을 지우는 정리(GC)를 만든다.
- [ ] 템플릿 견본 렌더와 템플릿 편집기는 ③ 에서 한다. 지금 웹의 템플릿 화면에는 견본 렌더가 없다.

### 계획 5 의 기다려도 되는 Minor

최종 리뷰의 「기다려도 됨」 표에서 옮겼다. 품질·일관성 수준이다.

- [ ] CLI pull 테스트 스텁이 `/blobs/<hash>` 로 끝나는 모든 URL 을 받아, 전역 라우트로 회귀해도 못 잡는다(P5-T1#3, `apps/cli/test/pull.test.ts`).
- [ ] `routes/tokens.ts` 의 `@mintage/core` 이중 import, 응답의 `project` 를 `row.project` 로(P5-T1#4).
- [ ] `touch`(마지막 사용 시각)가 `existingProject` 404 검사보다 먼저 돈다(P5-T1#5).
- [ ] 로그인 제한기가 실패마다 모든 IP 키를 훑는다 — O(#IP)(P5-T2#1).
- [ ] 로그인 제한의 check-then-act 경쟁으로 같은 IP 가 몇 번 더 시도할 수 있다(P5-T2#2). 관리 토큰 엔트로피가 커서 실해는 없다.
- [ ] 쿠키 인증 요청마다 만료 세션 `DELETE` 를 돈다(P5-T2#3).
- [ ] 세션 테스트 공백: 쿠키 `HEAD` 의 CSRF 면제, 쿠키 `DELETE`·`POST` 의 CSRF 검사, 잘못된 로그인 본문이 제한에 세지 않음(P5-T2#4).
- [ ] `usersByTemplate` 이 전개 규칙을 다시 구현하며 `kind` 가드를 빠뜨려 화면 표시만 어긋난다(P5-T3#1).
- [ ] 읽기 라우트가 `writeDeps` 를 부른다, 잘못된 템플릿 이름이 GET 404·PUT 400 으로 갈린다(P5-T3#2·#3).
- [ ] 번들 글꼴 `hash` 가 llms·`FontInfo` 에 「null 일 수 있음」 으로 적혀 있다(P5-T3#4).
- [ ] 자리 지우기 테스트 이름이 「requeues」 인데 실패만 단언한다, `info` 매핑 중복, `GET /projects/:p` 의 닿지 않는 404 분기(P5-T3#5–#7).
- [ ] 정확히 `/api` 인 경로가 SPA 폴백으로 200 index.html 을 받는다(P5-T4#3).
- [ ] index.html 에 ETag·Last-Modified 가 없어 매 요청 디스크에서 다시 읽는다(P5-T4#4).
- [ ] 웹 정적 파일의 content-type 표가 좁다(`.webp`·`.jpg`·`.otf`·`.webmanifest`)(P5-T4#5). nosniff 는 이번에 붙였다.
- [ ] 경로 정규화 테스트 이름과 단언이 어긋난다(P5-T4#6).
- [ ] Shell 에 테스트가 없다 — 미인증 이동·로그아웃·세션 오류(P5-T5#1).
- [ ] 로그아웃 실패가 처리되지 않은 거부로 콘솔에 샌다(P5-T5#2). Shell 오류 화면이 브라우저의 영어 문구를 낼 수 있다(P5-T5#3).
- [ ] 401 뒤 세션 캐시가 `authenticated: true` 로 남는다(P5-T5#4). `errorBody` 가 `error` 모양을 확인하지 않는다(P5-T5#5).
- [ ] web tsconfig 의 `fontkit.d.ts` include 이유가 안 적혀 있다(P5-T5#6). vitest `node` 프로젝트가 `apps/{cli,server}` 로 좁아 새 앱 테스트가 0건으로 돈다(P5-T5#7).
- [ ] 내비 현재 위치 표시의 대비가 낮다(P5-T5#8).
- [ ] 원본 drop 이 업로드 중에도 겹친다, `onDragLeave` 깜빡임(P5-T6#1·#2).
- [ ] 프로젝트 검색이 대소문자를 구분한다, 고정 `aria-describedby` id, 이미 있는 이름 거부가 열 때 스냅샷에 기댄다(P5-T6#3–#5).
- [ ] 「새 자리」 대화상자가 이미 있는 자리 이름도 받는다(P5-T6#6).
- [ ] 설정 화면: 422 이슈가 고친 뒤에도 남는다, 충돌 배너 색 하드코딩, 너비·높이를 비우면 0, 언어별 변수 이슈가 모든 언어 칸에 붙는다(P5-T7#2·#4–#6).
- [ ] 설정 화면: `dirty`·`changeLines` 비교 규칙 중복, `changePreset` 칸 걷기 테스트 없음(P5-T7#7·#8).
- [ ] 연결 화면: 「same paths as init」 입력이 CLI 테스트와 공유되지 않는다, `outputs` 가 화면에 없는 프로필을 담을 수 있다, 내려받기가 클릭 직후 URL 을 해제한다(P5-T8#3–#5).
- [ ] 템플릿 업로드 폼의 오류가 고쳐도 남는다, 쓰지 않는 문구 `connect.profile`·`connect.path`, `bg-[#0b1120]` 하드코딩(P5-T8#6–#8).
- [ ] 템플릿·연결 화면 테스트 공백(업로드 성공, 이름 검증, 미리보기 `img`, 내려받기 버튼)(P5-T8#9).
- [ ] 프리셋 화면: 빈 원본 행이 있으면 이슈 행이 어긋난다(P5-T9 M1), `defaultTemplate` 안내가 `title` 툴팁뿐이다(P5-T9 M4).
- [ ] `errorText` 가 다섯 화면에 복사돼 있고 충돌 배너 색도 복사됐다(P5-T9 M5). 토큰 화면이 `connect.copy`·`connect.copied` 문구를 빌려 쓴다(P5-T9 M6).
- [ ] 회귀 테스트 둘이 소스 문자열 검사다(`layout.test.ts`, `routes.test.tsx`), `bundle.test.ts` 가 빌드 결과가 아니라 설정값을 단언한다(P5-T10#1·#2).
- [ ] `HAS_ALTERNATE` 가 `rel` 이 `href` 앞에 있을 때만 맞아 주석과 어긋난다(P5-T10#3).
- [ ] Dockerfile 웹 단계가 core 의 무거운 의존성까지 설치한다(빌드 시간만)(P5-T10#4). README 대표 스크린샷의 설명력이 약하다(P5-T10#5).

## 나중에

### CLI 동작

- [ ] 서버 연결 보일러플레이트가 명령 세 곳에 있고, `optionalServer` 가 메시지 문자열로 분기한다(P4-T4#3·#4).
- [ ] 아직 산출물이 없는 프로필의 자리표시자 오류가 첫 생성 뒤에야 드러난다(P4-T5#2).
- [ ] llms 의 `mintage capture` 줄에 `MINTAGE_LOCALES` 가 레포 `sources` 의 언어에서 온다는 것을 적는다(R51, P4-T4#5).
- [ ] core 의 모듈 사이 내부 export, `ConfigError` 끝 공백에 기대는 숨은 계약, `{device}-{name}` 제안 문구(P4-T1#3·#4·#5).

- [ ] 로컬에서 지운 파일이 `status` 에 modified+stale 로 나온다(T6#2).
- [ ] 잠금의 `server`/`project` 가 바뀌어도 경고 없이 비교한다(T6#6).
- [ ] 하위 디렉터리에서 `init` 하면 매니페스트가 중첩된다 — 문서화나 경고(T3#2). 기존 매니페스트에서 `--project` 를 조용히 무시한다(T3#3). `init` 의 이중 `existsSync`(T3#1).
- [ ] `login` 의 401 hint 가 「mintage login 을 돌려라」 로 순환한다(T3#5). 대화형 입력의 토큰이 화면에 보인다(TTY 에코).
- [ ] URL 에서 project 를 인코딩하지 않는다(T5#4). 원본 경로가 디렉터리면 종료 코드 1(2 가 맞다, T5#5).
- [ ] 종료 중인 서버가 `jobs?wait` 에 바로 답하면 `sync` 가 바쁜 루프를 돈다(T7#1). `ApiClient` 에 fetch 시간 제한이 없다. `sync` 가 health 를 세 번 부른다(T7#2).
- [ ] 원본이 로컬에도 서버에도 없을 때 `status` 가 0 으로 끝난다(최종, R41 이 허용) — 매니페스트 push·sync 가 실패 산출물로 알린다.
- [ ] `sync` 의 작업 실패 줄이 오류가 null 이면 `null` 을 찍는다(최종).
- [ ] `presets` 의 대상 목록(TARGETS)이 하드코딩돼 있다(T3#4).

### 파일·자격

- [ ] 잠금 파일에서 `__proto__` 키 항목이 조용히 사라진다(T4#1, 평범한 `{}` 사용).
- [ ] 덮어쓸 때 파일 권한이 0644 로 돌아간다(T4).
- [ ] 자격 파일 읽기 오류(ENOENT 외)가 코드 1(2 가 맞다), 토큰 타입 검사 없음, 임시 파일 권한 창(T2#2–#4).

### 서버·데이터

- [ ] `revert` 라우트에 `uploadLimit` 이 없다(P4-T2#1). 판이 없는 프로젝트에서 `If-Match: "v0"` 이 통과한다 — 지금은 그런 프로젝트가 생기는 경로가 없다(P4-T2#6).
- [ ] `writeAndReconcile` 의 쓰지 않는 반환값, 저장 한 번에 `parseProjectConfig` 두 번(P4-T2#3·#4).
- [ ] 인코딩된 `custom%2F<name>` 쓰기가 「내장」 405 메시지를 받는다(P4-T3#1). `usedBy` 가 모든 프로젝트 설정을 파싱한다(P4-T3#4, 자체 호스팅 규모에선 문제 없음).

- [ ] 첫 배포 전에 `SCHEMA_VERSION` 을 올리고 이전 규칙을 정한다. 계획 3 이전 개발 DB 는 `project_configs` 가 없어 설정 라우트가 500 이다 — 데이터 디렉터리를 지우고 다시 띄운다(R49).

### 테스트·도구

- [ ] 계획 4 테스트 빈틈: 동시 저장(P4-T2#2, 동기 트랜잭션이라 구조로 보장), 없는 프리셋에 If-Match(P4-T3#2), `preset put` 405·`preset get` 404 CLI(P4-T4#6), 자리표시자 오류 실서버 테스트가 옛 파일 존재를 직접 단언하지 않음(P4-T5#1), 제안 경로 테스트가 합성 데이터만 씀(P4-T1#6).
- [ ] 실서버 describe 의 30초 타임아웃은 부하가 높을 때 5초를 넘겨서 늘린 값이다(P4-T5#5). 느린 원인이 생기면 다시 본다.

- [ ] 테스트 임시 디렉터리 정리, 403/404 메시지 단언, login 경로 커버리지(T2#5–#7, T3#6).
- [ ] 실행 테스트가 외부화된 workspace 패키지를 잡지 못한다(T8#2, 번들 import 검사는 지금 0건).
- [ ] light 진입점 스캐너가 동적 import·require 를 보지 않는다(T1).

## 받아들인 것(고치지 않음)

- `outputs` 값이 `""` 이면 묶음은 경로 오류, 템플릿은 그 파일만 `path is a directory` 로 실패하고 아무것도 지우지 않는다(P4-T1#2).
- `config set` 이 0·음수 판을 받아도 서버가 412 로 막는다(P4-T4 Nit).
- 로그인 입력의 `autoComplete="current-password"` — 비밀번호 관리자 저장은 사용자의 선택이고 앱 저장소가 아니다(P5-T5#9, 최종 리뷰).

- `tsdown.config.ts` 가 typecheck 대상이 아니다(T8#4).
- `capture` 자식 프로세스에 TTY 가 없다(T7#3).
- Windows 경로·셸은 범위 밖이다(`capture` 는 `/bin/sh`).
- 서버가 레포 안 경로(`.git/hooks/…`, `mintage.json`)를 돌려주면 `pull` 이 쓴다. 절대·`..`·루트·디렉터리는 막고, `out` 은 사용자가 쓰는 값이라 심층 방어 아이디어로만 남긴다.
