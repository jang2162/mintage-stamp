<!-- source: docs/manual/en/configuration.md @ v0.3.0 -->
# 설정

저장소 파일, CLI, 프로젝트, 서버의 모든 설정을 찾아봅니다. 이미 프로젝트가 있고 정확한 값이 필요한 사람을 위한 문서입니다.

## 저장소 파일

`mintage.json` 은 저장소 루트에 둡니다. CLI 는 현재 디렉터리에서 Git 루트까지 올라가며 이 파일을 찾습니다. 토큰을 적는 필드는 없고, 모르는 필드는 거부합니다.

| 필드 | 타입 | 기본값 | 설명 |
| --- | --- | --- | --- |
| `server` | 문자열 | 필수 | 서버 주소 |
| `project` | 문자열 | 필수 | 프로젝트 ID. 소문자·숫자·하이픈, 63자까지 |
| `sources` | 객체 | `{}` | 슬롯 이름 → 파일 경로, 또는 슬롯 이름 → `{ "<locale>": "<path>" }` |
| `outputs` | 객체 | `{}` | 프로필 이름 → 파일을 받을 곳. 적지 않은 프로필은 받지 않습니다 |
| `capture` | 문자열 | 없음 | `mintage capture` 와 `mintage sync` 가 실행하는 셸 명령. 예: 스크린샷 스크립트 |

경로는 `mintage.json` 을 기준으로 합니다. 절대 경로, `..`, 역슬래시는 거부합니다.

### 받을 경로

- `/` 로 끝나는 경로는 디렉터리입니다. 파일 이름은 서버가 준 그대로입니다.
- 그 밖의 경로는 파일 하나를 가리킵니다. `{locale}`·`{device}`·`{shot}` 과, 확장자를 뺀 파일 이름인 `{name}` 을 쓸 수 있습니다.
- `favicon` 처럼 파일을 한꺼번에 여럿 만드는 프로필에는 디렉터리가 필요합니다.
- 프로필에 언어·기기·장이 여럿이면 경로에 그 자리표시자가 있어야 합니다.

## CLI 설정

| 설정 | 기본값 | 설명 |
| --- | --- | --- |
| `--server` | 없음 | 서버 주소. `mintage.json` 과 `MINTAGE_SERVER` 보다 우선합니다 |
| `MINTAGE_SERVER` | 없음 | `--server` 도 `mintage.json` 도 서버를 정하지 않았을 때 쓰는 주소. 이것도 없으면 마지막으로 로그인한 서버를 씁니다 |
| `MINTAGE_TOKEN` | 없음 | API 토큰. `mintage login` 이 저장한 토큰보다 우선합니다 |
| `XDG_CONFIG_HOME` | `~/.config` | `mintage login` 이 토큰을 저장하는 `mintage/credentials.json` 을 두는 디렉터리 |

## 프로젝트 설정

이 문서는 서버가 갖습니다. `mintage config get` 과 `mintage config set` 으로 수정하거나 **설정 · 프로필** 화면에서 수정하세요.

| 필드 | 타입 | 기본값 | 설명 |
| --- | --- | --- | --- |
| `locales` | 문자열 목록 | `["en"]` | 만들 언어 코드 |
| `defaultLocale` | 문자열 | 첫 언어 | `locales` 중 하나여야 합니다 |
| `profiles` | 객체 | 필수 | 프로필 이름 → 아래 필드 |

프로필의 필드입니다.

| 필드 | 타입 | 기본값 | 설명 |
| --- | --- | --- | --- |
| `preset` | 문자열 | 필수 | `mintage presets` 에 나오는 프리셋 ID |
| `template` | 문자열 | 프리셋의 템플릿 | `builtin/<name>` 또는 `project/<name>` |
| `locales` | 문자열 목록 | 프로젝트의 언어 | 이 언어만 만듭니다 |
| `devices` | 문자열 목록 | 프리셋의 모든 기기 | 이 기기만 만듭니다 |
| `sources` | 객체 | 없음 | 템플릿의 슬롯 → 원본의 슬롯 |
| `vars` | 객체 | 없음 | 템플릿에 넣을 문구와 색. 값은 문자열이거나 `{ "<locale>": "<text>" }` 입니다 |
| `shots` | 객체 목록 | 없음 | 이미지마다 항목 하나. `id` 와, 선택으로 `template`·`sources`·`vars` |
| `background` | 색 | 없음 | 배경색 |
| `size` | `[너비, 높이]` | 없음 | `custom` 프리셋에만 쓰고, 거기서는 필수입니다. 한 변은 1–8192 |
| `format` | `png` 또는 `jpeg` | `png` | `custom` 프리셋에만 씁니다 |

## 서버 설정

`compose.yaml` 옆의 `.env` 에 적으세요. 바꾼 뒤에는 `docker compose up -d --build --wait` 를 실행하세요.

| 키 | 기본값 | 설명 |
| --- | --- | --- |
| `AUTH_SECRET` | 필수 | 로그인 쿠키에 서명하는 값, 32자 이상. 비밀로 지키세요. 변경하면 모두 로그아웃됩니다 |
| `SECRET_ENCRYPTION_KEYS` | 필수 | 인증 앱의 비밀 값을 암호화하는 키. `이름:키` 를 쉼표로 구분한 목록이고, 키는 base64 로 쓴 32바이트입니다. 첫 키로 암호화하고 나머지는 복호화에만 씁니다. [사본을 보관하세요](how-to/deploy-server.md#비밀-키-두-개-지키기) |
| `PUBLIC_URL` | 필수 | 사람과 에이전트가 쓰는 주소. 브라우저의 주소와 똑같아야 합니다 |
| `DATA_HOST_DIR` | 필수 | 이미지 파일을 둘 호스트 디렉터리. 데이터베이스는 Docker 볼륨 `pgdata` 에 있습니다 |
| `POSTGRES_PASSWORD` | 필수 | 데이터베이스의 비밀번호 |
| `MINTAGE_WORKERS` | `2` | 동시에 만드는 산출물 수, 1–8 |
| `MINTAGE_PORT` | `8080` | 호스트에 여는 포트 |
| `TRUST_PROXY` | 없음 | 리버스 프록시 뒤라면 필수. 프록시의 주소나 대역을 쉼표로 적으세요. 예: `172.16.0.0/12`. 사설 주소 전체면 `uniquelocal` |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` 가운데 하나 |
| `LOG_FORMAT` | `json` | `json` 또는 `pretty` |

## 다음

- [명령 레퍼런스](reference.md): 이 설정을 쓰는 명령을 봅니다.
- [서버 배포하기](how-to/deploy-server.md): 서버 설정을 쓰는 순서를 봅니다.
