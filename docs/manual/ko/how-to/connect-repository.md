<!-- source: docs/manual/en/how-to/connect-repository.md @ v0.2.0 -->
# 저장소 연결하기

이미 있는 프로젝트의 산출물을 내 기기나 CI 에서 저장소로 받습니다. 서버의 프로젝트가 이미 만들고 있는 이미지를 쓰는 개발자를 위한 문서입니다.

## 연결하기

1. 저장소에 CLI 를 설치하세요. [설치](../../../../README.ko.md#설치)를 보세요.

2. 기기마다 한 번 로그인하세요. 로그인한 서버가 기본 서버가 됩니다.

   ```bash
   pnpm exec mintage login --server https://<YOUR_SERVER>
   ```

3. 저장소를 연결하세요.

   ```bash
   pnpm exec mintage init --project <PROJECT_ID>
   ```

   `init` 은 프로젝트의 산출물을 읽어, 프로필마다 제안 경로를 채운 `mintage.json` 을 씁니다. 웹 관리 화면의 **저장소 연결** 화면에서도 같은 파일을 만들어 복사할 수 있습니다.

4. `mintage.json` 의 `outputs` 를 수정하세요. 받을 프로필만 남기고 경로를 바꾸세요. [받을 경로](../configuration.md#받을-경로)를 보세요.

5. 파일을 받으세요.

   ```bash
   pnpm exec mintage pull
   ```

   ```text
   downloaded 10, removed 0, unchanged 0
   ```

파일을 `mintage.json`·`mintage-lock.json` 과 함께 커밋하세요. 받은 파일을 직접 수정하지 마세요. 서버에 새 버전이 생기면 다음 `pull` 이 덮어씁니다.

이 저장소가 원본도 갖고 있으면 `sources` 에 적고 `pull` 대신 `mintage sync` 를 실행하세요.

## CI 에서 쓰기

이 프로젝트로 제한한 토큰을 발급해 CI 의 비밀 값으로 저장하세요. 환경 변수 `MINTAGE_TOKEN` 으로 넘기세요.

```bash
MINTAGE_TOKEN="<TOKEN_FROM_YOUR_SECRET_STORE>" pnpm exec mintage pull
```

`pull` 과 `status` 는 `read` 토큰이면 충분합니다. `sync` 는 원본을 업로드하므로 `push` 토큰이 필요합니다.

> [!WARNING]
> CLI 는 `mintage.json` 의 `server` 가 가리키는 호스트로 `MINTAGE_TOKEN` 을 보냅니다. 이 파일을 수정한 PR 이 토큰을 다른 곳으로 보낼 수 있습니다. 검토하지 않은 PR 의 CI 실행에는 이 비밀 값을 넘기지 마세요.

파일이 낡았을 때 CI 를 실패시키려면 `mintage status` 를 실행하세요. 낡은 것이 있으면 `1` 로 끝납니다.

## 다음

- [설정](../configuration.md): `mintage.json` 의 모든 필드를 봅니다.
- [명령 레퍼런스](../reference.md): 옵션과 종료 코드를 봅니다.
