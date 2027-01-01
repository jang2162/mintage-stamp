# Command reference

Look up every `mintage` command, its options and its exit codes. This page is for people and scripts that use the CLI.

Run the commands in the directory that has `mintage.json`, or below it. Put `pnpm exec` in front if the CLI is installed in your project.

## Connect

| Command | What it does |
| --- | --- |
| `mintage login` | Save a token for a server, outside the repository. `--token-stdin` reads the token from standard input |
| `mintage init` | Connect this repository to a project and write `mintage.json`. `--project <id>` defaults to the directory name |

`init` creates the project if it does not exist, which needs a `push` token for all projects. It stops if `mintage.json` already exists.

## Transfer

| Command | What it does |
| --- | --- |
| `mintage capture` | Run the `capture` command from `mintage.json`. `MINTAGE_LOCALES` holds the locales used in `sources` |
| `mintage push` | Upload the changed sources listed in `mintage.json` |
| `mintage pull` | Download the profiles listed in `outputs` and update `mintage-lock.json` |
| `mintage sync` | Run capture, push, wait for rendering, then pull. `--no-capture` skips the capture, `--timeout <s>` sets the wait (600 seconds) |
| `mintage status` | Compare local sources and downloaded files with the server |

`pull` keeps a file you edited while the server's version is unchanged, and overwrites it when the server has a newer one. Both cases print a warning.

## Configuration

| Command | What it does |
| --- | --- |
| `mintage config get` | Print the project configuration with its version. `--out <file>` saves it to a file |
| `mintage config set <file>` | Save a file written by `config get --out`. It saves nothing if the server has a newer version |

## Template

| Command | What it does |
| --- | --- |
| `mintage template put <name> <file>` | Upload a template JSON file as `project/<name>`. It overwrites the current version unless you pass `--if-version <n>` |

Upload a template before a configuration refers to it.

## Presets

| Command | What it does |
| --- | --- |
| `mintage presets` | List the available presets. `--target <target>` shows one group. Without a server, it lists only the built-in ones |
| `mintage preset get <id>` | Print a preset. `--out <file>` saves it to a file |
| `mintage preset put <name> <file>` | Create or update `custom/<name>`. Needs a token with the `admin` scope |
| `mintage preset rm <name>` | Delete `custom/<name>`. Needs a token with the `admin` scope, and is refused while a project uses the preset |

## Common options

| Option | Commands |
| --- | --- |
| `--server <url>` | All except `capture` |
| `--json` | `presets`, `push`, `pull`, `sync`, `status` and `config get`. Prints JSON on standard output |

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success. For `status`, everything is up to date |
| `1` | The run failed: an output failed, or the network or server had an error. For `status`, something is out of date |
| `2` | Wrong usage, configuration or token, or the server speaks a different API version |

## Server API

Each server describes its HTTP API at `<YOUR_SERVER>/llms.txt`. The description always matches the version that server runs.

## Next

- [Configuration](configuration.md) for the files and variables these commands read.
- [Troubleshooting](troubleshooting.md) for common error messages.
