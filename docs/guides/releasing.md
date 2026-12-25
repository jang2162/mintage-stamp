# 배포 절차

npm 에 내는 것은 `apps/cli`(`mintage-stamp`) 하나다. `v<버전>` 태그를 밀면 GitHub Actions(`.github/workflows/release.yml`)가 검사하고,
npm 에 **바로 공개하고**, GitHub Release 를 만든다. 중간에 사람의 승인이 없다.

버전의 원천은 `apps/cli/package.json` 이다. 서버는 이 워크플로로 나가지 않고, 서버의 버전은 태그와 견주지 않는다.

## 서버와 맞물리는 방식

CLI 는 버전 번호를 서버와 견주지 않는다. 명령마다 서버의 `/api/v1/health` 에서 둘을 본다.

| 보는 값 | 맞지 않으면 |
| --- | --- |
| `api` 가 CLI 의 `API_LEVEL`(`packages/core/src/api.ts`, 지금 1)과 같다 | 종료 코드 2. 어느 쪽을 올릴지 알린다 |
| `orgPaths` 가 `true` 다. 서버 0.2.0 부터 있다 | 종료 코드 2. `server <버전> is too old for this CLI` |

| CLI | 서버 0.1.0 | 서버 0.2.0 |
| --- | --- | --- |
| 0.1.0 | 된다 | 된다. 옛 주소는 1.0.0 까지 받는다 |
| 0.2.0 | 멈춘다 | 된다 |

**서버를 먼저 올리고 CLI 를 나중에 낸다.** CLI 가 새 서버에만 있는 것을 쓰면 `CHANGELOG.md` 에 필요한 서버의 버전을 적는다. `mintage.json` 과 `mintage-lock.json` 은 0.1.0 과 0.2.0 이 같은 모양으로 읽고 쓴다.

## 매번 하는 일

1. `apps/cli/package.json` 의 `version` 을 올리고, `CHANGELOG.md` 맨 위에 `## <버전> - <YYYY-MM-DD>` 절을 쓴다. 이 절이 GitHub Release 의
   본문이 된다. 커밋해서 `main` 에 넣는다.
2. 그 커밋의 CI 와 연습(`gh workflow run release.yml`)이 통과한 것을 본다.
3. 태그를 만들어 그 태그 하나만 민다. 관리자만 할 수 있다.

   ```bash
   git tag -a v0.1.1 -m "0.1.1" <main 의 커밋>
   git push origin v0.1.1
   ```

4. 워크플로가 끝나면 공개됐는지 본다. 몇 분은 안 보일 수 있다. 다시 배포하지 말고 기다린다.

   ```bash
   npm view mintage-stamp@0.1.1 version dist.attestations
   ```

5. 이 저장소가 아이콘을 받을 때 쓰는 CLI 를 새 버전으로 올려 커밋한다. npm 에 있어야 설치되므로 공개한 뒤에만 할 수 있다.

   ```bash
   pnpm add -DwE mintage-stamp@0.1.1
   pnpm exec mintage status   # 0 이어야 한다
   ```

다음 가운데 하나라도 걸리면 공개하기 전에 멈춘다. 태그를 지우고, 고친 커밋을 `main` 에 넣은 뒤 태그를 다시 단다.

- 태그, `apps/cli/package.json`, `CHANGELOG.md` 첫 절, 묶음의 버전이 서로 다르거나 그 절에 날짜가 없다.
- 태그를 단 커밋이 `main` 에 없다.
- 그 버전이 npm 에 이미 있다.
- 묶음이 `scripts/release-pack.mjs` 의 검사에 걸린다.

공개한 뒤 GitHub Release 만 실패했으면 「Re-run failed jobs」 로 그 잡만 다시 돌린다. 잘못 나간 버전은 지우지 않고 다음 버전을 낸다.

```bash
npm deprecate mintage-stamp@0.1.1 "<사유>. 0.1.2 를 쓴다"
```

## 연습

같은 길을 가되 npm 과 GitHub Release 에 아무것도 올리지 않는다. 배포 신원과 `npm` 환경도 받지 않는다.

- 배포 워크플로, 배포 스크립트, `apps/cli/package.json` 을 바꾼 PR 에서 저절로 돈다.
- 손으로 부르려면 `gh workflow run release.yml` 이다. 버전이 이미 올라가 있어 `apps/cli/package.json` 을 바꾸지 않은 릴리스는 PR 에서 돌지 않으니 이것을 부른다.
- 연습이 통과해도 npm 의 Trusted Publishing 등록이 맞는지, 태그가 맞는지는 모른다. 태그를 밀 때 처음 확인된다.

## 인증

npm 의 [Trusted Publishing](https://docs.npmjs.com/trusted-publishers) 을 쓴다. 저장소에 npm 토큰을 두지 않는다. npm 에 등록할 값은 이렇다.

| 항목 | 값 |
| --- | --- |
| 저장소 | `jang2162/mintage-stamp` |
| 워크플로 파일 | `release.yml` |
| GitHub 환경 이름 | `npm` |
| 허용 | `npm publish` |

GitHub 쪽은 `npm` 환경이 `v*` 태그만 받고, `v*` 태그의 ruleset 이 만들기·바꾸기·지우기를 관리자로 제한한다.

> **등록하고 이틀 안에 워크플로의 첫 공개가 성공해야 한다.** 넘기면 설정이 만료되어 지우고 다시 만들어야 한다. 연습과 손으로 한 공개는
> 들지 않는다. 그래서 등록은 다음 버전의 태그를 밀기 직전에 한다.

## 아직 남은 설정

Trusted Publishing 이 npm 에 등록돼 있지 않다. 등록하기 전에 태그를 밀면 `publish` 잡이 인증에서 멈춘다. 둘 다 끝나면 이 절을 지운다.

1. 다음 버전의 태그를 밀기 직전에 사람이 등록한다. npm 11.15 이상과 2단계 인증이 필요하다.

   ```bash
   npm login
   npm trust github mintage-stamp --repo jang2162/mintage-stamp --file release.yml --env npm --allow-publish
   ```

2. 워크플로가 처음 공개에 성공하면 npm 의 패키지 설정에서 Publishing access 를 「Require two-factor authentication and disallow tokens」 로
   바꾼다.
