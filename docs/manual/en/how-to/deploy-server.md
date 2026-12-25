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
   | `MINTAGE_ADMIN_TOKEN` | A secret of 32 characters or more, such as the output of `openssl rand -base64 48` |
   | `PUBLIC_URL` | The address people open, such as `https://stamp.example.com` |
   | `DATA_HOST_DIR` | The host directory for images, such as `/srv/mintage-stamp` |
   | `POSTGRES_PASSWORD` | A database password, such as the output of `openssl rand -hex 24` |
   | `MINTAGE_APP_DB_PASSWORD` | A second database password, different from the first |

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

Open the address in a browser and you see the web admin. Coding agents read `/llms.txt` at the same address.

## Put it behind a reverse proxy

Use a reverse proxy to serve the address over HTTPS. The proxy must forward to port `3000` of the container, or to `MINTAGE_PORT` on the host. Two settings matter:

- `PUBLIC_URL` must match the address in the browser exactly: scheme, host and port. If it differs, you can sign in to the web admin but every change is refused with `csrf`.
- Set `MINTAGE_TRUST_PROXY=1`. The sign-in limit then counts failures per visitor instead of per proxy.

> [!WARNING]
> Turn on `MINTAGE_TRUST_PROXY` only behind a proxy. Without one, a client can fake its IP address and avoid the sign-in limit.

## Issue the first token

Keep the admin token for yourself. Give the CLI, CI and agents a token with a smaller scope:

| Scope | Allows |
| --- | --- |
| `read` | Download outputs and read the configuration |
| `push` | Everything in `read`, plus uploading sources and saving configurations and templates |

Issue tokens on the **토큰** (Tokens) page of the web admin, or with the API:

```bash
curl -s -X POST "$PUBLIC_URL/api/v1/tokens" \
  -H "Authorization: Bearer $MINTAGE_ADMIN_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"name":"first","scope":"push"}'
```

```json
{"id":"…","name":"first","scope":"push","project":null,"token":"ms_…"}
```

The `token` value is shown only once. The server stores only its hash.

Add `"project":"my-app"` to limit a token to one project. The project must already exist. Only a token for all projects can create a project, which `mintage init` does when needed.

To revoke a token, use the **토큰** page or send `DELETE /api/v1/tokens/<id>` with the admin token.

## Update or change settings

Get the new code, stop the server, then build and start again:

```bash
git pull
docker compose stop mintage
docker compose up -d --build --wait
```

Run the last command after changing `.env` too. A running container keeps its old values.

The server renders again only the outputs that the new version changes. Rendering that was cut off by the restart starts over on its own. If you change the admin token, everyone must sign in to the web admin again.

The two database passwords are fixed when the database volume is created. To change one later, see [Troubleshooting](../troubleshooting.md#password-authentication-failed).

## Upgrade from 0.1.0

Version 0.1.0 kept everything in a SQLite file. Version 0.2.0 uses PostgreSQL and copies the data on its first start. Tokens, sessions and addresses keep working, and CLI 0.1.0 works with the new server.

> [!WARNING]
> You can go back to 0.1.0, but anything you change after the upgrade is not in the old data. Check the server on the day you upgrade.

1. Stop the server and copy the data directory to another disk:

   ```bash
   docker compose stop
   sudo cp -a "$DATA_HOST_DIR" "<BACKUP_DIR>"
   ```

2. Get the new code. Add `POSTGRES_PASSWORD` and `MINTAGE_APP_DB_PASSWORD` to `.env`, and rename `MINTAGE_PUBLIC_URL` to `PUBLIC_URL`. The old name works until 1.0.0.

3. Check the data without changing anything:

   ```bash
   docker compose run --rm --no-deps --build migrate sqlite check
   ```

4. Start, then read what was copied. All 12 tables must end with `일치` (same):

   ```bash
   docker compose up -d --build --wait
   docker compose logs migrate
   ```

If anything differs, the copy is undone and the server does not start. The old files are never changed. If a reverse proxy reaches the container directly, change its port from `8080` to `3000`.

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
