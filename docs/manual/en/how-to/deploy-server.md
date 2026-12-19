# Deploy a server

Run a mintage-stamp server with Docker, then update and back it up. This page is for the person who operates the server.

The server is one container. The image is built from this repository, and all data goes into one directory on the host.

## Prepare

You need Docker with the Compose plugin, Git, and an address that browsers and the CLI can reach.

1. Get the code and create the settings file:

   ```bash
   git clone https://github.com/jang2162/mintage-stamp.git
   cd mintage-stamp
   cp .env.example .env
   ```

2. Fill in the three required values in `.env`. The [server settings](../configuration.md#server-settings) table explains each one.

   | Key | Value |
   | --- | --- |
   | `MINTAGE_ADMIN_TOKEN` | A secret of 32 characters or more, such as the output of `openssl rand -base64 48` |
   | `MINTAGE_PUBLIC_URL` | The address people open, such as `https://stamp.example.com` |
   | `DATA_HOST_DIR` | The host directory for the database and images, such as `/srv/mintage-stamp` |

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
docker compose up -d --build
```

Startup is finished when `docker compose ps` shows `healthy`. The health address needs no token:

```bash
curl -s "$MINTAGE_PUBLIC_URL/api/v1/health"
```

```json
{"ok":true,"version":"0.1.0","api":1,"core":"0.1.0","renderer":"2"}
```

Open the address in a browser and you see the web admin. Coding agents read `/llms.txt` at the same address.

## Put it behind a reverse proxy

Use a reverse proxy to serve the address over HTTPS. Two settings matter:

- `MINTAGE_PUBLIC_URL` must match the address in the browser exactly: scheme, host and port. If it differs, you can sign in to the web admin but every change is refused with `csrf`.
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
curl -s -X POST "$MINTAGE_PUBLIC_URL/api/v1/tokens" \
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

Get the new code, then build and start again:

```bash
git pull
docker compose up -d --build
```

Run the second command after changing `.env` too. A running container keeps its old values.

The server renders again only the outputs that the new version changes. Rendering that was cut off by the restart starts over on its own. If you change the admin token, everyone must sign in to the web admin again.

## Back up

`DATA_HOST_DIR` holds everything. Stop the container before copying it, so that the copy is consistent:

```bash
docker compose stop
sudo cp -a "$DATA_HOST_DIR" "<BACKUP_DIR>"
docker compose start
```

## Next

- [Getting started](../getting-started.md) to render your first image.
- [Configuration](../configuration.md#server-settings) for the optional server settings.
- [Troubleshooting](../troubleshooting.md) if the server does not start.
