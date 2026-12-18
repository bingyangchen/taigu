# Taigu

<p align="center">
  <img src="./frontend/public/logo-l.png" alt="Taigu Logo" width="100">
</p>

![GitHub contributors](https://img.shields.io/github/contributors/bingyangchen/taigu?style=flat-square&logo=github&logoColor=white&label=Contributors&color=2ea44f) ![GitHub commit activity](https://img.shields.io/github/commit-activity/t/bingyangchen/taigu/main?style=flat-square&label=Total%20Commits&color=0969da) ![GitHub commit activity](https://img.shields.io/github/commit-activity/w/bingyangchen/taigu/main?style=flat-square&label=Weekly%20Commits&color=ffd43b) ![GitHub last commit (branch)](https://img.shields.io/github/last-commit/bingyangchen/taigu/main?style=flat-square&label=Last%20Commit&color=cf222e) ![GitHub code search count](https://img.shields.io/github/search?query=taigu&label=Search&style=flat-square&color=6f42c1) ![Docker Pulls](https://img.shields.io/docker/pulls/taigutw/api-server?style=flat-square&color=0db7ed&label=Docker%20Pulls)

## 🔍 Overview

Taigu is a stock portfolio tracker for the Taiwan stock market. This README covers how to develop and deploy it. For what the product does and how the system is built, read the specs in `docs/specs/`, starting with [`product.md`](docs/specs/product.md) and [`architecture.md`](docs/specs/architecture.md).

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
| `scripts/` | The scripts behind the Makefile targets, and the production deploy script |
| `aws/` | The SSM document and IAM policies of the automatic backend deploy |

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

  Then fill in the values. For `GOOGLE_CLIENT_ID`, `GOOGLE_PROJECT_ID`, and `GOOGLE_CLIENT_SECRET`, use the dev OAuth client, not the production one.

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

### Validation

Run `make test` to check spelling, formatting, lint (including the GitHub Actions workflows), backend tests, frontend Vitest tests, and spec scenario coverage in Docker. Frontend tests run once without watch mode and also run in CI on a PR that is not a draft, when frontend files or the lint-and-test workflow change.

To run some of the checks, list them, separated by commas, in `ONLY` or `SKIP`, but not both:

```bash
make test ONLY=pytest,vitest
make test SKIP=eslint,prettier
```

The checks are `codespell`, `ruff`, `prettier`, `stylelint`, `vitest`, `pytest`, `scenarios`, `eslint`, `actionlint`, and `zizmor`.

### The Development Workflow

- **Step 1:** Create a branch from `main`, named as [Spec-Driven Development](#spec-driven-development) describes.
- **Step 2:** Commit and push your changes as you work, and open a draft pull request on GitHub at the first push.
- **Step 3:** When the work is done, mark the pull request ready for review and get it approved.
- **Step 4:** Merge your branch into `main`.
- **Step 5:** Wait for the "Deploy backend" workflow on GitHub Actions to build the backend images and deploy them, as [Deploying a New Version](#deploying-a-new-version) describes. The frontend deploys on its own on Cloudflare Pages.
- **Step 6:** Check that the workflow run succeeded. If it failed, the backend is back on the commit it ran before; read the run's log and fix the problem in a new pull request.

### Spec-Driven Development

This repo uses spec-driven development; the workflow is in [`.agents/skills/sdd/SKILL.md`](.agents/skills/sdd/SKILL.md). Name your branch by the path the work takes:

- A plan: `plan/NNNN-xxx`.
- A change: `change/xxx`.

Never rename a branch that has an open PR, even when the work switches paths or a plan is renumbered, because GitHub closes a PR whose branch is renamed.

### Dependency Management

To add or remove a dependency in step 2 of the development workflow:

#### API Server

- **Step 2-1:** Enter the shell of the API server container.
- **Step 2-2:** Add or remove the dependency with `poetry add {DEPENDENCY} --lock` or `poetry remove {DEPENDENCY} --lock`. With `--lock`, Poetry only updates the lock file and installs nothing.
- **Step 2-3:** Exit the shell and build the images for development.
- **Step 2-4:** Restart all Docker containers.

#### Frontend

- **Step 2-1:** Enter the shell of the frontend container.
- **Step 2-2:** Add or remove the dependency with `npm install {DEPENDENCY} --save` or `npm remove {DEPENDENCY} --save`.
- **Step 2-3:** Exit the shell and build the images for development.
- **Step 2-4:** Restart all Docker containers.

### Environment Variable Management

- **Step 1:** Add the variable, without a value, to `example.env`.
- **Step 2:** Add the variable, with its value, to `.env`.
- **Step 3:** If the API server uses it, also add it to `api-server/main/env.py`, and add it with a value for CI only to the `backend-unit-tests` job in `.github/workflows/lint-and-test.yaml`.

## 🚀 Production

### Prerequisites

- Operating System: Linux (Ubuntu >=22.04)
- Domain name: taigu.tw
- Git (>=2.34.0)
- GNU Make (>=3.81.0)
- Docker (>=27.4.0)

### One-Time Setup

```bash
# HTTPS, so that the automatic deploy can fetch without credentials
git clone https://github.com/bingyangchen/taigu.git
cd ~/taigu
# The make targets below use the images of the commit the repo is at. A commit that the
# "Deploy backend" workflow skipped has no images, so check out one that it deployed, such
# as the commit that was running when the database backup was made.
git checkout --detach {FULL_SHA_OF_A_COMMIT_THE_WORKFLOW_DEPLOYED}
cp example.env .env

# [ACTION REQUIRED] Update ~/taigu/.env

# For running docker commands without sudo
sudo usermod -aG docker $USER
newgrp docker

# 1 GB of swap, for short memory spikes such as system updates ("Prod 的主機" in
# docs/specs/architecture.md)
sudo fallocate -l 1G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
# Reclaim the file cache before swapping out the containers' memory
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swappiness.conf
sudo sysctl -p /etc/sysctl.d/99-swappiness.conf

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

Then, on a machine with AWS CLI credentials that can manage EC2, let only Cloudflare's published IP ranges reach ports 80 and 443 ("只接受經過 Cloudflare 的連線" in [`architecture.md`](docs/specs/architecture.md)):

```bash
group_id="$(aws ec2 describe-instances --region ap-southeast-1 \
  --instance-ids i-02a7bfc9bb4c847fa \
  --query 'Reservations[0].Instances[0].SecurityGroups[0].GroupId' --output text)"
for port in 80 443; do
  for cidr in $(curl -fsS https://www.cloudflare.com/ips-v4); do
    aws ec2 authorize-security-group-ingress --region ap-southeast-1 --group-id "$group_id" \
      --ip-permissions "IpProtocol=tcp,FromPort=$port,ToPort=$port,IpRanges=[{CidrIp=$cidr,Description=Cloudflare}]"
  done
  for cidr in $(curl -fsS https://www.cloudflare.com/ips-v6); do
    aws ec2 authorize-security-group-ingress --region ap-southeast-1 --group-id "$group_id" \
      --ip-permissions "IpProtocol=tcp,FromPort=$port,ToPort=$port,Ipv6Ranges=[{CidrIpv6=$cidr,Description=Cloudflare}]"
  done
  aws ec2 revoke-security-group-ingress --region ap-southeast-1 --group-id "$group_id" \
    --ip-permissions "IpProtocol=tcp,FromPort=$port,ToPort=$port,IpRanges=[{CidrIp=0.0.0.0/0}],Ipv6Ranges=[{CidrIpv6=::/0}]"
done
```

The EC2 instance of leechai.app shares this security group, and it also takes requests only through Cloudflare, so the rules hold for both instances. When Cloudflare changes its ranges, run the loop again, which reports each range already allowed as a duplicate, and revoke each range that Cloudflare no longer lists.

### Setting Up the Automatic Deploy

Set this up once, before the "Deploy backend" workflow first runs. "後端的自動部署" in [`architecture.md`](docs/specs/architecture.md) describes how the deploy works.

- **Step 1:** On the EC2 instance, let `git fetch` run without credentials, and make sure the working tree has no uncommitted changes:

  ```bash
  cd ~/taigu
  git remote set-url origin https://github.com/bingyangchen/taigu.git
  git fetch origin main
  git status
  ```

- **Step 2:** On a machine with AWS CLI credentials that can manage IAM, EC2, and Systems Manager, run these from the repo root. Skip `create-open-id-connect-provider` if `aws iam list-open-id-connect-providers` already lists `token.actions.githubusercontent.com`:

  ```bash
  aws iam create-role --role-name taigu-ec2-ssm \
    --assume-role-policy-document file://aws/ec2-ssm-role-trust-policy.json
  aws iam attach-role-policy --role-name taigu-ec2-ssm \
    --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore
  aws iam create-instance-profile --instance-profile-name taigu-ec2-ssm
  aws iam add-role-to-instance-profile --instance-profile-name taigu-ec2-ssm --role-name taigu-ec2-ssm
  aws ec2 associate-iam-instance-profile --region ap-southeast-1 \
    --instance-id i-02a7bfc9bb4c847fa --iam-instance-profile Name=taigu-ec2-ssm
  account_id="$(aws sts get-caller-identity --query Account --output text)"
  aws iam create-open-id-connect-provider \
    --url https://token.actions.githubusercontent.com \
    --client-id-list sts.amazonaws.com
  aws ssm create-document --region ap-southeast-1 \
    --name TaiguDeployBackend --document-type Command --document-format YAML \
    --content file://aws/deploy-backend-ssm-document.yaml
  aws iam create-role --role-name taigu-github-actions-deploy \
    --assume-role-policy-document "$(sed "s/{AWS_ACCOUNT_ID}/$account_id/g" aws/github-actions-deploy-role-trust-policy.json)"
  aws iam put-role-policy --role-name taigu-github-actions-deploy --policy-name deploy-backend \
    --policy-document "$(sed "s/{AWS_ACCOUNT_ID}/$account_id/g" aws/github-actions-deploy-role-policy.json)"
  echo "arn:aws:iam::${account_id}:role/taigu-github-actions-deploy"
  ```

  If `associate-iam-instance-profile` reports that the instance profile is invalid, wait a few seconds and run it again, because a new instance profile takes a moment to become usable.

- **Step 3:** On the EC2 instance, restart the SSM Agent, which Ubuntu's AMIs come with, so that it picks up the new role:

  ```bash
  sudo snap restart amazon-ssm-agent
  ```

  Then, on the machine from step 2, check that Systems Manager reports the instance as `Online`:

  ```bash
  aws ssm describe-instance-information --region ap-southeast-1 \
    --filters Key=InstanceIds,Values=i-02a7bfc9bb4c847fa \
    --query 'InstanceInformationList[].PingStatus' --output text
  ```

- **Step 4:** On GitHub, open Settings > Environments, create an environment named `Production`, and set it up:
  - In the "Deployment branches" dropdown, choose "Selected branches and tags", and add a rule for the branch `main` only.
  - Leave "Required reviewers" off, because merging a pull request into `main` is the approval.
  - Add the secret `AWS_DEPLOY_ROLE_ARN` with the role ARN that step 2 printed.

The workflow does not apply the files in `aws/`, so apply a file again after you change it. For the SSM document, update it and make the new version the default:

```bash
version="$(aws ssm update-document --region ap-southeast-1 \
  --name TaiguDeployBackend --document-version '$LATEST' --document-format YAML \
  --content file://aws/deploy-backend-ssm-document.yaml \
  --query DocumentDescription.DocumentVersion --output text)"
aws ssm update-document-default-version --region ap-southeast-1 \
  --name TaiguDeployBackend --document-version "$version"
```

For a policy, rerun its `aws iam` command from step 2, with `update-assume-role-policy --policy-document` in place of `create-role --assume-role-policy-document` for the trust policy.

### Deploying a New Version

Merging into `main` deploys the backend. The "Deploy backend" workflow does not run for a push that changes only files in the `paths-ignore` list of `.github/workflows/deploy-backend.yaml`, so such a commit has no images and cannot be deployed. To deploy the latest commit on `main` anyway, run the workflow by hand from the Actions tab.

To go back to an older version, revert the pull request that caused the problem. When you cannot wait for the build, or the workflow cannot deploy, SSH into the EC2 instance and deploy a commit on `main` by hand:

```bash
cd ~/taigu
git fetch origin main
git show origin/main:scripts/prod/deploy.sh > /tmp/deploy-backend.sh
bash /tmp/deploy-backend.sh {FULL_SHA_OF_A_COMMIT_ON_MAIN}
```

Unlike the workflow, a deploy by hand also deploys a commit that was merged before the deployed one. Migrations never roll back, so before you deploy a commit older than the one deployed before the current one, make sure that this commit works with the current database schema.

### Restoring a Pre-Deploy Backup

Before it applies migrations, the deploy backs up the database to `~/deploy-backups/` on the EC2 instance, as `{TIME}-{FULL_SHA_OF_THE_COMMIT_BEING_DEPLOYED}.dump`, and keeps the latest 3 backups.

To get back some of the data, such as the rows that a migration changed by mistake, restore the backup into a separate database, then copy what you need from it with `psql`:

```bash
docker exec taigu-db-1 sh -c 'createdb --username="$POSTGRES_USER" deploy_backup'
docker exec -i taigu-db-1 sh -c 'pg_restore --username="$POSTGRES_USER" --dbname=deploy_backup --no-owner' \
  < ~/deploy-backups/{BACKUP_FILE_NAME}
# When you are done:
docker exec taigu-db-1 sh -c 'dropdb --username="$POSTGRES_USER" deploy_backup'
```

### Managing the Standard Whitelist

Users on the whitelist get the Standard plan without paying (see BILL-R25 in `docs/specs/billing.md`).

```bash
cd ~/taigu
make shell-api-server
    # In the api-server container:
    python manage.py standard_whitelist add {EMAIL_OR_USER_ID} --note "{REASON}"
    python manage.py standard_whitelist remove {EMAIL_OR_USER_ID}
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
    python manage.py superuser add {EMAIL}
    python manage.py superuser remove {EMAIL}
    python manage.py superuser list
    exit
```

### Backfilling Market Data

These commands fetch from the TWSE and TPEx websites, so they run by hand in production instead of as migrations. You can rerun one after it fails.

- `backfill_securities_history`: run it after the retention period of daily closes (MKT-R9 in `docs/specs/market-data.md`) gets longer, to fill in the closes of the newly retained dates. It takes about 40 minutes per year of closes.
- `backfill_securities_history {SECURITY_ID} ...`: run it for securities whose daily closes are missing because the backend fetched them from the wrong market, such as a security that moved from the OTC market to the listed market before `update_securities` followed its market (MKT-R10 in `docs/specs/market-data.md`). For each date in the retention period that a given security has no close for, it looks for the close in both markets.
- `correct_market_indices_history --since {DATE}`: run it when the closing indices stored from a date on differ from the ones TWSE and TPEx publish, such as after a bug in the intraday index (MKT-R5 and MKT-R8 in `docs/specs/market-data.md`), to replace them from that date to today. It sends one request per market per month.
- `backfill_security_types`: run it after the mapping from TWSE security categories to security types (MKT-R23 in `docs/specs/market-data.md`) starts covering a category it did not cover, to classify the stocks still unclassified. It reads the TWSE lists of listed and OTC securities.

```bash
cd ~/taigu
make shell-api-server
    # In the api-server container:
    python manage.py backfill_securities_history
    python manage.py backfill_securities_history {SECURITY_ID} ...
    python manage.py correct_market_indices_history --since {DATE}
    python manage.py backfill_security_types
    exit
```

### Environment Variable Management

`example.env` lists the variables that `.env` must define. When you change it, update the `.env` file on the production server to match.
