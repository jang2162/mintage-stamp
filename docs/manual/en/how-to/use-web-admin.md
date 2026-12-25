# Use the web admin

Manage projects, sources, outputs and tokens in a browser. This page is for the server operator, because the web admin accepts only the admin token.

The screens are in Korean. This page gives each screen name in Korean with its meaning.

![The web admin's Outputs page showing finished Open Graph and social preview images in English and Korean](../../images/web-admin-outputs.png)

## Sign in

Open the server's address and enter the admin token (`MINTAGE_ADMIN_TOKEN`). The browser keeps a session cookie, never the token.

A session ends when you close the browser, and after 12 hours at most. To stay signed in for 30 days, select **이 브라우저에서 30일 동안 로그인 유지** (Stay signed in for 30 days).

After more than 10 failed attempts in a minute, sign-in from that address is blocked for the rest of the minute.

## Find your way around

| Screen | What you do there |
| --- | --- |
| **프로젝트** (Projects) | Create and open projects |
| **프리셋** (Presets) | See built-in presets and make your own |
| **토큰** (Tokens) | Issue and revoke `read` and `push` tokens |
| **개요** (Overview) | See a project's state and recent jobs |
| **원본** (Sources) | Upload sources and see their versions |
| **설정 · 프로필** (Configuration) | Edit locales and profiles |
| **산출물** (Outputs) | Watch outputs render and open the files |
| **템플릿** (Templates) | Manage templates and open the editor |
| **저장소 연결** (Connect a repository) | Copy a ready `mintage.json` |

## Issue a token

1. Open **토큰** and select **새 토큰** (New token).
2. Enter a name, then choose the scope and the project.
3. Select **발급** (Issue) and copy the token. It is shown only once.

Use a token limited to one project wherever you can.

## Next

- [Edit templates](edit-templates.md) to change the design of an output.
- [Connect a repository](connect-repository.md) to download the outputs.
