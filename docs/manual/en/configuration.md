# Configuration

Look up every setting of the repository file, the CLI, the project and the server. This page is for anyone who already has a project and needs an exact value.

## Repository file

`mintage.json` sits at the root of your repository. The CLI looks for it from the current directory up to the Git root. It has no field for a token, and unknown fields are refused.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `server` | string | required | Server URL |
| `project` | string | required | Project ID: lowercase letters, digits and hyphens, at most 63 characters |
| `sources` | object | `{}` | Slot name → file path, or slot name → `{ "<locale>": "<path>" }` |
| `outputs` | object | `{}` | Profile name → where its files go. Profiles not listed are not downloaded |
| `capture` | string | none | Shell command that `mintage capture` and `mintage sync` run, such as a screenshot script |

Paths are relative to `mintage.json`. Absolute paths, `..` and backslashes are refused.

### Output paths

- A path that ends with `/` is a directory. Files keep their names from the server.
- Any other path names one file. It can use `{locale}`, `{device}`, `{shot}` and `{name}`, which is the file name without its extension.
- A profile that produces several files at once, such as `favicon`, needs a directory.
- If a profile has several locales, devices or shots, the path must contain the matching placeholder.

## CLI settings

| Setting | Default | Description |
| --- | --- | --- |
| `--server` | none | Server URL. Overrides `mintage.json` and `MINTAGE_SERVER` |
| `MINTAGE_SERVER` | none | Server URL used when neither `--server` nor `mintage.json` names one. After this, the CLI uses the last server you logged in to |
| `MINTAGE_TOKEN` | none | API token. Overrides the token saved by `mintage login` |
| `XDG_CONFIG_HOME` | `~/.config` | Directory that holds `mintage/credentials.json`, where `mintage login` saves tokens |

## Project configuration

The server keeps this document. Edit it with `mintage config get` and `mintage config set`, or on the **설정 · 프로필** (Configuration) page.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `locales` | list of strings | `["en"]` | Language codes to render |
| `defaultLocale` | string | the first locale | Must be one of `locales` |
| `profiles` | object | required | Profile name → the fields below |

Fields of a profile:

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `preset` | string | required | Preset ID from `mintage presets` |
| `template` | string | the preset's template | `builtin/<name>` or `project/<name>` |
| `locales` | list of strings | the project's locales | Render only these locales |
| `devices` | list of strings | all of the preset's devices | Render only these devices |
| `sources` | object | none | Slot in the template → slot you uploaded |
| `vars` | object | none | Text and colors for the template. A value is a string or `{ "<locale>": "<text>" }` |
| `shots` | list of objects | none | One entry per image: `id`, and optionally `template`, `sources` and `vars` |
| `background` | color | none | Background color |
| `size` | `[width, height]` | none | Only for the `custom` preset, which requires it. Each side is 1–8192 |
| `format` | `png` or `jpeg` | `png` | Only for the `custom` preset |

## Server settings

Set these in `.env` next to `compose.yaml`. Run `docker compose up -d --build --wait` after a change.

| Key | Default | Description |
| --- | --- | --- |
| `AUTH_SECRET` | required | Signs sign-in cookies, 32 characters or more. Keep it secret. Changing it signs everyone out |
| `SECRET_ENCRYPTION_KEYS` | required | Encrypts the secrets of authenticator apps. A list of `name:key` separated by commas, where each key is 32 bytes in base64. The first one encrypts, and the others still decrypt. [Keep a copy](how-to/deploy-server.md#keep-the-two-secrets) |
| `PUBLIC_URL` | required | Address that people and agents use. It must match the browser's address exactly. |
| `DATA_HOST_DIR` | required | Host directory for images. The database is in the Docker volume `pgdata` |
| `POSTGRES_PASSWORD` | required | Password of the database |
| `MINTAGE_WORKERS` | `2` | How many outputs render at the same time, 1–8 |
| `MINTAGE_PORT` | `8080` | Port opened on the host |
| `TRUST_PROXY` | none | Required behind a reverse proxy. Its addresses or ranges, separated by commas, such as `172.16.0.0/12`, or `uniquelocal` for every private address |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug` or `trace` |
| `LOG_FORMAT` | `json` | `json` or `pretty` |

## Next

- [Command reference](reference.md) for the commands that use these settings.
- [Deploy a server](how-to/deploy-server.md) for the steps around the server settings.
