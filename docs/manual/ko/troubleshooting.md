<!-- source: docs/manual/en/troubleshooting.md @ v0.3.0 -->
# 문제 해결

오류 메시지로 원인과 해결 방법을 찾습니다. CLI, 웹 관리 화면, 직접 운영하는 서버를 쓰는 사람을 위한 문서입니다. 서버가 보내는 메시지 일부는 한국어입니다.

## CLI

### `unauthorized` (종료 코드 2)

- **원인:** 토큰이 틀렸거나 폐기됐습니다. `MINTAGE_TOKEN` 은 `mintage login` 으로 저장한 토큰보다 우선합니다.
- **해결:** `MINTAGE_TOKEN` 이 설정돼 있는지 보세요. 아니면 서버 운영자에게 새 토큰을 받아 `mintage login` 을 다시 실행하세요.

### `forbidden` (종료 코드 2)

- **원인:** 토큰의 범위가 모자라거나 다른 프로젝트로 제한돼 있습니다. `mintage init` 으로 프로젝트를 만들려면 모든 프로젝트용 토큰이 필요합니다.
- **해결:** 범위와 프로젝트가 맞는 토큰을 쓰세요. `init` 이면 운영자에게 프로젝트를 먼저 만들어 달라고 해도 됩니다.

### `version conflict: … nothing was saved`

- **원인:** 설정을 받은 뒤에 다른 사람이 설정을 저장했습니다.
- **해결:** `mintage config get --out <file>` 을 다시 실행해 수정한 내용을 다시 반영하고 저장하세요.

### `the profile has several locale values, so its path needs {locale}`

- **원인:** 프로필이 여러 언어를 같은 경로에 만들려고 합니다. 기기나 장이 여럿이면 메시지에 `{device}` 나 `{shot}` 이 나옵니다.
- **해결:** `outputs` 의 경로에 자리표시자를 추가하세요. 예: `public/og-{locale}.png`.

### `this profile produces several files, so its path must end with /`

- **원인:** `favicon` 같은 프로필은 파일이 여럿인데 경로가 파일 하나를 가리킵니다.
- **해결:** `public/` 같은 디렉터리를 쓰세요.

### `API level mismatch`

- **원인:** CLI 와 서버의 버전이 너무 다릅니다.
- **해결:** 힌트가 말하는 쪽을 업데이트하세요. CLI 면 저장소의 `mintage-stamp` 패키지를 업데이트하세요.

### `server … is too old for this CLI`

- **원인:** CLI 는 0.2.0 이상인데 서버가 0.1.0 입니다. 이전 CLI 는 새 서버에서 되지만 그 반대는 안 됩니다.
- **해결:** 서버 운영자에게 서버를 업데이트해 달라고 하세요. 그때까지는 `mintage-stamp@0.1.0` 을 쓰세요.

## 웹 관리 화면

### 화면이 다른 주소로 옮겨 가거나 그 주소가 열리지 않는다

- **원인:** `PUBLIC_URL` 이 `https` 주소라서 웹 관리 화면이 비밀번호 칸을 보이기 전에 `http` 를 벗어납니다. `PUBLIC_URL` 의 주소가 틀렸거나 응답하지 않습니다.
- **해결:** `PUBLIC_URL` 을 사람이 여는 정확한 주소로 수정하고 `docker compose up -d --build --wait` 를 실행하세요.

### 시도가 많아 로그인이 차단된다

- **원인:** 15분 동안 비밀번호를 10번 틀렸습니다. 프록시 뒤에서 `TRUST_PROXY` 가 없으면 모든 방문자를 하나로 셉니다.
- **해결:** 15분 기다리거나 전에 로그인한 브라우저를 쓰세요. 프록시 뒤라면 `TRUST_PROXY` 를 적으세요. [복구 링크](how-to/deploy-server.md#비밀번호를-잊었을-때)는 로그인이 차단된 동안에도 쓸 수 있습니다.

### 인증 앱의 코드가 모두 거부된다

- **원인:** 휴대폰의 시계가 틀렸거나, 서버의 `SECRET_ENCRYPTION_KEYS` 를 바꾸거나 잃었습니다. 키 때문이면 로그에 `저장된 인증 앱의 비밀값을 읽지 못했습니다` 가 나옵니다.
- **해결:** 휴대폰의 시간을 자동으로 맞추세요. 키를 바꿨으면 [새 키 뒤에 이전 키를 다시 쓰세요](how-to/deploy-server.md#비밀-키-두-개-지키기). 그때까지는 패스키나 복구 코드로 로그인하세요.

### 주소를 바꾼 뒤 패스키가 안 된다

- **원인:** 패스키는 `PUBLIC_URL` 의 호스트 이름에 묶여 있습니다.
- **해결:** 인증 앱이나 복구 코드로 로그인한 뒤 **계정 보안** 화면에서 패스키를 새로 등록하세요.

### 설정 링크가 만료됐다

- **원인:** 링크는 24시간 안에 한 번만 쓸 수 있습니다. 서버를 다시 시작해도 새 링크로 바뀝니다.
- **해결:** `docker compose exec mintage mintage-server setup key` 를 실행하고 새 링크를 여세요.

## 서버

### `migrate` 가 `MINTAGE_DATA_DIR: /data에 쓸 수 없습니다` 로 멈춘다

- **원인:** 컨테이너의 사용자가 데이터 디렉터리에 쓸 수 없습니다.
- **해결:** `sudo chown -R 1000:1000 "$DATA_HOST_DIR"` 를 실행하고 다시 시작하세요.

### `service "backup" didn't complete successfully`

- **원인:** 업데이트하기 전에 데이터베이스를 백업하지 못했습니다. 디스크가 가득 찬 경우가 그렇습니다. 데이터베이스는 바뀌지 않았고 서버는 중지돼 있습니다.
- **해결:** `docker compose logs backup` 으로 원인을 보고 해결한 뒤 다시 시작하세요. 그동안 서버를 써야 하면 전에 쓰던 버전을 시작하세요.

### `password authentication failed`

- **원인:** 데이터베이스 볼륨을 만든 뒤에 `.env` 의 데이터베이스 비밀번호를 바꿨습니다. 볼륨에는 처음 값이 남아 있습니다.
- **해결:** 이전 값으로 되돌리거나 데이터베이스의 비밀번호도 변경하세요. 로그인 두 개가 함께 쓰는 값이니 둘 다 변경하세요.

  ```bash
  docker compose exec postgres psql -U postgres -c '\password mintage_app'
  docker compose exec postgres psql -U postgres -c '\password postgres'
  ```

### `getaddrinfo ENOTFOUND postgres`

- **원인:** override 파일이 `networks: !override` 로 서버의 네트워크를 바꿔 데이터베이스에 닿지 못합니다.
- **해결:** 그 목록에 `default` 를 추가하거나 `!override` 를 삭제하세요.

### `migrate` 가 `mintage.sqlite` 가 변경됐거나 이미 가져온 적이 있다고 한다

- **원인:** 업데이트한 뒤에 0.1.0 서버가 다시 돌았거나 데이터베이스 볼륨을 잃었습니다. 어느 데이터가 맞는지 서버가 짐작하지 않습니다.
- **해결:** 메시지가 알려 주는 방법 가운데 하나를 선택하세요. 먼저 데이터베이스와 데이터 디렉터리를 모두 백업하세요.

### `required variable AUTH_SECRET is missing a value`

- **원인:** 0.3.0 에 필요한 `AUTH_SECRET` 과 `SECRET_ENCRYPTION_KEYS` 가 아직 `.env` 에 없습니다. Compose 가 아무것도 바꾸기 전에 멈추므로 실행 중이던 서버는 계속 실행됩니다.
- **해결:** [0.2.x 에서 업데이트](how-to/deploy-server.md#02x-에서-업데이트)를 따르세요.

### `migrate` 가 `설정 오류` 로 멈춘다

- **원인:** `.env` 의 값이 형식에 맞지 않습니다. 메시지 다음 줄에 키 이름이 나옵니다. 예: `SECRET_ENCRYPTION_KEYS: 1번째 키가 …`. 수정할 때까지 서버는 중지돼 있습니다.
- **해결:** 값을 수정하고 `docker compose run --rm --no-deps migrate config check` 로 검사한 뒤 다시 시작하세요.

### CLI 나 에이전트가 `이전 관리자 토큰이 만료되었습니다` 로 실패한다

- **원인:** 아직 0.2.x 의 관리자 토큰을 쓰고 있고 90일이 지났습니다.
- **해결:** **토큰** 화면에서 새 토큰을 발급해 교체하세요. CLI 는 `mintage login` 을 실행하세요.

## 다음

- [명령 레퍼런스](reference.md): 종료 코드를 봅니다.
- [설정](configuration.md): 여기 나온 설정을 봅니다.
