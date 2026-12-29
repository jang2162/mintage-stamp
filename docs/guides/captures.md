# 화면을 찍어 올리기

이 앱의 화면은 Capturebound(`.capturebound.json`)에 올려 피드백을 받는다. 로그인은 컴퓨터마다 한 번 사람이 터미널에서 `pnpm exec capturebound login` 으로 한다. 받은 피드백은 `capturebound` 스킬의 순서로 처리한다.

```bash
pnpm exec playwright install chromium            # 처음 한 번
pnpm captures                                    # 웹을 묶고 temp/captures/ 에 찍는다. Docker 가 필요하다
pnpm exec capturebound push temp/captures --dry-run   # 화면 키를 확인한다
pnpm exec capturebound push temp/captures
```

- 찍는 화면은 `apps/web/e2e/captures.ts` 의 `SHOTS` 에 더하고, 보이는 이름은 `capturebound.yaml` 에 적는다. **키는 한 번 올리면 바꾸지 않는다.** 바꾸면 새 화면이 되고 지난 버전과 피드백은 옛 키에 남는다.
- **올린 캡처는 지울 수 없다.** 그 파일의 지어낸 자료로만 찍는다. 운영 서버의 화면을 올리지 않는다. 자료를 고쳤으면 그림을 열어 본 뒤 올린다.
- **이미지마다 웹 캡처가 함께 나온다.** 이름이 같은 `.html` 이고, 같은 화면을 스크립트 없는 HTML 한 장으로 담은 것이다. 이미지에 보이지 않는 글이 들어 있으니, 처음 올리는 화면은 `--dry-run` 이 내는 목록을 사람에게 보이고 올린다. 「불러오지 못해 빠졌습니다」 경고가 나오면 글꼴이나 그림이 빠졌을 수 있으니 `.html` 을 열어 이미지와 견준다.
- **새 화면의 「다 읽었다는 표시」 는 요청이 모두 끝나야 나오는 글로 적는다.** 제목은 불러오는 중에도 있어, 덜 읽은 화면이 찍히고도 성공으로 끝난다.
- **코드가 같으면 그림도 같아야 한다.** 화면이나 자료를 더했으면 두 번 찍어 파일이 같은지 본다. 글꼴과 렌더링이 운영체제마다 달라 macOS 에서만 찍는다.
- 페이지 전체를 찍으므로 긴 화면에서는 왼쪽 메뉴가 첫 화면 높이에서 끊겨 보인다. 앱의 문제가 아니다.
- `capturebound-mcp` 의 버전을 올리면 스킬을 다시 복사한다: `cp node_modules/capturebound-mcp/skill/SKILL.md .ruler/skills/capturebound/`
