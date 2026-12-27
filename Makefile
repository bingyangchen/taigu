SHELL := /usr/bin/env bash
.SILENT:

IMAGE_TAG ?=
export IMAGE_TAG

.PHONY: build-dev
build-dev:
	$(SHELL) ./scripts/build.sh dev

.PHONY: build-prod
build-prod:
	$(SHELL) ./scripts/build.sh prod

.PHONY: start
start:
	$(SHELL) ./scripts/start.sh

.PHONY: stop
stop:
	$(SHELL) ./scripts/stop.sh

.PHONY: restart
restart:
	$(SHELL) ./scripts/restart.sh

.PHONY: migrate
migrate:
	$(SHELL) ./scripts/migrate.sh

.PHONY: migrate-prod
migrate-prod:
	$(SHELL) ./scripts/migrate.sh prod

.PHONY: shell-api-server
shell-api-server:
	$(SHELL) ./scripts/enter-shell.sh api-server

.PHONY: shell-frontend
shell-frontend:
	$(SHELL) ./scripts/enter-shell.sh frontend

.PHONY: shell-reverse-proxy
shell-reverse-proxy:
	$(SHELL) ./scripts/enter-shell.sh reverse-proxy

.PHONY: shell-db
shell-db:
	$(SHELL) ./scripts/enter-shell.sh db

.PHONY: shell-redis
shell-redis:
	$(SHELL) ./scripts/enter-shell.sh redis

.PHONY: shell-scheduler
shell-scheduler:
	$(SHELL) ./scripts/enter-shell.sh scheduler

.PHONY: ipython
ipython:
	$(SHELL) ./scripts/ipython.sh

.PHONY: test
test:
	$(SHELL) ./scripts/dev/test.sh \
		$(if $(filter command line,$(origin ONLY)),'--only=$(ONLY)') \
		$(if $(filter command line,$(origin SKIP)),'--skip=$(SKIP)') \
		$(if $(filter command line,$(origin FORCE)),'--force=$(FORCE)')

.PHONY: check-scenarios
check-scenarios:
	$(SHELL) ./scripts/dev/check-scenarios.sh

.PHONY: tunnel
tunnel:
	$(SHELL) ./scripts/dev/tunnel.sh

.PHONY: stop-tunnel
stop-tunnel:
	$(SHELL) ./scripts/dev/stop-tunnel.sh

.PHONY: preview-frontend
preview-frontend:
	$(SHELL) ./scripts/dev/preview-frontend.sh \
		$(if $(filter command line,$(origin LABEL)),'--label=$(LABEL)') \
		$(if $(filter command line,$(origin API_VERSION)),'--api-version=$(API_VERSION)') \
		$(if $(filter command line,$(origin REF)),'--ref=$(REF)')

.PHONY: stop-preview-frontend
stop-preview-frontend:
	$(SHELL) ./scripts/dev/stop-preview-frontend.sh

.PHONY: seed-test-account
seed-test-account:
	$(SHELL) ./scripts/dev/test-account-data.sh seed

.PHONY: clear-test-account
clear-test-account:
	$(SHELL) ./scripts/dev/test-account-data.sh clear

.PHONY: setup-dev
setup-dev:
	$(MAKE) install-git-hooks
	$(MAKE) cert-dev
	$(MAKE) setup-hosts

.PHONY: install-git-hooks
install-git-hooks:
	$(SHELL) ./scripts/dev/install-git-hooks.sh

.PHONY: cert-dev
cert-dev:
	$(SHELL) ./scripts/dev/cert.sh

.PHONY: setup-hosts
setup-hosts:
	$(SHELL) ./scripts/dev/setup-hosts.sh

.PHONY: push-images-prod
push-images-prod:
	$(SHELL) ./scripts/dev/push-images.sh

.PHONY: pull-images-prod
pull-images-prod:
	$(SHELL) ./scripts/pull-images.sh
