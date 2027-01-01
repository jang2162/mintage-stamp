# Use the web admin

Manage projects, sources, outputs and tokens in a browser. This page is for anyone with an account on the server.

The screens are in Korean. This page gives each screen name in Korean with its meaning.

![The web admin's Outputs page showing finished Open Graph and social preview images in English and Korean](../../images/web-admin-outputs.png)

## Sign in

Open the server's address and enter your username and password. On a new server, [create your account](deploy-server.md#create-your-account) first.

You stay signed in for 30 days after your last visit. To change your password, select **비밀번호 변경** (Change password) in the menu. Other browsers are then signed out. If you forgot it, ask the operator for a [recovery link](deploy-server.md#forgotten-password).

After 10 wrong passwords in 15 minutes, sign-in is blocked until the 15 minutes have passed.

If your account has a second factor, the next screen asks for it. Enter the code from your authenticator app, or select **패스키로 로그인** (Sign in with a passkey). If you lost the device, select **복구 코드로 로그인** (Sign in with a recovery code).

With a passkey you can also sign in without a password.

## Protect your account

Open **계정 보안** (Account security) in the menu.

| Section | What you do there |
| --- | --- |
| **인증 앱** (Authenticator app) | Add an app that shows a 6-digit code, move it to another phone, or turn it off |
| **복구 코드** (Recovery codes) | See how many are left, and create 10 new ones. The old ones then stop working |
| **패스키** (Passkeys) | Add or remove the devices that sign you in with a fingerprint, a face or a PIN |

An authenticator app turns the second factor on. On a server that allows only a password, a passkey is another way to sign in and your password keeps working on its own.

Save the recovery codes outside this device. They are shown only once.

If you signed in more than 10 minutes ago, the page asks who you are before it changes anything. Other browsers are signed out when you add, change or turn off the authenticator app, or remove a passkey. If the server requires a second factor, you cannot remove the last one.

## Find your way around

| Screen | What you do there |
| --- | --- |
| **프로젝트** (Projects) | Create and open projects |
| **프리셋** (Presets) | See built-in presets and make your own |
| **토큰** (Tokens) | Issue and revoke tokens for the CLI, CI and agents |
| **계정 보안** (Account security) | Manage your authenticator app, recovery codes and passkeys |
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
