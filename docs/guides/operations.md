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
cp example.env.backup .env.backup
chmod 600 .env .env.backup

# [ACTION REQUIRED] Update ~/taigu/.env
# [ACTION REQUIRED] Update ~/taigu/.env.backup, with a new B2 key (see below)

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
```

When you move to a new instance, never reuse the old instance's B2 key. Create a new one with the `b2 account authorize` and `b2 key create ... ec2` commands in step 1 of [Setting Up the Database Backups](#setting-up-the-database-backups), put it in `.env.backup`, and delete the old one on the "Application Keys" page of B2. Otherwise the old instance would keep backing up its own database to the same bucket whenever it runs, and nobody would notice that the backups of the new one stopped.

Restore the latest backup as [Restoring the Whole Database](#restoring-the-whole-database) describes, which also starts the containers. Until the restore is done, do not run `make start` or `make restart`, start the `backup` container, or back up by hand, because a backup of the empty database would become the latest one in the bucket.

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

If you later change the token of the bot or the chat, also give the new value to `backup-monitor`, as [Changing a Secret of the Worker](#changing-a-secret-of-the-worker) describes. Otherwise nobody is notified when the backups stop. A topic exists only in its own chat, so after you change the chat or move to another bot, also create both topics again and replace `TELEGRAM_ERROR_TOPIC_ID` and the Worker's `TELEGRAM_BACKUP_TOPIC_ID`.

## Setting Up the Database Backups

The `backup` container backs up the database to Backblaze B2, and the Cloudflare Worker `backup-monitor` sends a Telegram message when no new backup arrives ([`backup.md`](../specs/architecture/backup.md)). Finish steps 1 to 4 before you deploy a version with the `backup` container, because a deploy fails when `.env.backup` does not exist.

- **Step 1:** Set up B2:
  - Create an account at [backblaze.com](https://www.backblaze.com/sign-up/cloud-storage), and choose the region US West, which answers fastest from Taiwan. The region cannot be changed later. Do not add a payment method.
  - Turn on two-factor verification, because anyone who signs in can delete every backup.
  - On the "Caps & Alerts" page, set the daily storage cap to $0.
  - On the "Application Keys" page, generate the master application key, which the next commands ask for.
  - On your own computer, create the bucket and the two keys. They need the command line, because the website cannot give a key single capabilities. Each `key create` prints the ID of the key and then the key itself, which B2 never shows again:

    ```bash
    docker run --rm -it --entrypoint bash backblazeit/b2:5.0.4
        # In the container, which forgets the master application key when you exit:
        b2 account authorize
        b2 bucket create --lifecycle-rule '{"fileNamePrefix": "", "daysFromUploadingToHiding": 1, "daysFromHidingToDeleting": 14}' {BUCKET} allPrivate
        b2 key create --bucket {BUCKET} ec2 listFiles,readFiles,writeFiles
        b2 key create --bucket {BUCKET} backup-monitor listFiles
        exit
    ```

- **Step 2:** On your own computer, create the key pair that encrypts the backups, with [age](https://github.com/FiloSottile/age#installation):

  ```bash
  age-keygen -pq=false
  ```

  Without `-pq=false`, `age` 1.4.0 and later create a post-quantum key pair, whose public key starts with `age1pq1`. The `age` in the `backup` image cannot encrypt with it, so every backup would fail. Versions before 1.3.0 do not have the option and do not need it.

  The command prints the public key (`age1...`) and the private key (`AGE-SECRET-KEY-1...`). Without the private key, no backup can be restored, so save it in two places: the password manager, and a copy that is kept offline. Then check both copies. Run this once for each, paste the private key from that copy, and press Enter. Both times it must print the public key that `age-keygen` printed:

  ```bash
  (read -rs key && printf '%s\n' "$key") | age-keygen -y
  ```

- **Step 3:** On the EC2 instance, fill in `.env.backup`. `RCLONE_CONFIG_BACKUPS_ACCOUNT` is the ID of the B2 key `ec2`, `RCLONE_CONFIG_BACKUPS_KEY` is that key, `BACKUP_BUCKET` is the bucket, and `BACKUP_AGE_PUBLIC_KEY` is the public key from step 2. Never put the private key on the instance:

  ```bash
  cd ~/taigu
  touch .env.backup
  chmod 600 .env.backup
  nano .env.backup
  ```

- **Step 4:** Create a Telegram topic for the backup notifications. On the EC2 instance, define `call_bot` as [Setting Up the Error Notifications](#setting-up-the-error-notifications) does, and run this, which prints the ID of the topic:

  ```bash
  call_bot createForumTopic -d chat_id="$(sed -n 's/^TELEGRAM_CHAT_ID=//p' .env)" -d name=Backups |
    grep -o '"message_thread_id":[0-9]*'
  ```

- **Step 5:** On your own computer, deploy the Worker from the repo root. `wrangler login` prints a URL; open it in your browser. Each `secret put` asks for a value: the ID and the key of the B2 key `backup-monitor`, the two values of the bot from `.env` on the EC2 instance, and the ID of the topic from step 4:

  ```bash
  docker run --rm -it -p 8976:8976 -v "$PWD/backup-monitor:/source:ro" node:22.14.0-slim bash
      # In the container, which forgets the Cloudflare login when you exit:
      cp -r /source /app
      cd /app
      npm ci
      npx wrangler login --browser=false --callback-host=0.0.0.0
      npx wrangler deploy
      npx wrangler secret put B2_KEY_ID
      npx wrangler secret put B2_APPLICATION_KEY
      npx wrangler secret put TELEGRAM_BOT_TOKEN
      npx wrangler secret put TELEGRAM_CHAT_ID
      npx wrangler secret put TELEGRAM_BACKUP_TOPIC_ID
      exit
  ```

  The Worker checks the backups at 02:00, 05:00, 08:00, and so on, every 3 hours. While the bucket is empty, each check sends a message to the topic.

- **Step 6:** Once `backup-monitor/` is on `main`, have Cloudflare deploy it from there. On the Cloudflare dashboard, open the Worker, go to Settings > Builds, connect the GitHub repo, and set:
  - Git branch: `main`, with builds for other branches turned off.
  - Root directory: `backup-monitor/`.
  - Build watch paths: `backup-monitor/*`.

### Replacing the B2 Key of the EC2 Instance

Open the same container as in step 1 above, and run `b2 account authorize` and the `b2 key create` command of the key `ec2`. Put the new key in `.env.backup`, and recreate the container so that it reads the file:

```bash
cd ~/taigu
export IMAGE_TAG="$(git rev-parse HEAD)"
docker compose -f compose.prod.yaml up -d backup
```

Then delete the old key on the "Application Keys" page of B2, and do a [restore drill](#restore-drill).

### Changing a Secret of the Worker

Open the same container as in step 5 above, and run the commands up to `npx wrangler login`, and then the `npx wrangler secret put` command of each secret that changed. The Worker uses the new value right away.

To replace the B2 key `backup-monitor`, first create a new one with the `b2 account authorize` and `b2 key create` commands in step 1 above, and delete the old one on the "Application Keys" page of B2 once the Worker has the new ID and key.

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

## When No New Backup Arrives

When `backup-monitor` reports that it could not read the backups on B2, the reason is at the end of the message. HTTP 401 means that B2 refuses its key, so replace the key as [Changing a Secret of the Worker](#changing-a-secret-of-the-worker) describes. For any other reason, wait for the next check, because B2 is probably down.

When it reports that no backup was uploaded in the last 7 hours, read the log of the container on the EC2 instance, fix the cause, and back up by hand, because the container does not make up for a missed backup:

```bash
docker logs --since 24h taigu-backup-1
cd ~/taigu
export IMAGE_TAG="$(git rev-parse HEAD)"
docker compose -f compose.prod.yaml run --rm backup bash backup.sh
```

The backup runs in a container of its own, and prints the name of the file it uploaded.

If B2 refuses uploads because the bucket has reached 10 GB, someone may be uploading files with the key of the EC2 instance. Sign in to B2 and look for files that are not backups, or that are far larger than the others. If there are any, treat the instance as broken into: delete the key and those files, and move to a new instance, which gets a new key, as [Restoring a Backup](#restoring-a-backup) describes. Never put a new key on the old instance.

## Restoring a Backup

Which of these to follow depends on the state of the database ("還原" in [`backup.md`](../specs/architecture/backup.md)):

- The database works, but some of its data is wrong or gone: [Restoring Part of the Data](#restoring-part-of-the-data).
- The database cannot be used, or the instance is lost or was broken into: [Restoring the Whole Database](#restoring-the-whole-database).

If a bug or a migration caused the damage, deploy the fix first. If the instance was broken into, move to a new one first, and replace every key and password that was on the old one and the key pair that encrypts the backups. The Worker also has the token of the Telegram bot ([Changing a Secret of the Worker](#changing-a-secret-of-the-worker)). Keep the old private key until the last backup it encrypted is deleted.

Both start with the commands below on the EC2 instance. Keep the shell open, because the later steps use `compose` and `restore`:

```bash
cd ~/taigu
export IMAGE_TAG="$(git rev-parse HEAD)"
compose() {
  docker compose -f compose.prod.yaml "$@"
}
# restore <backup> <database> asks for the age private key. Paste it from the password manager
# and press Enter. It is not shown, and it stays out of the shell history.
restore() {
  local key
  # Not in the same pipe as compose, whose output would cover the prompt.
  read -rsp "Private key: " key && echo &&
    printf '%s\n' "$key" | compose run --rm -T backup bash restore.sh "$1" "$2"
}
# Lists the backups with their sizes, upload times, and names. Works without the database.
compose run --rm --no-deps -T backup bash -c 'rclone lsl --b2-versions "backups:$BACKUP_BUCKET" | sort -k 4'
```

The time at the start of a name, such as `taigu-2027-01-01-023012.age`, is when the backup was made, in Taiwan time. B2 hides a backup a day after its upload, and the list then shows it with its upload time in UTC added, such as `taigu-2027-01-01-023012-v2027-01-01-183013-345.age`. Use the name exactly as the list shows it.

**If the instance was broken into**, do not choose a backup from that list, because the intruder can upload a fake backup under any name and with any time. Only the upload time that B2 itself records can be trusted. On your own computer, print that time, in UTC, and the name of each backup. Choose by the time the last one from before the break-in, and use its name exactly as printed:

```bash
docker run --rm -it --entrypoint bash backblazeit/b2:5.0.4
    # In the container, with the master application key:
    b2 account authorize
    b2 ls --json --versions b2://{BUCKET} | python3 -c '
import json, sys
from datetime import datetime, timezone
seen = set()
for file in json.load(sys.stdin):  # the newest version of each name first
    name = file["fileName"]
    is_newest = name not in seen
    seen.add(name)
    if file["action"] == "upload":
        seconds, milliseconds = divmod(file["uploadTimestamp"], 1000)
        uploaded_at = datetime.fromtimestamp(seconds, timezone.utc)
        if not is_newest:  # rclone needs the time in the name of a hidden or replaced file only
            stem, dot, extension = name.rpartition(".")
            name = f"{stem}-v{uploaded_at:%Y-%m-%d-%H%M%S}-{milliseconds:03d}{dot}{extension}"
        print(f"{uploaded_at:%Y-%m-%d %H:%M:%S}", name)
'
    exit
```

### Restoring Part of the Data

- **Step 1:** Restore the backup into a new database, `restored`, next to the one in use:

  ```bash
  compose exec db sh -c 'createdb --username="$POSTGRES_USER" restored'
  restore {BACKUP} restored
  ```

- **Step 2:** Write the correct data back with a Python script that reads `restored` and writes the database in use. Read only the fields you need with `values()`, because `restored` has the schema of the time of the backup. Each trade record that the script corrects, brings back, or deletes needs a `DataChangeLog` in the same transaction, or the browsers of that user never fetch the change. When the script corrects the name of a security, every trade record of that security needs one.

  This example corrects `deal_price` of some trade records, and brings back the ones that were deleted. Run it with `DRY_RUN = True` first, and read what it would change:

  ```bash
  compose run --rm -T api-server python manage.py shell <<'EOF'
  from django.db import connections, transaction
  from main.core.data_change import append_data_change_log

  DRY_RUN = True
  connections.databases["restored"] = {**connections.databases["default"], "NAME": "restored"}
  rows = (
      TradeRecord.objects.using("restored")
      .filter(owner__email="{EMAIL}")
      .values("id", "owner_id", "security_id", "deal_time", "deal_price", "deal_quantity", "handling_fee", "created_at")
  )
  with transaction.atomic():
      for row in rows:
          record = TradeRecord.objects.filter(pk=row["id"]).first()
          if record is None:
              print("Bring back", row)
              record = TradeRecord.objects.create(**row)
              # create() sets it to now, and the monthly quota counts by it.
              TradeRecord.objects.filter(pk=record.pk).update(created_at=row["created_at"])
          elif record.deal_price != row["deal_price"]:
              print("Correct", record.pk, record.deal_price, "->", row["deal_price"])
              record.deal_price = row["deal_price"]
              record.save()
          else:
              continue
          append_data_change_log(
              user=record.owner,
              subject=DataChangeLog.Subject.TRADE_RECORD,
              subject_id=record.pk,
              operation=DataChangeLog.Operation.UPSERT,
          )
      if DRY_RUN:
          transaction.set_rollback(True)
  EOF
  ```

  For closing prices and closing indices, run the commands of [Backfilling Market Data](#backfilling-market-data) instead.

- **Step 3:** Delete `restored`. Check the name before you press Enter, because this cannot be undone:

  ```bash
  compose exec db sh -c 'dropdb --username="$POSTGRES_USER" restored'
  ```

### Restoring the Whole Database

The database goes back to the time of the backup, so the steps below also redo what happened outside the database since then. Do not merge pull requests or deploy until you finish, because a deploy starts every container.

- **Step 1:** Stop everything that writes to the database:

  ```bash
  compose stop api-server scheduler backup
  ```

- **Step 2:** If this instance already has a database, replace its volume with an empty one. Skip this step on a new instance. Copy the volume first:

  ```bash
  compose rm --stop --force db
  docker run --rm -v taigu_db_data:/from:ro -v taigu_db_data_old:/to "$(compose config --images db)" \
    sh -c 'if [ -n "$(ls -A /to)" ]; then echo "taigu_db_data_old is not empty" >&2; exit 1; fi
      cp -a /from/. /to/ && du -s /from /to'
  ```

  If the copy fails partway, fix the cause, such as a full disk, delete `taigu_db_data_old` with `docker volume rm`, and copy again. If `taigu_db_data_old` was not empty, find out first whether it is the only copy of an original database.

  Delete the original only if the command above printed no error and the same size for both, because this cannot be undone:

  ```bash
  docker volume rm taigu_db_data
  ```

- **Step 3:** Start the database, which creates an empty one in the new volume, restore the backup into it, and apply the migrations that came after the backup. `{DB_NAME}` is the value in `.env`:

  ```bash
  compose up -d --wait db redis
  restore {BACKUP} {DB_NAME}
  make migrate-prod
  ```

  If the restore fails, or you find out later that you chose the wrong backup, do not repeat step 2, because the original database is now only in `taigu_db_data_old`. Repeat step 1, delete the restored database with the commands below, and repeat this step and the ones after it:

  ```bash
  compose rm --stop --force db
  docker volume rm taigu_db_data
  ```

- **Step 4:** Sign every user out. Refresh tokens that were revoked after the backup are valid again, and browsers keep trade records that the database no longer has until the user signs in again:

  ```bash
  compose run --rm -T api-server python manage.py shell <<'EOF'
  print(RefreshToken.objects.all().delete())
  EOF
  ```

- **Step 5:** Do these again if you did them after the backup:
  - Deleted an account, with `User.objects.get(email="{EMAIL}").delete()` in `python manage.py shell`.
  - [Added or removed a superuser](#managing-superusers).
  - [Added or removed a user on the whitelist](#managing-the-standard-whitelist).

- **Step 6:** Add the payments and the stopped renewals that came after the backup. On ECPay's [vendor website](https://vendor.ecpay.com.tw), list the credit card periodic orders (信用卡定期定額) whose first payment succeeded after the backup, and put their `MerchantTradeNo` (特店訂單編號) in `TRADE_NOS`, oldest first. Leave the list empty if there are none, and still run the script, because a user may have stopped an older subscription:

  ```bash
  compose run --rm -T api-server python manage.py shell <<'EOF'
  import json
  from main.billing.services.ecpay import EcpayClient, parse_payment_date
  from main.billing.services.subscription import STANDARD_PRICES, record_payment_result, stop_auto_renewal

  TRADE_NOS = ["{MERCHANT_TRADE_NO}"]
  client = EcpayClient()
  price_to_interval = {price: interval for interval, price in STANDARD_PRICES.items()}

  def stop_renewals_that_ecpay_stopped():
      profiles = BillingProfile.objects.filter(subscription_status="active", cancel_at_period_end=False)
      for profile in profiles.select_related("user", "initial_payment"):
          trade_no = profile.initial_payment.provider_subscription_id
          order = json.loads(client._post_cashier_request("QueryCreditCardPeriodInfo", {"MerchantTradeNo": trade_no}))
          if order["ExecStatus"] == "0":
              stop_auto_renewal(profile.user)
              print("Stopped the renewal of", trade_no)

  def add_payment(trade_no):
      result = client.query_aio_trade(merchant_trade_no=trade_no)
      if result.outcome != "paid":
          print("Not paid, so not added:", trade_no)
          return
      user = User.objects.filter(pk=result.raw["CustomField1"]).first()
      if user is None:
          client.cancel_aio_periodic_order(merchant_trade_no=trade_no)
          print("No such user. Ended the periodic order; refund it on the vendor website:", trade_no)
          return
      payment, created = SubscriptionPayment.objects.get_or_create(
          provider_request_id=trade_no,
          defaults={
              "user": user,
              "billing_interval": price_to_interval[int(result.amount)],
              "amount": int(result.amount),
              "status": "expired",
          },
      )
      if created:
          created_at = parse_payment_date(result.raw["TradeDate"])
          SubscriptionPayment.objects.filter(pk=payment.pk).update(created_at=created_at)
      record_payment_result(result, expected_merchant_id=client.config.merchant_id)
      print("Added", trade_no)

  # Before the payments too: a payment that is added while an older subscription still looks
  # active counts as an extra one, and its periodic order is ended (BILL-R27).
  stop_renewals_that_ecpay_stopped()
  for trade_no in TRADE_NOS:
      add_payment(trade_no)
  stop_renewals_that_ecpay_stopped()
  EOF
  ```

  Refund every payment that the script lists for a refund. Its user signed up after the backup, and gets a new account at the next sign-in. Renewal charges made after the backup need nothing here, because the daily job adds them (BILL-R22 in `docs/specs/capabilities/billing.md`).

- **Step 7:** Start the containers, and check that you can sign in and see your records. Not with `make start`, which leaves `reverse-proxy` running with the old IP address of `api-server`:

  ```bash
  make restart
  ```

- **Step 8:** Fetch the closes since the backup. `{DATE}` is the date of the backup, or an earlier one if older closes are wrong too. The current prices catch up in the next trading session:

  ```bash
  compose run --rm api-server python manage.py correct_securities_history --since {DATE}
  compose run --rm api-server python manage.py correct_market_indices_history --since {DATE}
  ```

- **Step 9:** If you copied the old volume in step 2, delete the copy once you are sure that the restored data is right. This cannot be undone:

  ```bash
  docker volume rm taigu_db_data_old
  ```

### Restore Drill

A backup that uploads can still be impossible to restore, such as when the public key is wrong. Do a drill whenever the backup or restore scripts, a key, or the major version of PostgreSQL changes. Do it outside trading hours, because it adds load to the database in use.

Run the commands at the start of [Restoring a Backup](#restoring-a-backup), and then:

```bash
compose run --rm backup bash backup.sh
compose exec db sh -c 'createdb --username="$POSTGRES_USER" restored'
# {BACKUP} is the name that the first command printed.
restore {BACKUP} restored
# Compares the number of rows of each table in the two databases. Only tables that were written
# to since the backup may differ. {DB_NAME} is the value in .env.
count_rows() {
  compose exec -T db sh -c "psql --username=\"\$POSTGRES_USER\" --dbname=$1 --no-align --tuples-only" <<'EOF'
SELECT table_name, (xpath('//count/text()', query_to_xml(format('SELECT count(*) FROM %I', table_name), true, true, '')))[1]
FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;
EOF
}
diff --side-by-side <(count_rows {DB_NAME}) <(count_rows restored)
# Check the name before you press Enter, because this cannot be undone.
compose exec db sh -c 'dropdb --username="$POSTGRES_USER" restored'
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

`example.env` lists the variables that `.env` must define, and `example.env.backup` the ones that `.env.backup` must define. Merging a pull request deploys it, so before you merge, add each new variable to that file on the EC2 instance. Delete a removed variable only after the deploy succeeds, because a failed deploy goes back to the previous version, which still needs it.
