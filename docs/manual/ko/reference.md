<!-- source: docs/manual/en/reference.md @ v0.3.0 -->
# 명령 레퍼런스

`mintage` 의 모든 명령과 옵션, 종료 코드를 찾아봅니다. CLI 를 쓰는 사람과 스크립트를 위한 문서입니다.

명령은 `mintage.json` 이 있는 디렉터리나 그 아래에서 실행하세요. CLI 를 프로젝트에 설치했으면 앞에 `pnpm exec` 를 붙이세요.

## 연결

| 명령 | 하는 일 |
| --- | --- |
| `mintage login` | 서버의 토큰을 저장소 밖에 저장합니다. `--token-stdin` 은 토큰을 표준 입력에서 읽습니다 |
| `mintage init` | 저장소를 프로젝트에 연결하고 `mintage.json` 을 씁니다. `--project <id>` 의 기본값은 디렉터리 이름입니다 |

`init` 은 프로젝트가 없으면 만듭니다. 이때는 모든 프로젝트용 `push` 토큰이 필요합니다. `mintage.json` 이 이미 있으면 멈춥니다.

## 주고받기

| 명령 | 하는 일 |
| --- | --- |
| `mintage capture` | `mintage.json` 의 `capture` 명령을 실행합니다. `MINTAGE_LOCALES` 에 `sources` 에서 쓰는 언어가 들어갑니다 |
| `mintage push` | `mintage.json` 에 적은 원본 중 변경된 것을 업로드합니다 |
| `mintage pull` | `outputs` 에 적은 프로필을 받고 `mintage-lock.json` 을 갱신합니다 |
| `mintage sync` | capture, push, 생성 대기, pull 을 차례로 실행합니다. `--no-capture` 는 캡처를 건너뛰고, `--timeout <s>` 는 기다릴 시간을 정합니다(600초) |
| `mintage status` | 로컬 원본과 받은 파일을 서버와 견줍니다 |

`pull` 은 서버의 버전이 그대로면 직접 수정한 파일을 두고, 서버에 새 버전이 있으면 덮어씁니다. 둘 다 경고를 냅니다.

## 설정

| 명령 | 하는 일 |
| --- | --- |
| `mintage config get` | 프로젝트 설정을 버전 번호와 함께 보여 줍니다. `--out <file>` 은 파일로 저장합니다 |
| `mintage config set <file>` | `config get --out` 으로 만든 파일을 저장합니다. 서버에 새 버전이 있으면 아무것도 저장하지 않습니다 |

## 템플릿

| 명령 | 하는 일 |
| --- | --- |
| `mintage template put <name> <file>` | 템플릿 JSON 파일을 `project/<name>` 으로 업로드합니다. `--if-version <n>` 을 주지 않으면 현재 버전을 덮어씁니다 |

설정이 템플릿을 가리키기 전에 템플릿을 먼저 업로드하세요.

## 프리셋

| 명령 | 하는 일 |
| --- | --- |
| `mintage presets` | 사용할 수 있는 프리셋을 보여 줍니다. `--target <target>` 은 한 묶음만 보여 줍니다. 서버가 없으면 내장 프리셋만 나옵니다 |
| `mintage preset get <id>` | 프리셋 하나를 보여 줍니다. `--out <file>` 은 파일로 저장합니다 |
| `mintage preset put <name> <file>` | `custom/<name>` 을 만들거나 수정합니다. `admin` 범위의 토큰이 필요합니다 |
| `mintage preset rm <name>` | `custom/<name>` 을 삭제합니다. `admin` 범위의 토큰이 필요하고, 쓰는 프로젝트가 있으면 거부합니다 |

## 공통 옵션

| 옵션 | 명령 |
| --- | --- |
| `--server <url>` | `capture` 를 뺀 모든 명령 |
| `--json` | `presets`, `push`, `pull`, `sync`, `status`, `config get`. 표준 출력에 JSON 을 냅니다 |

## 종료 코드

| 코드 | 뜻 |
| --- | --- |
| `0` | 성공. `status` 에서는 모두 최신입니다 |
| `1` | 실행 실패. 산출물이 실패했거나 네트워크·서버 오류입니다. `status` 에서는 낡은 것이 있습니다 |
| `2` | 사용법·설정·토큰이 틀렸거나 서버의 API 버전이 다릅니다 |

## 서버 API

서버마다 HTTP API 설명을 `<YOUR_SERVER>/llms.txt` 에 냅니다. 이 설명은 그 서버가 실행하는 버전과 늘 맞습니다.

## 다음

- [설정](configuration.md): 이 명령이 읽는 파일과 변수를 봅니다.
- [문제 해결](troubleshooting.md): 자주 보는 오류 메시지를 봅니다.
