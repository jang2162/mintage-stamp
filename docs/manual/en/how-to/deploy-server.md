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

2. Fill in the four required values in `.env`. The [server settings](../configuration.md#server-settings) table explains each one.

   | Key | Value |
   | --- | --- |
   | `AUTH_SECRET` | A secret of 32 characters or more that signs sign-in cookies, such as the output of `openssl rand -base64 32`. Nobody signs in with it |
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

Anyone who can read the log can use the link, so finish this step before you share access to the log. If the link has expired, create a new one. The old link stops working.

```bash
docker compose exec mintage mintage-server setup key
```

### Forgotten password

Create a recovery link on the server. It works once, within 24 hours, and signs the account out everywhere.

```bash
docker compose exec mintage mintage-server admin reset-link <USERNAME>
```

## Put it behind a reverse proxy

Use a reverse proxy to serve the address over HTTPS. The proxy must forward to port `8080` of the container, or to `MINTAGE_PORT` on the host. Two settings matter:

- `PUBLIC_URL` must match the address in the browser exactly: scheme, host and port. With `https`, passwords and keys sent over `http` are refused.
- `TRUST_PROXY` is the address or range of the proxy. The sign-in limit then counts failures per visitor instead of per proxy.

If the proxy is a container, use the range of the Docker network that both share:

```bash
docker network inspect <NETWORK> --format '{{(index .IPAM.Config 0).Subnet}}'
```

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

## Update or change settings

Get the new code, stop the server, then build and start again:

```bash
git pull
docker compose stop mintage
docker compose up -d --build --wait
```

Run the last command after changing `.env` too. A running container keeps its old values.

The server renders again only the outputs that the new version changes. Rendering that was cut off by the restart starts over on its own. If you change `AUTH_SECRET`, everyone must sign in to the web admin again. Tokens keep working.

The database password is fixed when the database volume is created. To change it later, see [Troubleshooting](../troubleshooting.md#password-authentication-failed).

## Upgrade from 0.2.x

Version 0.3.0 replaces the admin token with accounts. Projects, outputs and issued tokens do not change. The value of `MINTAGE_ADMIN_TOKEN` keeps working as a token for 90 days after the upgrade, so the CLI and agents do not stop.

1. Back up the database:

   ```bash
   docker compose exec -T postgres pg_dump -U postgres -Fc mintage > mintage-0.2.dump
   ```

2. Add the new settings to `.env`. Keep `MINTAGE_ADMIN_TOKEN` and `MINTAGE_TRUST_PROXY` for now, because 0.2.x needs them if you go back.

   ```bash
   printf '\nAUTH_SECRET=%s\n' "$(openssl rand -base64 32)" >> .env
   printf 'TRUST_PROXY=%s\n' '172.16.0.0/12' >> .env
   ```

   `172.16.0.0/12` covers most Docker networks. Check yours in [Put it behind a reverse proxy](#put-it-behind-a-reverse-proxy), and leave the line out if there is no proxy.

3. Get the new code and start it:

   ```bash
   git pull
   docker compose stop mintage
   docker compose up -d --build --wait
   docker compose logs migrate
   ```

   The log of `migrate` names the day the old admin token expires.

4. Open the server's address. Enter the current admin token, then create your account. Everyone who was signed in must sign in again.

5. Open **토큰** (Tokens). Issue a new token for every place that uses the admin token, and replace it there. The page shows when the old token was last used. Revoke it when nothing uses it.

6. When you are sure you will not go back, remove `MINTAGE_ADMIN_TOKEN` and `MINTAGE_TRUST_PROXY` from `.env`.

To go back, check out the version you used before and start it. The data, the admin token and all issued tokens keep working, including tokens issued in 0.3.0. Your account is waiting when you upgrade again.

```bash
git checkout v0.2.2
docker compose stop mintage
docker compose up -d --build --wait
```

## Upgrade from 0.1.0

Version 0.1.0 kept everything in a SQLite file. Version 0.2.0 and later use PostgreSQL and copy the data on the first start. Tokens and addresses keep working, and CLI 0.1.0 works with the new server. The admin token works as described in [Upgrade from 0.2.x](#upgrade-from-02x).

> [!WARNING]
> You can go back to 0.1.0, but anything you change after the upgrade is not in the old data. Check the server on the day you upgrade.

1. Stop the server and copy the data directory to another disk:

   ```bash
   docker compose stop
   sudo cp -a "$DATA_HOST_DIR" "<BACKUP_DIR>"
   ```

2. Get the new code. Add `POSTGRES_PASSWORD`, `AUTH_SECRET` and, behind a proxy, `TRUST_PROXY` to `.env`, and rename `MINTAGE_PUBLIC_URL` to `PUBLIC_URL`. The old name is not read.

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

To restore on a new server, put the images back into `DATA_HOST_DIR`, owned by user 1000. A dump does not contain database roles, so create them before you load it:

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
