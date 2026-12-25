<!-- source: docs/manual/en/troubleshooting.md @ v0.2.0 -->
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

### 로그인은 되는데 모든 변경이 `csrf` 로 실패한다

- **원인:** `PUBLIC_URL` 이 브라우저의 주소와 다릅니다. `https` 대신 `http` 로 적은 경우가 많습니다.
- **해결:** 정확한 주소로 수정하고 `docker compose up -d --build --wait` 를 실행하세요.

### 로그인이 `too_many_attempts` 로 실패한다

- **원인:** 1분에 로그인이 10번 넘게 실패했습니다. 프록시 뒤에서는 모든 방문자를 하나로 셀 수 있습니다.
- **해결:** 1분 기다리세요. 프록시 뒤라면 `MINTAGE_TRUST_PROXY=1` 로 두세요.

## 서버

### `migrate` 가 `MINTAGE_DATA_DIR: /data에 쓸 수 없습니다` 로 멈춘다

- **원인:** 컨테이너의 사용자가 데이터 디렉터리에 쓸 수 없습니다.
- **해결:** `sudo chown -R 1000:1000 "$DATA_HOST_DIR"` 를 실행하고 다시 시작하세요.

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

### `migrate` 가 중단되고 `MINTAGE_ADMIN_TOKEN` 을 말한다

- **원인:** 관리 토큰이 32자보다 짧습니다.
- **해결:** 더 긴 값을 쓰세요. 예: `openssl rand -base64 48` 의 출력.

## 다음

- [명령 레퍼런스](reference.md): 종료 코드를 봅니다.
- [설정](configuration.md): 여기 나온 설정을 봅니다.
