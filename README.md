<p align="center"><b>English</b> | <a href="README.ko.md">한국어</a></p>

<h1 align="center">mintage-stamp</h1>

<p align="center">A self-hosted service and CLI that turn one set of brand sources into every icon, favicon and store image your project needs</p>

## Overview

Every channel wants its own size of the same brand asset: favicons, app icons, GitHub social previews, Open Graph images and App Store screenshots. Whenever the logo or a screenshot changes, someone has to remake all of them by hand.

mintage-stamp keeps the sources and a manifest (`mintage.json`) in your repository. A server you host renders every output from presets and templates. The `mintage` CLI uploads the sources and pulls the results back into your repository. When a source changes, only the outputs that depend on it are rendered again.

It is for developers and coding agents who maintain app or project branding in a Git repository.

## Features

- Render favicons, logo sizes, GitHub images, web images and App Store screenshots from one manifest.
- Re-render only the outputs whose inputs changed, after any source, template or manifest edit.
- Localize outputs per language with the `locales` setting.
- Pull results into fixed paths and track them in `mintage-lock.json`, so `mintage status` shows what is out of date.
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

1. Log in with a `push` token issued by the server administrator, then create the project:

   ```bash
   pnpm exec mintage login --server https://<YOUR_SERVER>
   pnpm exec mintage init --server https://<YOUR_SERVER>
   ```

2. Describe your sources and outputs in `mintage.json`:

   ```json
   {
     "server": "https://<YOUR_SERVER>",
     "project": "my-app",
     "sources": { "logo": "brand/logo.svg" },
     "profiles": {
       "favicon": { "preset": "favicon", "sources": { "icon": "logo" }, "out": "public/" }
     }
   }
   ```

3. Upload the sources, wait for rendering and download the results:

   ```bash
   pnpm exec mintage sync
   ```

   ```text
   uploaded source logo[*]
   + profile favicon
   outputs 1, queued 1, unchanged 0, failed 0, removed 0
   downloaded 8, removed 0, unchanged 0
   ```

The favicon files are now in `public/`. Commit them together with `mintage.json` and `mintage-lock.json`. The CLI never commits for you.

## Commands

| Command | What it does |
| --- | --- |
| `mintage login` | Save a token for a server, outside the repository |
| `mintage init` | Create `mintage.json` and register the project on the server |
| `mintage capture` | Run the `capture` command from `mintage.json` |
| `mintage push` | Upload sources, templates and `mintage.json` |
| `mintage pull` | Download generated files and update `mintage-lock.json` |
| `mintage sync` | Run capture, push, wait for rendering, then pull |
| `mintage status` | Compare local sources and pulled files with the server |
| `mintage presets` | List the built-in presets, without a server |

Most commands accept `--json` for machine-readable output on stdout. Exit codes are `0` for success, `1` for a failed run and `2` for a usage, configuration or validation error, or a server that speaks a different API version.

## Configuration

| Setting | Default | Description |
| --- | --- | --- |
| `--server` | — | Server URL. Overrides `server` in `mintage.json` and `MINTAGE_SERVER` |
| `MINTAGE_SERVER` | — | Server URL used when neither `--server` nor `server` is set |
| `MINTAGE_TOKEN` | — | API token. Overrides the token saved by `mintage login` |
| `XDG_CONFIG_HOME` | `~/.config` | Where `mintage/credentials.json` is saved |

## For coding agents

Each server publishes its full usage, API and rules at `<YOUR_SERVER>/llms.txt`. That file is the source of truth for agents, and it always matches the server version you run.

## License

MIT License. See [LICENSE](LICENSE) for details.
