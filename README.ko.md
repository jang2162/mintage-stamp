<!-- source: README.md @ v0.1.0 -->
<p align="center"><a href="README.md">English</a> | <b>한국어</b></p>

<p align="center"><img src="docs/manual/images/logo.svg" width="96" alt="Mintage 로고"></p>

<h1 align="center">mintage-stamp</h1>

<p align="center">브랜드 원본 한 벌로 프로젝트의 아이콘·파비콘·스토어 이미지를 만드는 자체 호스팅 서비스와 CLI</p>

<p align="center"><img src="docs/manual/images/web-admin-outputs.png" width="700" alt="웹 관리 화면의 산출물 페이지에 영어·한국어 Open Graph 이미지와 소셜 미리보기가 완료로 보인다"></p>

## 소개

같은 브랜드 에셋도 채널마다 다른 규격을 요구해서, 로고 하나가 바뀌면 전부 손으로 다시 만들어야 합니다. mintage-stamp 는 원본을 저장소에 두고, 만드는 규칙은 직접 운영하는 서버에 둡니다. `mintage` CLI 가 원본을 올리고 완성된 파일을 받아 옵니다. 한 번 쓰고 마는 아이콘 생성기와 달리, 파일마다 무엇으로 만들었는지 기록해 두고 바뀐 것에 영향받는 산출물만 다시 만듭니다. Git 저장소에서 앱이나 프로젝트의 브랜딩을 관리하는 개발자와 코딩 에이전트를 위한 도구입니다.

## 주요 기능

- 설정 하나로 파비콘, 로고 크기별 PNG, GitHub 이미지, 웹 이미지, App Store 스크린샷을 만듭니다.
- 원본·템플릿·설정을 고치면 입력이 바뀐 산출물만 다시 만듭니다.
- `locales` 설정으로 언어마다 산출물을 하나씩 만듭니다.
- `mintage status` 로 내 파일을 서버와 견주어 무엇이 낡았는지 봅니다.
- 웹 관리 화면에서 프로젝트·원본·산출물·토큰을 관리합니다.
- 브라우저의 캔버스에서 템플릿을 고치고 서버의 실제 렌더로 확인합니다.
- 코딩 에이전트는 서버의 `/llms.txt` 를 읽고 모든 과정을 직접 진행합니다.

## 설치

요구 사항: Node.js 24 이상, pnpm, Git, 실행 중인 mintage-stamp 서버. Docker 로 서버를 띄우려면 [서버 배포하기](docs/manual/ko/how-to/deploy-server.md)를 보세요.

> [!WARNING]
> `mintage-stamp` 패키지는 아직 npm 에 없습니다. npm 에서 이름으로 설치하지 마세요. 거기서 같은 이름의 패키지가 보이더라도 이 프로젝트의 것이 아닙니다.

npm 에 게시하기 전까지는 이 저장소에서 CLI 패키지를 만드세요.

```bash
git clone https://github.com/jang2162/mintage-stamp.git
cd mintage-stamp
pnpm install
cd apps/cli
pnpm pack
```

`apps/cli` 에 `mintage-stamp-0.1.0.tgz` 가 생깁니다. 이 파일을 내 프로젝트의 `vendor/` 같은 곳에 복사하고 거기서 설치하세요.

```bash
pnpm add -D ./vendor/mintage-stamp-0.1.0.tgz
```

다른 기기와 CI 에서도 설치할 수 있게 이 파일도 커밋하세요. 설치를 확인하세요.

```bash
pnpm exec mintage --version
```

```text
0.1.0
```

## 빠른 시작

`brand/logo.svg` 로 파비콘 파일 한 벌을 만드는 예입니다. 서버 관리자에게 받은 모든 프로젝트용 `push` 토큰이 필요합니다.

1. 로그인하고 저장소를 프로젝트에 연결하세요. CLI 가 물으면 토큰을 붙여 넣으세요. 프로젝트가 없으면 `init` 이 만듭니다.

   ```bash
   pnpm exec mintage login --server https://<YOUR_SERVER>
   pnpm exec mintage init --project my-app
   ```

   ```text
   Token for https://<YOUR_SERVER>:
   logged in to https://<YOUR_SERVER>
   created mintage.json for project my-app on https://<YOUR_SERVER>
   ```

2. `pnpm exec mintage config get --out config.json` 으로 프로젝트 설정을 받으세요. 거기에 파비콘 프로필을 더하세요.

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

   `mintage.json` 에는 원본이 어디 있고 파일을 어디에 받을지 적으세요.

   ```json
   {
     "server": "https://<YOUR_SERVER>",
     "project": "my-app",
     "sources": { "logo": "brand/logo.svg" },
     "outputs": { "favicon": "public/" }
   }
   ```

3. 설정을 저장한 뒤, 원본을 올리고 생성을 기다려 결과를 받으세요.

   ```bash
   pnpm exec mintage config set config.json
   pnpm exec mintage sync
   ```

   ```text
   + profile favicon
   saved version 2
   outputs 1, queued 0, unchanged 0, failed 1, removed 0
   uploaded source logo[*]
   downloaded 8, removed 0, unchanged 0
   ```

   여기서 `failed 1` 은 정상입니다. 설정을 저장할 때는 로고가 아직 서버에 없었기 때문입니다.

이제 `public/` 에 파비콘 파일이 있습니다. `mintage.json`·`mintage-lock.json` 과 함께 커밋하세요. CLI 는 커밋하지 않습니다.

## 문서

- [시작하기](docs/manual/ko/getting-started.md): 새 서버에서 언어별 첫 이미지까지 만듭니다.
- [서버 배포하기](docs/manual/ko/how-to/deploy-server.md): Docker 로 서버를 띄우고 갱신하고 백업합니다.
- [저장소 연결하기](docs/manual/ko/how-to/connect-repository.md): 프로젝트의 산출물을 저장소나 CI 로 받습니다.
- [웹 관리 화면 쓰기](docs/manual/ko/how-to/use-web-admin.md): 브라우저에서 프로젝트와 토큰을 관리합니다.
- [템플릿 고치기](docs/manual/ko/how-to/edit-templates.md): 산출물의 디자인을 바꿉니다.
- [설정](docs/manual/ko/configuration.md): CLI·프로젝트·서버의 모든 설정입니다.
- [명령 레퍼런스](docs/manual/ko/reference.md): 모든 명령과 옵션, 종료 코드입니다.
- [문제 해결](docs/manual/ko/troubleshooting.md): 오류 메시지와 고치는 방법입니다.

코딩 에이전트는 `<YOUR_SERVER>/llms.txt` 를 읽으세요. 운영 중인 서버 판의 명령·API·규칙이 들어 있습니다.

## 라이선스

MIT License. 자세한 내용은 [LICENSE](LICENSE) 를 보세요.
