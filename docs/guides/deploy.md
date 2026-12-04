# 배포

mintage-stamp 서버를 Docker 로 올리는 방법이다. 이미지는 저장소 코드로 빌드하고(`compose.yaml` 의 `pull_policy: build`), 데이터는 호스트 디렉터리 하나에 쌓인다.

## 필요한 파일

저장소를 서버에 받아 두면 아래가 모두 들어 있다.

| 파일 | 하는 일 |
| --- | --- |
| `compose.yaml` | 서비스 `mintage` 하나. 환경 변수·데이터 볼륨·포트를 정한다 |
| `Dockerfile` | `node:24.21.0-bookworm-slim` 위에서 서버를 타입 제거로 그대로 실행하는 이미지. 웹 관리 화면(`apps/web`)은 빌드 단계에서 Vite 로 빌드해 `/app/web` 에 담는다 |
| `.env.example` | compose 가 채우는 키 목록. `.env` 로 복사해 값을 넣는다 |

`.env` 는 compose 파일 안의 `${…}` 를 채우는 데만 쓰인다. 컨테이너가 받는 값은 `compose.yaml` 의 `environment:` 에 적힌 것뿐이다.

## 환경 변수

| 키 | 필수 | 설명 | 예시 |
| --- | --- | --- | --- |
| `MINTAGE_ADMIN_TOKEN` | 필수(비밀) | 관리 토큰. 범위는 `admin`(폰트 등록·토큰 발급). 32자 이상 | `openssl rand -base64 48` 의 출력 |
| `MINTAGE_PUBLIC_URL` | 필수 | 사람과 에이전트가 이 서비스에 닿는 주소. `/llms.txt` 와 루트 안내에 그대로 실린다 | `https://stamp.example.com` |
| `DATA_HOST_DIR` | 필수 | SQLite 와 blob 을 둘 호스트 경로. 컨테이너 안에서는 `/data` 다 | `/srv/mintage-stamp` |
| `MINTAGE_WORKERS` | 선택(`2`) | 동시에 도는 생성 작업 수, 1–8 | `4` |
| `MINTAGE_PORT` | 선택(`8080`) | 호스트에 여는 포트 | `18080` |
| `MINTAGE_TRUST_PROXY` | 선택(`0`) | `1` 이면 웹 로그인 실패 제한(IP 별 1분 10회)이 `X-Forwarded-For` 의 맨 오른쪽 값을 클라이언트 IP 로 쓴다. 리버스 프록시 뒤에서만 켠다 — 프록시 없이 켜면 클라이언트가 그 헤더로 IP 를 바꿔 제한을 피한다. `0` 이면 소켓 주소 | `1` |

`MINTAGE_DATA_DIR` 는 compose 가 `/data` 로 고정해 넘긴다. `.env` 에 넣지 않는다.

`MINTAGE_WEB_DIR` 는 이미지가 `/app/web`(빌드한 웹 앱)으로 정해 둔다. `.env`·compose 에 넣지 않는다. 이 값이 없으면 서버는 API 와 `/llms.txt` 만 낸다 — 이미지 밖에서 `pnpm dev:server` 로 띄울 때가 그렇다(`.env.example` 끝의 주석).

TLS 를 끝내는 리버스 프록시 뒤에서는 `MINTAGE_PUBLIC_URL` 을 브라우저가 여는 `https://` 주소와 글자 그대로(스킴·호스트·포트) 맞춘다. 서버가 받는 요청 주소는 프록시가 넘긴 `http://…` 라서, 웹 화면의 쓰기 요청은 `Origin` 이 `MINTAGE_PUBLIC_URL` 과 같을 때만 통과한다. 다르면 로그인은 되는데 모든 쓰기가 403 `csrf` 로 거부된다.

## `.env` 준비

`.env.example` 을 복사해 값을 채우고, 이 문서의 셸 명령이 쓰는 값(`$DATA_HOST_DIR`·`$MINTAGE_PUBLIC_URL`·`$MINTAGE_ADMIN_TOKEN`)을 지금 셸에 불러온다. compose 는 `.env` 를 스스로 읽지만 셸은 읽지 않는다.

```bash
cp .env.example .env       # 값을 채운다
set -a; . ./.env; set +a   # .env 의 값을 셸 변수로 불러온다. .env 를 고치면 다시 한다
```

## 데이터 디렉터리 권한

컨테이너는 비루트 사용자 `node`(uid 1000, gid 1000)로 돈다. `DATA_HOST_DIR` 를 그 사용자가 쓸 수 있어야 한다.

```bash
sudo mkdir -p "$DATA_HOST_DIR"
sudo chown 1000:1000 "$DATA_HOST_DIR"
```

쓸 수 없으면 컨테이너가 `ConfigError: MINTAGE_DATA_DIR: /data 에 쓸 수 없다` 를 남기고 바로 끝난다.

## 실행과 확인

```bash
docker compose up -d --build
```

떠 있는지는 health 로 본다. 인증 없이 열린다.

```bash
curl -s "$MINTAGE_PUBLIC_URL/api/v1/health"
# {"ok":true,"version":"0.1.0","api":1,"core":"0.1.0","renderer":"1"}
```

에이전트가 읽는 안내는 `/llms.txt` 다. 첫 줄이 `# mintage-stamp` 이고 서비스 주소가 `MINTAGE_PUBLIC_URL` 로 채워져 있어야 한다.

```bash
curl -s "$MINTAGE_PUBLIC_URL/llms.txt" | head -5
curl -sI "$MINTAGE_PUBLIC_URL/llms.txt" | grep -i content-type   # text/plain; charset=utf-8
```

브라우저로 `$MINTAGE_PUBLIC_URL` 을 열면 웹 관리 화면이 뜬다. `/` 는 `Accept` 로 갈린다 — 브라우저(`text/html`)와 `Accept` 가 없거나 `*/*` 인 요청은 웹 앱을 받고, `text/markdown`·`text/plain` 을 더 원하는 요청은 `/llms.txt` 와 같은 안내를 받는다.

```bash
curl -s -H 'Accept: text/markdown' "$MINTAGE_PUBLIC_URL/" | head -1   # # mintage-stamp
```

이미지에는 `HEALTHCHECK` 가 들어 있다. `docker compose ps` 의 상태가 `healthy` 가 되면 기동이 끝난 것이다.

## 웹 관리 화면

웹 화면에는 관리 토큰(`MINTAGE_ADMIN_TOKEN`)으로만 로그인한다. 프로젝트·원본·설정·산출물·템플릿·프리셋·토큰을 모두 다룬다. 브라우저에는 토큰이 남지 않고 `HttpOnly` 세션 쿠키 `mintage_session` 만 남는다.

- 「30일 동안 로그인 유지」를 고르면 30일, 아니면 브라우저를 닫을 때까지(서버 쪽 만료 12시간) 유지된다.
- `MINTAGE_PUBLIC_URL` 이 `https://` 면 쿠키에 `Secure` 가 붙는다.
- 로그인 실패가 한 IP 에서 1분에 10회를 넘으면 그 1분 동안 429 로 막는다. 리버스 프록시 뒤라면 `MINTAGE_TRUST_PROXY=1` 로 켜야 프록시 주소 하나가 막히지 않는다(환경 변수 표).
- 관리 토큰을 바꿔 다시 띄우면 모든 웹 세션이 지워진다 — 다시 로그인한다.
- 프록시 뒤에서는 `MINTAGE_PUBLIC_URL` 이 필수 조건을 하나 더 갖는다: 브라우저가 여는 주소와 글자 그대로 같아야 쓰기가 통과한다(환경 변수 표 아래 문단).

## 첫 토큰 발급

관리 토큰은 서버 운영자만 쓴다. 프로젝트의 CI 나 에이전트에는 관리 토큰으로 `push`(원본·매니페스트·템플릿 쓰기) 나 `read`(읽기만) 토큰을 발급해 준다. 웹 화면의 「토큰」 에서 발급해도 되고, 아래처럼 API 로 해도 된다.

```bash
curl -s -X POST "$MINTAGE_PUBLIC_URL/api/v1/tokens" \
  -H "Authorization: Bearer $MINTAGE_ADMIN_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"name":"ci","scope":"push","project":"tote-notes"}'
# {"id":"…","name":"ci","scope":"push","project":"tote-notes","token":"ms_…"}
```

`project` 를 주면 그 프로젝트 전용 토큰이 된다(다른 프로젝트는 403). 빼면 모든 프로젝트 토큰이고, 프로젝트 만들기(`mintage init` 이 없는 프로젝트를 만들 때)는 모든 프로젝트 `push` 토큰만 된다. 프로젝트 토큰은 그 프로젝트가 서버에 이미 있어야 발급된다(없으면 404). 발급한 토큰 목록은 `GET /api/v1/tokens` 로 본다.

`token` 은 이 응답에서 한 번만 보인다. 서버에는 해시만 남는다. 토큰을 거둘 때는 `DELETE /api/v1/tokens/<id>` 를 관리 토큰으로 부른다.

## 갱신과 재시작

새 코드를 받은 뒤 `docker compose up -d --build` 를 다시 한다. 환경 변수를 바꾼 뒤에도 같다 — 떠 있는 컨테이너는 `up` 때의 값으로 돈다.

서버는 `SIGTERM` 을 받으면 이 순서로 끝난다.

1. 작업 큐를 멈춘다 — 새 작업을 꺼내지 않고, 기다리던 `jobs?wait` 요청을 그 자리의 상태(`done: false` 일 수 있다)로 바로 돌려준다.
2. HTTP 서버를 닫는다 — 새 연결을 받지 않고, 진행 중인 요청에 답한 뒤 연결을 끊는다.
3. 도는 생성 작업이 끝나기를 기다린 뒤 데이터베이스를 닫고 종료한다.

Docker 는 `SIGTERM` 뒤 기본 10초를 기다리고 `SIGKILL` 로 죽인다. 3 에서 10초를 넘는 작업은 그때 끊기고, 다음 기동이 그 작업을 대기열로 되돌려 다시 돌린다 — 결과를 잃지는 않고 시간만 더 든다. 큰 산출물이 많아 자주 끊기면 `compose.yaml` 의 서비스에 `stop_grace_period: 60s` 처럼 기다림을 늘린다.

다시 뜨면 모든 프로젝트를 재조정해 새 서버 판에서 지문이 바뀐 산출물만 다시 만든다.

## 백업

`DATA_HOST_DIR` 하나가 전부다(`mintage.sqlite` 와 `blobs/`). 일관된 사본이 필요하면 컨테이너를 멈춘 뒤 디렉터리째 복사한다.

## 0.1.0 이전에 만든 개발용 데이터

0.1.0 전의 개발 빌드로 만든 데이터 디렉터리는 지우고 새로 시작한다. 배포 전이라 마이그레이션을 두지 않았다. 그 무렵의 `mintage.sqlite` 도 스키마 판(`PRAGMA user_version`)이 1 이지만 `outputs.files_fingerprint` 열이 없어, 서버가 뜬 뒤 산출물을 읽고 쓸 때 실패한다.

```bash
docker compose down
sudo rm -rf "$DATA_HOST_DIR"/mintage.sqlite* "$DATA_HOST_DIR"/blobs
docker compose up -d
```
