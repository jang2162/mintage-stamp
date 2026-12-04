<!-- source: README.md @ v0.1.0 -->
<p align="center"><a href="README.md">English</a> | <b>한국어</b></p>

<h1 align="center">mintage-stamp</h1>

<p align="center">브랜드 원본 한 벌로 프로젝트에 필요한 아이콘·파비콘·스토어 이미지를 모두 만드는 자체 호스팅 서비스와 CLI</p>

<p align="center"><img src="docs/manual/images/web-admin-outputs.png" width="700" alt="웹 관리 화면의 산출물 페이지에 로고 묶음과 PNG 일곱 가지 크기가 완료로 보인다"></p>

## 소개

같은 브랜드 에셋도 채널마다 다른 규격을 요구합니다. 파비콘, 앱 아이콘, GitHub 소셜 미리보기, Open Graph 이미지, App Store 스크린샷이 그렇습니다. 로고나 스크린샷이 바뀔 때마다 누군가 이것을 전부 손으로 다시 만들어야 합니다.

mintage-stamp 는 브랜드 원본을 저장소에 둡니다. 프로젝트 설정(프로필·언어·템플릿)은 직접 운영하는 서버에 있고, 서버가 프리셋과 템플릿으로 모든 산출물을 만듭니다. 저장소의 `mintage.json` 에는 원본이 어디 있고 결과를 어디에 받을지만 적습니다. `mintage` CLI 가 원본을 올리고 결과를 저장소로 받아 옵니다. 원본이 바뀌면 그 원본에 기대는 산출물만 다시 만듭니다.

Git 저장소에서 앱이나 프로젝트의 브랜딩을 관리하는 개발자와 코딩 에이전트를 위한 도구입니다.

## 주요 기능

- 서버에 둔 설정 하나로 파비콘, 로고 크기별 PNG, GitHub 이미지, 웹 이미지, App Store 스크린샷을 만듭니다.
- 원본·템플릿·설정을 고치면 입력이 바뀐 산출물만 다시 만듭니다.
- `locales` 설정으로 언어별 산출물을 만듭니다.
- 결과를 정해진 경로로 받고 `mintage-lock.json` 에 기록해, `mintage status` 로 무엇이 낡았는지 봅니다.
- 서버의 웹 관리 화면에서 프로젝트·원본·설정·산출물·토큰을 관리합니다.
- 코딩 에이전트는 서버의 `/llms.txt` 를 읽고 모든 과정을 직접 진행합니다.

## 설치

요구 사항: Node.js 24 이상, 실행 중인 mintage-stamp 서버.

서버는 [배포 가이드](docs/guides/deploy.md)를 따라 띄우세요. Docker 컨테이너 하나로 돕니다.

프로젝트에 CLI 를 설치하세요.

```bash
pnpm add -D mintage-stamp
```

설치를 확인하세요.

```bash
pnpm exec mintage --version
```

```text
0.1.0
```

## 빠른 시작

1. 서버 관리자에게 받은 `push` 토큰으로 로그인하고 저장소를 프로젝트에 연결하세요. 프로젝트가 없으면 `init` 이 만듭니다.

   ```bash
   pnpm exec mintage login --server https://<YOUR_SERVER>
   pnpm exec mintage init --project my-app
   ```

   ```text
   created mintage.json for project my-app on https://<YOUR_SERVER>
   ```

2. 서버 설정을 파일로 받고, 프로필을 더하고, 다시 저장하세요. `config.json` 의 `profiles` 에 파비콘 프로필을 넣습니다.

   ```bash
   pnpm exec mintage config get --out config.json
   ```

   ```json
   {
     "version": 1,
     "config": {
       "locales": ["en"],
       "defaultLocale": "en",
       "profiles": {
         "favicon": { "preset": "favicon", "sources": { "icon": "logo" } }
       }
     }
   }
   ```

   ```bash
   pnpm exec mintage config set config.json
   ```

3. `mintage.json` 에 원본과 파비콘을 받을 경로를 적으세요.

   ```json
   {
     "server": "https://<YOUR_SERVER>",
     "project": "my-app",
     "sources": { "logo": "brand/logo.svg" },
     "outputs": { "favicon": "public/" }
   }
   ```

4. 원본을 올리고, 생성을 기다리고, 결과를 받으세요.

   ```bash
   pnpm exec mintage sync
   ```

   ```text
   uploaded source logo[*]
   downloaded 8, removed 0, unchanged 0
   ```

이제 `public/` 에 파비콘 파일이 있습니다. `mintage.json`·`mintage-lock.json` 과 함께 커밋하세요. CLI 는 커밋하지 않습니다.

## 레포 연결

프로젝트의 산출물을 다른 저장소로 받으려면 다음 순서로 하세요.

1. 기기마다 한 번 `mintage login --server https://<YOUR_SERVER>` 를 실행하세요. 처음 로그인한 서버가 기본 서버가 됩니다.
2. `mintage init --project <id>` 를 실행하세요. 서버에서 프로젝트의 산출물 목록을 읽어, 프로필마다 제안 경로를 채운 `mintage.json` 을 씁니다.
3. `mintage.json` 을 고치세요. `outputs` 에는 받을 프로필만 남기고 경로를 바꿉니다. `/` 로 끝나는 값은 디렉터리이고, 그 밖의 값은 `{locale}`·`{device}`·`{shot}`·`{name}` 을 쓸 수 있는 경로 틀입니다.
4. `mintage sync` 를 실행하세요.

`mintage.json` 에는 토큰을 적지 않습니다. CI 에서는 비밀 저장소의 값을 `MINTAGE_TOKEN` 으로 설정하세요. `mintage pull` 은 `read` 토큰이면 충분합니다. `mintage sync` 는 원본을 올리므로 `push` 토큰이 필요합니다.

## 웹 관리 화면

브라우저로 서버 주소를 열면 웹 관리 화면이 뜹니다. 서버의 관리 토큰(`MINTAGE_ADMIN_TOKEN`)으로 로그인하세요. 브라우저에는 토큰이 아니라 세션 쿠키만 남습니다.

웹 관리 화면에서 프로젝트를 만들고, 원본을 올리고, 프로필을 고치고, 산출물이 만들어지는 것을 보고, 프로젝트 전용 `read`·`push` 토큰을 발급합니다. **레포 연결** 화면에서 바로 쓸 수 있는 `mintage.json` 을 복사합니다.

## 명령

| 명령 | 하는 일 |
| --- | --- |
| `mintage login` | 서버의 토큰을 저장소 밖에 저장합니다 |
| `mintage init [--project <id>]` | 저장소를 프로젝트에 연결하고 제안 경로를 채운 `mintage.json` 을 씁니다 |
| `mintage config get` / `config set <파일>` | 프로젝트의 서버 설정을 읽거나 판 번호를 확인해 저장합니다 |
| `mintage template put <이름> <파일>` | 템플릿을 `project/<이름>` 으로 올립니다 |
| `mintage preset get` / `preset put` / `preset rm` | 사용자 프리셋(`custom/<이름>`, 관리자 토큰)을 읽거나 관리합니다 |
| `mintage capture` | `mintage.json` 의 `capture` 명령을 실행합니다 |
| `mintage push` | `mintage.json` 에 적은 원본을 올립니다 |
| `mintage pull` | 만들어진 파일을 받고 `mintage-lock.json` 을 갱신합니다 |
| `mintage sync` | capture, push, 생성 대기, pull 을 차례로 실행합니다 |
| `mintage status` | 로컬 원본과 받은 파일을 서버와 견줍니다 |
| `mintage presets` | 쓸 수 있는 프리셋 목록을 보여 줍니다(서버가 없으면 내장만) |

대부분의 명령은 `--json` 을 받아 stdout 에 기계용 JSON 을 냅니다. 종료 코드는 성공 `0`, 실행 실패 `1`, 사용법·설정·검증 오류이거나 서버의 API 판이 다를 때 `2` 입니다.

## 설정

| 설정 | 기본값 | 설명 |
| --- | --- | --- |
| `--server` | — | 서버 주소. `mintage.json` 의 `server` 와 `MINTAGE_SERVER` 보다 우선합니다 |
| `MINTAGE_SERVER` | — | `--server` 도 `server` 도 없을 때 쓰는 서버 주소. 그것도 없으면 마지막으로 로그인한 서버를 씁니다 |
| `MINTAGE_TOKEN` | — | API 토큰. `mintage login` 이 저장한 토큰보다 우선합니다 |
| `XDG_CONFIG_HOME` | `~/.config` | `mintage/credentials.json` 을 저장하는 위치 |

## 코딩 에이전트용 안내

서버마다 전체 사용법·API·규칙을 `<YOUR_SERVER>/llms.txt` 에 냅니다. 에이전트에게는 이 파일이 정본이고, 운영 중인 서버 판과 늘 맞습니다.

## 라이선스

MIT License. 자세한 내용은 [LICENSE](LICENSE) 를 보세요.
