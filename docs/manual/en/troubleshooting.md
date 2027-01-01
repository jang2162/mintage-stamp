# Troubleshooting

Find an error message, its cause and the fix. This page is for people using the CLI, the web admin or their own server. Some messages from the server are in Korean.

## CLI

### `unauthorized` (exit code 2)

- **Cause:** the token is wrong or was revoked. `MINTAGE_TOKEN` takes priority over the token you saved with `mintage login`.
- **Fix:** check whether `MINTAGE_TOKEN` is set. Otherwise, ask the server operator for a new token and run `mintage login` again.

### `forbidden` (exit code 2)

- **Cause:** the token's scope is too small, or the token is limited to another project. Creating a project with `mintage init` needs a token for all projects.
- **Fix:** use a token with the right scope and project. For `init`, you can also ask the operator to create the project first.

### `version conflict: … nothing was saved`

- **Cause:** someone saved the configuration after you downloaded it.
- **Fix:** run `mintage config get --out <file>` again, repeat your edit, and save.

### `the profile has several locale values, so its path needs {locale}`

- **Cause:** the profile renders more than one language into the same path. The message names `{device}` or `{shot}` when those repeat.
- **Fix:** add the placeholder to the path in `outputs`, such as `public/og-{locale}.png`.

### `this profile produces several files, so its path must end with /`

- **Cause:** a profile such as `favicon` has several files, but its path names one file.
- **Fix:** use a directory, such as `public/`.

### `API level mismatch`

- **Cause:** the CLI and the server are too far apart in version.
- **Fix:** upgrade the side the hint names. For the CLI, upgrade the `mintage-stamp` package in your repository.

### `server … is too old for this CLI`

- **Cause:** the CLI is 0.2.0 or later and the server is 0.1.0. An older CLI works with a newer server, but not the other way around.
- **Fix:** ask the server operator to upgrade the server, or use `mintage-stamp@0.1.0` until then.

## Web admin

### The page opens another address, or that address does not open

- **Cause:** `PUBLIC_URL` is an `https` address, so the web admin leaves `http` before it shows a password field. The address in `PUBLIC_URL` is wrong or does not answer.
- **Fix:** set `PUBLIC_URL` to the exact address people open, then run `docker compose up -d --build --wait`.

### Sign-in is blocked because of too many attempts

- **Cause:** 10 wrong passwords in 15 minutes. Behind a proxy without `TRUST_PROXY`, all visitors count as one.
- **Fix:** wait 15 minutes, or use a browser that signed in before. Behind a proxy, set `TRUST_PROXY`. A [recovery link](how-to/deploy-server.md#forgotten-password) also works while sign-in is blocked.

### Every code from the authenticator app is refused

- **Cause:** the clock of the phone is wrong, or the server's `SECRET_ENCRYPTION_KEYS` was changed or lost. In the second case the log says `저장된 인증 앱의 비밀값을 읽지 못했습니다`.
- **Fix:** turn on automatic time on the phone. If the key changed, [put the old key back after the new one](how-to/deploy-server.md#keep-the-two-secrets). Until then, sign in with a passkey or a recovery code.

### The passkey does not work after the address changed

- **Cause:** a passkey belongs to the host name in `PUBLIC_URL`.
- **Fix:** sign in with the authenticator app or a recovery code, then add a new passkey on the **계정 보안** (Account security) page.

### The setup link has expired

- **Cause:** a link works once, within 24 hours. A restart of the server also replaces it.
- **Fix:** run `docker compose exec mintage mintage-server setup key` and open the new link.

## Server

### `migrate` stops with `MINTAGE_DATA_DIR: /data에 쓸 수 없습니다`

- **Cause:** the container's user cannot write to the data directory.
- **Fix:** run `sudo chown -R 1000:1000 "$DATA_HOST_DIR"` and start again.

### `service "backup" didn't complete successfully`

- **Cause:** the database could not be backed up before the upgrade, for example because the disk is full. Nothing in the database has changed, and the server stays down.
- **Fix:** read the cause with `docker compose logs backup`, correct it, then start again. To keep working in the meantime, start the version you used before.

### `password authentication failed`

- **Cause:** a database password in `.env` was changed after the database volume was created. The volume keeps the first one.
- **Fix:** put the old value back, or change the password in the database too. Two logins share it, so change both:

  ```bash
  docker compose exec postgres psql -U postgres -c '\password mintage_app'
  docker compose exec postgres psql -U postgres -c '\password postgres'
  ```

### `getaddrinfo ENOTFOUND postgres`

- **Cause:** an override file replaces the server's networks with `networks: !override`, so it cannot reach the database.
- **Fix:** add `default` to that list, or remove `!override`.

### `migrate` says that `mintage.sqlite` changed or was already copied

- **Cause:** a 0.1.0 server ran again after the upgrade, or the database volume was lost. The server does not guess which data is right.
- **Fix:** follow the choices in the message. Back up both the database and the data directory first.

### `required variable AUTH_SECRET is missing a value`

- **Cause:** version 0.3.0 needs `AUTH_SECRET` and `SECRET_ENCRYPTION_KEYS`, and `.env` does not have them yet. Compose stops before it changes anything, so a server that was running keeps running.
- **Fix:** follow [Upgrade from 0.2.x](how-to/deploy-server.md#upgrade-from-02x).

### `migrate` stops with `설정 오류`

- **Cause:** a value in `.env` has the wrong form. The lines after the message name the key, such as `SECRET_ENCRYPTION_KEYS: 1번째 키가 …`. The server stays down until it is corrected.
- **Fix:** correct the value, check it with `docker compose run --rm --no-deps migrate config check`, then start again.

### The CLI or an agent fails with `이전 관리자 토큰이 만료되었습니다`

- **Cause:** it still uses the admin token of 0.2.x, and the 90 days are over.
- **Fix:** issue a new token on the **토큰** (Tokens) page and replace it. For the CLI, run `mintage login`.

## Next

- [Command reference](reference.md) for exit codes.
- [Configuration](configuration.md) for the settings named here.
