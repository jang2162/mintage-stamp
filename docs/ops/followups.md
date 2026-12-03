# 남은 일과 미룬 지적

계획 1~4(core·server·CLI·설정의 정본을 서버로)를 병합하면서 리뷰가 「나중에」로 넘긴 것과 배포 전에 사람이 할 일이다. 처리한 항목은 지우고, 다 처리하면 문서째 지운다.

출처 표기: `T<n>#<m>` 은 계획 3 의 Task n 리뷰의 m번째 Minor, 「최종」은 계획 3 최종 리뷰. `P4-T<n>#<m>` 은 계획 4 의 Task n 리뷰의 m번째 Minor. 계획 1·2 의 미룬 Minor 는 각 계획의 최종 리뷰가 병합 전에 고칠 것을 걸러 낸 뒤 기록이 지워져 여기에 없다.

## 배포 전에 사람이 정하거나 할 일

- [ ] `npm publish` — 패키지 `mintage-stamp` 0.1.0. 외부 공개라 사람이 한다.
- [ ] GitHub 릴리스 점검 — About, CHANGELOG, npm 에서 설치해 보기, 라이트/다크 화면(`docs/guideline/public-docs/07-release-check.md`).
- [ ] 배포 가이드 영어판 — 영어 README 가 한국어 `docs/guides/deploy.md` 를 가리킨다(판정 R38).
- [ ] **`MINTAGE_TOKEN` 의 전달 범위를 정한다.** 지금은 `MINTAGE_TOKEN` 이 있으면 `mintage.json` 의 `server` 가 가리키는 어떤 호스트에도 그 토큰을 보낸다. CI 에서 `mintage.json` 을 바꾸는 PR 로 토큰을 빼낼 수 있는 경로다. 스펙이 정한 우선순위의 결과라 리뷰어가 판정하지 않았다. 최소한 README 의 Configuration 절에 경고 한 줄, 더 나아가 토큰을 허용된 origin 에만 보내는 설정을 검토한다.

## 첫 0.1.x 에서 먼저 고칠 것

- [ ] 서버가 200 인데 본문이 JSON 이 아니면 `unexpected: Unexpected token '<'` 가 난다(T2#1, `apps/cli/src/client.ts`). 잘못된 `--server` 의 가장 흔한 모습이다 — 「JSON 이 아닌 응답: 주소가 mintage 서버인지 확인」 으로 바꾼다.
- [ ] 내려받은 바이트의 sha256 불일치 경로에 테스트가 없다(T6#3). 「서버 해시와 같을 때만 쓴다」 전역 제약을 지키는 유일한 줄이다.

## 웹 관리 화면(②) 전에 할 것

- [ ] 프로필별 산출물 묶음과 `suggestOutputs` 집계를 core 로 올린다. 지금은 CLI(`init`, `plan-pull` 의 `byProfile`)에만 있고, 웹의 「레포 연결」 화면이 같은 결과를 내야 한다(P4-T4#2, P4-T5#3).
- [ ] 설정·프리셋 라우트의 ETag·412 본문 헬퍼가 두 벌이다 — `routes/common.ts` 로 모은다(P4-T3#3).
- [ ] `ConfigError`·`parseRepoConfig` 의 이슈 문구가 한국어라 영어 CLI 오류에 섞인다(`repoPathProblem` 등). 사용자에게 보이는 검증 문구의 언어를 한꺼번에 정한다(P4-T5#4).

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

- `tsdown.config.ts` 가 typecheck 대상이 아니다(T8#4).
- `capture` 자식 프로세스에 TTY 가 없다(T7#3).
- Windows 경로·셸은 범위 밖이다(`capture` 는 `/bin/sh`).
- 서버가 레포 안 경로(`.git/hooks/…`, `mintage.json`)를 돌려주면 `pull` 이 쓴다. 절대·`..`·루트·디렉터리는 막고, `out` 은 사용자가 쓰는 값이라 심층 방어 아이디어로만 남긴다.
