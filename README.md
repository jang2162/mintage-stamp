<p align="center"><b>English</b> | <a href="README.ko.md">한국어</a></p>

<p align="center"><img src="docs/manual/images/logo.svg" width="96" alt="Mintage logo"></p>

<h1 align="center">mintage-stamp</h1>

<p align="center">A self-hosted service and CLI that turn one set of brand sources into every icon, favicon and store image your project needs</p>

<p align="center"><img src="docs/manual/images/web-admin-outputs.png" width="700" alt="The web admin's Outputs page showing finished Open Graph and social preview images in English and Korean"></p>

## Overview

Every channel wants its own size of the same brand asset: favicons, app icons, GitHub social previews, Open Graph images and App Store screenshots. Whenever the logo or a screenshot changes, someone has to remake all of them by hand.

mintage-stamp keeps your brand sources in your repository. The project's configuration (profiles, locales, templates) lives on a server you host, which renders every output from presets and templates. The repository's `mintage.json` only says where the sources are and where the outputs go. The `mintage` CLI uploads the sources and pulls the results back. When a source changes, only the outputs that depend on it are rendered again.

It is for developers and coding agents who maintain app or project branding in a Git repository.

## Features

- Render favicons, logo sizes, GitHub images, web images and App Store screenshots from one server-side configuration.
- Re-render only the outputs whose inputs changed, after any source, template or configuration edit.
- Localize outputs per language with the `locales` setting.
- Pull results into fixed paths and track them in `mintage-lock.json`, so `mintage status` shows what is out of date.
- Manage projects, sources, configuration, outputs and tokens from the server's web admin.
- Edit templates on a canvas in the browser and compare every change with the server's real render.
- Let coding agents drive everything through the server's `/llms.txt`.

## Installation

Requirements: Node.js 24 or later, and a running mintage-stamp server.

To run the server, follow the [deployment guide](docs/guides/deploy.md) (written in Korean). It runs as one Docker container.

Install the CLI in your project:

```bash
pnpm add -D mintage-stamp
```

Verify the installation:

```bash
pnpm exec mintage --version
```

```text
0.1.0
```

## Quick Start

1. Log in with a `push` token issued by the server administrator, then connect the repository to a project. `init` creates the project if it does not exist:

   ```bash
   pnpm exec mintage login --server https://<YOUR_SERVER>
   pnpm exec mintage init --project my-app
   ```

   ```text
   created mintage.json for project my-app on https://<YOUR_SERVER>
   ```

2. Save the server configuration to a file, add a profile, and save it back. Edit `config.json` so that `profiles` holds the favicon profile:

   ```bash
   pnpm exec mintage config get --out config.json
   ```

   ```json
   {
     "version": 1,
     "config": {
       "locales": ["en"],
       "defaultLocale": "en",
       "profiles": {
         "favicon": { "preset": "favicon", "sources": { "icon": "logo" } }
       }
     }
   }
   ```

   ```bash
   pnpm exec mintage config set config.json
   ```

3. Point `mintage.json` at your source and at where the favicon files go:

   ```json
   {
     "server": "https://<YOUR_SERVER>",
     "project": "my-app",
     "sources": { "logo": "brand/logo.svg" },
     "outputs": { "favicon": "public/" }
   }
   ```

4. Upload the sources, wait for rendering and download the results:

   ```bash
   pnpm exec mintage sync
   ```

   ```text
   uploaded source logo[*]
   downloaded 8, removed 0, unchanged 0
   ```

The favicon files are now in `public/`. Commit them together with `mintage.json` and `mintage-lock.json`. The CLI never commits for you.

## Connect a repo

To pull a project's outputs into another repository:

1. Run `mintage login --server https://<YOUR_SERVER>` once per machine. The first server you log in to becomes the default.
2. Run `mintage init --project <id>`. It reads the project's outputs from the server and writes `mintage.json` with a suggested path for each profile.
3. Edit `mintage.json`. Keep only the profiles you want in `outputs`, and change each path. A value that ends with `/` is a directory. Any other value is a path template that can use `{locale}`, `{device}`, `{shot}` and `{name}`.
4. Run `mintage sync`.

`mintage.json` never holds a token. In CI, set `MINTAGE_TOKEN` from your secret store. A `read` token is enough to run `mintage pull`. `mintage sync` uploads sources, so it needs a `push` token.

> [!WARNING]
> The CLI sends `MINTAGE_TOKEN` to whichever host `server` in `mintage.json` names. A pull request that edits that file can send the token elsewhere, so don't expose the secret to CI runs of pull requests you haven't reviewed, and use a token limited to one project.

## Web admin

Open the server's address in a browser to use the web admin. Sign in with the server's admin token (`MINTAGE_ADMIN_TOKEN`). The browser keeps only a session cookie, never the token.

From the web admin you can create projects, upload sources, edit profiles and templates, watch outputs render, issue `read` or `push` tokens for a project, and copy a ready `mintage.json` from the **레포 연결** (Connect a repo) page. The screens are in Korean.

### Template editor

The editor shows one combination of profile, shot, locale and device at a time. Open it in either of these ways:

- On the **템플릿** (Templates) page, select a template.
- On the **설정 · 프로필** (Configuration) page, select **템플릿 편집** (Edit template) next to a profile or a shot.

A built-in template is read-only. Select **복제해서 편집** (Duplicate and edit) to copy it into the project. When you save, the shot (or the profile, if it has no shots) switches to the copy.

In the editor you can do the following:

- Move, resize and rotate layers on the canvas. Hold Shift to keep the ratio while resizing, or to rotate in 15° steps.
- Add text, images, rectangles and device frames. An image shows a source slot or an uploaded asset. A rectangle takes a solid color or a linear gradient.
- Drop an image file on the canvas to add it where you dropped it.
- Type the text for the current shot and locale in the properties panel.
- Fill an empty combination from the **비어 있는 조합** (Missing combinations) list. Select an entry to jump to the text field or the capture upload it needs.

The canvas is an approximation. The **서버 렌더** (Server render) preview is the exact file the server will produce. It refreshes 0.5 seconds after your last change.

Select **저장** (Save) to save the template and the project configuration together. Each one is checked by version, so an edit made elsewhere in the meantime is never overwritten without asking you.

| Key | Action |
| --- | --- |
| Arrow keys | Move the selected layers 1 px (10 px with Shift) |
| Delete | Delete the selected layers |
| Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z | Undo, redo (up to 100 steps) |
| Cmd/Ctrl+D | Duplicate the selected layers |

## Commands

| Command | What it does |
| --- | --- |
| `mintage login` | Save a token for a server, outside the repository |
| `mintage init [--project <id>]` | Connect this repository to a project and write `mintage.json` with suggested output paths |
| `mintage config get` / `config set <file>` | Read or save the project's server configuration, checked by version |
| `mintage template put <name> <file>` | Upload a template as `project/<name>` |
| `mintage preset get` / `preset put` / `preset rm` | Read or manage custom presets (`custom/<name>`, admin token) |
| `mintage capture` | Run the `capture` command from `mintage.json` |
| `mintage push` | Upload the sources listed in `mintage.json` |
| `mintage pull` | Download generated files and update `mintage-lock.json` |
| `mintage sync` | Run capture, push, wait for rendering, then pull |
| `mintage status` | Compare local sources and pulled files with the server |
| `mintage presets` | List the available presets (built-in only without a server) |

Most commands accept `--json` for machine-readable output on stdout. Exit codes are `0` for success, `1` for a failed run and `2` for a usage, configuration or validation error, or a server that speaks a different API version.

## Configuration

| Setting | Default | Description |
| --- | --- | --- |
| `--server` | — | Server URL. Overrides `server` in `mintage.json` and `MINTAGE_SERVER` |
| `MINTAGE_SERVER` | — | Server URL used when neither `--server` nor `server` is set. The last server you logged in to is the final fallback |
| `MINTAGE_TOKEN` | — | API token. Overrides the token saved by `mintage login` |
| `XDG_CONFIG_HOME` | `~/.config` | Where `mintage/credentials.json` is saved |

## For coding agents

Each server publishes its full usage, API and rules at `<YOUR_SERVER>/llms.txt`. That file is the source of truth for agents, and it always matches the server version you run.

## License

MIT License. See [LICENSE](LICENSE) for details.
