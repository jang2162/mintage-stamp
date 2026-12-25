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

### Sign-in works but every change fails with `csrf`

- **Cause:** `PUBLIC_URL` differs from the address in the browser, often `http` instead of `https`.
- **Fix:** set it to the exact address, then run `docker compose up -d --build --wait`.

### Sign-in fails with `too_many_attempts`

- **Cause:** more than 10 sign-in attempts failed in a minute. Behind a proxy, all visitors may count as one.
- **Fix:** wait a minute. Behind a proxy, set `MINTAGE_TRUST_PROXY=1`.

## Server

### `migrate` stops with `MINTAGE_DATA_DIR: /data에 쓸 수 없습니다`

- **Cause:** the container's user cannot write to the data directory.
- **Fix:** run `sudo chown -R 1000:1000 "$DATA_HOST_DIR"` and start again.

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

### `migrate` stops and names `MINTAGE_ADMIN_TOKEN`

- **Cause:** the admin token is shorter than 32 characters.
- **Fix:** set a longer one, such as the output of `openssl rand -base64 48`.

## Next

- [Command reference](reference.md) for exit codes.
- [Configuration](configuration.md) for the settings named here.
