---
name: sdd
description: Spec-driven development workflow for this repo. Use before making any change to this repo (code, docs, or config), and whenever choosing between a plan and a change, writing or revising a plan, implementing an approved plan, abandoning a plan, writing the spec of a capability that has none, or editing docs/specs/, tests/manual/, or docs/plans/roadmap.md. Invoke as `/sdd plan`, `/sdd implement <id>`, `/sdd change`, `/sdd backfill <capability>`, or `/sdd abandon <id>`.
---

# Spec-Driven Development

Every change to spec'd behavior reaches `main` in one PR together with the spec text that describes it, so the specs on `main` describe the code on `main`. This file holds what every piece of work needs: how to choose a path, and the rules that hold on every path. Where each kind of document lives, the procedures, and the conventions live in `references/`. Read the whole file that the table names before the step that needs it, and read it again if you no longer have it word for word, such as after the conversation was compacted. Every path to a file of this skill, such as `references/plan.md` or `templates/plan.md`, is relative to the skill's directory.

<!-- prettier-ignore -->
| File | Read before |
| --- | --- |
| `references/document-model.md` | Reading or writing anything under `docs/`, `tests/manual/`, or `design/`, which every piece of work does |
| `references/plan.md` | Writing, revising, or abandoning a plan |
| `references/implement.md` | Implementing an approved plan |
| `references/change.md` | Recommending or making a change |
| `references/backfill.md` | Writing the spec of a capability that has none |
| `references/review.md` | Running a review that a procedure names, and handling its findings |
| `references/spec-conventions.md` | Writing or editing anything in `docs/specs/` or `tests/manual/`, a code comment that records a technical decision, constraint, or mechanism that code must keep, or tested behavior, or a test that names a scenario |
| `references/roadmap-conventions.md` | Editing `docs/plans/roadmap.md` |

## Choosing a Path

Every piece of work takes one of four paths. Choose by what the work needs, not by whether it touches a spec:

- **Plan**: one session writes a plan and the spec changes on a branch, the user approves them before any code exists, and a later session that did not write the plan implements them in the same PR. Read `references/plan.md`, and `references/implement.md` for the implementation.
- **Change**: one session does the whole work. The user agrees to the problem, its cause, the approach, and any spec changes, stated in words, before any code or spec text is written; the same session then edits the specs and the code, and independent reviews check both before the PR opens. Read `references/change.md`.
- **Trivial**: an edit that meets the definition in "Trivial Edits" below. No plan, no review, and no PR template; open a PR once the user instructs a push. If the edit fixes an issue that the roadmap's "已知問題" lists, or finishes an improvement that its "技術改善" lists, the same PR updates the roadmap as `references/roadmap-conventions.md` describes.
- **Backfill**: writing the spec of a capability that `main` already implements, without changing its behavior. Read `references/backfill.md`.

### Plan or Change

A plan buys three things that a change does not:

- The user approves the spec text and every decision before any code is written, so a wrong direction costs only documents.
- The implementer starts from the documents alone, so the gaps that the planning conversation would fill from memory show up while the plan can still change.
- The plan's "決策" keeps the full discussion of each decision, and the rationales in the specs link to it.

It costs two sessions, two stops for the user, and a spec review before approval. Recommend a plan when the work needs what it buys. These signals usually mean it does:

- The work adds a capability, that is, a new spec file, or delivers a stage that the roadmap's "功能願景" describes.
- It changes architecture: a service, the deployment, the data model, or a constraint that `architecture.md` records.
- It includes an operation that is risky or hard to reverse, such as a data migration, a breaking API change, or an order in which the frontend and the API server must deploy.
- It leaves the user decisions whose options have trade-offs that a later agent might propose again, so the discussion is worth keeping.
- Its spec changes span several capabilities, or are too many for the user to agree to in one message.

Recommend a change when no signal applies, whether the work alters spec'd behavior or not, for example:

- A new rule in one capability.
- A bug fix.
- A refactor or a performance change.
- Dev tooling or CI config.
- A dependency bump.
- A detail of a screen that the spec conventions keep out of a spec.

When you cannot tell, recommend a plan and say what made you unsure.

A fix for a case that no requirement of a spec'd capability covers closes a gap in that spec, so whichever path it takes, it adds the rule and its scenarios to the spec.

### Recommending a Path

Before recommending a path, read what the work touches:

- The code.
- Every spec that describes the behavior it touches.
- What `product.md`, `architecture.md`, and `roadmap.md` say about it.
- `ui-guidelines.md`, if the work alters a screen or UI copy.
- The open PRs (`gh pr list --state open`).

Then, before settling any open question, tell the user the path you recommend and the signals behind it, in one or two sentences, and wait for the user to agree. The following cases differ:

- When you recommend a change, have no open question, and the change needs no draft, put the recommendation in the same message as the change's "問題", "原因", "做法", and "Spec 變更" instead, after reading `references/change.md`, which says what they contain.
- A trivial edit needs no recommendation.
- A backfill starts once the user agrees to it.
- When the user names a path, for example by invoking `/sdd plan` or `/sdd change`, take it. If you think another path fits better, say so once, with the reason, before starting.

### Switching Paths

When the work turns out halfway to fit the other path better, recommend switching. Once the user agrees, continue on the same branch along that path: rename the branch to that path's naming, and keep what is already done, such as the spec edits, the code, and the answers the user gave.

### Capabilities Without a Spec

Changing the behavior of a capability that has no spec yet needs a backfill first, whichever path the work takes, because the plan or change edits that spec's requirements. The exception is a bug fix whose intended behavior the user confirms, made as a change.

### Trivial Edits

An edit is trivial when it meets both of these:

- It changes no behavior, no rule, and no decision, constraint, or mechanism that code must keep, or the tested behavior it rests on, wherever it is recorded, a code comment included.
- A reader can confirm from the diff alone that it is right.

Examples: typos, punctuation, formatter output, comment edits that change none of these, links, the roadmap's text and graphs, and drafts in `design/` that no plan lists. A PR that another rule of this skill calls a trivial PR, such as recording an issue in `roadmap.md` while working on `main`, is trivial too. Every other edit that does not meet both is not trivial; choose its path as "Plan or Change" describes. When you cannot tell whether an edit is trivial, treat it as not trivial, and choose between a plan and a change as "Plan or Change" describes. When you treat an edit as trivial, state in your report why it meets both.

## Settling Open Questions

Before writing a plan, or the "做法" of a change, list what your reading left open:

- Where the user's request is unclear.
- Each choice that the documents, the code, and best practice do not settle.

If the list is empty, go on without asking anything. Otherwise settle each item with the user through the `grilling` skill, or by asking directly if this environment does not offer it. While settling the list:

- Ask only about the items on the list. Look up facts yourself, and decide what the documents or best practice already decide.
- Stop once the list is settled, even where the `grilling` skill would go on to every branch of the design tree.
- Write each answer where the procedure says.

## Rules That Apply Everywhere

- Never push to `main`. Never merge a PR. The user merges; a merge is the user's approval.
- Never rebase or force-push a `plan/` branch: merge `main` into it instead, and on GitHub use only "Update with merge commit". Rebasing rewrites the approval commit that the PR body links and that the implementation's review compares against.
- Push only when the user explicitly instructs it, and commit only then, with two exceptions: the local commit that a review round makes before its findings are resolved, which is not pushed (see `references/review.md`), and the approval of a plan, which commits the branch's remaining changes and then the approval commit, as `references/plan.md` describes.
- After every PR merges, `main` must work. There is no size cap on a plan or a change; split by what can ship on its own.
- These rules constrain PR content, not commit structure. Humans may commit on any branch; number and order of commits do not matter.
- Wherever a procedure says to run the checks, choose them yourself instead of running all of `make test`: run, with `make test ONLY=<checks>`, each check whose result a file that the branch changed since that check last passed on it can affect, and none when no changed file affects any check. A file affects a check when the check reads it, runs it, or runs with it, such as the code a test runs, a tool's config, a dependency manifest or lockfile, a Dockerfile, `compose.dev.yaml`, or `scripts/dev/test.sh`; read `scripts/dev/test.sh` and the config of each tool it runs to see which files those are. A check that no changed file affects gives the same result as on `main`. When you cannot tell whether a changed file affects a check, run the check. The checks start new containers from the dev images, which every branch shares and which hold what the containers do not mount, such as the installed dependencies and the Node version. The app that `make start` runs keeps the image, mounts, and env its containers started with, and some of its processes read a file only when they start. When the branch changed a dependency manifest or lockfile, a Dockerfile, or `frontend/.node-version` since the images were built, or the images may have been built on another branch, such as at the start of a session, run `make build-dev` before running any check, and count as affected each check whose image now differs, in what its containers do not mount, such as the Python or Node version or the installed dependencies, from the image it last passed with. Before a manual check, run `make restart` if the app started before a build that changed an image, or before a change to `compose.dev.yaml`, `.env`, or a file that a process reads only when it starts, such as `scheduler/jobs.py` or the nginx config. The checks pass when each one you ran exits without an error and, if you ran the scenario check, it reports no scenario without a test or a `tests/manual/` section. `main` never has such a scenario, so every one comes from the branch. A plan's branch before its implementation is the exception: its new scenarios get their tests in the implementation. Warnings from other tools, such as a library's deprecation warning in pytest, do not count. Locally, the scenario check reports a scenario that has neither a test nor a `tests/manual/` section only as a warning (see `references/spec-conventions.md`), so a passing exit code does not prove that every scenario has one.
- Write a PR body for the user, who reads it to decide whether to merge and what to do after merging. Write a sentence only if the user, without it, could decide or act differently. So a PR body leaves out:
  - What the diff or CI already shows, such as which files changed, how a test works, what each test covers, and how many tests pass.
  - How the work went, such as how a problem was found, what an early judgment was, and which tools you used.
  - A section of its template that would hold nothing.
- Run every manual check you can before opening or updating a PR. A PR body says nothing about a check you ran and that passed. Its manual checklist lists only the checks you could not run, such as ones that need a real device, the user's own account, or a real payment, each with the reason under it, so the user sees what is left to do. When you can run a check only through other steps than its own, such as resizing an iframe instead of the browser window, it counts as passed only if those steps would catch every problem that its own steps would. Otherwise, list it as a check you could not run, with the reason that the steps you could run might miss a problem.
- Assign every PR you open to the user who directed the work: `gh pr create --assignee @me`, which resolves to the account `gh` is logged in as. If `gh` is logged in as a bot or someone other than that user, ask the user who to assign.
- Every time you push new content to a branch that has an open PR, check whether the PR title and description still match the branch's latest state, and update them if they do not.
- Right before every update to a PR title or description, fetch the current version from GitHub (`gh pr view <number> --json title,body`) and apply your edits on top of it, no matter how well you remember what you last wrote. Other people may be editing the same PR at the same time.
- When work changes anything a legal page describes, such as the data Taigu records, how long Taigu keeps it, or the paid plans, the same PR updates each affected legal page, and the user agrees to the new text before any code is written: a plan gives the text in "做法要點", and a change in its "做法". The specs do not describe the legal pages' text, so nothing else would flag a page as outdated.
- Never edit positioning, target users, scope, or non-goals in `product.md`, or `ui-guidelines.md`, unless the user explicitly asks.
- If a plan or a change would conflict with the positioning, target users, scope, or non-goals in `product.md`, or with `ui-guidelines.md`, stop and tell the user.
- A glossary term that the positioning, target users, scope, or non-goals use enters the glossary together with that text. Any other glossary addition or change is a spec change on the branch of a plan or a change.
- When an edit to this skill or its templates changes what a plan must contain or which reviews a plan must pass, list every plan in an open PR in that PR's description, each with the user's decision: bring it up to the new rules, or keep it as written. Bring a plan up to date on its own branch as `references/plan.md` describes for revising a plan, which sends an approved plan back to the user for approval. If the plan has never passed a review that the new rules require, run that review as it runs for a new plan, not only on the revised parts.
- Language: specs, plans, roadmap, PR descriptions and `tests/manual/` are written in Traditional Chinese (Taiwan usage). PR titles, filenames, frontmatter keys and values, requirement IDs, scenario IDs, branch names and Mermaid node IDs are English.
