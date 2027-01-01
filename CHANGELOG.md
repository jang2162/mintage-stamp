# Changelog

## 0.3.0 - 2027-01-01

People now sign in to the web admin with an account instead of the admin token. The CLI is the same as 0.2.2 and works with this server.

### Upgrading the server

Follow [Upgrade from 0.2.x](https://github.com/jang2162/mintage-stamp/blob/v0.3.0/docs/manual/en/how-to/deploy-server.md#upgrade-from-02x). You can go back to 0.2.x without losing data.

- Add `AUTH_SECRET` and `SECRET_ENCRYPTION_KEYS` to `.env`. Behind a reverse proxy, add `TRUST_PROXY` too. Keep a copy of both keys.
- Check the settings with `docker compose run --rm --no-deps --build migrate config check` before you stop the old server.
- The server backs up its database to the Docker volume `backups` before it changes anything. If the backup fails, the upgrade stops and the database is unchanged.
- Open the server's address, enter the current admin token, choose how people sign in and create your account.
- The value of `MINTAGE_ADMIN_TOKEN` keeps working as a token for 90 days after the upgrade. Replace it with new tokens before then.

### Added

- Accounts with a username and a password. A new server writes a setup link to its log, which works once within 24 hours.
- A second factor: an authenticator app or a passkey, with recovery codes. You choose during the setup whether everyone must have one, and change it later with `mintage-server admin sign-in-policy`.
- The **계정 보안** (Account security) page, for your authenticator app, recovery codes and passkeys.
- Signing in with a passkey instead of a password.
- `mintage-server setup key` creates a new setup link. `mintage-server admin` creates, lists and recovers accounts. `admin reset-link --reset-2fa` also removes a lost second factor.
- `mintage-server secrets renew` moves authenticator apps to a new encryption key. Run it before you remove an old key from `SECRET_ENCRYPTION_KEYS`.
- The `backup` service in `compose.yaml`. It runs before `migrate` and writes `before-0.3.0.dump` the first time 0.3.0 starts.
- Tokens with the `admin` scope, for custom presets, fonts and deleting projects.
- The **토큰** (Tokens) page shows when the old admin token expires and when it was last used.

### Changed

- Everyone who was signed in to the web admin must sign in again.
- Only people who are signed in can issue and revoke tokens. A token can no longer do it, except the old admin token until it expires.
- A new server refuses every API request until the setup is finished.
- Ten wrong passwords in 15 minutes block sign-in. Browsers that signed in before are counted separately.
- With an `https` address in `PUBLIC_URL`, pages opened over `http` move to `https` before they show a password field.

### Removed

- `MINTAGE_ADMIN_TOKEN` and `MINTAGE_TRUST_PROXY`. The server starts with them in `.env` and names them in its log.
- `/api/v1/session`. The web admin uses `/api/auth`.

## 0.2.2 - 2026-12-27

The CLI is the same as 0.2.1. No settings or database changes on the server.

### Fixed

- Server logs no longer include row values from a failed database query. An error could carry the value that was being saved.

## 0.2.1 - 2026-12-26

The CLI is the same as 0.2.0. No settings or database changes on the server.

### Fixed

- The template editor keeps the canvas next to the properties in windows about 960 to 1240 px wide.
- Renaming a layer with Enter or Esc returns focus to that layer.

## 0.2.0 - 2026-12-26

The server now uses PostgreSQL. Upgrade the server before the CLI: CLI 0.1.0 works with the new server, but the new CLI refuses a 0.1.0 server. `mintage.json` and `mintage-lock.json` need no change.

### Upgrading the server

Follow [Upgrade from 0.1.0](https://github.com/jang2162/mintage-stamp/blob/v0.2.0/docs/manual/en/how-to/deploy-server.md#upgrade-from-010). The first start copies the SQLite data, compares every table and stops if anything differs. The old files are not changed.

- Add `POSTGRES_PASSWORD` to `.env`.
- Rename `MINTAGE_PUBLIC_URL` to `PUBLIC_URL`. The old name is not read.
- Keep your override file and reverse proxy as they are. The container still listens on port 8080 and still joins the networks you added, unless the file replaces the list with `!override`.
- Back up the database with `pg_dump` in addition to `DATA_HOST_DIR`.

### Added

- API paths under `/api/v1/orgs/default/…`. Lists answer `{ "data", "nextCursor" }` and errors answer `application/problem+json`.
- `/health`, `/ready` and `/api/config`, structured logs, and OpenTelemetry traces when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
- `mintage-server` commands inside the image: `migrate`, `migrate status`, `config check`, `sqlite check` and `sqlite compare`.

### Changed

- The server connects to the database with a login that cannot bypass the separation between organizations. There is one organization for now.
- Wrong settings are reported all at once.
- The web admin and the Korean server messages use one set of terms. Pages show only what needs attention, such as failed outputs.
- Only one server can run on a database. A second one waits 60 seconds and stops.
- The CLI uses the new API paths.

### Fixed

- Pages of a project that did not load no longer offer to upload or create anything in it.
- Template editor fields use 16px text on touch screens, so that iPhones do not zoom in on them.

### Deprecated

- The API paths without `orgs/default`. They keep their 0.1.0 answers until 1.0.0.

## 0.1.0 - 2026-12-25

First version.

### Added

- `mintage` CLI: connect a repository to a project, upload sources, download outputs and check what is out of date.
- Self-hosted server that renders outputs from presets and templates, and renders again only what a change affects.
- Built-in presets for favicons, logo sizes, GitHub images, web images and App Store screenshots, plus custom presets.
- Versioned project configurations and templates, with checks that refuse to overwrite someone else's change.
- `read` and `push` tokens, for one project or for all projects.
- Web admin (in Korean) for projects, sources, configuration, outputs, presets, templates and tokens.
- Template editor with a canvas and a preview rendered by the server.
- `/llms.txt` usage guide for coding agents.
