# 남은 일과 미룬 지적

계획 1~6(core·server·CLI·설정의 정본을 서버로·웹 관리 화면·템플릿 편집기)을 병합하면서 리뷰가 「나중에」로 넘긴 것과 배포 전에 사람이 할 일이다. 처리한 항목은 지우고, 다 처리하면 문서째 지운다.

## 배포 전에 사람이 정하거나 할 일

- [ ] `npm publish` — 패키지 `mintage-stamp` 0.1.0. 외부 공개라 사람이 한다. **이름이 아직 비어 있어 남이 먼저 등록할 수 있다.** 그러면 이름만 보고 설치한 사람이 남의 패키지에 토큰을 넣게 된다.
- [ ] 게시한 뒤 「아직 npm 에 없다」 안내를 `pnpm add -D mintage-stamp` 로 되돌린다 — `README.md`·`README.ko.md` 의 설치 절, `apps/server/src/llms.ts` 의 「준비」, `apps/web/src/pages/Connect.tsx` 의 첫 단계와 `strings.ts` 의 `connect.step1Hint`, 이를 지키는 시험(`llms.test.ts`·`connect.test.tsx`). `CHANGELOG.md` 의 0.1.0 에는 날짜를 적고, `docs/guides/deploy.md` 의 「0.1.0 이전에 만든 개발용 데이터」 절을 지운다.
- [ ] GitHub 릴리스 점검 — About 을 `README.md` 의 한 줄 설명과 같게, npm 에서 설치해 보기, 라이트/다크 화면(`docs/guideline/public-docs/07-release-check.md`).
- [ ] **`MINTAGE_TOKEN` 의 전달 범위를 정한다.** 지금은 `MINTAGE_TOKEN` 이 있으면 `mintage.json` 의 `server` 가 가리키는 어떤 호스트에도 그 토큰을 보낸다. CI 에서 `mintage.json` 을 바꾸는 PR 로 토큰을 빼낼 수 있는 경로다. 스펙이 정한 우선순위의 결과라 리뷰어가 판정하지 않았다. 사용자 문서 「Connect a repository」 의 CI 절에는 경고를 적었다. 토큰을 허용된 origin 에만 보내는 설정을 둘지 정한다.

## 웹 관리 화면(계획 5)에서 미룬 것

- [ ] 사용자에게 보이는 검증 문구의 언어를 한꺼번에 정한다. `ConfigError`·`parseRepoConfig` 의 이슈 문구는 한국어라 영어 CLI 오류에 섞이고, core 의 경로·검증 오류(`resolveOutputPath`, zod 이슈)는 영어라 웹의 한국어 안내 아래에 그대로 나온다. core 가 오류를 코드로 내고 CLI·웹이 각자 번역하게 바꾼다.
- [ ] 글꼴 CSS 를 줄인다 — fontsource 의 `@font-face` 를 woff2 만, 쓰는 굵기만 남긴다. 지금은 첫 로드에 gzip 약 150 kB 가 더 든다.
- [ ] 프로젝트를 지워도 blob 은 남는다(전역 제약). 어느 프로젝트·글꼴도 가리키지 않는 blob 을 지우는 정리(GC)를 만든다.

## 템플릿 편집기(계획 6)에서 미룬 것

- [ ] **자산 정리.** 자산은 지우지 않는다(전역 제약). 어느 템플릿 판도 가리키지 않는 자산과 그 blob 을 지우는 정리를 위 blob GC 와 함께 만든다.
- [ ] **효과는 범위 밖이었다** — 그림자·테두리·흐림. 넣으려면 core 스키마·렌더러·캔버스 근사(`layerStyle`)를 함께 넓히고 `RENDERER_VERSION` 을 올린다.
- [ ] 장마다 다른 템플릿을 고르는 칸이 설정 화면에 없다. 지금은 편집기의 「복제해서 편집」(그 장을 복제본으로 바꾼다)이나 JSON 보기로만 정한다. 프로필의 템플릿 고르기처럼 장 줄에도 고르기를 둔다.
- [ ] 「복제해서 편집」 은 누르는 즉시 템플릿을 만들고 설정 변경(장의 `template`)은 저장할 때 보낸다. 저장하지 않고 떠나면 쓰는 곳 없는 복제본이 남는다. 다시 열면 기본 이름은 비어 있는 이름(`-copy-2` …)이다.
- [ ] 캡처 올리기는 즉시, 새 장 매핑은 저장할 때다. 저장하지 않고 떠나면 매핑 없는 원본(`<자리>-<장>`)이 남는다. 원본은 다시 올리면 되므로 해는 없다.
- [ ] CLI `package.test` 의 실서버 테스트가 전체 테스트를 병렬로 돌릴 때 가끔 시간 제한을 넘긴다(계획 5 에서도 봤다). 따로 돌리면 통과한다. 원인(포트·부하)을 가린 뒤 시간 제한만 늘리지 말고 고친다.

### 계획 6 의 기다려도 되는 Minor

품질·일관성 수준이다.

- [ ] 한글 IME 는 헤드리스 Chrome 에서 CDP 조합(`Input.imeSetComposition`·`insertText`)으로만 확인했다 — 문구 칸·레이어 이름 칸에서 글자 유실·중복 없음. Safari 와 실제 OS 입력기로 한 번 쳐 본다.
- [ ] `NumField` 가 숫자가 아닌 초안(`-`, `abc`)을 저장 때 조용히 버리는데, 그 초안이 있으면 저장 버튼이 켜진다.
- [ ] 미리보기 시간 제한(10초)이 렌더를 멈추지 못해 칸은 실제 렌더가 끝날 때 빈다(`render-limit.ts`). 색 문법으로 외부 fetch 는 막혔으니 남는 것은 큰 템플릿의 정상 렌더뿐이다.
- [ ] 그라디언트 offset 의 부동소수 꼬리(`7.000000000000001%`). `assets[hash].contentType` 은 받기만 하고 쓰지 않는다는 주석이 없다. light 테스트 둘이 겹친다. 글자 레이어마다 글꼴 해석이 두 번 돈다.
- [ ] 장 없는 프로필에 넘어온 `shot` 을 `setTextValue` 가 조용히 무시한다 — 장 있는 프로필의 모르는 장은 throw 한다. 새 변수는 고른 언어만 채우는 것이 의도이고, 그것을 고정하는 테스트가 장 없는 프로필만 본다.
- [ ] 같은 내용 판으로 revert 하면 판이 늘지 않는다 — llms 의 revert 줄에도 적는다. `unknownAssets` 가 `templateAssets` 와 같은 순회를 다시 쓴다. 목록이 뜨기 전 업로드가 기존 이름에 `If-None-Match` 를 보내 412. 글꼴 `ETag` 는 내지만 304 처리가 없다.
- [ ] 미리보기 한도 타이머를 렌더가 일찍 끝나도 치우지 않는다. 글꼴 캐시가 모듈 전역이다 — 의도면 주석. `buildRenderInput` 이 템플릿 적재 오류를 버려 덜 분명한 전개 오류로 보인다. 504 테스트가 진행 중인 렌더를 뒤에 남긴다. 조합 하나를 위해 프로필 전체를 전개한다.
- [ ] 미리보기 요청에 `shot` 이 없으면 `sources` 가 프로필 매핑을 첫 장에 덮는다(`render-input.ts`). 편집기는 장이 있으면 늘 `shot` 을 보내 지금 경로에서는 안 생긴다.
- [ ] 복제 로직이 편집기와 템플릿 화면에 두 벌이다. 저장 성공 뒤 초안 지우기가 렌더 시점의 `location.search` 로 URL 을 되돌린다. 새 템플릿 대화상자 이름 오류에 `role="alert"` 가 없다. `apply` 로 바뀐 `combo` 는 URL 에 반영되지 않는다. 편집기 테스트의 늘린 대기(`timeout: 3000`)의 원인이 밝혀지지 않았다. 내장 편집기에서 복제 질문을 닫으면 다시 열 버튼이 없다.
- [ ] 캔버스: 스냅한 위치가 반올림으로 0.5 단위 어긋난다. `ensureFonts` 거절이 처리되는지 확인한다. 테스트가 전역을 남긴다. 확대가 커서 기준이 아니고 터치 핀치가 없다. 여러 개를 고른 상태에서 잠긴 레이어를 누르면 나머지가 끌린다. 글자 높이 캐시 키가 레이어 인덱스다. 원본이 오기 전 자리표시가 깜빡인다.
- [ ] 조합이 없어지면 미리보기가 옛 그림을 남긴다. 테스트 빈틈: 드롭 좌표, `capture` 포커스 분기. 탭 목록에 `tabpanel` 연결이 없다.
- [ ] `editor.missingConfig` 의 조사 「는」 이 받침 있는 이름 뒤에서 어색하다.

### 계획 5 의 기다려도 되는 Minor

품질·일관성 수준이다.

- [ ] CLI pull 테스트 스텁이 `/blobs/<hash>` 로 끝나는 모든 URL 을 받아, 전역 라우트로 회귀해도 못 잡는다(`apps/cli/test/pull.test.ts`).
- [ ] `routes/tokens.ts` 의 `@mintage/core` 이중 import, 응답의 `project` 를 `row.project` 로.
- [ ] `touch`(마지막 사용 시각)가 `existingProject` 404 검사보다 먼저 돈다.
- [ ] 로그인 제한기가 실패마다 모든 IP 키를 훑는다 — O(#IP).
- [ ] 로그인 제한의 check-then-act 경쟁으로 같은 IP 가 몇 번 더 시도할 수 있다. 관리 토큰 엔트로피가 커서 실해는 없다.
- [ ] 쿠키 인증 요청마다 만료 세션 `DELETE` 를 돈다.
- [ ] 세션 테스트 공백: 쿠키 `HEAD` 의 CSRF 면제, 쿠키 `DELETE`·`POST` 의 CSRF 검사, 잘못된 로그인 본문이 제한에 세지 않음.
- [ ] `usersByTemplate` 이 전개 규칙을 다시 구현하며 `kind` 가드를 빠뜨려 화면 표시만 어긋난다.
- [ ] 읽기 라우트가 `writeDeps` 를 부른다, 잘못된 템플릿 이름이 GET 404·PUT 400 으로 갈린다.
- [ ] 번들 글꼴 `hash` 가 llms·`FontInfo` 에 「null 일 수 있음」 으로 적혀 있다.
- [ ] 자리 지우기 테스트 이름이 「requeues」 인데 실패만 단언한다, `info` 매핑 중복, `GET /projects/:p` 의 닿지 않는 404 분기.
- [ ] 정확히 `/api` 인 경로가 SPA 폴백으로 200 index.html 을 받는다.
- [ ] index.html 에 ETag·Last-Modified 가 없어 매 요청 디스크에서 다시 읽는다.
- [ ] 웹 정적 파일의 content-type 표가 좁다(`.webp`·`.jpg`·`.otf`·`.webmanifest`).
- [ ] 경로 정규화 테스트 이름과 단언이 어긋난다.
- [ ] Shell 에 테스트가 없다 — 미인증 이동·세션 오류.
- [ ] Shell 오류 화면이 브라우저의 영어 문구를 낼 수 있다.
- [ ] 401 뒤 세션 캐시가 `authenticated: true` 로 남는다. `errorBody` 가 `error` 모양을 확인하지 않는다.
- [ ] web tsconfig 의 `fontkit.d.ts` include 이유가 안 적혀 있다. vitest `node` 프로젝트가 `apps/{cli,server}` 로 좁아 새 앱 테스트가 0건으로 돈다.
- [ ] 원본 drop 이 업로드 중에도 겹친다, `onDragLeave` 깜빡임.
- [ ] 프로젝트 검색이 대소문자를 구분한다, 고정 `aria-describedby` id, 이미 있는 이름 거부가 열 때 스냅샷에 기댄다.
- [ ] 「새 자리」 대화상자가 이미 있는 자리 이름도 받는다.
- [ ] 설정 화면: 422 이슈가 고친 뒤에도 남는다, 너비·높이를 비우면 0, 언어별 변수 이슈가 모든 언어 칸에 붙는다.
- [ ] 설정 화면: `dirty`·`changeLines` 비교 규칙 중복, `changePreset` 칸 걷기 테스트 없음.
- [ ] 연결 화면: 「same paths as init」 입력이 CLI 테스트와 공유되지 않는다, `outputs` 가 화면에 없는 프로필을 담을 수 있다, 내려받기가 클릭 직후 URL 을 해제한다.
- [ ] 템플릿 업로드 폼의 오류가 고쳐도 남는다, 쓰지 않는 문구 `connect.profile`·`connect.path`.
- [ ] 템플릿·연결 화면 테스트 공백(업로드 성공, 이름 검증, 미리보기 `img`, 내려받기 버튼).
- [ ] 프리셋 화면: 빈 원본 행이 있으면 이슈 행이 어긋난다, `defaultTemplate` 안내가 `title` 툴팁뿐이다.
- [ ] `errorText` 가 다섯 화면에 복사돼 있고 충돌 배너의 클래스도 복사됐다. 토큰 화면이 `connect.copy`·`connect.copied` 문구를 빌려 쓴다.
- [ ] 회귀 테스트 둘이 소스 문자열 검사다(`layout.test.ts`, `routes.test.tsx`), `bundle.test.ts` 가 빌드 결과가 아니라 설정값을 단언한다.
- [ ] Dockerfile 웹 단계가 core 의 무거운 의존성까지 설치한다(빌드 시간만).

## 나중에

### CLI 동작

- [ ] 서버 연결 보일러플레이트가 명령 세 곳에 있고, `optionalServer` 가 메시지 문자열로 분기한다.
- [ ] 아직 산출물이 없는 프로필의 자리표시자 오류가 첫 생성 뒤에야 드러난다.
- [ ] llms 의 `mintage capture` 줄에 `MINTAGE_LOCALES` 가 레포 `sources` 의 언어에서 온다는 것을 적는다.
- [ ] core 의 모듈 사이 내부 export, `ConfigError` 끝 공백에 기대는 숨은 계약, `{device}-{name}` 제안 문구.

- [ ] 로컬에서 지운 파일이 `status` 에 modified+stale 로 나온다.
- [ ] 잠금의 `server`/`project` 가 바뀌어도 경고 없이 비교한다.
- [ ] 하위 디렉터리에서 `init` 하면 매니페스트가 중첩된다 — 문서화나 경고. 기존 매니페스트에서 `--project` 를 조용히 무시한다. `init` 의 이중 `existsSync`.
- [ ] `login` 의 401 hint 가 「mintage login 을 돌려라」 로 순환한다. 대화형 입력의 토큰이 화면에 보인다(TTY 에코).
- [ ] URL 에서 project 를 인코딩하지 않는다. 원본 경로가 디렉터리면 종료 코드 1(2 가 맞다).
- [ ] 종료 중인 서버가 `jobs?wait` 에 바로 답하면 `sync` 가 바쁜 루프를 돈다. `ApiClient` 에 fetch 시간 제한이 없다. `sync` 가 health 를 세 번 부른다.
- [ ] 원본이 로컬에도 서버에도 없을 때 `status` 가 0 으로 끝난다 — 매니페스트 push·sync 가 실패 산출물로 알린다.
- [ ] `sync` 의 작업 실패 줄이 오류가 null 이면 `null` 을 찍는다.
- [ ] `presets` 의 대상 목록(TARGETS)이 하드코딩돼 있다.

### 파일·자격

- [ ] 잠금 파일에서 `__proto__` 키 항목이 조용히 사라진다(평범한 `{}` 사용).
- [ ] 덮어쓸 때 파일 권한이 0644 로 돌아간다.
- [ ] 자격 파일 읽기 오류(ENOENT 외)가 코드 1(2 가 맞다), 토큰 타입 검사 없음, 임시 파일 권한 창.

### 서버·데이터

- [ ] `revert` 라우트에 `uploadLimit` 이 없다. 판이 없는 프로젝트에서 `If-Match: "v0"` 이 통과한다 — 지금은 그런 프로젝트가 생기는 경로가 없다.
- [ ] `writeAndReconcile` 의 쓰지 않는 반환값, 저장 한 번에 `parseProjectConfig` 두 번.
- [ ] 인코딩된 `custom%2F<name>` 쓰기가 「내장」 405 메시지를 받는다. `usedBy` 가 모든 프로젝트 설정을 파싱한다(자체 호스팅 규모에선 문제 없음).

- [ ] 첫 배포 전에 `SCHEMA_VERSION` 을 올리고 이전 규칙을 정한다. 계획 3 이전 개발 DB 는 `project_configs` 가 없어 설정 라우트가 500 이다 — 데이터 디렉터리를 지우고 다시 띄운다.

### 테스트·도구

- [ ] 계획 4 테스트 빈틈: 동시 저장(동기 트랜잭션이라 구조로 보장), 없는 프리셋에 If-Match, `preset put` 405·`preset get` 404 CLI, 자리표시자 오류 실서버 테스트가 옛 파일 존재를 직접 단언하지 않음, 제안 경로 테스트가 합성 데이터만 씀.
- [ ] 실서버 describe 의 30초 타임아웃은 부하가 높을 때 5초를 넘겨서 늘린 값이다. 느린 원인이 생기면 다시 본다.

- [ ] 테스트 임시 디렉터리 정리, 403/404 메시지 단언, login 경로 커버리지.
- [ ] 실행 테스트가 외부화된 workspace 패키지를 잡지 못한다(번들 import 검사는 지금 0건).
- [ ] light 진입점 스캐너가 동적 import·require 를 보지 않는다.

## 받아들인 것(고치지 않음)

- `outputs` 값이 `""` 이면 묶음은 경로 오류, 템플릿은 그 파일만 `path is a directory` 로 실패하고 아무것도 지우지 않는다.
- `config set` 이 0·음수 판을 받아도 서버가 412 로 막는다.
- 로그인 입력의 `autoComplete="current-password"` — 비밀번호 관리자 저장은 사용자의 선택이고 앱 저장소가 아니다.

- `tsdown.config.ts` 가 typecheck 대상이 아니다.
- `capture` 자식 프로세스에 TTY 가 없다.
- Windows 경로·셸은 범위 밖이다(`capture` 는 `/bin/sh`).
- 서버가 레포 안 경로(`.git/hooks/…`, `mintage.json`)를 돌려주면 `pull` 이 쓴다. 절대·`..`·루트·디렉터리는 막고, `out` 은 사용자가 쓰는 값이라 심층 방어 아이디어로만 남긴다.
