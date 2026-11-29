# Agent Instructions

This file defines project-level guidance for coding agents working in this repository.

## Language

- Write code, identifiers, and code comments in English.
- Write the README and agent skills in English, except the `sdd` skill's templates, which follow the language of the documents they produce.
- Specs, plans, the roadmap, PR descriptions, and the manual checks in `tests/manual/` follow the language rules in the `sdd` skill.

## Spec-Driven Development

This repo uses spec-driven development:

- Before making any change to this repo (code, docs, or config), load the `sdd` skill and follow it.
- Before reading anything under `docs/` for any other purpose, such as answering how the product behaves, read `.agents/skills/sdd/references/document-model.md`, which says what each document holds and which ones describe current behavior.
- Before making or reviewing a product, UI, architecture, API, or database decision, read the specs in `docs/specs/` that bear on it: `product.md` for scope and non-goals, `ui-guidelines.md` for UI rules, `architecture.md` for technical constraints, and the capability's spec for its current behavior.
- Never push to `main` and never merge a PR. The user merges.

## Notes for Local Development

- Refer to the @Makefile to view the commands for local development.
- The backend and frontend environments exist only inside Docker. Do not run commands such as `python`, `poetry`, or `npm` directly on the host; see `compose.dev.yaml` for the containers to run them in. For Django management commands, use the container's Python instead of `poetry run`, for example `docker compose -f compose.dev.yaml exec api-server python manage.py migrate`.
- To add or remove a dependency, follow "Dependency Management" in `README.md`.
- Access the web app at `https://local.taigu.tw` instead of `http://localhost:3000` when running the local development server.
- When running `ruff format` or `ruff check`, always use the `--no-cache` option to prevent cache to be generated.
