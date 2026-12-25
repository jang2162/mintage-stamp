# mintage-stamp

CLI for a self-hosted [mintage-stamp](https://github.com/jang2162/mintage-stamp#readme) server. It uploads your brand sources, such as a logo, and downloads the icons, favicons and store images the server renders from them.

## Installation

You need Node.js 24 or later and a running mintage-stamp server. See [Deploy a server](https://github.com/jang2162/mintage-stamp/blob/main/docs/manual/en/how-to/deploy-server.md).

```bash
pnpm add -D mintage-stamp
```

The command is `mintage`:

```bash
pnpm exec mintage --version
```

> [!WARNING]
> Install `mintage-stamp` before you run `mintage`. The npm package named `mintage` is not from this project, and `npx mintage` or `pnpm dlx mintage` downloads that one.

## Usage

Log in with a token from the server administrator, connect the repository to a project and download its files:

```bash
pnpm exec mintage login --server https://<YOUR_SERVER>
pnpm exec mintage init --project <PROJECT_ID>
pnpm exec mintage pull
```

To upload sources as well, list them in `mintage.json` and run `pnpm exec mintage sync`.

## Documentation

- [Getting started](https://github.com/jang2162/mintage-stamp/blob/main/docs/manual/en/getting-started.md)
- [Connect a repository](https://github.com/jang2162/mintage-stamp/blob/main/docs/manual/en/how-to/connect-repository.md)
- [Configuration](https://github.com/jang2162/mintage-stamp/blob/main/docs/manual/en/configuration.md)
- [Command reference](https://github.com/jang2162/mintage-stamp/blob/main/docs/manual/en/reference.md)
- [한국어 문서](https://github.com/jang2162/mintage-stamp/blob/main/README.ko.md)

## License

MIT License. The licenses of the packages bundled into the CLI are in `dist/THIRD-PARTY-LICENSES.txt`.
