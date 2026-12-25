<!-- source: docs/manual/en/how-to/deploy-server.md @ v0.2.0 -->
# 서버 배포하기

Docker 로 mintage-stamp 서버를 띄우고, 갱신하고, 백업합니다. 서버를 운영하는 사람을 위한 문서입니다.

서버는 컨테이너 하나이고 그 옆에 PostgreSQL 컨테이너가 있습니다. 이미지는 이 저장소의 코드로 빌드합니다. 그림 파일은 호스트의 디렉터리 하나에, 데이터베이스는 Docker 볼륨에 들어갑니다.

## 준비하기

Compose 2.24.4 이상이 있는 Docker 와 Git, 그리고 브라우저와 CLI 가 닿을 수 있는 주소가 필요합니다.

1. 코드를 받고 설정 파일을 만드세요.

   ```bash
   git clone https://github.com/jang2162/mintage-stamp.git
   cd mintage-stamp
   cp .env.example .env
   ```

2. `.env` 에 필수 값 다섯 개를 채우세요. 각 값의 설명은 [서버 설정](../configuration.md#서버-설정) 표에 있습니다.

   | 키 | 값 |
   | --- | --- |
   | `MINTAGE_ADMIN_TOKEN` | 32자 이상의 비밀 값. 예: `openssl rand -base64 48` 의 출력 |
   | `PUBLIC_URL` | 사람이 여는 주소. 예: `https://stamp.example.com` |
   | `DATA_HOST_DIR` | 그림 파일을 둘 호스트 디렉터리. 예: `/srv/mintage-stamp` |
   | `POSTGRES_PASSWORD` | 데이터베이스 비밀번호. 예: `openssl rand -hex 24` 의 출력 |
   | `MINTAGE_APP_DB_PASSWORD` | 두 번째 데이터베이스 비밀번호. 앞의 것과 다르게 정하세요 |

3. 값을 셸로 불러오세요. Compose 는 `.env` 를 스스로 읽지만, 이 문서의 명령에도 그 값이 필요합니다. `.env` 를 고치면 다시 하세요.

   ```bash
   set -a; . ./.env; set +a
   ```

4. 데이터 디렉터리를 만드세요. 컨테이너는 사용자 1000 으로 돌기 때문에, 그 사용자가 쓸 수 있어야 합니다.

   ```bash
   sudo mkdir -p "$DATA_HOST_DIR"
   sudo chown 1000:1000 "$DATA_HOST_DIR"
   ```

## 실행하고 확인하기

```bash
docker compose up -d --build --wait
```

서버가 준비되면 명령이 끝납니다. 보조 컨테이너 `migrate` 와 `grant` 는 데이터베이스를 준비하고 멈춥니다. 상태 주소는 토큰 없이 열립니다.

```bash
curl -s "$PUBLIC_URL/ready"
```

```json
{"status":"ready","checks":{"db":"ok","migrations":"ok"}}
```

데이터베이스에 닿지 못하면 `/ready` 는 503 으로 답합니다. `/health` 는 프로세스가 살아 있는지만 알립니다.

브라우저로 주소를 열면 웹 관리 화면이 보입니다. 코딩 에이전트는 같은 주소의 `/llms.txt` 를 읽습니다.

## 리버스 프록시 뒤에 두기

HTTPS 로 열려면 리버스 프록시를 쓰세요. 프록시는 컨테이너의 `3000` 포트나 호스트의 `MINTAGE_PORT` 로 넘겨야 합니다. 설정 두 개가 중요합니다.

- `PUBLIC_URL` 은 브라우저의 주소와 스킴·호스트·포트까지 똑같아야 합니다. 다르면 웹 관리 화면에 로그인은 되지만 모든 변경이 `csrf` 로 거부됩니다.
- `MINTAGE_TRUST_PROXY=1` 로 두세요. 그래야 로그인 실패를 프록시가 아니라 방문자별로 셉니다.

> [!WARNING]
> `MINTAGE_TRUST_PROXY` 는 프록시 뒤에서만 켜세요. 프록시가 없으면 클라이언트가 IP 주소를 속여 로그인 제한을 피할 수 있습니다.

## 첫 토큰 발급하기

관리 토큰은 운영자만 쓰세요. CLI·CI·에이전트에는 범위가 더 좁은 토큰을 주세요.

| 범위 | 할 수 있는 일 |
| --- | --- |
| `read` | 산출물을 받고 설정을 읽습니다 |
| `push` | `read` 에 더해 원본을 올리고 설정과 템플릿을 저장합니다 |

토큰은 웹 관리 화면의 **토큰** 화면이나 API 로 발급하세요.

```bash
curl -s -X POST "$PUBLIC_URL/api/v1/tokens" \
  -H "Authorization: Bearer $MINTAGE_ADMIN_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"name":"first","scope":"push"}'
```

```json
{"id":"…","name":"first","scope":"push","project":null,"token":"ms_…"}
```

`token` 값은 한 번만 보입니다. 서버에는 해시만 남습니다.

토큰을 프로젝트 하나로 제한하려면 `"project":"my-app"` 을 더하세요. 그 프로젝트가 이미 있어야 합니다. 프로젝트는 모든 프로젝트용 토큰만 만들 수 있고, `mintage init` 이 필요할 때 이 일을 합니다.

토큰을 폐기하려면 **토큰** 화면을 쓰거나 관리 토큰으로 `DELETE /api/v1/tokens/<id>` 를 보내세요.

## 갱신하거나 설정 바꾸기

새 코드를 받고, 서버를 멈춘 뒤, 다시 빌드해 띄우세요.

```bash
git pull
docker compose stop mintage
docker compose up -d --build --wait
```

`.env` 를 바꾼 뒤에도 마지막 명령을 실행하세요. 떠 있는 컨테이너는 옛 값을 씁니다.

서버는 새 판 때문에 달라지는 산출물만 다시 만듭니다. 재시작으로 끊긴 생성은 스스로 다시 시작합니다. 관리 토큰을 바꾸면 모두 웹 관리 화면에 다시 로그인해야 합니다.

데이터베이스 비밀번호 두 개는 데이터베이스 볼륨을 만들 때 정해집니다. 나중에 바꾸려면 [문제 해결](../troubleshooting.md#password-authentication-failed)을 보세요.

## 0.1.0 에서 올리기

0.1.0 은 모든 것을 SQLite 파일에 두었습니다. 0.2.0 은 PostgreSQL 을 쓰고, 처음 뜰 때 데이터를 옮깁니다. 토큰, 로그인, 주소는 그대로 쓸 수 있고 CLI 0.1.0 도 새 서버에서 됩니다.

> [!WARNING]
> 0.1.0 으로 되돌릴 수 있지만, 올린 뒤에 바꾼 것은 옛 데이터에 없습니다. 올린 날에 서버를 확인하세요.

1. 서버를 멈추고 데이터 디렉터리를 다른 디스크에 복사하세요.

   ```bash
   docker compose stop
   sudo cp -a "$DATA_HOST_DIR" "<BACKUP_DIR>"
   ```

2. 새 코드를 받으세요. `.env` 에 `POSTGRES_PASSWORD` 와 `MINTAGE_APP_DB_PASSWORD` 를 더하고, `MINTAGE_PUBLIC_URL` 의 이름을 `PUBLIC_URL` 로 바꾸세요. 옛 이름은 1.0.0 까지 됩니다.

3. 아무것도 바꾸지 않고 데이터를 검사하세요.

   ```bash
   docker compose run --rm --no-deps --build migrate sqlite check
   ```

4. 띄운 뒤 옮긴 결과를 보세요. 테이블 12개가 모두 `일치` 로 끝나야 합니다.

   ```bash
   docker compose up -d --build --wait
   docker compose logs migrate
   ```

하나라도 다르면 옮긴 것을 되돌리고 서버는 뜨지 않습니다. 옛 파일은 고치지 않습니다. 리버스 프록시가 컨테이너에 바로 닿는다면 포트를 `8080` 에서 `3000` 으로 바꾸세요.

되돌리려면 서버를 멈추고, `v0.1.0` 을 체크아웃하고, `MINTAGE_PUBLIC_URL` 을 다시 적고 `docker compose up -d --build` 를 실행하세요.

## 백업하기

데이터베이스를 먼저, 그림 파일을 나중에 백업하세요. 이 순서면 데이터베이스가 가리키는 파일이 모두 사본에 있고, 서버를 멈추지 않아도 됩니다.

```bash
docker compose exec -T postgres pg_dump -U postgres -Fc mintage > mintage.dump
sudo cp -a "$DATA_HOST_DIR" "<BACKUP_DIR>"
```

새 서버에 복원하려면 그림 파일을 `DATA_HOST_DIR` 에 되돌려 놓으세요. 소유자는 사용자 1000 이어야 합니다. 덤프에는 데이터베이스 역할이 없으니, 불러오기 전에 만드세요.

```bash
docker compose up -d --wait postgres
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d mintage <<'SQL'
CREATE ROLE app_owner NOLOGIN;
CREATE ROLE app_user NOLOGIN;
CREATE ROLE app_system NOLOGIN BYPASSRLS;
GRANT app_owner, app_user, app_system TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
SQL
docker compose exec -T postgres pg_restore --exit-on-error -U postgres -d mintage < mintage.dump
docker compose up -d --build --wait
```

## 다음

- [시작하기](../getting-started.md): 첫 이미지를 만듭니다.
- [설정](../configuration.md#서버-설정): 선택 서버 설정을 봅니다.
- [문제 해결](../troubleshooting.md): 서버가 뜨지 않을 때 봅니다.
