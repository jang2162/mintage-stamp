<!-- source: docs/manual/en/how-to/deploy-server.md @ v0.3.0 -->
# 서버 배포하기

Docker 로 mintage-stamp 서버를 시작하고, 갱신하고, 백업합니다. 서버를 운영하는 사람을 위한 문서입니다.

서버는 컨테이너 하나이고 그 옆에 PostgreSQL 컨테이너가 있습니다. 이미지는 이 저장소의 코드로 빌드합니다. 이미지 파일은 호스트의 디렉터리 하나에, 데이터베이스는 Docker 볼륨에 들어갑니다.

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
   | `AUTH_SECRET` | 로그인 쿠키에 서명하는 32자 이상의 비밀 값. 예: `openssl rand -base64 32` 의 출력. 로그인할 때 입력하는 값이 아닙니다 |
   | `SECRET_ENCRYPTION_KEYS` | 인증 앱의 비밀 값을 암호화하는 키. 예: `echo "k1:$(openssl rand -base64 32)"` 의 출력 |
   | `PUBLIC_URL` | 사람이 여는 주소. 예: `https://stamp.example.com` |
   | `DATA_HOST_DIR` | 이미지 파일을 둘 호스트 디렉터리. 예: `/srv/mintage-stamp` |
   | `POSTGRES_PASSWORD` | 데이터베이스 비밀번호. 예: `openssl rand -hex 24` 의 출력 |

3. 값을 셸로 불러오세요. Compose 는 `.env` 를 스스로 읽지만, 이 문서의 명령에도 그 값이 필요합니다. `.env` 를 수정하면 다시 하세요.

   ```bash
   set -a; . ./.env; set +a
   ```

4. 데이터 디렉터리를 만드세요. 컨테이너는 사용자 1000 으로 돌기 때문에, 그 사용자가 쓸 수 있어야 합니다.

   ```bash
   sudo mkdir -p "$DATA_HOST_DIR"
   sudo chown 1000:1000 "$DATA_HOST_DIR"
   ```

5. `.env` 의 사본을 안전한 곳에 보관하세요. 잃으면 무엇이 안 되는지는 [비밀 키 두 개 지키기](#비밀-키-두-개-지키기)에 있습니다.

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

코딩 에이전트는 같은 주소의 `/llms.txt` 를 읽습니다.

## 계정 만들기

새 서버는 로그에 링크를 씁니다. 누군가 그 링크를 쓸 때까지 모든 API 요청을 거부합니다.

1. 로그를 보세요.

   ```bash
   docker compose logs mintage
   ```

   ```text
   mintage-stamp의 초기 설정이 필요합니다.
   24시간 안에 아래 링크를 여세요. 한 번만 사용할 수 있습니다.

     https://stamp.example.com/setup#XXXXX-XXXXX-XXXXX-XXXXX
   ```

2. 24시간 안에 링크를 여세요. 조직 이름, 사용자 이름, 12자 이상의 비밀번호를 입력하세요.

3. 로그인 방식을 고르세요. 서버가 인터넷에 열려 있으면 두 번째를 고르세요.

   | 선택 | 뜻 |
   | --- | --- |
   | **비밀번호** | 비밀번호만으로 로그인합니다. 사람마다 자기 계정에 2단계 인증을 추가할 수는 있습니다 |
   | **비밀번호와 2단계 인증** | 인증 앱이나 패스키를 등록하지 않은 사람은 들어올 수 없습니다 |

4. 두 번째를 골랐으면 패스키나 인증 앱을 등록하세요. 그리고 복구 코드를 보관하세요. 지금만 볼 수 있고, 기기를 잃었을 때 코드마다 한 번 쓸 수 있습니다.

로그를 볼 수 있는 사람은 누구나 이 링크를 쓸 수 있습니다. 다른 사람에게 로그를 열어 주기 전에 이 단계를 마치세요. 링크가 만료되면 새로 발급하세요. 이전 링크는 쓸 수 없게 됩니다.

```bash
docker compose exec mintage mintage-server setup key
```

### 로그인 방식 바꾸기

고른 방식은 나중에 바꿀 수 있습니다. 서버를 다시 시작하지 않아도 됩니다.

```bash
docker compose exec mintage mintage-server admin sign-in-policy password-and-second-factor
```

되돌릴 때는 `password` 를 쓰고, 값을 빼면 지금 방식을 보여 줍니다. 실행 중인 서버는 10초 안에 새 방식을 따릅니다. 토큰은 영향을 받지 않습니다.

2단계 인증을 필수로 바꾸면 2단계 인증 없이 로그인한 사람은 모두 로그아웃됩니다. 명령은 아직 등록하지 않은 계정을 보여 줍니다. 그 계정으로 바로 로그인해 등록하세요. 그 전에는 비밀번호를 아는 사람이 자기 기기를 먼저 등록할 수 있습니다.

`password` 로 되돌려도 2단계 인증을 켠 계정은 그대로 켜져 있습니다.

### 비밀번호를 잊었을 때

서버에서 복구 링크를 발급하세요. 24시간 안에 한 번 쓸 수 있고, 쓰면 그 계정이 모든 곳에서 로그아웃됩니다.

```bash
docker compose exec mintage mintage-server admin reset-link <USERNAME>
```

이 링크는 비밀번호만 바꿉니다. 그 계정은 계속 2단계 인증을 거칩니다.

### 인증 앱이나 패스키를 잃었을 때

복구 코드로 로그인한 뒤 **계정 보안** 화면에서 새 기기를 등록하세요. 복구 코드도 없으면 2단계 인증까지 삭제하는 링크를 발급하세요.

```bash
docker compose exec mintage mintage-server admin reset-link <USERNAME> --reset-2fa
```

그 계정의 인증 앱, 복구 코드, 패스키는 링크를 발급할 때가 아니라 쓸 때 삭제됩니다.

## 리버스 프록시 뒤에 두기

HTTPS 로 열려면 리버스 프록시를 쓰세요. 프록시는 컨테이너의 `8080` 포트나 호스트의 `MINTAGE_PORT` 로 넘겨야 합니다. 설정 두 개가 중요합니다.

- `PUBLIC_URL` 은 브라우저의 주소와 스킴·호스트·포트까지 똑같아야 합니다. `https` 면 `http` 로 보낸 비밀번호와 키를 거부합니다.
- `TRUST_PROXY` 는 프록시의 주소나 대역입니다. 그래야 로그인 실패를 프록시가 아니라 방문자별로 셉니다.

프록시가 컨테이너면 둘이 함께 쓰는 Docker 네트워크의 대역을 쓰세요.

```bash
docker network inspect <NETWORK> --format '{{(index .IPAM.Config 0).Subnet}}'
```

대역 대신 `uniquelocal` 이라고 써도 됩니다. 사설 주소 전체인 `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7` 을 뜻합니다.

`TRUST_PROXY` 가 없어도 서버는 시작하고, 이 이름이 든 경고를 로그에 남깁니다.

> [!WARNING]
> `TRUST_PROXY` 가 없으면 모든 방문자가 한 사람으로 보입니다. 누구든 비밀번호를 10번 틀리면, 처음 쓰는 브라우저에서는 15분 동안 로그인할 수 없습니다. 전에 로그인한 브라우저는 계속 쓸 수 있습니다.

> [!WARNING]
> 프록시의 주소만 적으세요. 그 대역 안의 클라이언트는 IP 주소를 속여 로그인 제한을 피할 수 있습니다. 프록시가 Docker 네트워크로 연결되면 호스트 포트를 닫으세요.

## 첫 토큰 발급하기

사람은 계정으로 로그인하고, CLI·CI·에이전트는 토큰을 씁니다. 필요한 만큼만 되는 범위를 고르세요.

| 범위 | 할 수 있는 일 |
| --- | --- |
| `read` | 산출물을 받고 설정을 읽습니다 |
| `push` | `read` 에 더해 원본을 업로드하고 설정과 템플릿을 저장합니다 |
| `admin` | `push` 에 더해 글꼴과 사용자 프리셋을 관리하고 프로젝트를 삭제합니다 |

토큰은 웹 관리 화면의 **토큰** 화면에서 발급하세요. 값은 한 번만 보이고 서버에는 해시만 남습니다. 토큰으로는 토큰을 발급하거나 폐기할 수 없습니다.

토큰을 이미 있는 프로젝트 하나로 제한할 수 있습니다. 프로젝트는 모든 프로젝트용 토큰만 만들 수 있고, `mintage init` 이 필요할 때 이 일을 합니다.

## 비밀 키 두 개 지키기

사람이 입력하는 값은 아니지만 로그인이 이 값에 달려 있습니다. 데이터베이스 백업에는 들어 있지 않습니다.

| 키 | 잃거나 바꾸면 | 그대로 되는 것 |
| --- | --- | --- |
| `AUTH_SECRET` | 모두 로그아웃되어 다시 로그인해야 합니다 | 비밀번호, 인증 앱, 패스키, 복구 코드, 토큰 |
| `SECRET_ENCRYPTION_KEYS` | 인증 앱의 코드가 모두 틀린 코드로 거부됩니다 | 비밀번호, 패스키, 복구 코드, 토큰, 이미 로그인한 사람 |

`.env` 의 사본은 데이터베이스 백업과 다른 곳에 보관하세요. 둘을 모두 가진 사람은 인증 앱의 비밀 값을 읽을 수 있습니다.

암호화 키를 바꾸려면 새 키를 앞에 쓰고 이전 키를 뒤에 남기세요. 새 키에는 새 이름을 붙이세요.

```text
SECRET_ENCRYPTION_KEYS=k2:<NEW_KEY>,k1:<OLD_KEY>
```

`docker compose up -d` 로 다시 시작한 뒤 이 명령을 실행하세요. 등록된 인증 앱을 새 키로 옮깁니다. `docker compose restart` 는 바뀐 `.env` 를 읽지 않습니다.

```bash
docker compose exec mintage mintage-server secrets renew
```

새 키의 이름(`k2`)과 `로그인에는 이제 옛 키가 필요 없습니다.` 가 나오면 이전 키를 삭제하고 같은 방법으로 다시 시작하세요. 실패하면 이전 키를 그대로 두세요.

키를 잃었으면 패스키나 복구 코드로 로그인해 그 화면에서 인증 앱을 다시 등록하세요. 둘 다 없으면 [2단계 인증까지 삭제하는 링크](#인증-앱이나-패스키를-잃었을-때)를 쓰세요.

## 갱신하거나 설정 변경하기

새 코드를 받고, 서버를 중지한 뒤, 다시 빌드해 시작하세요.

```bash
git pull
docker compose stop mintage
docker compose up -d --build --wait
```

`.env` 를 바꾼 뒤에도 마지막 명령을 실행하세요. 실행 중인 컨테이너는 이전 값을 씁니다.

서버는 새 버전 때문에 달라지는 산출물만 다시 만듭니다. 재시작으로 끊긴 생성은 스스로 다시 시작합니다. `AUTH_SECRET` 이나 `SECRET_ENCRYPTION_KEYS` 를 변경하기 전에 [비밀 키 두 개 지키기](#비밀-키-두-개-지키기)를 읽으세요.

데이터베이스 비밀번호는 데이터베이스 볼륨을 만들 때 정해집니다. 나중에 변경하려면 [문제 해결](../troubleshooting.md#password-authentication-failed)을 보세요.

## 0.2.x 에서 업데이트

0.3.0 은 관리자 토큰 대신 계정을 씁니다. 프로젝트, 산출물, 발급한 토큰은 바뀌지 않습니다. `MINTAGE_ADMIN_TOKEN` 의 값은 업데이트한 뒤 90일 동안 토큰으로 계속 쓸 수 있어 CLI 와 에이전트가 멈추지 않습니다.

서버는 데이터베이스를 바꾸기 전에 스스로 백업합니다. 파일이 있는 곳은 [업데이트 전 백업](#업데이트-전-백업)에 있습니다.

1. `.env` 에 새 설정을 추가하세요. `MINTAGE_ADMIN_TOKEN` 과 `MINTAGE_TRUST_PROXY` 는 아직 지우지 마세요. 되돌릴 때 0.2.x 가 씁니다.

   ```bash
   grep -q '^AUTH_SECRET=.' .env || printf '\nAUTH_SECRET=%s\n' "$(openssl rand -base64 32)" >> .env
   grep -q '^SECRET_ENCRYPTION_KEYS=.' .env || printf '\nSECRET_ENCRYPTION_KEYS=k1:%s\n' "$(openssl rand -base64 32)" >> .env
   grep -q '^TRUST_PROXY=.' .env || printf '\nTRUST_PROXY=%s\n' '172.16.0.0/12' >> .env
   ```

   `172.16.0.0/12` 는 대부분의 Docker 네트워크를 포함합니다. [리버스 프록시 뒤에 두기](#리버스-프록시-뒤에-두기)에서 내 네트워크의 대역을 확인하고, 프록시가 없으면 이 줄을 빼세요. 이미 값이 있는 키는 건너뛰므로 다시 실행해도 됩니다. 새 `.env` 의 사본을 보관하세요.

2. 새 코드를 받고 설정을 검사하세요. 이전 서버는 계속 실행됩니다.

   ```bash
   git pull
   docker compose run --rm --no-deps --build migrate config check
   ```

   `설정 정상` 이 나오면 다음으로 가세요. 비밀 값은 표시하지 않습니다.

   | 출력 | 할 일 |
   | --- | --- |
   | `required variable <KEY> is missing a value` | 그 키가 `.env` 에 없습니다. 1단계를 다시 하세요 |
   | `설정 오류` 와 키 이름 | 값의 형식이 틀렸습니다. `.env` 에서 수정하세요 |

   > [!WARNING]
   > 이 검사를 건너뛰지 마세요. 값의 형식이 틀리면 다음 단계에서 이전 서버는 중지되고 새 서버는 시작하지 않습니다.

3. 새 버전을 시작하세요.

   ```bash
   docker compose stop mintage
   docker compose up -d --build --wait
   docker compose logs backup migrate
   ```

   `backup` 의 로그는 `백업했습니다` 와 파일 이름으로 끝납니다. `migrate` 의 로그에는 이전 관리자 토큰이 만료되는 날짜가 나옵니다.

   백업이 실패하면 업데이트는 거기서 멈추고 데이터베이스는 그대로입니다. [원인을 해결](../troubleshooting.md#service-backup-didnt-complete-successfully)하거나 되돌릴 때까지 서버는 중지돼 있습니다.

4. 서버 주소를 여세요. 현재 관리자 토큰을 입력하고, [로그인 방식을 고르고](#계정-만들기), 계정을 만드세요. 로그인해 있던 사람은 모두 다시 로그인해야 합니다.

5. **토큰** 을 여세요. 관리자 토큰을 쓰는 곳마다 새 토큰을 발급해 교체하세요. 이전 토큰을 마지막으로 쓴 시각이 화면에 보입니다. 쓰는 곳이 없으면 폐기하세요.

6. 되돌릴 일이 없으면 `.env` 에서 `MINTAGE_ADMIN_TOKEN` 과 `MINTAGE_TRUST_PROXY` 를 삭제하세요.

되돌리려면 전에 쓰던 버전을 체크아웃하고 시작하세요. 백업은 필요하지 않습니다. 데이터, 관리자 토큰, 발급한 토큰을 모두 계속 쓸 수 있고, 0.3.0 에서 발급한 토큰도 됩니다. 만든 계정과 2단계 인증은 다시 업데이트하면 그대로 있습니다. 새로 추가한 키는 `.env` 에 남겨 두세요. 0.2.x 는 읽지 않고, 나중에 인증 앱에 같은 키가 필요합니다.

```bash
git checkout v0.2.2
docker compose stop mintage
docker compose up -d --build --wait
```

> [!WARNING]
> 0.2.x 에는 계정이 없습니다. 2단계 인증을 필수로 골랐더라도, 0.2.x 가 실행되는 동안에는 관리자 토큰을 가진 사람이 웹 관리 화면을 열 수 있습니다.

## 0.1.0 에서 업데이트

0.1.0 은 모든 것을 SQLite 파일에 두었습니다. 0.2.0 부터는 PostgreSQL 을 쓰고, 처음 뜰 때 데이터를 가져옵니다. 토큰과 주소는 그대로 쓸 수 있고 CLI 0.1.0 도 새 서버에서 됩니다. 관리자 토큰은 [0.2.x 에서 업데이트](#02x-에서-업데이트)와 같습니다.

> [!WARNING]
> 0.1.0 으로 되돌릴 수 있지만, 업데이트한 뒤에 변경한 것은 이전 데이터에 없습니다. 업데이트한 날에 서버를 확인하세요.

1. 서버를 중지하고 데이터 디렉터리를 다른 디스크에 복사하세요.

   ```bash
   docker compose stop
   sudo cp -a "$DATA_HOST_DIR" "<BACKUP_DIR>"
   ```

2. 새 코드를 받으세요. `.env` 에 `POSTGRES_PASSWORD`, `AUTH_SECRET`, `SECRET_ENCRYPTION_KEYS`, 프록시 뒤라면 `TRUST_PROXY` 를 추가하고, `MINTAGE_PUBLIC_URL` 의 이름을 `PUBLIC_URL` 로 바꾸세요. 이전 이름은 읽지 않습니다.

3. 아무것도 바꾸지 않고 데이터를 검사하세요.

   ```bash
   docker compose run --rm --no-deps --build migrate sqlite check
   ```

4. 시작한 뒤 가져온 결과를 보세요. 테이블 12개가 모두 `일치` 로 끝나야 합니다.

   ```bash
   docker compose up -d --build --wait
   docker compose logs migrate
   ```

하나라도 다르면 가져온 것을 되돌리고 서버는 시작하지 않습니다. 이전 파일은 변경하지 않습니다. 리버스 프록시와 override 파일은 바꾸지 않아도 됩니다. `networks: !override` 를 쓴 파일만 그 목록에 `default` 를 추가하세요.

되돌리려면 서버를 중지하고, `v0.1.0` 을 체크아웃하고, `MINTAGE_PUBLIC_URL` 을 다시 적고 `docker compose up -d --build` 를 실행하세요.

## 백업하기

데이터베이스를 먼저, 이미지 파일을 나중에 백업하세요. 이 순서면 데이터베이스가 가리키는 파일이 모두 사본에 있고, 서버를 중지하지 않아도 됩니다.

```bash
docker compose exec -T postgres pg_dump -U postgres -Fc mintage > mintage.dump
sudo cp -a "$DATA_HOST_DIR" "<BACKUP_DIR>"
```

`.env` 의 사본도 [다른 곳](#비밀-키-두-개-지키기)에 보관하세요.

### 업데이트 전 백업

새 버전이 데이터베이스를 바꾸기 전에, `backup` 컨테이너가 데이터베이스를 Docker 볼륨 `backups` 에 먼저 백업합니다. 0.3.0 의 파일은 `before-0.3.0.dump` 이고 root 만 읽을 수 있습니다.

- 업데이트가 중간에 멈춰 다시 시작하면, 그때의 데이터베이스로 파일을 바꿉니다.
- 새 서버이거나 업데이트를 마친 뒤에는 아무것도 쓰지 않습니다.
- 이미지 파일은 들어 있지 않습니다. 이 업데이트는 이미지 파일을 바꾸지 않습니다.

볼륨은 데이터베이스와 같은 디스크에 있고, `docker compose down -v` 는 둘 다 삭제합니다. 파일을 다른 디스크에 복사하세요.

```bash
docker compose run --rm --no-deps -T --entrypoint cat backup /backups/before-0.3.0.dump > before-0.3.0.dump
```

데이터베이스가 손상됐을 때만 이 파일로 되돌리세요.

```bash
docker compose stop mintage
docker compose exec -T postgres dropdb -U postgres --force mintage
docker compose exec -T postgres createdb -U postgres mintage
docker compose run --rm --no-deps --entrypoint pg_restore backup --exit-on-error -d mintage /backups/before-0.3.0.dump
```

> [!WARNING]
> 백업한 뒤에 저장한 프로젝트, 설정, 토큰, 계정은 모두 없어집니다.

그다음 쓰려는 버전을 시작하세요. 0.2.x 를 체크아웃하기 전에 하세요. 그 버전의 `compose.yaml` 에는 `backup` 이 없습니다.

### 새 서버에 복원하기

새 서버에 복원하려면 같은 `SECRET_ENCRYPTION_KEYS` 를 쓰고, 이미지 파일을 `DATA_HOST_DIR` 에 되돌려 놓으세요. 소유자는 사용자 1000 이어야 합니다. 덤프에는 데이터베이스 역할이 없으니, 불러오기 전에 만드세요.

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
