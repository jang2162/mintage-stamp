# Deploy a server

Run a mintage-stamp server with Docker, then update and back it up. This page is for the person who operates the server.

The server is one container next to a PostgreSQL container. The image is built from this repository. Images go into one directory on the host, and the database goes into a Docker volume.

## Prepare

You need Docker with Compose 2.24.4 or later, Git, and an address that browsers and the CLI can reach.

1. Get the code and create the settings file:

   ```bash
   git clone https://github.com/jang2162/mintage-stamp.git
   cd mintage-stamp
   cp .env.example .env
   ```

2. Fill in the five required values in `.env`. The [server settings](../configuration.md#server-settings) table explains each one.

   | Key | Value |
   | --- | --- |
   | `AUTH_SECRET` | A secret of 32 characters or more that signs sign-in cookies, such as the output of `openssl rand -base64 32`. Nobody signs in with it |
   | `SECRET_ENCRYPTION_KEYS` | A key that encrypts the secrets of authenticator apps, such as the output of `echo "k1:$(openssl rand -base64 32)"` |
   | `PUBLIC_URL` | The address people open, such as `https://stamp.example.com` |
   | `DATA_HOST_DIR` | The host directory for images, such as `/srv/mintage-stamp` |
   | `POSTGRES_PASSWORD` | A database password, such as the output of `openssl rand -hex 24` |

3. Load the values into your shell. Compose reads `.env` on its own, but the commands on this page need them too. Repeat this after you change `.env`:

   ```bash
   set -a; . ./.env; set +a
   ```

4. Create the data directory. The container runs as user 1000, so that user must be able to write to it:

   ```bash
   sudo mkdir -p "$DATA_HOST_DIR"
   sudo chown 1000:1000 "$DATA_HOST_DIR"
   ```

5. Save a copy of `.env` somewhere safe. [Keep the two secrets](#keep-the-two-secrets) explains what stops working without it.

## Start and check

```bash
docker compose up -d --build --wait
```

The command returns when the server is ready. Two helper containers, `migrate` and `grant`, prepare the database and then stop. The status address needs no token:

```bash
curl -s "$PUBLIC_URL/ready"
```

```json
{"status":"ready","checks":{"db":"ok","migrations":"ok"}}
```

`/ready` answers 503 while the database is unreachable. `/health` only tells whether the process is alive.

Coding agents read `/llms.txt` at the same address.

## Create your account

A new server writes a link to its log. Until someone uses the link, every API request is refused.

1. Show the log:

   ```bash
   docker compose logs mintage
   ```

   ```text
   mintage-stamp의 초기 설정이 필요합니다.
   24시간 안에 아래 링크를 여세요. 한 번만 사용할 수 있습니다.

     https://stamp.example.com/setup#XXXXX-XXXXX-XXXXX-XXXXX
   ```

2. Open the link within 24 hours. Enter an organization name, a username and a password of 12 characters or more.

3. Choose how people sign in. If the server is open to the internet, choose the second one.

   | Choice | What it means |
   | --- | --- |
   | **비밀번호** (Password) | A password is enough. Each person can still add a second factor to their own account |
   | **비밀번호와 2단계 인증** (Password and second factor) | Nobody can enter without an authenticator app or a passkey |

4. If you chose the second one, add a passkey or an authenticator app. Then save the recovery codes. They are shown only once, and each one works once when you lose the device.

Anyone who can read the log can use the link, so finish this step before you share access to the log. If the link has expired, create a new one. The old link stops working.

```bash
docker compose exec mintage mintage-server setup key
```

### Change how people sign in

You can change the choice later, without a restart:

```bash
docker compose exec mintage mintage-server admin sign-in-policy password-and-second-factor
```

Use `password` to go back, or leave the value out to see the current choice. Running servers follow within 10 seconds. Tokens are not affected.

When you require a second factor, everyone who signed in without one is signed out. The command lists the accounts that have none yet. Sign in to those accounts right away, because until then anyone who knows the password can add their own device.

When you go back to `password`, accounts that have a second factor keep it.

### Forgotten password

Create a recovery link on the server. It works once, within 24 hours, and signs the account out everywhere.

```bash
docker compose exec mintage mintage-server admin reset-link <USERNAME>
```

The link changes only the password. The account still asks for its second factor.

### Lost authenticator app or passkey

Sign in with a recovery code, then add the new device on the **계정 보안** (Account security) page. If the recovery codes are lost too, create a link that also removes the second factor:

```bash
docker compose exec mintage mintage-server admin reset-link <USERNAME> --reset-2fa
```

The authenticator app, recovery codes and passkeys of that account are removed when the link is used, not when it is created.

## Put it behind a reverse proxy

Use a reverse proxy to serve the address over HTTPS. The proxy must forward to port `8080` of the container, or to `MINTAGE_PORT` on the host. Two settings matter:

- `PUBLIC_URL` must match the address in the browser exactly: scheme, host and port. With `https`, passwords and keys sent over `http` are refused.
- `TRUST_PROXY` is the address or range of the proxy. The sign-in limit then counts failures per visitor instead of per proxy.

If the proxy is a container, use the range of the Docker network that both share:

```bash
docker network inspect <NETWORK> --format '{{(index .IPAM.Config 0).Subnet}}'
```

You can also write `uniquelocal`. It stands for every private address: `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` and `fc00::/7`.

The server starts without `TRUST_PROXY` and writes a warning that names it to its log.

> [!WARNING]
> Without `TRUST_PROXY`, all visitors look like one. After 10 wrong passwords from anyone, you cannot sign in from a new browser for 15 minutes. Browsers that signed in before keep working.

> [!WARNING]
> List only addresses of your proxy. A client inside the range can fake its IP address and avoid the sign-in limit. Close the host port if the proxy reaches the container over a Docker network.

## Issue the first token

People sign in with an account. The CLI, CI and agents use a token. Choose the smallest scope that works:

| Scope | Allows |
| --- | --- |
| `read` | Download outputs and read the configuration |
| `push` | Everything in `read`, plus uploading sources and saving configurations and templates |
| `admin` | Everything in `push`, plus fonts, custom presets and deleting projects |

Issue tokens on the **토큰** (Tokens) page of the web admin. The value is shown only once, and the server stores only its hash. A token cannot issue or revoke tokens.

You can limit a token to one project that already exists. Only a token for all projects can create a project, which `mintage init` does when needed.

## Keep the two secrets

Nobody types these values, but sign-in depends on them. A database backup does not contain them.

| Key | If you lose or change it | What keeps working |
| --- | --- | --- |
| `AUTH_SECRET` | Everyone is signed out and must sign in again | Passwords, authenticator apps, passkeys, recovery codes, tokens |
| `SECRET_ENCRYPTION_KEYS` | Every code from an authenticator app is refused as wrong | Passwords, passkeys, recovery codes, tokens, people who are signed in |

Keep a copy of `.env` in a different place from the database backup. Someone who has both can read the secrets of the authenticator apps.

To change the encryption key, put the new one first and keep the old one after it. Give the new key a new name:

```text
SECRET_ENCRYPTION_KEYS=k2:<NEW_KEY>,k1:<OLD_KEY>
```

Restart with `docker compose up -d`, then run this command. It moves the registered authenticator apps to the new key. `docker compose restart` does not read the changed `.env`.

```bash
docker compose exec mintage mintage-server secrets renew
```

When it names the new key (`k2`) and says `로그인에는 이제 옛 키가 필요 없습니다.` (Signing in no longer needs the old keys), remove the old key and restart the same way. If it fails, keep the old key.

If the key is lost, sign in with a passkey or a recovery code and add the authenticator app again on that page. Without either, use a [link that removes the second factor](#lost-authenticator-app-or-passkey).

## Update or change settings

Get the new code, stop the server, then build and start again:

```bash
git pull
docker compose stop mintage
docker compose up -d --build --wait
```

Run the last command after changing `.env` too. A running container keeps its old values.

The server renders again only the outputs that the new version changes. Rendering that was cut off by the restart starts over on its own. Before you change `AUTH_SECRET` or `SECRET_ENCRYPTION_KEYS`, read [Keep the two secrets](#keep-the-two-secrets).

The database password is fixed when the database volume is created. To change it later, see [Troubleshooting](../troubleshooting.md#password-authentication-failed).

## Upgrade from 0.2.x

Version 0.3.0 replaces the admin token with accounts. Projects, outputs and issued tokens do not change. The value of `MINTAGE_ADMIN_TOKEN` keeps working as a token for 90 days after the upgrade, so the CLI and agents do not stop.

The server backs up its database on its own before it changes anything. [Backup before an upgrade](#backup-before-an-upgrade) explains where the file is.

1. Add the new settings to `.env`. Keep `MINTAGE_ADMIN_TOKEN` and `MINTAGE_TRUST_PROXY` for now, because 0.2.x needs them if you go back.

   ```bash
   grep -q '^AUTH_SECRET=.' .env || printf '\nAUTH_SECRET=%s\n' "$(openssl rand -base64 32)" >> .env
   grep -q '^SECRET_ENCRYPTION_KEYS=.' .env || printf '\nSECRET_ENCRYPTION_KEYS=k1:%s\n' "$(openssl rand -base64 32)" >> .env
   grep -q '^TRUST_PROXY=.' .env || printf '\nTRUST_PROXY=%s\n' '172.16.0.0/12' >> .env
   ```

   `172.16.0.0/12` covers most Docker networks. Check yours in [Put it behind a reverse proxy](#put-it-behind-a-reverse-proxy), and leave the line out if there is no proxy. A key that already has a value is skipped, so you can run the lines again. Save a copy of the new `.env`.

2. Get the new code and check the settings. The old server keeps running:

   ```bash
   git pull
   docker compose run --rm --no-deps --build migrate config check
   ```

   Go on when the output says `설정 정상` (settings OK). The values of secrets are not shown.

   | Output | What to do |
   | --- | --- |
   | `required variable <KEY> is missing a value` | That key is not in `.env`. Repeat step 1 |
   | `설정 오류` (settings error) and the name of a key | The value has the wrong form. Correct it in `.env` |

   > [!WARNING]
   > Do not skip this check. With a value of the wrong form, the next step stops the old server and the new one does not start.

3. Start the new version:

   ```bash
   docker compose stop mintage
   docker compose up -d --build --wait
   docker compose logs backup migrate
   ```

   The log of `backup` ends with `백업했습니다` (backed up) and the name of the file. The log of `migrate` names the day the old admin token expires.

   If the backup fails, the upgrade stops there and the database is unchanged. The server stays down until you [fix the cause](../troubleshooting.md#service-backup-didnt-complete-successfully) or go back.

4. Open the server's address. Enter the current admin token, [choose how people sign in](#create-your-account), then create your account. Everyone who was signed in must sign in again.

5. Open **토큰** (Tokens). Issue a new token for every place that uses the admin token, and replace it there. The page shows when the old token was last used. Revoke it when nothing uses it.

6. When you are sure you will not go back, remove `MINTAGE_ADMIN_TOKEN` and `MINTAGE_TRUST_PROXY` from `.env`.

To go back, check out the version you used before and start it. You do not need the backup for this. The data, the admin token and all issued tokens keep working, including tokens issued in 0.3.0. Your account and its second factor are waiting when you upgrade again. Leave the new keys in `.env`: 0.2.x ignores them, and the authenticator app needs the same key later.

```bash
git checkout v0.2.2
docker compose stop mintage
docker compose up -d --build --wait
```

> [!WARNING]
> Version 0.2.x has no accounts. While it runs, anyone with the admin token can open the web admin, even if you required a second factor.

## Upgrade from 0.1.0

Version 0.1.0 kept everything in a SQLite file. Version 0.2.0 and later use PostgreSQL and copy the data on the first start. Tokens and addresses keep working, and CLI 0.1.0 works with the new server. The admin token works as described in [Upgrade from 0.2.x](#upgrade-from-02x).

> [!WARNING]
> You can go back to 0.1.0, but anything you change after the upgrade is not in the old data. Check the server on the day you upgrade.

1. Stop the server and copy the data directory to another disk:

   ```bash
   docker compose stop
   sudo cp -a "$DATA_HOST_DIR" "<BACKUP_DIR>"
   ```

2. Get the new code. Add `POSTGRES_PASSWORD`, `AUTH_SECRET`, `SECRET_ENCRYPTION_KEYS` and, behind a proxy, `TRUST_PROXY` to `.env`, and rename `MINTAGE_PUBLIC_URL` to `PUBLIC_URL`. The old name is not read.

3. Check the data without changing anything:

   ```bash
   docker compose run --rm --no-deps --build migrate sqlite check
   ```

4. Start, then read what was copied. All 12 tables must end with `일치` (same):

   ```bash
   docker compose up -d --build --wait
   docker compose logs migrate
   ```

If anything differs, the copy is undone and the server does not start. The old files are never changed. You do not need to change a reverse proxy or an override file, except one that uses `networks: !override`. Add `default` to that list.

To go back, stop the server, check out `v0.1.0`, set `MINTAGE_PUBLIC_URL` again and run `docker compose up -d --build`.

## Back up

Back up the database first and the images second. In this order, every image that the database needs is in the copy, and the server can keep running:

```bash
docker compose exec -T postgres pg_dump -U postgres -Fc mintage > mintage.dump
sudo cp -a "$DATA_HOST_DIR" "<BACKUP_DIR>"
```

Keep a copy of `.env` too, in [a different place](#keep-the-two-secrets).

### Backup before an upgrade

When a new version is about to change the database, the `backup` container writes the database to the Docker volume `backups` first. For 0.3.0 the file is `before-0.3.0.dump`. Only root can read it.

- If an upgrade stopped halfway and you start it again, the file is replaced with the database as it is then.
- On a new server, or after the upgrade, nothing is written.
- Images are not in the file. This upgrade does not change them.

The volume is on the same disk as the database, and `docker compose down -v` deletes both. Copy the file to another disk:

```bash
docker compose run --rm --no-deps -T --entrypoint cat backup /backups/before-0.3.0.dump > before-0.3.0.dump
```

Put the file back only if the database is damaged:

```bash
docker compose stop mintage
docker compose exec -T postgres dropdb -U postgres --force mintage
docker compose exec -T postgres createdb -U postgres mintage
docker compose run --rm --no-deps --entrypoint pg_restore backup --exit-on-error -d mintage /backups/before-0.3.0.dump
```

> [!WARNING]
> Everything saved after the backup is lost: projects, configurations, tokens and accounts.

Then start the version you want. Do this before you check out 0.2.x, because its `compose.yaml` has no `backup`.

### Restore on a new server

To restore on a new server, use the same `SECRET_ENCRYPTION_KEYS` and put the images back into `DATA_HOST_DIR`, owned by user 1000. A dump does not contain database roles, so create them before you load it:

```bash
docker compose up -d --wait postgres
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d mintage <<'SQL'
CREATE ROLE app_owner NOLOGIN;
CREATE ROLE app_user NOLOGIN;
CREATE ROLE app_system NOLOGIN BYPASSRLS;
GRANT app_owner, app_user, app_system TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
SQL
docker compose exec -T postgres pg_restore --exit-on-error -U postgres -d mintage < mintage.dump
docker compose up -d --build --wait
```

## Next

- [Getting started](../getting-started.md) to render your first image.
- [Configuration](../configuration.md#server-settings) for the optional server settings.
- [Troubleshooting](../troubleshooting.md) if the server does not start.
