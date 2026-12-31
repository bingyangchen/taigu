# Operations

## Prerequisites

- Operating System: Linux (Ubuntu >=22.04)
- Domain name: taigu.tw
- Git (>=2.34.0)
- GNU Make (>=3.81.0)
- Docker (>=27.4.0)

## One-Time Setup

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
# docs/specs/architecture/deployment.md)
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

Then, on a machine with AWS CLI credentials that can manage EC2, let only Cloudflare's published IP ranges reach ports 80 and 443 ("只接受經過 Cloudflare 的連線" in [`deployment.md`](../specs/architecture/deployment.md)). Run the same command again whenever Cloudflare changes its ranges:

```bash
./scripts/prod/allow-only-cloudflare.sh
```

## Setting Up the Automatic Deploy

Set this up once, before the "Deploy backend" workflow first runs. "後端的自動部署" in [`deployment.md`](../specs/architecture/deployment.md) describes how the deploy works.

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

## Setting Up the Error Notifications

In production the backend sends its ERROR logs to a topic in your private chat with a Telegram bot ([`logging.md`](../specs/architecture/logging.md)), and it does not start without the three variables below.

- **Step 1:** In Telegram, open a chat with [@BotFather](https://t.me/BotFather), send `/newbot`, and answer its questions. Add the token it gives you to `~/taigu/.env` on the EC2 instance, as `TELEGRAM_BOT_TOKEN`.
- **Step 2:** On the EC2 instance, turn on topics in private chats with the bot, and stop users from creating or deleting them, because deleting a topic also deletes its messages:

  ```bash
  cd ~/taigu
  call_bot() {
    curl -s "https://api.telegram.org/bot$(sed -n 's/^TELEGRAM_BOT_TOKEN=//p' .env)/$1" "${@:2}"
  }
  call_bot setMySettings -d has_topics_enabled=true -d allows_users_to_create_topics=false
  ```

  Keep this shell open, because the next two steps also use `call_bot`.

- **Step 3:** In Telegram, open the chat with your bot and press Start, because a bot cannot start a conversation. Then print the ID of the chat, and add the number to `.env` as `TELEGRAM_CHAT_ID`:

  ```bash
  call_bot getUpdates | grep -o '"chat":{"id":[0-9]*'
  ```

- **Step 4:** Create a topic for the errors with the command below, and add the number it prints to `.env` as `TELEGRAM_ERROR_TOPIC_ID`:

  ```bash
  call_bot createForumTopic -d chat_id="$(sed -n 's/^TELEGRAM_CHAT_ID=//p' .env)" -d name=Errors |
    grep -o '"message_thread_id":[0-9]*'
  ```

  Then check that a message arrives in the topic:

  ```bash
  call_bot sendMessage -d chat_id="$(sed -n 's/^TELEGRAM_CHAT_ID=//p' .env)" \
    -d message_thread_id="$(sed -n 's/^TELEGRAM_ERROR_TOPIC_ID=//p' .env)" -d text="Test message"
  ```

- **Step 5:** Once a version that reads these variables is deployed, log an error on the EC2 instance, and check that its notification arrives in the topic:

  ```bash
  cd ~/taigu
  make shell-api-server
      # In the api-server container:
      python manage.py shell -c "import logging; logging.getLogger('main').error('Test notification')"
      exit
  ```

A notification shows a placeholder such as `%s` where the log has a value, because a value can hold a user's data. To see the values, read the log of the container that sent the notification, before the next deploy replaces that container:

```bash
docker logs --since 1h taigu-api-server-1
docker logs --since 1h taigu-scheduler-1
```

## Deploying a New Version

Merging into `main` deploys the backend. The "Deploy backend" workflow does not run for a push that changes only files in the `paths-ignore` list of `.github/workflows/deploy-backend.yaml`, so such a commit has no images and cannot be deployed. To deploy the latest commit on `main` anyway, run the workflow by hand from the Actions tab.

To go back to an older version, revert the pull request that caused the problem. When you cannot wait for the build, or the workflow cannot deploy, SSH into the EC2 instance and deploy a commit on `main` by hand:

```bash
cd ~/taigu
git fetch origin main
git show origin/main:scripts/prod/deploy.sh > /tmp/deploy-backend.sh
bash /tmp/deploy-backend.sh {FULL_SHA_OF_A_COMMIT_ON_MAIN}
```

Unlike the workflow, a deploy by hand also deploys a commit that was merged before the deployed one. Migrations never roll back, so before you deploy a commit older than the one deployed before the current one, make sure that this commit works with the current database schema.

## Restoring a Pre-Deploy Backup

Before it applies migrations, the deploy backs up the database to `~/deploy-backups/` on the EC2 instance, as `{TIME}-{FULL_SHA_OF_THE_COMMIT_BEING_DEPLOYED}.dump`, and keeps the latest 3 backups.

To get back some of the data, such as the rows that a migration changed by mistake, restore the backup into a separate database, then copy what you need from it with `psql`:

```bash
docker exec taigu-db-1 sh -c 'createdb --username="$POSTGRES_USER" deploy_backup'
docker exec -i taigu-db-1 sh -c 'pg_restore --username="$POSTGRES_USER" --dbname=deploy_backup --no-owner' \
  < ~/deploy-backups/{BACKUP_FILE_NAME}
# When you are done:
docker exec taigu-db-1 sh -c 'dropdb --username="$POSTGRES_USER" deploy_backup'
```

## Managing the Standard Whitelist

Users on the whitelist get the Standard plan without paying (see BILL-R25 in `docs/specs/capabilities/billing.md`).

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

## Managing Superusers

Superusers can open the admin console at `/admin` (see ADMIN-R1 and ADMIN-R2 in `docs/specs/capabilities/admin.md`). The user must have signed in to Taigu at least once, so that the account exists.

```bash
cd ~/taigu
make shell-api-server
    # In the api-server container:
    python manage.py superuser add {EMAIL}
    python manage.py superuser remove {EMAIL}
    python manage.py superuser list
    exit
```

## Backfilling Market Data

These commands fetch from the TWSE and TPEx websites, so they run by hand in production instead of as migrations. You can rerun one after it fails.

- `correct_securities_history --since {DATE}`: makes the stored daily closes match the ones TWSE and TPEx publish, from the given date to today, and corrects the last price of securities that stopped trading in that period. A security that did not trade on the day of its last quote keeps its price, because no close was published for that day. The date must be within the retention period of daily closes (MKT-R9 in `docs/specs/capabilities/market-data.md`). A year of closes takes about 17 minutes.
  - Run it when stored closes are wrong, such as after a bug in how prices or closes are stored (MKT-R2 and MKT-R8 in `market-data.md`).
  - Run it when closes are missing, such as after the retention period gets longer.
  - Run it the next day when the scheduler logs `TWSE has not reported the traded prices of ... securities`: the closes it stored that day for those securities are estimates (MKT-R2 in `market-data.md`).
  - Run it the next day when the scheduler logs `... securities were not fetched after their closes were published`: the closes it stored that day may be prices from before the close.
  - If it lists dates at the end, their closes could not be fetched. Run it again from the first of them. If it lists only today, there is no need to: the 15:00 job stores today's closes (MKT-R8 in `market-data.md`).
- `correct_market_indices_history --since {DATE}`: run it when the closing indices stored from a date on differ from the ones TWSE and TPEx publish, such as after a bug in the intraday index (MKT-R5 and MKT-R8 in `docs/specs/capabilities/market-data.md`), to replace them from that date to today. It sends one request per market per month.
  - Run it the next day when the scheduler logs the message above about securities that were not fetched, or `The closing index of ... is missing or wrong`.
- `backfill_security_types`: run it after the mapping from TWSE security categories to security types (MKT-R23 in `docs/specs/capabilities/market-data.md`) starts covering a category it did not cover, to classify the stocks still unclassified. It reads the TWSE lists of listed and OTC securities.

```bash
cd ~/taigu
make shell-api-server
    # In the api-server container:
    python manage.py correct_securities_history --since {DATE}
    python manage.py correct_market_indices_history --since {DATE}
    python manage.py backfill_security_types
    exit
```

When `update_securities` cannot get the main business (主要經營業務) of a new security from 公開資訊觀測站 (MOPS), the scheduler logs `Failed to fetch the business of ...` or `MOPS answered without the business of ...`. The `business` field of that security then stays empty, because later runs do not fetch it again (STOCK-R11 in `docs/specs/capabilities/stock-details.md`).

Look up 主要經營業務 on the [公司基本資料 page](https://mopsov.twse.com.tw/mops/web/t05st03). If the page has none for the security, as for an ETF, leave the field empty. Otherwise, store the text:

```bash
cd ~/taigu
make shell-api-server
    # In the api-server container:
    python manage.py shell
        # In the Python shell. split and join remove the spaces and line breaks of the
        # pasted text. The command prints 1 when it has updated the security.
        Security.objects.filter(pk="{SECURITY_ID}").update(business="".join("""{BUSINESS}""".split()))
        exit()
    exit
```

## Environment Variable Management

`example.env` lists the variables that `.env` must define. Merging a pull request deploys it, so before you merge, add each new variable to `.env` on the EC2 instance. Delete a removed variable only after the deploy succeeds, because a failed deploy goes back to the previous version, which still needs it.
