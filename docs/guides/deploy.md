# 배포 설정

`compose.yaml`·`Dockerfile`·서버 환경 변수를 고치는 사람이 지킬 것이다. 서버를 띄우고 갱신하고 백업하는 절차는 사용자 문서 `docs/manual/ko/how-to/deploy-server.md` 에 있다(영어 원본은 `docs/manual/en/how-to/deploy-server.md`).

## 배포 파일이 나눠 맡는 일

| 파일 | 하는 일 |
| --- | --- |
| `compose.yaml` | 서비스 `mintage` 하나. 환경 변수·데이터 볼륨·포트를 정한다. 이미지는 저장소 코드로 빌드한다(`pull_policy: build`) |
| `Dockerfile` | `node:24.21.0-bookworm-slim` 위에서 서버를 타입 제거로 그대로 실행하는 이미지. 웹 관리 화면(`apps/web`)은 빌드 단계에서 Vite 로 빌드해 `/app/web` 에 담는다 |
| `.env.example` | compose 가 채우는 키 목록. `.env` 로 복사해 값을 넣는다 |

`.env` 는 compose 파일 안의 `${…}` 를 채우는 데만 쓰인다. 그 값은 `compose.yaml` 의 `environment:` 에 적은 키만 컨테이너로 간다. 이 밖에 컨테이너는 `Dockerfile` 의 `ENV` 가 정한 값을 받는다.

## 환경 변수를 바꾸면 함께 고치는 곳

키를 더하거나 이름·기본값·뜻을 바꾸면 같은 커밋에서 아래를 고친다.

- `apps/server/src/config.ts`(읽기와 검증), `compose.yaml` 의 `environment:`, `.env.example`
- `docs/guides/configuration.md` 와 `apps/server/.env.example`. 손으로 고치지 않고 `pnpm gen:config` 로 다시 만든다. 다르면 시험이 실패한다
- 사용자 문서 `docs/manual/en/configuration.md` 의 「Server settings」 와 번역본 `docs/manual/ko/configuration.md` 의 「서버 설정」
- 그 키를 쓰는 나머지 자리. `git grep -n <키>` 로 찾는다 — 필수 키의 표와 프록시 설정은 `docs/manual/*/how-to/deploy-server.md` 에, 오류별 해결은 `docs/manual/*/troubleshooting.md` 에도 있다. `docs/superpowers/` 는 이력이라 고치지 않는다

아래는 `.env` 로 받지 않는다.

- `MINTAGE_DATA_DIR` — compose 가 `/data` 로 고정해 넘긴다.
- `MINTAGE_WEB_DIR` — 이미지가 `/app/web`(빌드한 웹 앱)으로 정해 둔다. 이 값이 없으면 서버는 API 와 `/llms.txt` 만 낸다 — 이미지 밖에서 `pnpm dev:server` 로 띄울 때가 그렇다(`.env.example` 끝의 주석).
- `PORT` — 이미지가 `8080` 으로 정해 두고, `compose.yaml` 의 포트 매핑도 컨테이너 쪽을 `8080` 으로 고정한다. 호스트에 여는 포트는 `MINTAGE_PORT` 로 바꾼다.

## 프록시 뒤에서 걸리는 조건

TLS 를 끝내는 리버스 프록시 뒤에서 서버가 받는 요청 주소는 프록시가 넘긴 `http://…` 다. 그래서 웹 화면의 쓰기 요청은 `Origin` 이 `MINTAGE_PUBLIC_URL` 과 글자 그대로(스킴·호스트·포트) 같을 때만 통과한다. 다르면 로그인은 되는데 모든 쓰기가 403 `csrf` 로 거부된다.

`MINTAGE_TRUST_PROXY=1` 이면 로그인 실패 제한(IP 별 1분 10회)이 `X-Forwarded-For` 의 맨 오른쪽 값을 클라이언트 IP 로 쓴다. `0` 이면 소켓 주소다. 프록시 없이 켜면 클라이언트가 그 헤더로 IP 를 바꿔 제한을 피한다.

`MINTAGE_PUBLIC_URL` 이 `https://` 면 세션 쿠키에 `Secure` 가 붙는다.

## 컨테이너 사용자와 데이터 디렉터리

컨테이너는 비루트 사용자 `node`(uid 1000, gid 1000)로 돈다. `DATA_HOST_DIR` 를 그 사용자가 쓸 수 없으면 서버가 `ConfigError: MINTAGE_DATA_DIR: /data 에 쓸 수 없다` 를 남기고 바로 끝난다.

## 종료 순서와 기다리는 시간

서버는 `SIGTERM` 을 받으면 이 순서로 끝난다.

1. 작업 큐를 멈춘다 — 새 작업을 꺼내지 않고, 기다리던 `jobs?wait` 요청을 그 자리의 상태(`done: false` 일 수 있다)로 바로 돌려준다.
2. HTTP 서버를 닫는다 — 새 연결을 받지 않고, 진행 중인 요청에 답한 뒤 연결을 끊는다.
3. 도는 생성 작업이 끝나기를 기다린 뒤 데이터베이스를 닫고 종료한다.

Docker 는 `SIGTERM` 뒤 기본 10초를 기다리고 `SIGKILL` 로 죽인다. 3 에서 10초를 넘는 작업은 그때 끊기고, 다음 기동이 그 작업을 대기열로 되돌려 다시 돌린다 — 결과를 잃지는 않고 시간만 더 든다. 큰 산출물이 많아 자주 끊기면 `compose.yaml` 의 서비스에 `stop_grace_period: 60s` 처럼 기다림을 늘린다.

다시 뜨면 모든 프로젝트를 재조정해 새 서버 판에서 지문이 바뀐 산출물만 다시 만든다.

## 배포한 서버를 확인하는 요청

`/` 는 `Accept` 로 갈린다 — 브라우저(`text/html`)와 `Accept` 가 없거나 `*/*` 인 요청은 웹 앱을 받고, `text/markdown`·`text/plain` 을 더 원하는 요청은 `/llms.txt` 와 같은 안내를 받는다.

```bash
curl -sI "$MINTAGE_PUBLIC_URL/llms.txt" | grep -i content-type      # text/plain; charset=utf-8
curl -s -H 'Accept: text/markdown' "$MINTAGE_PUBLIC_URL/" | head -1   # # mintage-stamp
```

`/llms.txt` 의 서비스 주소는 `MINTAGE_PUBLIC_URL` 로 채워져 있어야 한다.

## 0.1.0 이전에 만든 개발용 데이터

`apps/server/src/schema.sql` 에 있는 표나 열이 빠진 `mintage.sqlite` 만 지우고 새로 시작한다. 이런 데이터베이스도 스키마 판(`PRAGMA user_version`)이 1 이라 판 검사에 걸리지 않고, 빠진 표나 열(예: `outputs.files_fingerprint`)을 처음 읽고 쓸 때 실패한다. 마이그레이션은 없다. `apps/server/src/db.ts` 의 `SCHEMA_VERSION` 이 1 이 아니면 이 절의 기준은 맞지 않으므로 지우지 않는다.

지우면 프로젝트·원본·설정·토큰이 모두 사라진다. 먼저 스키마를 뽑아 `schema.sql` 과 견주고, 빠진 것이 없으면 지우지 않는다.

```bash
docker compose run --rm mintage node -e "for (const r of new (require('node:sqlite').DatabaseSync)('/data/mintage.sqlite', { readOnly: true }).prepare('SELECT sql FROM sqlite_master WHERE sql IS NOT NULL').all()) console.log(r.sql)"
```

빠진 것이 있을 때만 지운다.

```bash
docker compose down
sudo rm -rf "${DATA_HOST_DIR:?}"/mintage.sqlite* "${DATA_HOST_DIR:?}"/blobs
docker compose up -d
```
