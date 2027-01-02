# Development

## Repository Layout

| Directory | What it holds |
| --- | --- |
| `api-server/` | The Django API server, including the management commands that the scheduler runs |
| `frontend/` | The React web app, which Cloudflare Pages builds and serves |
| `scheduler/` | The APScheduler process that runs api-server management commands on a schedule |
| `reverse-proxy/` | The Nginx configs for dev and prod |
| `backup/` | The container that backs up the production database, and the script that restores a backup |
| `backup-monitor/` | The Cloudflare Worker that notifies the developers when no new backup arrives |
| `design/` | Interactive drafts of screens, served at `/design/` in dev |
| `docs/` | The specs (`docs/specs/`), plans and roadmap (`docs/plans/`), and the development and operations guides (`docs/guides/`) |
| `tests/manual/` | The steps of the spec scenarios that need a manual check |
| `scripts/` | The scripts behind the Makefile targets, and the scripts run against production, such as the deploy script |
| `aws/` | The SSM document and IAM policies of the automatic backend deploy |

## Prerequisites

- Operating System: MacOS or Linux
- Git (>=2.34.0)
- GNU Make (>=3.81.0)
- Docker (>=27.4.0)
- Visual Studio Code (or any other editor that supports devcontainer)

## Quick Start

- Step 0: Clone the repository

  ```bash
  git clone git@github.com:bingyangchen/taigu.git
  cd taigu
  ```

- Step 1: Create .env file

  ```bash
  cp example.env .env
  ```

  Then fill in the values. Set `DOCKER_USERNAME` to `taigutw`, because `make build-dev` uses it to name the dev images, and the devcontainer is built from `taigutw/api-server:dev` and `taigutw/frontend:dev`. For `GOOGLE_CLIENT_ID`, `GOOGLE_PROJECT_ID`, and `GOOGLE_CLIENT_SECRET`, use the dev OAuth client, not the production one.

- Step 2: Build the images for development

  ```bash
  make build-dev
  ```

- Step 3: Initialize Development Environment

  ```bash
  make setup-dev
  ```

  This command:
  - Adds `local.taigu.tw` to `/etc/hosts`, which needs `sudo`, so that you can reach the local server by that name.
  - Generates the SSL certificate and key for `local.taigu.tw` under `reverse-proxy/`. When [mkcert](https://github.com/FiloSottile/mkcert) is installed, it uses mkcert, so that browsers trust the certificate and service workers work locally.
  - Installs Git hooks in `.git/hooks/` that block commits on `main`.

- Step 4: Run the Development Server

  ```bash
  make start
  # To stop the server, run `make stop`
  ```

  It opens `https://local.taigu.tw` in your browser, or prints the URL when it cannot open one.

- Optional: Open the Repository in the Devcontainer

  The devcontainer has both the backend and the frontend tools, and it formats your code and sorts its imports when you save. It is built from the api-server and frontend dev images.

  The devcontainer can sign commits with the GPG key on the host. Set up GPG on the host before you create the devcontainer, as [Sharing GPG Keys](https://code.visualstudio.com/remote/advancedcontainers/sharing-git-credentials#_sharing-gpg-keys) describes.

  After Step 2, run "Dev Containers: Reopen in Container" in Visual Studio Code. Each time the dev images are rebuilt, run "Dev Containers: Rebuild Container" to use the new ones.

- Optional: Open the Development Server to Other Devices

  ```bash
  make tunnel
  # To close the tunnel, run `make stop-tunnel`; `make stop` also closes it
  ```

  This command starts [cloudflared](https://developers.cloudflare.com/tunnel/) in a background container, which connects the running development server to a Cloudflare Tunnel, and prints the tunnel's public HTTPS URL. To see its log, run `docker compose -f compose.dev.yaml logs -f cloudflared`. It needs two values in `.env`:

  - `TUNNEL_TOKEN`: the token of your tunnel. Someone who manages `taigu.tw` on Cloudflare creates the tunnel under Networking > Tunnels; copy the token from the install command that the dashboard shows. Each developer needs their own tunnel, because cloudflared processes that run the same token split the tunnel's requests between them.
  - `TUNNEL_HOST`: the tunnel's published application hostname without `https://`, such as `dev.taigu.tw`. Its route sends requests to `https://reverse-proxy:443` with "Disable TLS certificate verification" turned on, because the development server's certificate comes from mkcert.

  The backend accepts requests only from `TUNNEL_HOST`, so after you change it, run `make restart` before `make tunnel`. Open the URL on a phone or another device, on Wi-Fi or a mobile network, and sign in with 以測試帳號登入. Google sign-in works there only after someone who manages the Google Cloud project adds `https://{TUNNEL_HOST}/login` and `https://{TUNNEL_HOST}/settings/account-binding` to the authorized redirect URIs of the dev OAuth client, whose ID and secret are in the development `.env`. While the tunnel runs, anyone with the URL can reach the development server.

- Optional: Fill the Test Account With Data

  ```bash
  make seed-test-account
  # To delete the data, run `make clear-test-account`
  ```

  This command replaces the user data of the account that 以測試帳號登入 signs in to with a fixed set: about a year of trade records, cash dividends, handling fee discounts, trade plans, favorites, and stock memos. The records, trade plans, and handling fee discounts are long enough to load more as you scroll. It prices the trades with the daily closes in the database, so the market data must cover the past year. `make clear-test-account` deletes the account's user data and keeps the account, its plan, and its trial.

- Optional: Preview a Production Build of the Frontend

  ```bash
  make preview-frontend LABEL=A
  # To return to the dev server, run `make stop-preview-frontend`
  ```

  This command builds the frontend in your working tree and, the way Cloudflare Pages does, serves the build at `https://local.taigu.tw` in place of the frontend's dev server. The rest of the development server keeps running. Use it to check how a browser moves to a new version and anything else that involves the service worker, because the dev server registers none.

  Every page shows the `LABEL` at the top, so you can tell which version you are looking at. To deploy another version, run the command again with another `LABEL`. Two options change what the command builds:

  - `API_VERSION=<number>`: a frontend that sends this API version instead of the one in `frontend/src/utils/api.ts`.
  - `REF=<commit>`: the frontend of that commit instead of the one in your working tree.

  Browsers that opened the preview keep its service worker, so clear the site data of `https://local.taigu.tw` in them when you finish.

## Validation

`make test` runs the tests, linters, and other checks of the whole repo in Docker. CI runs most of them again on a pull request that is not a draft, and also builds the frontend for production, which `make test` does not.

To run some of the checks, list them, separated by commas, in `ONLY` or `SKIP`, but not both:

```bash
make test ONLY=pytest,vitest
make test SKIP=eslint,prettier
```

`CHECKS` in `scripts/dev/test.sh` lists the names of the checks, and `make test` prints them when you give it a name that does not exist.

`make test` goes through the checks one at a time and prints one line for each:

- ✔: the check passed.
- ⚠: the check did not fail but reported warnings, which are printed under its line. Such a check is not recorded as passed, so `make test` runs it every time until the warnings are fixed.
- ✗: the check failed. Its whole output is printed under its line, and `make test` stops without going on to the remaining checks.
- ⊘: the check was skipped. Unless a check fails, the summary at the end names the checks that `ONLY` or `SKIP` left out and the checks that had already passed.

`make test` skips a check that has already passed in this working tree with exactly the same inputs: the files it reads, the dev images it runs in, and `.env`. To run the selected checks anyway, add `FORCE=1`:

```bash
make test FORCE=1
```

Before they run anything, `make test`, `make start`, and `make restart` check whether each dev image still matches the files in the working tree that it is built from. If one does not, for example because it was built on another branch, they rebuild all the dev images. The files an image is built from include its Dockerfile, its dependency manifest and lock file, and, for the frontend image, `frontend/.node-version`.

## The Development Workflow

- **Step 1:** Create a branch from `main`, named as [Spec-Driven Development](#spec-driven-development) describes.
- **Step 2:** Commit and push your changes as you work, and open a draft pull request on GitHub at the first push.
- **Step 3:** When the work is done, mark the pull request ready for review and get it approved.
- **Step 4:** Merge your branch into `main`.
- **Step 5:** Wait for the "Deploy backend" workflow on GitHub Actions to build the backend images and deploy them, as [Deploying a New Version](operations.md#deploying-a-new-version) describes. The frontend deploys on its own on Cloudflare Pages.
- **Step 6:** Check that the workflow run succeeded. If it failed, the backend is back on the commit it ran before; read the run's log and fix the problem in a new pull request.

## Spec-Driven Development

This repo uses spec-driven development; the workflow is in [`.agents/skills/sdd/SKILL.md`](../../.agents/skills/sdd/SKILL.md). Name your branch by whether the work is a plan or a change:

- A plan: `plan/NNNN-xxx`.
- A change: `change/xxx`.

Never rename a branch that has an open PR, even when the work switches between a plan and a change or a plan is renumbered, because GitHub closes a PR whose branch is renamed.

## Dependency Management

To add or remove a dependency in step 2 of the development workflow:

### API Server

- **Step 2-1:** Enter the shell of the API server container.
- **Step 2-2:** Add or remove the dependency with `poetry add {DEPENDENCY} --lock` or `poetry remove {DEPENDENCY} --lock`. With `--lock`, Poetry only updates the lock file and installs nothing.
- **Step 2-3:** Exit the shell and run `make restart`, which rebuilds the images for development from the new lock file and restarts all Docker containers.

When you upgrade Ruff, also change its version in the `lint-python` job in `.github/workflows/lint-and-test.yaml`, and read the changelog for linters and rules that became stable. Rules of a linter that `ruff.toml` already selects apply at once; add each new linter to `select` there, or to its "Linters left out" comment with the reason.

Dependabot opens PRs for Ruff, codespell, pytest, and Poetry only to fix a vulnerability, because their versions are also written outside `pyproject.toml` and `poetry.lock`. When you upgrade codespell or pytest, also change its version in `.github/workflows/lint-and-test.yaml`. When you upgrade Poetry, also change its version in `api-server/Dockerfile`.

### Frontend

- **Step 2-1:** Enter the shell of the frontend container.
- **Step 2-2:** Add or remove the dependency with `npm install {DEPENDENCY} --save` or `npm remove {DEPENDENCY} --save`. In this container, npm only updates `package.json` and the lock file, and installs nothing.
- **Step 2-3:** Exit the shell and run `make restart`, which rebuilds the images for development from the new lock file and restarts all Docker containers.

When you upgrade ESLint or one of its plugins, read the changelog for rules that the new version deprecates and that `frontend/eslint.config.js` still uses. ESLint prints no warning for them, so no check catches them.

When you upgrade `vite-plugin-pwa`, check whether the override of `glob` in `package.json` is still needed ("Precache 的檔案" in [`frontend-build.md`](../specs/architecture/frontend-build.md)).

### Backup Monitor

- **Step 2-1:** Run this from the repo root to add or upgrade a dependency. It only updates `package.json` and the lock file:

  ```bash
  docker run --rm -v "$PWD/backup-monitor:/app" -w /app node:22.14.0-slim \
    npm install {DEPENDENCY}@{VERSION} --save-dev --save-exact --package-lock-only
  ```

- **Step 2-2:** When you upgrade `wrangler`, check whether the override of `ws` in `package.json` is still needed ("沒有新的備份時通知開發者" in [`backup.md`](../specs/architecture/backup.md)).

## Environment Variable Management

A variable that only the `backup` container uses goes into `example.env.backup` and `.env.backup` instead, and if it is required, into the check at the start of `main` in `backup/schedule.sh`. For any other variable:

- **Step 1:** Add the variable, without a value, to `example.env`.
- **Step 2:** Add the variable, with its value, to `.env`.
- **Step 3:** If the API server uses it, add it to `api-server/main/env.py`, without a default value if it is required.
- **Step 4:** If it has no default value there, also add it to:
  - `api-server/main/core/tests/unit/test_env.py`.
  - The `backend-unit-tests` job in `.github/workflows/lint-and-test.yaml`, with a value for CI only.
