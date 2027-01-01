# 배포 설정

`compose.yaml`·`Dockerfile`·서버 환경 변수를 고치는 사람이 지킬 것이다. 서버를 띄우고 갱신하고 백업하는 절차는 사용자 문서 `docs/manual/ko/how-to/deploy-server.md` 에 있다(영어 원본은 `docs/manual/en/how-to/deploy-server.md`).

## 바꿀 환경 변수

버전을 올리기 전에 서버의 `.env`(Komodo 면 Stack Environment)를 이 표에 맞춘다. 옛 이름은 받지 않는다. `.env` 의 옛 이름은 컨테이너에 넘어가지 않아 서버가 알리지 못하니, 배포 전에 이 표로 확인한다.

| 버전 | 옛 이름 | 새 이름 | 할 일 |
| --- | --- | --- | --- |
| 0.2.0 | `MINTAGE_PUBLIC_URL` | `PUBLIC_URL` | 이름을 바꾼다. 값은 그대로다 |
| 0.2.0 | | `POSTGRES_PASSWORD` | 새로 더한다(비밀). 예: `openssl rand -hex 24` |
| 0.3.0 | | `AUTH_SECRET` | 새로 더한다(비밀). 만들기: `openssl rand -base64 32` |
| 0.3.0 | | `SECRET_ENCRYPTION_KEYS` | 새로 더한다(비밀). 만들기: `echo "k1:$(openssl rand -base64 32)"`. `k1:` 까지가 값이다. 잃으면 등록한 인증 앱을 쓸 수 없으니 사본을 둔다 |
| 0.3.0 | `MINTAGE_TRUST_PROXY` | `TRUST_PROXY` | `1` 대신 프록시의 주소나 대역을 적는다. 프록시와 함께 쓰는 Docker 네트워크의 대역이다. 사설 주소 전체면 `uniquelocal` |
| 0.3.0 | `MINTAGE_ADMIN_TOKEN` | | 쓰지 않는다. 되돌릴 일이 없다고 정한 뒤에 지운다 |

`AUTH_SECRET` 과 `SECRET_ENCRYPTION_KEYS` 는 빠뜨렸을 때와 틀렸을 때가 다르다.

| `.env` 의 값 | 멈추는 곳과 글 | 쓰던 서버 |
| --- | --- | --- |
| 없거나 비었다 | compose. `required variable SECRET_ENCRYPTION_KEYS is missing a value: SECRET_ENCRYPTION_KEYS is required. …` | 그대로 돈다. `stop` 도 같은 글로 멈춘다 |
| 형식이 틀렸다 | `migrate` 의 로그. `설정 오류 1건:` 과 `SECRET_ENCRYPTION_KEYS: 1번째 키가 …` | **내려가 있다.** compose 는 값의 형식을 보지 않아 옛 컨테이너를 먼저 내린다 |

그래서 내리기 전에 `docker compose run --rm --no-deps --build migrate config check` 로 본다. 쓰던 서버를 건드리지 않고, 비밀 값은 `****` 로 나온다. Komodo 처럼 compose 를 대신 부르는 도구에는 이 단계가 없으니 서버의 셸에서 한 번 돌리고 배포한다.

`TRUST_PROXY` 는 없어도 뜨고 경고만 남긴다(아래 「프록시 뒤에서 걸리는 조건」). 두 키를 잃거나 바꾸면 무엇이 안 되는지와 키를 바꾸는 순서는 사용자 문서 「비밀 키 두 개 지키기」 에 있다.

되돌릴 때는 옛 이름을 다시 적는다. 새로 더한 두 키는 지우지 않는다. 다시 올릴 때 다른 키면 인증 앱의 코드가 모두 거부된다. 0.1.0 은 `PUBLIC_URL` 을 읽지 않고, 0.2.x 는 `MINTAGE_ADMIN_TOKEN` 이 없으면 뜨지 않는다.

0.3.0 에서 이름이 없어진 둘은 `.env` 에 남아 있어도 뜬다. compose 가 컨테이너에 넘겨 서버가 로그로 알린다. 0.2.x 로 되돌릴 때 `.env` 를 고치지 않게 하려는 것이라 `config.ts` 의 `RENAMED` 가 아니라 `RETIRED` 에 적는다.

## 관리자 토큰이 계정으로 바뀌는 과정

- `migrate` 가 0.2.x 의 관리자 토큰을 90일 만료로 한 번 옮긴다. 환경 변수가 아니라 0.2.x 가 DB(`meta`)에 적어 둔 해시를 읽는다. 다시 올려도 만료일은 늘지 않는다(`apps/server/src/repo/previous-admin-token.ts`).
- 쓰던 서버인지는 `public` 에 테이블이 있는지로 가른다. 0.1.0 에서 바로 올리면 그때는 비어 있어 `migrate` 가 SQLite 를 옮긴 뒤 따로 표시한다. 표시가 없으면 계정을 만들 때까지 CLI 의 토큰이 모두 401 이다.
- 첫 설정에서 로그인 방식(비밀번호, 비밀번호와 2단계 인증)을 고른다. 인터넷에 열린 서버는 뒤의 것을 고른다. 잘못 골랐으면 `mintage-server admin sign-in-policy` 로 바꾼다. 서버를 다시 띄우지 않는다.
- 0.2.x 로 되돌리면 그동안 웹은 관리자 토큰 하나로 열린다. 2단계 인증은 계정에 걸린 것이라 계정이 없는 버전을 지키지 못한다.
- 이 버전은 `public` 의 테이블을 바꾸지 않는다. 더하면 0.2.x 의 `migrate` 가 모르는 마이그레이션을 보고 멈춰 되돌릴 수 없다.
- 설정 키와 복구 키는 표준 출력에만 나간다. 로거를 거치게 바꾸지 않는다. 로그를 모으는 곳과 트레이스에 키가 남는다.
- 의존성을 설치하는 단계는 `.pnpmfile.cjs` 도 함께 복사한다. 없으면 잠금 파일의 해시와 달라 설치가 실패한다.

## 배포 파일이 나눠 맡는 일

| 파일 | 하는 일 |
| --- | --- |
| `compose.yaml` | 아래 서비스 다섯. 환경 변수, 볼륨, 포트를 정한다. `up` 할 때마다 저장소 코드로 이미지를 빌드한다 |
| `Dockerfile` | `node:24.21.0-bookworm-slim` 위에서 서버를 타입 제거로 그대로 실행하는 이미지. 웹 관리 화면(`apps/web`)은 빌드 단계에서 Vite 로 빌드해 `/app/web` 에 담는다 |
| `docker/mintage-server` | 이미지의 명령. 텔레메트리 훅을 먼저 걸고 `apps/server/src/cli.ts` 를 부른다 |
| `.env.example` | compose 가 채우는 키 목록. `.env` 로 복사해 값을 넣는다 |
| `scripts/image-check.sh` | 0.1.0 의 표본을 옮기며 뜨는지, 올리기 전 백업이 복원되는지 본다. CI 의 `image` 잡이 부른다. 위 파일을 고치면 돌린다 |

| 서비스 | 하는 일 | DB 로그인 |
| --- | --- | --- |
| `postgres` | PostgreSQL 17. 볼륨 `pgdata`. 빈 볼륨으로 처음 뜰 때 `mintage_app` 로그인을 만든다 | |
| `backup` | 이 버전의 마이그레이션을 처음 적용하기 전에 DB 를 볼륨 `backups` 에 백업한다(아래 「올리기 전 백업」). 마치면 끝난다 | `postgres` |
| `migrate` | `mintage-server migrate`. 스키마를 올리고 0.1.0 의 SQLite 를 옮긴다. 마치면 끝난다 | `postgres`(슈퍼유저) |
| `grant` | `mintage-server grant-app-login`. 로그인에 필요한 권한만 준다. 마치면 끝난다 | `postgres` |
| `mintage` | 서버. 컨테이너 안의 포트는 0.1.0 과 같은 8080 이다 | `mintage_app` |

- **`mintage` 가 슈퍼유저로 접속하지 않게 한다.** 슈퍼유저는 행 수준 보안을 건너뛰어 조직 격리가 걸리지 않는다.
- 두 로그인은 권한만 다르고 비밀번호는 `POSTGRES_PASSWORD` 하나를 함께 쓴다.
- **`build` 는 `migrate` 하나에만 둔다.** 서비스마다 두면 같은 이름의 이미지를 동시에 내보내다 `already exists` 로 가끔 실패한다.
- **기본값 안에 필수 검사를 겹치지 않는다**(`${A:-${B:?…}}`). Compose 2.x 는 `A` 가 있어도 안쪽 검사에서 멈춘다.
- **환경 변수는 이름 하나만 받는다.** 이름을 바꾸면 옛 이름을 함께 받지 않고 `apps/server/src/config.ts` 의 `RENAMED` 와 위 표에 적는다. 서버는 옛 이름이 보이면 알리고 뜨지 않는다.
- 지원하는 가장 낮은 Compose 는 2.24.4 다. 이 파일들을 고치면 새 버전뿐 아니라 2.x 에서도 풀어 본다.
- **서비스 이름 `mintage` 를 바꾸지 않는다.** 서버에만 있는 override 파일이 이 이름을 가리킨다.
- **compose 프로젝트 이름(Komodo 면 Stack 이름)을 바꾸지 않는다.** 볼륨 이름의 앞부분이라 바꾸면 빈 DB 로 뜬다.
- 서버는 DB 하나에 하나만 돈다. 두 번째는 60초를 기다리다 끝난다(`apps/server/src/server-lock.ts`).

`.env` 는 compose 파일 안의 `${…}` 를 채우는 데만 쓰인다. 그 값은 `compose.yaml` 의 `environment:` 에 적은 키만 컨테이너로 간다. 이 밖에 컨테이너는 `Dockerfile` 의 `ENV` 가 정한 값을 받는다.

## 올리기 전 백업

`backup` 은 `migrate` 앞에서 돌고, 성공으로 끝나야 `migrate` 가 시작한다. compose 는 쓰던 서버를 내린 뒤에 이것을 돌리므로 백업과 마이그레이션 사이에 쌓이는 것이 없다. 사람이 쓰는 법(꺼내기, 되돌리기)은 사용자 문서 「업데이트 전 백업」 에 있다.

| DB | 하는 일 |
| --- | --- |
| 비었다(새 설치, 0.1.0 에서 바로 올릴 때) | 아무것도 하지 않는다. 0.1.0 의 자료는 SQLite 파일에 있고 `migrate` 가 고치지 않는다 |
| 0.2.x 다 | `before-0.3.0.dump` 로 백업하고 `pg_restore --list` 로 읽히는지 본다. 권한은 600 이다 |
| 0.3.0 의 마이그레이션이 있다(`core.instance`) | 아무것도 하지 않는다. 0.2.x 로 되돌렸다가 다시 올릴 때도 그렇다 |

- **남는 파일은 하나다.** 적용하기 전에 다시 돌면 지금의 DB 로 바꾼다. 백업은 됐는데 `migrate` 가 멈춰(형식이 틀린 키) 앞 버전으로 며칠 더 쓰다가 다시 올리는 경우가 있다. 처음 것을 남기면 그 며칠이 백업에 없다. 새 파일을 다 쓰고 읽어 본 뒤에 바꾸므로 백업이 실패하면 앞의 것이 남는다.
- **DB 를 바꾸는 버전을 낼 때마다 `compose.yaml` 의 `file` 과 `state` 를 그 버전의 것으로 고친다.** 그대로 두면 새 마이그레이션 앞에서 「이미 적용」 으로 보고 지나간다. `scripts/image-check.sh` 와 사용자 문서의 파일 이름도 함께 고친다. 마이그레이션이 늘었는데 고치지 않으면 `apps/server/test/backup-step.test.ts` 가 떨어진다. `@sillplate/*` 를 올려 늘어난 것도 잡는다.
- 0.2.x 의 `compose.yaml` 에는 `backup` 이 없다. 되돌리면 compose 가 `Found orphan containers` 경고를 내지만 그대로 뜨고, 볼륨도 남는다.

## Komodo 로 올릴 때

Stack 의 Ignore Services 에 `backup`, `migrate`, `grant` 를 모두 넣는다. 할 일을 마치면 끝나는 서비스라, 하나라도 빠지면 잘 떠 있어도 Stack 이 `unhealthy` 로 보인다. 0.3.0 에서 `backup` 이 새로 생겼으니 올리기 전에 더한다.

배포한 뒤 `backup` 의 로그가 `백업했습니다` 로 끝났는지 본다. 볼륨 이름은 `<Stack 이름>_backups` 다.

## 서버에 두는 override 파일

프록시와 같은 Docker 네트워크에 붙이고 포트를 닫는 서버는 `compose.override.yaml` 을 쓴다. 저장소에는 커밋하지 않는다. `.env` 에 `PROXY_NETWORK`(이미 있는 네트워크의 이름)를 더한다.

```yaml
services:
  mintage:
    ports: !reset []
    networks:
      - proxy

networks:
  proxy:
    external: true
    name: ${PROXY_NETWORK:?PROXY_NETWORK is required}
```

- `compose.yaml` 이 `mintage` 에 `default` 를 적어 두어 두 목록이 합쳐진다. 0.1.0 때 쓰던 이 모양의 파일은 고치지 않아도 된다.
- **`networks: !override` 를 쓰면 합쳐지지 않는다.** 그때는 `default` 도 적는다. 빠지면 서버가 `postgres` 를 찾지 못해 뜨지 않는다(`getaddrinfo ENOTFOUND postgres`).
- `mintage` 의 `volumes` 를 바꾸면 `migrate` 의 것도 똑같이 바꾼다. 다르면 옮긴 파일을 서버가 보지 못한다.
- 프록시는 `mintage` 의 8080 포트로 넘긴다. `environment` 의 `PORT` 를 바꾸면 상태 확인도 따라간다.

## 환경 변수를 바꾸면 함께 고치는 곳

키를 더하거나 이름·기본값·뜻을 바꾸면 같은 커밋에서 아래를 고친다.

- `apps/server/src/config.ts`(읽기와 검증), `compose.yaml` 의 `environment:`, `.env.example`
- `docs/guides/configuration.md` 와 `apps/server/.env.example`. 손으로 고치지 않고 `pnpm gen:config` 로 다시 만든다. 다르면 시험이 실패한다
- 사용자 문서 `docs/manual/en/configuration.md` 의 「Server settings」 와 번역본 `docs/manual/ko/configuration.md` 의 「서버 설정」
- 그 키를 쓰는 나머지 자리. `git grep -n <키>` 로 찾는다 — 필수 키의 표와 프록시 설정은 `docs/manual/*/how-to/deploy-server.md` 에, 오류별 해결은 `docs/manual/*/troubleshooting.md` 에도 있다. `docs/superpowers/` 는 이력이라 고치지 않는다

아래는 `.env` 로 받지 않는다.

- `MINTAGE_DATA_DIR` — compose 가 `/data` 로 고정해 넘긴다.
- `MINTAGE_WEB_DIR` — 이미지가 `/app/web`(빌드한 웹 앱)으로 정해 둔다. 이 값이 없으면 서버는 API 와 `/llms.txt` 만 낸다 — 이미지 밖에서 `pnpm dev:server` 로 띄울 때가 그렇다(`apps/server/.env.example`).
- `PORT` — 서버와 이미지의 기본값은 `3000` 이지만 `compose.yaml` 이 `8080` 으로 고정한다. 0.1.0 의 컨테이너 포트라, 바꾸면 컨테이너에 바로 연결한 프록시가 끊긴다. 호스트에 여는 포트는 `MINTAGE_PORT` 로 바꾼다.
- `DATABASE_URL` — compose 가 서비스마다 정한다. 비밀번호는 주소에 넣지 않고 `PGPASSWORD` 로 넘긴다. 비밀번호의 `@`, `/`, `:` 이 주소를 깨기 때문이다.

## 프록시 뒤에서 걸리는 조건

TLS 를 끝내는 리버스 프록시 뒤에서 서버가 받는 요청 주소는 프록시가 넘긴 `http://…` 다. `PUBLIC_URL` 이 `https` 면 첫 설정, 로그인, 비밀번호 변경, 복구는 `https` 로 온 것만 받는다. 브라우저가 보내는 `Origin` 의 스킴으로 보고, `Origin` 이 없으면 `TRUST_PROXY` 에 적은 프록시가 보낸 `X-Forwarded-Proto` 로 본다. 화면은 `http` 로 열리면 비밀번호 칸을 그리기 전에 `PUBLIC_URL` 로 옮긴다.

`TRUST_PROXY` 를 빠뜨려도 로그인은 된다. 대신 모든 사람이 프록시의 주소 하나로 보여, 누군가 10번 틀리면 처음 쓰는 브라우저의 로그인이 15분 동안 막힌다. 전에 로그인한 브라우저는 따로 세므로 들어온다. 서버가 뜰 때 로그로 알린다.

`TRUST_PROXY` 의 대역 안에서 바로 접속하는 클라이언트는 `X-Forwarded-For` 로 IP 를 바꿔 제한을 피할 수 있다. 호스트에 연 포트로 온 요청도 Docker 네트워크의 주소로 보이므로, 프록시가 컨테이너면 위 override 파일처럼 포트를 닫는다.

`PUBLIC_URL` 이 `https://` 면 세션 쿠키에 `Secure` 가 붙는다.

## 컨테이너 사용자와 데이터 디렉터리

컨테이너는 비루트 사용자 `node`(uid 1000, gid 1000)로 돈다. `DATA_HOST_DIR` 를 그 사용자가 쓸 수 없으면 `migrate` 가 DB 를 건드리기 전에 `MINTAGE_DATA_DIR: /data에 쓸 수 없습니다` 와 할 일을 남기고 끝난다. 서버는 뜨지 않는다.

## 종료 순서와 기다리는 시간

서버는 `SIGTERM` 을 받으면 이 순서로 끝난다.

1. 작업 큐를 멈춘다 — 새 작업을 꺼내지 않고, 기다리던 `jobs?wait` 요청을 그 자리의 상태(`done: false` 일 수 있다)로 바로 돌려준다.
2. HTTP 서버를 닫는다 — 새 연결을 받지 않고, 진행 중인 요청에 답한 뒤 연결을 끊는다.
3. 도는 생성 작업이 끝나기를 기다린 뒤 데이터베이스를 닫고 종료한다.

`compose.yaml` 은 `SIGTERM` 뒤 60초를 기다리게 한다(`stop_grace_period`). 그래도 끝나지 않은 작업은 `SIGKILL` 로 끊기고, 다음 기동이 대기열로 되돌려 다시 돌린다 — 결과를 잃지는 않고 시간만 더 든다.

다시 뜨면 모든 프로젝트를 재조정해 새 서버 판에서 지문이 바뀐 산출물만 다시 만든다.

## 상태 주소

| 주소 | 뜻 |
| --- | --- |
| `/health` | 프로세스가 살아 있다. DB 는 보지 않는다 |
| `/ready` | DB 에 닿고 마이그레이션이 끝났다. 아니면 2초 안에 503 이다. compose 의 상태 확인과 감시는 이것을 쓴다 |
| `/api/config` | 화면에 공개하는 설정 |
| `/api/v1/health` | CLI 가 버전을 볼 때 쓴다. `api` 를 올리면 나가 있는 CLI 가 모두 멈춘다 |

`docker compose run --rm migrate migrate status` 는 DB 모드(`roles` 여야 한다)와 남은 마이그레이션을 보인다.

## 배포한 서버를 확인하는 요청

`/` 는 `Accept` 로 갈린다 — 브라우저(`text/html`)와 `Accept` 가 없거나 `*/*` 인 요청은 웹 앱을 받고, `text/markdown`·`text/plain` 을 더 원하는 요청은 `/llms.txt` 와 같은 안내를 받는다.

```bash
curl -sI "$PUBLIC_URL/llms.txt" | grep -i content-type      # text/plain; charset=utf-8
curl -s -H 'Accept: text/markdown' "$PUBLIC_URL/" | head -1   # # mintage-stamp
```

`/llms.txt` 의 서비스 주소는 `PUBLIC_URL` 로 채워져 있어야 한다.
