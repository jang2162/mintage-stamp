# Connect a repository

Pull an existing project's outputs into a repository, on your machine or in CI. This page is for developers who use images that a project on the server already renders.

## Connect

1. Install the CLI in the repository. See [Installation](../../../../README.md#installation).

2. Log in once per machine. The server you log in to becomes the default:

   ```bash
   pnpm exec mintage login --server https://<YOUR_SERVER>
   ```

3. Connect the repository:

   ```bash
   pnpm exec mintage init --project <PROJECT_ID>
   ```

   `init` reads the project's outputs and writes `mintage.json` with a suggested path for each profile. The **저장소 연결** (Connect a repository) page of the web admin makes the same file for you to copy.

4. Edit `outputs` in `mintage.json`. Keep only the profiles you want, and change the paths. See [Output paths](../configuration.md#output-paths).

5. Download the files:

   ```bash
   pnpm exec mintage pull
   ```

   ```text
   downloaded 10, removed 0, unchanged 0
   ```

Commit the files together with `mintage.json` and `mintage-lock.json`. Don't edit the downloaded files by hand. The next `pull` overwrites them when the server has a newer version.

If this repository also owns the sources, list them under `sources` and run `mintage sync` instead of `pull`.

## Use it in CI

Issue a token limited to this project and store it as a CI secret. Pass it in the `MINTAGE_TOKEN` environment variable:

```bash
MINTAGE_TOKEN="<TOKEN_FROM_YOUR_SECRET_STORE>" pnpm exec mintage pull
```

A `read` token is enough for `pull` and `status`. `sync` uploads sources, so it needs a `push` token.

> [!WARNING]
> The CLI sends `MINTAGE_TOKEN` to whichever host `server` in `mintage.json` names. A pull request that edits that file can send the token elsewhere. Don't expose the secret to CI runs of pull requests you haven't reviewed.

To fail a CI run when files are out of date, run `mintage status`. It exits with `1` when something is out of date.

## Next

- [Configuration](../configuration.md) for every field of `mintage.json`.
- [Command reference](../reference.md) for options and exit codes.
