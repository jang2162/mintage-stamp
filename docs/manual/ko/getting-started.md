<!-- source: docs/manual/en/getting-started.md @ v0.1.0 -->
# 시작하기

새 서버에서 시작해 첫 이미지인 두 언어의 Open Graph 이미지를 만듭니다. mintage-stamp 를 처음 쓰는 사람을 위한 문서입니다.

Open Graph 이미지는 누군가 내 사이트의 링크를 공유할 때 보이는 이미지입니다.

## 시작하기 전에

1. 서버를 시작하세요. [서버 배포하기](how-to/deploy-server.md)를 보세요.
2. 모든 프로젝트용 `push` 토큰을 발급하세요. [첫 토큰 발급하기](how-to/deploy-server.md#첫-토큰-발급하기)를 보세요.
3. 프로젝트에 CLI 를 설치하세요. [설치](../../../README.ko.md#설치)를 보세요.
4. 프로젝트에 로고를 두세요. 이 문서는 `brand/logo.svg` 를 씁니다.

## 1. 프로젝트 연결하기

기기마다 한 번 로그인하고, 저장소를 연결하세요.

```bash
pnpm exec mintage login --server https://<YOUR_SERVER>
pnpm exec mintage init --project my-app
```

```text
Token for https://<YOUR_SERVER>:
logged in to https://<YOUR_SERVER>
created mintage.json for project my-app on https://<YOUR_SERVER>
```

이제 `mintage.json` 파일이 있습니다. 서버와 프로젝트를 적는 파일이고, 토큰은 들어가지 않습니다.

## 2. 이미지 설명하기

프로젝트 설정은 서버에 있습니다. 파일로 받으세요.

```bash
pnpm exec mintage config get --out config.json
```

```text
wrote config.json (version 1)
```

`config.json` 을 아래처럼 수정하세요. `og` 프로필은 1200×630 픽셀인 `web/og` 프리셋을 씁니다.

```json
{
  "version": 1,
  "config": {
    "locales": ["en", "ko"],
    "defaultLocale": "en",
    "profiles": {
      "og": {
        "preset": "web/og",
        "sources": { "logo": "logo" },
        "vars": {
          "title": { "en": "My App", "ko": "마이 앱" },
          "brand.background": "#0f172a",
          "brand.foreground": "#ffffff"
        }
      }
    }
  }
}
```

`version` 번호는 그대로 두세요. 다른 사람이 먼저 설정을 바꿨으면 서버가 이 번호를 보고 저장을 거부합니다.

## 3. 받을 경로 정하기

`mintage.json` 을 수정하세요. `{locale}` 자리에는 이미지마다 그 언어 코드가 들어갑니다.

```json
{
  "server": "https://<YOUR_SERVER>",
  "project": "my-app",
  "sources": { "logo": "brand/logo.svg" },
  "outputs": { "og": "public/og-{locale}.png" }
}
```

## 4. 만들고 받기

```bash
pnpm exec mintage config set config.json
pnpm exec mintage sync
```

첫 명령은 `failed 2` 를 보일 수 있습니다. 로고가 아직 서버에 없기 때문입니다. `sync` 가 로고를 업로드하고, 생성을 기다리고, 결과를 받습니다.

```text
uploaded source logo[*]
downloaded 2, removed 0, unchanged 0
```

이제 `public/og-en.png` 와 `public/og-ko.png` 가 있습니다.

## 5. 커밋하기

이미지와 `mintage.json`, `mintage-lock.json` 을 커밋하세요. 설정은 서버가 갖고 있으므로 `config.json` 은 삭제해도 됩니다.

로고가 바뀌면 `pnpm exec mintage sync` 를 다시 실행하세요. 그 로고를 쓰는 산출물만 다시 만듭니다.

## 다음

- [저장소 연결하기](how-to/connect-repository.md): 같은 이미지를 다른 저장소나 CI 로 받습니다.
- [템플릿 수정하기](how-to/edit-templates.md): 이미지의 모양을 바꿉니다.
