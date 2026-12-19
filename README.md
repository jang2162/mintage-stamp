<p align="center"><b>English</b> | <a href="README.ko.md">한국어</a></p>

<p align="center"><img src="docs/manual/images/logo.svg" width="96" alt="Mintage logo"></p>

<h1 align="center">mintage-stamp</h1>

<p align="center">Self-hosted service and CLI that render a project's icons, favicons and store images from one set of brand sources</p>

<p align="center"><img src="docs/manual/images/web-admin-outputs.png" width="700" alt="The web admin's Outputs page showing finished Open Graph and social preview images in English and Korean"></p>

## Overview

Every channel wants its own size of the same brand asset, so one new logo means remaking all of them by hand. mintage-stamp keeps the sources in your repository and the rendering rules on a server you host. The `mintage` CLI uploads the sources and downloads the finished files. Unlike a one-off icon generator, it records what each file was made from and renders only the outputs a change affects. It is for developers and coding agents who maintain app or project branding in a Git repository.

## Features

- Render favicons, logo sizes, GitHub images, web images and App Store screenshots from one configuration.
- Re-render only the outputs whose inputs changed, after any source, template or configuration edit.
- Produce one output per language with the `locales` setting.
- See what is out of date with `mintage status`, which compares your files with the server.
- Manage projects, sources, outputs and tokens in the web admin.
- Edit templates on a canvas in the browser and check them against the server's real render.
- Let coding agents drive everything through the server's `/llms.txt`.

## Installation

Requirements: Node.js 24 or later, pnpm, Git, and a running mintage-stamp server. To start a server with Docker, see [Deploy a server](docs/manual/en/how-to/deploy-server.md).

> [!WARNING]
> The `mintage-stamp` package is not on npm yet. Don't install it from npm by name: a package found there under that name is not from this project.

Until it is published, build the CLI package from this repository:

```bash
git clone https://github.com/jang2162/mintage-stamp.git
cd mintage-stamp
pnpm install
cd apps/cli
pnpm pack
```

This creates `mintage-stamp-0.1.0.tgz` in `apps/cli`. Copy the file into your project, for example to `vendor/`, and install it from there:

```bash
pnpm add -D ./vendor/mintage-stamp-0.1.0.tgz
```

Commit the file too, so that other machines and CI can install it. Verify the installation:

```bash
pnpm exec mintage --version
```

```text
0.1.0
```

## Quick Start

This example turns `brand/logo.svg` into a set of favicon files. You need a `push` token for all projects from the server administrator.

1. Log in and connect the repository to a project. Paste the token when the CLI asks for it. `init` creates the project if it does not exist:

   ```bash
   pnpm exec mintage login --server https://<YOUR_SERVER>
   pnpm exec mintage init --project my-app
   ```

   ```text
   Token for https://<YOUR_SERVER>:
   logged in to https://<YOUR_SERVER>
   created mintage.json for project my-app on https://<YOUR_SERVER>
   ```

2. Download the project's configuration with `pnpm exec mintage config get --out config.json`. Add a favicon profile to it:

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

   In `mintage.json`, say where the source is and where the files go:

   ```json
   {
     "server": "https://<YOUR_SERVER>",
     "project": "my-app",
     "sources": { "logo": "brand/logo.svg" },
     "outputs": { "favicon": "public/" }
   }
   ```

3. Save the configuration, then upload the source, wait for rendering and download the results:

   ```bash
   pnpm exec mintage config set config.json
   pnpm exec mintage sync
   ```

   ```text
   + profile favicon
   saved version 2
   outputs 1, queued 0, unchanged 0, failed 1, removed 0
   uploaded source logo[*]
   downloaded 8, removed 0, unchanged 0
   ```

   `failed 1` is expected here. The logo was not on the server yet when you saved the configuration.

The favicon files are now in `public/`. Commit them together with `mintage.json` and `mintage-lock.json`. The CLI never commits for you.

## Documentation

- [Getting started](docs/manual/en/getting-started.md): go from a new server to your first localized image.
- [Deploy a server](docs/manual/en/how-to/deploy-server.md): run, update and back up the server with Docker.
- [Connect a repository](docs/manual/en/how-to/connect-repository.md): pull a project's outputs into a repository or CI.
- [Use the web admin](docs/manual/en/how-to/use-web-admin.md): manage projects and tokens in a browser.
- [Edit templates](docs/manual/en/how-to/edit-templates.md): change the design of an output.
- [Configuration](docs/manual/en/configuration.md): every setting of the CLI, the project and the server.
- [Command reference](docs/manual/en/reference.md): every command, its options and exit codes.
- [Troubleshooting](docs/manual/en/troubleshooting.md): error messages and how to fix them.

Coding agents should read `<YOUR_SERVER>/llms.txt`. It describes the commands, the API and the rules of the server version you run.

## License

MIT License. See [LICENSE](LICENSE) for details.
