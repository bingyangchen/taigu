# Taigu

<p align="center">
  <img src="./frontend/public/logo-l.png" alt="Taigu Logo" width="100">
</p>

![GitHub contributors](https://img.shields.io/github/contributors/bingyangchen/taigu?style=flat-square&logo=github&logoColor=white&label=Contributors&color=2ea44f) ![GitHub commit activity](https://img.shields.io/github/commit-activity/t/bingyangchen/taigu/main?style=flat-square&label=Total%20Commits&color=0969da) ![GitHub commit activity](https://img.shields.io/github/commit-activity/w/bingyangchen/taigu/main?style=flat-square&label=Weekly%20Commits&color=ffd43b) ![GitHub last commit (branch)](https://img.shields.io/github/last-commit/bingyangchen/taigu/main?style=flat-square&label=Last%20Commit&color=cf222e) ![GitHub code search count](https://img.shields.io/github/search?query=taigu&label=Search&style=flat-square&color=6f42c1) ![Docker Pulls](https://img.shields.io/docker/pulls/taigutw/api-server?style=flat-square&color=0db7ed&label=Docker%20Pulls)

## 🔍 Overview

Taigu is a stock portfolio tracker built for the Taiwan stock market. This README covers how to develop and deploy it. What the product does and how the system is built are in `docs/specs/`: start from [`product.md`](docs/specs/product.md) and [`architecture.md`](docs/specs/architecture.md).

## 🧑🏻‍💻 Development

### Repository Layout

| Directory | What it holds |
| --- | --- |
| `api-server/` | The Django API server, including the management commands that the scheduler runs |
| `frontend/` | The React web app, which Cloudflare Pages builds and serves |
| `scheduler/` | The APScheduler process that runs api-server management commands on a schedule |
| `reverse-proxy/` | The Nginx configs for dev and prod |
| `design/` | Interactive drafts of screens, served at `/design/` in dev |
| `docs/` | The specs (`docs/specs/`), plans, and roadmap (`docs/plans/`) |
| `tests/manual/` | The steps of the spec scenarios that need a manual check |
| `scripts/` | The scripts behind the Makefile targets |

### Prerequisites

- Operating System: MacOS or Linux
- Git (>=2.34.0)
- GNU Make (>=3.81.0)
- Docker (>=27.4.0)
- Visual Studio Code (or any other editor that supports devcontainer)

### Quick Start

- Step 0: Clone the repository

  ```bash
  git clone git@github.com:bingyangchen/taigu.git
  cd taigu
  ```

- Step 1: Create .env file

  ```bash
  cp example.env .env
  ```

  Fill in the values for the environment variables.
  For `GOOGLE_CLIENT_ID`, `GOOGLE_PROJECT_ID`, and `GOOGLE_CLIENT_SECRET`, use the dev OAuth client, not the production one.

- Step 2: Build the images for development

  ```bash
  make build-dev
  ```

- Step 3: Initialize Development Environment

  ```bash
  make setup-dev
  ```

  This command will:
  - Add `local.taigu.tw` to your `/etc/hosts` file (requires `sudo`) so you can access the local server via domain name.
  - Generate development SSL certificates and keys under `reverse-proxy/` matching `local.taigu.tw` (uses [mkcert](https://github.com/FiloSottile/mkcert) when installed so browsers trust HTTPS and service workers work locally).
  - Install Git hooks in `.git/hooks/` that block commits on `main`.

- Step 4: Run the Development Server

  ```bash
  make start
  # To stop the server, run `make stop`
  ```

  Once started, the application will automatically open or be accessible at `https://local.taigu.tw` in your browser.

- Optional: Open the Development Server to Other Devices

  ```bash
  make tunnel
  # To close the tunnel, run `make stop-tunnel`; `make stop` also closes it
  ```

  This command starts [cloudflared](https://developers.cloudflare.com/tunnel/) in a background container to connect the running development server to a Cloudflare Tunnel, and prints the tunnel's public HTTPS URL. Run `docker compose -f compose.dev.yaml logs -f cloudflared` to see its log. It needs two values in `.env`:

  - `TUNNEL_TOKEN`: the token of your tunnel. Someone who manages `taigu.tw` on Cloudflare creates the tunnel under Networking > Tunnels; copy the token from the install command the dashboard shows. Each developer needs a tunnel of their own: cloudflared processes that run the same token share the tunnel's requests between them.
  - `TUNNEL_HOST`: the tunnel's published application hostname, such as `dev.taigu.tw`, without `https://`. The route sends it to `https://reverse-proxy:443` with "Disable TLS certificate verification" turned on, because the development server's certificate comes from mkcert.

  The backend accepts requests only from `TUNNEL_HOST`, so after changing it, run `make restart` before `make tunnel`. Open the URL on a phone or another device, on Wi-Fi or a mobile network, and sign in with 以測試帳號登入. Google sign-in works there once whoever manages the Google Cloud project adds `https://<TUNNEL_HOST>/login` and `https://<TUNNEL_HOST>/settings/account-binding` to the authorized redirect URIs of the dev OAuth client, the one whose ID and secret go in the development `.env`. Anyone with the URL can reach the development server while the tunnel runs.

- Optional: Fill the Test Account With Data

  ```bash
  make seed-test-account
  # To delete the data, run `make clear-test-account`
  ```

  This command replaces the user data of the account that 以測試帳號登入 signs in to with a fixed set: about a year of trade records, cash dividends, handling fee discounts, trade plans, favorites, and stock memos. The records, trade plans, and handling fee discounts are long enough to load more as you scroll. It prices the trades with the daily closes in the database, so the market data must cover the past year. `make clear-test-account` deletes the account's user data and keeps the account, its plan, and its trial.

### Validation

Run `make test` to check spelling, formatting, lint, backend tests, frontend Vitest tests, and spec scenario coverage in Docker. Frontend tests run once without watch mode and also run in CI when frontend files or the lint-and-test workflow change.

To run some of the checks, list them, separated by commas, in `ONLY` or `SKIP`, but not both:

```bash
make test ONLY=pytest,vitest
make test SKIP=eslint,prettier
```

The checks are `codespell`, `ruff`, `prettier`, `stylelint`, `vitest`, `pytest`, `scenarios`, and `eslint`.

### The Development Workflow

- **Step 1:** Create a branch from `main`, named as [Spec-Driven Development](#spec-driven-development) describes.
- **Step 2:** Commit and push your changes as you work, and open a draft pull request on GitHub at the first push.
- **Step 3:** Once the work is done, mark the pull request ready for review and obtain approval for it.
- **Step 4:** Merge your branch into `main`.
- **Step 5:** Wait for the "Build and push production images" workflow on GitHub Actions to push the new images to Docker Hub.
- **Step 6:** SSH into the EC2 instance and deploy as [Deploying a New Version](#deploying-a-new-version) describes. You're done!

### Spec-Driven Development

This repo uses spec-driven development; the workflow is in [`.agents/skills/sdd/SKILL.md`](.agents/skills/sdd/SKILL.md). Name your branch by the path the work takes:

- A plan: `plan/NNNN-xxx`.
- A change: `change/xxx`.
- A trivial edit, such as a typo fix: any name.

Never rename a branch that has an open PR, even when the work switches paths or a plan is renumbered, because GitHub closes a PR whose branch is renamed.

### Dependency Management

Let's dive deeper into the details of **Step 2** of the development workflow when you need to add or remove a dependency:

#### API Server

- **Step 2-1:** Enter the shell of the API server container.
- **Step 2-2:** Install/Remove the dependency: `poetry add {DEPENDENCY} --lock` or `poetry remove {DEPENDENCY} --lock`
  - Note: The `--lock` flag prevents the download of the dependency, only version check will be performed.
- **Step 2-3:** Exit the shell and build the images for development.
- **Step 2-4:** Restart all Docker containers.

#### Frontend

- **Step 2-1:** Enter the shell of the frontend container.
- **Step 2-2:** Install/Remove the dependency: `npm install {DEPENDENCY} --save` or `npm remove {DEPENDENCY} --save`
- **Step 2-3:** Exit the shell and build the images for development.
- **Step 2-4:** Restart all Docker containers.

### Environment Variable Management

- **Step 1:** Define a new environment variable (with no value) in the `example.env` file.
- **Step 2:** Define the environment variable (with the value) in the `.env` file.
- **Step 3:** If it is used in the API server, you will also need to define the environment variable in `api-server/main/env.py` and `.github/workflows/lint-and-test.yaml`.

  You will also need to add the new environment variables into the `Test` environment on GitHub repository settings (Settings > Environments > Test > Variables/Secrets).

## 🚀 Production

### Prerequisites

- Operating System: Linux (Ubuntu >=22.04)
- Domain name: taigu.tw
- Git (>=2.34.0)
- GNU Make (>=3.81.0)
- Docker (>=27.4.0)

### One-Time Setup

```bash
git clone git@github.com:bingyangchen/taigu.git
cd ~/taigu
cp example.env .env

# [ACTION REQUIRED] Update ~/taigu/.env

# For running docker commands without sudo
sudo usermod -aG docker $USER
newgrp docker

make pull-images-prod
sudo timedatectl set-timezone Asia/Taipei
make start

# Restore the database from the backup:
docker cp ~/db-backups/backup.sql taigu-db-1:/backup.sql
make shell-db
    # In the db container:
    psql taigu < /backup.sql
    exit
```

### Deploying a New Version

```bash
cd ~/taigu
make deploy
```

### Managing the Standard Whitelist

Users on the whitelist get the Standard plan without paying (see BILL-R25 in `docs/specs/billing.md`).

```bash
cd ~/taigu
make shell-api-server
    # In the api-server container:
    python manage.py standard_whitelist add <email or user id> --note "<why>"
    python manage.py standard_whitelist remove <email or user id>
    python manage.py standard_whitelist list
    exit
```

Adding a user does not cancel their ECPay periodic charge. If `add` prints a warning about ECPay, ask the user to stop auto-renewal on the plan page.

### Managing Superusers

Superusers can open the admin console at `/admin` (see ADMIN-R1 and ADMIN-R2 in `docs/specs/admin.md`). The user must have signed in to Taigu at least once, so that the account exists.

```bash
cd ~/taigu
make shell-api-server
    # In the api-server container:
    python manage.py superuser add <email>
    python manage.py superuser remove <email>
    python manage.py superuser list
    exit
```

### Backfilling Market Data

These commands fetch from the TWSE and TPEx websites, so they run by hand in production instead of as migrations. You can rerun one after it fails.

- `backfill_securities_history`: run it after the retention period of daily closes (MKT-R9 in `docs/specs/market-data.md`) gets longer, to fill in the closes of the newly retained dates. It takes about 40 minutes per year of closes.
- `backfill_securities_history <security ID> ...`: run it for securities whose daily closes are missing because the backend fetched them from the wrong market, such as a security that moved from the OTC market to the listed market before `update_securities` followed its market (MKT-R10 in `docs/specs/market-data.md`). For each date in the retention period that a given security has no close for, it looks for the close in both markets.
- `correct_market_indices_history --since <date>`: run it when the closing indices stored from a date on differ from the ones TWSE and TPEx publish, such as after a bug in the intraday index (MKT-R5 and MKT-R8 in `docs/specs/market-data.md`), to replace them from that date to today. It sends one request per market per month.
- `backfill_security_types`: run it after the mapping from TWSE security categories to security types (MKT-R23 in `docs/specs/market-data.md`) starts covering a category it did not cover, to classify the stocks still unclassified. It reads the TWSE lists of listed and OTC securities.

```bash
cd ~/taigu
make shell-api-server
    # In the api-server container:
    python manage.py backfill_securities_history
    python manage.py backfill_securities_history <security ID> ...
    python manage.py correct_market_indices_history --since <date>
    python manage.py backfill_security_types
    exit
```

### Environment Variable Management

You can view `example.env` as the template for environment variable requirements. When you modify the environment variable requirements in `example.env`, you must also update the corresponding environment variables in the `.env` file on the production server.
