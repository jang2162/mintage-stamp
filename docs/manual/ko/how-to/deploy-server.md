<!-- source: docs/manual/en/how-to/deploy-server.md @ v0.1.0 -->
# 서버 배포하기

Docker 로 mintage-stamp 서버를 띄우고, 갱신하고, 백업합니다. 서버를 운영하는 사람을 위한 문서입니다.

서버는 컨테이너 하나입니다. 이미지는 이 저장소의 코드로 빌드하고, 데이터는 모두 호스트의 디렉터리 하나에 들어갑니다.

## 준비하기

Compose 플러그인이 있는 Docker 와 Git, 그리고 브라우저와 CLI 가 닿을 수 있는 주소가 필요합니다.

1. 코드를 받고 설정 파일을 만드세요.

   ```bash
   git clone https://github.com/jang2162/mintage-stamp.git
   cd mintage-stamp
   cp .env.example .env
   ```

2. `.env` 에 필수 값 세 개를 채우세요. 각 값의 설명은 [서버 설정](../configuration.md#서버-설정) 표에 있습니다.

   | 키 | 값 |
   | --- | --- |
   | `MINTAGE_ADMIN_TOKEN` | 32자 이상의 비밀 값. 예: `openssl rand -base64 48` 의 출력 |
   | `MINTAGE_PUBLIC_URL` | 사람이 여는 주소. 예: `https://stamp.example.com` |
   | `DATA_HOST_DIR` | 데이터베이스와 이미지를 둘 호스트 디렉터리. 예: `/srv/mintage-stamp` |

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
docker compose up -d --build
```

`docker compose ps` 에 `healthy` 가 보이면 기동이 끝난 것입니다. 상태 주소는 토큰 없이 열립니다.

```bash
curl -s "$MINTAGE_PUBLIC_URL/api/v1/health"
```

```json
{"ok":true,"version":"0.1.0","api":1,"core":"0.1.0","renderer":"2"}
```

브라우저로 주소를 열면 웹 관리 화면이 보입니다. 코딩 에이전트는 같은 주소의 `/llms.txt` 를 읽습니다.

## 리버스 프록시 뒤에 두기

HTTPS 로 열려면 리버스 프록시를 쓰세요. 설정 두 개가 중요합니다.

- `MINTAGE_PUBLIC_URL` 은 브라우저의 주소와 스킴·호스트·포트까지 똑같아야 합니다. 다르면 웹 관리 화면에 로그인은 되지만 모든 변경이 `csrf` 로 거부됩니다.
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
curl -s -X POST "$MINTAGE_PUBLIC_URL/api/v1/tokens" \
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

새 코드를 받고 다시 빌드해 띄우세요.

```bash
git pull
docker compose up -d --build
```

`.env` 를 바꾼 뒤에도 둘째 명령을 실행하세요. 떠 있는 컨테이너는 옛 값을 씁니다.

서버는 새 판 때문에 달라지는 산출물만 다시 만듭니다. 재시작으로 끊긴 생성은 스스로 다시 시작합니다. 관리 토큰을 바꾸면 모두 웹 관리 화면에 다시 로그인해야 합니다.

## 백업하기

모든 것이 `DATA_HOST_DIR` 에 있습니다. 사본이 어긋나지 않게 컨테이너를 멈춘 뒤 복사하세요.

```bash
docker compose stop
sudo cp -a "$DATA_HOST_DIR" "<BACKUP_DIR>"
docker compose start
```

## 다음

- [시작하기](../getting-started.md): 첫 이미지를 만듭니다.
- [설정](../configuration.md#서버-설정): 선택 서버 설정을 봅니다.
- [문제 해결](../troubleshooting.md): 서버가 뜨지 않을 때 봅니다.
