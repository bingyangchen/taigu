---
name: sdd
description: Spec-driven development workflow for this repo. Use before making any change to this repo (code, docs, or config), and whenever choosing between a plan and a change, writing or revising a plan, implementing an approved plan, abandoning a plan or a change, or editing docs/specs/, tests/manual/, or docs/plans/roadmap.md. Invoke as `/sdd plan`, `/sdd implement <id>`, `/sdd change`, or `/sdd abandon <id>`.
---

# Spec-Driven Development

Every change to spec'd behavior reaches `main` in one PR together with the spec text that describes it, so the specs on `main` describe the code on `main`. This file holds what every piece of work needs: how to choose a path, and the rules that hold on every path. Where each kind of document lives, the procedures, and the conventions live in `references/`. Read the whole file that the table names before the step that needs it, and read it again if you no longer have it word for word, such as after the conversation was compacted. Every path to a file of this skill, such as `references/plan.md` or `templates/plan.md`, is relative to the skill's directory.

<!-- prettier-ignore -->
| File | Read before |
| --- | --- |
| `references/document-model.md` | Reading or writing anything under `docs/`, `tests/manual/`, or `design/`, which every piece of work does |
| `references/plan.md` | Writing, revising, or abandoning a plan |
| `references/implement.md` | Implementing an approved plan |
| `references/change.md` | Recommending, making, or abandoning a change |
| `references/review.md` | Running a review that a procedure names, and handling its findings |
| `references/spec-conventions.md` | Writing or editing anything in `docs/specs/` or `tests/manual/`, a code comment that records a technical decision, constraint, or mechanism that code must keep, or tested behavior, or a test that names a scenario |
| `references/roadmap-conventions.md` | Editing `docs/plans/roadmap.md` |

## Choosing a Path

Every piece of work takes one of three paths. Choose by what the work needs, not by whether it touches a spec:

- **Plan**: one session writes a plan and the spec changes on a branch, the user approves them before any code exists, and a later session that did not write the plan implements them in the same PR. Read `references/plan.md`, and `references/implement.md` for the implementation.
- **Change**: one session does the whole work. The user agrees to the problem, its cause, the approach, and any spec changes, stated in words, before any code or spec text is written; the same session then edits the specs and the code, and independent reviews check both before the PR leaves draft. Read `references/change.md`.
- **Trivial**: an edit that meets the definition in "Trivial Edits" below. No plan, no review, and no PR template; once the edit is done, commit, push, and open a PR that is not a draft. If the edit fixes an issue that the roadmap's "已知問題" lists, or finishes an improvement that its "技術改善" lists, the same PR updates the roadmap as `references/roadmap-conventions.md` describes.

### Plan or Change

A plan buys three things that a change does not:

- The user approves the spec text and every decision before any code is written, so a wrong direction costs only documents.
- The implementer starts from the documents alone, so the gaps that the planning conversation would fill from memory show up while the plan can still change.
- The plan's "決策" keeps the full discussion of each decision that a later agent might reopen, and the rationales in the specs link to it.

It costs two sessions, two stops for the user, and a doc review before approval. Recommend a plan when the work needs what it buys. These signals usually mean it does:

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

A fix for a case that no requirement of the capability's spec covers closes a gap in that spec, so whichever path it takes, it adds the rule and its scenarios to the spec.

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
- When the user names a path, for example by invoking `/sdd plan` or `/sdd change`, take it. If you think another path fits better, say so once, with the reason, before starting.

### Switching Paths

When the work turns out halfway to fit the other path better, recommend switching. Once the user agrees, continue on the same branch along that path, and keep what is already done, such as the spec edits, the code, and the answers the user gave. If the branch has no PR yet, rename it to that path's naming. If it has one, keep its name, as "Rules That Apply Everywhere" requires, and bring the PR's title and draft body in line with that path's procedure. When a plan becomes a change, agree the change's "問題", "原因", "做法", and "Spec 變更" with the user as step 3 of `references/change.md` describes, drawing them from the plan; end every rationale that links the plan with its last reason, as `references/spec-conventions.md` asks of a rationale recorded without a plan; then remove the plan file from the branch.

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
- Never rename a branch that has an open PR, because GitHub closes a PR whose head branch is renamed.
- Never rebase or force-push a branch that holds a plan, whether a `plan/` branch or a `change/` branch that switched to the plan path: merge `main` into it instead, and on GitHub use only "Update with merge commit". Rebasing rewrites the approval commit that the PR body links and that the implementation's review compares against.
- Commit and push whenever you consider a piece of work done or the user asks, without waiting for the user's instruction, including before every round of either review, the doc review or the code review, as `references/review.md` describes, and wherever a procedure says to. Hold a branch's first push only until the PR it opens has what its draft body needs, as the procedure says, unless the user asks for the push. Except on a trivial edit, that first push opens its PR as a GitHub draft (`gh pr create --draft`) with the title and the draft body that the procedure gives, and the PR leaves draft only when the procedure says so, which is also when the procedure writes the full body. Tell the user each time you open a PR or mark one ready for review.
- After every PR merges, `main` must work. There is no size cap on a plan or a change; split by what can ship on its own.
- These rules constrain PR content, not commit structure. Humans may commit on any branch; number and order of commits do not matter.
- Wherever a procedure says to run the checks, choose them yourself instead of running all of `make test`. The checks start new containers from the dev images, which every branch shares. The containers mount the working tree's code and config, and the images hold the rest, such as the installed dependencies and the Node version, which a dependency manifest or lockfile, a Dockerfile, `frontend/.node-version`, and `scripts/build.sh` decide. Before running any check, run `make build-dev` if the branch changed one of those files since the images were built, or if the images may have been built on another branch, such as at the start of a session. Then run, with `make test ONLY=<checks>`, each check whose result a file that the branch changed since that check last passed on it can affect, and none when no changed file affects any check. A file affects a check when the check reads it, runs it, or runs with it, such as the code a test runs, a tool's config, `compose.dev.yaml`, `scripts/dev/test.sh`, or one of the files above, which affects every check that runs in an image it decides; read `scripts/dev/test.sh` and the config of each tool it runs to see which files those are. A check that no changed file affects gives the same result as on `main`. When you cannot tell whether a changed file affects a check, run the check. The checks pass when each one you ran exits without an error and, if you ran the scenario check, it reports no scenario without a test or a `tests/manual/` section. `main` never has such a scenario, so every one comes from the branch. A plan's branch before its implementation is the exception: its new scenarios get their tests in the implementation. Warnings from other tools, such as a library's deprecation warning in pytest, do not count. Locally, the scenario check reports a scenario that has neither a test nor a `tests/manual/` section only as a warning (see `references/spec-conventions.md`), so a passing exit code does not prove that every scenario has one.
- Write a PR body for the user, who reads it to decide whether to merge and what to do after merging. Write a sentence only if the user, without it, could decide or act differently. So a PR body leaves out:
  - What the diff or CI already shows, such as which files changed, how a test works, what each test covers, and how many tests pass.
  - How the work went, such as how a problem was found, what an early judgment was, and which tools you used.
  - A section of its template that would hold nothing.
- Run every manual check you can before a PR leaves draft, or before a trivial edit's PR opens. A PR body says nothing about a check you ran and that passed. Its manual checklist lists only the checks you could not run, such as ones that need a real device, the user's own account, or a real payment, each with the reason under it, so the user sees what is left to do. When you can run a check only through other steps than its own, such as resizing an iframe instead of the browser window, it counts as passed only if those steps would catch every problem that its own steps would. Otherwise, list it as a check you could not run, with the reason that the steps you could run might miss a problem.
- Assign every PR you open to the user who directed the work: `gh pr create --assignee @me`, which resolves to the account `gh` is logged in as. If `gh` is logged in as a bot or someone other than that user, ask the user who to assign.
- Every time you push new content to a branch that has an open PR, check whether the PR title and description still match the branch's latest state, and update them if they do not. While the PR is a draft, its description holds only the draft body that the procedure gives, plus what another rule adds to it, such as the link to a plan's approval commit or the list of plans that a PR editing this skill gives.
- Right before every update to a PR title or description, fetch the current version from GitHub (`gh pr view <number> --json title,body`) and apply your edits on top of it, no matter how well you remember what you last wrote. Other people may be editing the same PR at the same time.
- When work changes anything a legal page describes, such as the data Taigu records, how long Taigu keeps it, or the paid plans, the same PR updates each affected legal page, and the user agrees to the new text before any code is written: a plan gives the text in "做法要點", and a change in its "做法". The specs do not describe the legal pages' text, so nothing else would flag a page as outdated.
- Never edit positioning, target users, scope, or non-goals in `product.md`, or `ui-guidelines.md`, unless the user explicitly asks.
- If a plan or a change would conflict with the positioning, target users, scope, or non-goals in `product.md`, or with `ui-guidelines.md`, stop and tell the user.
- A glossary term that the positioning, target users, scope, or non-goals use enters the glossary together with that text. Any other glossary addition or change is a spec change on the branch of a plan or a change.
- When an edit to this skill or its templates changes what a plan must contain or which reviews a plan must pass, list every plan in an open PR in that PR's description, each with the user's decision: bring it up to the new rules, or keep it as written. Bring a plan up to date on its own branch as `references/plan.md` describes for revising a plan, which sends an approved plan back to the user for approval. If the plan has never passed a review that the new rules require, run that review as it runs for a new plan, not only on the revised parts.
- Language: specs, plans, roadmap, PR descriptions and `tests/manual/` are written in Traditional Chinese (Taiwan usage). PR titles, filenames, frontmatter keys and values, requirement IDs, scenario IDs, branch names and Mermaid node IDs are English.
