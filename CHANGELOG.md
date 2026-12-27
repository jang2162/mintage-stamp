# Changelog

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
