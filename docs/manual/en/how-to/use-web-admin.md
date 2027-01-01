# Use the web admin

Manage projects, sources, outputs and tokens in a browser. This page is for anyone with an account on the server.

The screens are in Korean. This page gives each screen name in Korean with its meaning.

![The web admin's Outputs page showing finished Open Graph and social preview images in English and Korean](../../images/web-admin-outputs.png)

## Sign in

Open the server's address and enter your username and password. On a new server, [create your account](deploy-server.md#create-your-account) first.

You stay signed in for 30 days after your last visit. To change your password, select **비밀번호 변경** (Change password) in the menu. Other browsers are then signed out. If you forgot it, ask the operator for a [recovery link](deploy-server.md#forgotten-password).

After 10 wrong passwords in 15 minutes, sign-in is blocked until the 15 minutes have passed.

## Find your way around

| Screen | What you do there |
| --- | --- |
| **프로젝트** (Projects) | Create and open projects |
| **프리셋** (Presets) | See built-in presets and make your own |
| **토큰** (Tokens) | Issue and revoke tokens for the CLI, CI and agents |
| **개요** (Overview) | See a project's state and recent jobs |
| **원본** (Sources) | Upload sources and see their versions |
| **설정 · 프로필** (Configuration) | Edit locales and profiles |
| **산출물** (Outputs) | Watch outputs render and open the files |
| **템플릿** (Templates) | Manage templates and open the editor |
| **저장소 연결** (Connect a repository) | Copy a ready `mintage.json` |

## Issue a token

1. Open **토큰** and select **토큰 발급** (Issue token).
2. Enter a name, then choose the scope and the project.
3. Select **발급** (Issue) and copy the token. It is shown only once.

Use a token limited to one project wherever you can.

## Next

- [Edit templates](edit-templates.md) to change the design of an output.
- [Connect a repository](connect-repository.md) to download the outputs.
