# Getting started

Render your first image, an Open Graph image in two languages, starting from a new server. This page is for people using mintage-stamp for the first time.

An Open Graph image is the picture shown when someone shares a link to your site.

## Before you begin

1. Start a server. See [Deploy a server](how-to/deploy-server.md).
2. Issue a `push` token for all projects. See [Issue the first token](how-to/deploy-server.md#issue-the-first-token).
3. Install the CLI in your project. See [Installation](../../../README.md#installation).
4. Put a logo in your project. This page uses `brand/logo.svg`.

## 1. Connect your project

Log in once per machine, then connect the repository:

```bash
pnpm exec mintage login --server https://<YOUR_SERVER>
pnpm exec mintage init --project my-app
```

```text
Token for https://<YOUR_SERVER>:
logged in to https://<YOUR_SERVER>
created mintage.json for project my-app on https://<YOUR_SERVER>
```

You now have a `mintage.json` file. It names the server and the project, and never holds the token.

## 2. Describe the image

The project's configuration lives on the server. Download it:

```bash
pnpm exec mintage config get --out config.json
```

```text
wrote config.json (version 1)
```

Change `config.json` to the following. The `og` profile uses the `web/og` preset, which is 1200×630 pixels:

```json
{
  "version": 1,
  "config": {
    "locales": ["en", "ko"],
    "defaultLocale": "en",
    "profiles": {
      "og": {
        "preset": "web/og",
        "sources": { "logo": "logo" },
        "vars": {
          "title": { "en": "My App", "ko": "마이 앱" },
          "brand.background": "#0f172a",
          "brand.foreground": "#ffffff"
        }
      }
    }
  }
}
```

Keep the `version` number. The server uses it to refuse a save when someone else changed the configuration first.

## 3. Say where files go

Change `mintage.json`. `{locale}` is replaced by the language code of each image:

```json
{
  "server": "https://<YOUR_SERVER>",
  "project": "my-app",
  "sources": { "logo": "brand/logo.svg" },
  "outputs": { "og": "public/og-{locale}.png" }
}
```

## 4. Render and download

```bash
pnpm exec mintage config set config.json
pnpm exec mintage sync
```

The first command may report `failed 2`, because the logo is not on the server yet. `sync` uploads it, waits for rendering and downloads the results:

```text
uploaded source logo[*]
downloaded 2, removed 0, unchanged 0
```

You now have `public/og-en.png` and `public/og-ko.png`.

## 5. Commit

Commit the images, `mintage.json` and `mintage-lock.json`. You can delete `config.json`, because the server keeps the configuration.

When the logo changes, run `pnpm exec mintage sync` again. Only the outputs that use it are rendered again.

## Next

- [Connect a repository](how-to/connect-repository.md) to pull the same images into another repository or CI.
- [Edit templates](how-to/edit-templates.md) to change how the image looks.
