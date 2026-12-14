# Spec Conventions

These conventions cover the capability specs, `architecture.md`, the code comments that record a technical decision, constraint, or mechanism that code must keep, or tested behavior, the tests that name scenarios, and `tests/manual/`. The requirement format is in `templates/spec.md`.

## Files and IDs

- One spec file per product capability that a user would recognize (`trade-records.md`, `billing.md`), not per page or technical module. Split a file into smaller capabilities when it grows too large.
- A new spec file gets a row in the capability map of `architecture.md` that links it.
- The frontmatter declares `prefix` (for example `TRADE`), and every requirement in the file uses it. Never change it, even if the file is renamed, so existing IDs stay valid. A new spec file, including one split from another, declares a prefix that no spec on `main` and no spec change of an open PR uses. Splitting a file also does the following:
  - Renumber the requirements moved into it under that prefix in their order in the new file, and number each one's scenarios from 1.
  - In the same PR, rename the matching scenario IDs in tests and `tests/manual/` sections, and every reference to the old IDs in specs and in the plans and specs of open PRs.
- Requirement IDs are `<PREFIX>-R<n>`.
- A new requirement or scenario takes one more than the largest number its prefix or requirement has in `docs/specs/` on `main` and in the spec changes of every open PR, for example `grep -rhoE 'TRADE-R9\.[0-9]+' docs/specs` on `main`, plus the same grep over the diff of each open PR that changes `docs/specs/`. Open PRs count because a plan or a change claims its numbers on its branch before they reach `main`.
- Scenario IDs are `<requirement ID>.<n>` and start the scenario's line, followed by the scenario's name, as in `- TRADE-R8.11 在手機上刪除紀錄`. Plans, PR bodies, tests, and `tests/manual/` refer to a scenario by its ID, so a grep for the ID from any of them finds the scenario. Number a new requirement's scenarios from 1 in order. A scenario added to an existing requirement takes the next number as above, wherever it goes in the list.
- The requirement and scenario IDs that a branch adds are not final until its PR merges: whenever the branch adds or removes one, renumber the IDs it added so they have no gaps:
  - In a new spec or under a new requirement, they run from 1 in list order.
  - Elsewhere, they start at one more than the largest number that `docs/specs/` on `main` and the other open PRs have for that prefix or requirement.

  Update every reference to them at the same time, in the plan, the specs, tests, and `tests/manual/` on the branch. If two branches still claim the same ID before either reaches a spec on `main`, the later of the two to merge renumbers its own IDs, along with every reference to them on its branch.

- Once an ID is in a spec on `main`, never renumber it, even while a branch modifies it, except when its requirement moves to a split-off spec: a scenario keeps its ID when its content changes, and a removed scenario leaves a gap, so a test that names an ID keeps pointing at the scenario it was written for.

## Who Does What

Name the component that does each thing. When spec text says what the system does, such as accepting or rejecting a request, recording, computing, or deleting data, fetching from an outside service, or deciding where to send the user, the subject is one of these:

- `前端`: the React app in `frontend/`.
- `後端`: the Django service in `api-server/` together with the cron jobs that scheduler runs, which are its management commands.

When both components take part, give each part its own subject. The reason: where a rule runs decides whether it holds for a request sent from outside the frontend, what happens when one side fails, and which test level can verify it, and `Taigu` as the subject hides all three. The following words have narrower uses:

- A sentence about what the screen shows, such as 「畫面換到登入頁」, needs no subject, because only the frontend draws screens.
- `api-server` is only the name of the service, always in backticks: its container, its directory, the service diagram in `architecture.md`, and text that has to tell it apart from scheduler, such as deployment. The same goes for `frontend`.
- `Taigu` is only the product's name: what the user opens, uses, or holds an account in, and its pages and URLs. It is never the subject that does something or has a state; write the state itself, as in 「這檔股票還沒有價格」.
- `瀏覽器` is only the user's browser: what the user does with it, what the browser itself does, such as keeping an HTTP-only cookie that the frontend's JavaScript cannot read, and the browser that a login or locally stored data belongs to.
- `伺服器` and `系統` are not used for either component.

The rule covers the specs, `architecture.md`, a plan's "做法要點", a change's "做法", `roadmap.md`, and `tests/manual/`. The positioning, target users, scope, and non-goals in `product.md`, `ui-guidelines.md`, and "功能願景" in `roadmap.md` describe the intended product, where the split between the components may not be decided yet, so they may use `Taigu` as the subject.

## What a Spec Holds

- A spec holds only the rules that do at least one of the following, because tests and reviews check every rule a spec holds, and each extra detail becomes one more scenario to test and one more gap for the next review:
  - Decides what is stored, or a number the screen shows, such as an amount or a share count.
  - Blocks or allows an action, or decides which screen the user ends up on.
  - Keeps the user from losing what they entered or from saving a wrong record, such as Enter submitting a half-filled form.
  - Carries out a decision that the spec records as a rationale, such as one from a plan's "決策".
  - Records an exception to a 預設 rule of `ui-guidelines.md`, which that file requires the capability's spec to record.

  Leave every other detail of a screen to the draft and the code: which element has focus, keyboard behavior inside one control that follows the platform's convention, whether an input ignores a keystroke or shows an error for it, placeholder and empty-state copy, which fields a hint or summary lists and in what order, and what a small viewport hides. A detail on this list that also does one of the things above stays in the spec, such as an ignored keystroke that turns 1.5 into 15, or a delete action that a phone screen hides. A rule that `ui-guidelines.md` already states, such as moving focus to the first field with an error, is not written again either.

- When the rules, or a glossary row in `product.md` that they use, need a name for a set of records that no screen names, such as every security the backend knows of, name its table, as in `` `security` table ``, instead of coining a glossary term for it, because a reader would otherwise have to learn that the term means that table. The table's columns and other implementation details stay in the code.
- Give a boundary of a rule its own scenario only where an implementation could plausibly get that boundary wrong, such as where a running total drops below zero or how an amount is rounded. A boundary that mirrors one that already has a scenario, such as the lower limit of a range whose upper limit has one, gets no scenario.
- Write no scenario that another scenario already covers: one that takes the same branch of the rule as an existing scenario, or one whose 動作 and 結果 another scenario contains with one more step or condition on the same path. For example, saving the name 「小明」 adds nothing beside saving 「 小明 」 and seeing 「小明」, and a page that loads once the network is back adds nothing beside one that still loads after the first request fails. Keep the scenario that checks more.
- Every requirement has at least one scenario. A scenario's 前提 and 結果 name only what the spec holds, such as a list with no records rather than the list's empty-state copy. When you remove a rule or a scenario, search the other specs and `tests/manual/` for text that quotes or cites it.
- State each rule in one place: the requirement whose topic it is, which also holds the scenarios that test it. Anywhere else, including other specs and `architecture.md`, cite it by ID in one clause, without restating its conditions and details or narrowing it to some of its cases. A requirement that cites another requirement or a section of `ui-guidelines.md` gets no scenario for the cited rule, even where that rule applies to its own screen. A test written for the citing requirement that checks the cited rule there carries a scenario ID only if it asserts all or part of the 結果 of a scenario of the requirement that states the rule; "Verifying Scenarios" says when the rest needs a manual check. A spec's opening summary, a glossary definition, and a flowchart or state diagram may describe a rule in general terms, but leave its conditions and details to the requirement. The positioning, target users, scope, and non-goals in `product.md`, and `ui-guidelines.md`, describe the intended product, so what they state does not count as a restatement.
- Draw a Mermaid diagram wherever it clearly makes the rules easier for a person to understand, however few conditions they have, for example: states that change into one another (`stateDiagram-v2`), a decision with several branches (`flowchart`), or the order of requests between the frontend, the backend, and outside services (`sequenceDiagram`). Put the diagram before the rules it summarizes, name its states, branches, and steps with the terms the spec defines, and write under it, in a sentence, whatever it leaves out. The rules and scenarios stay in text, because tests and `tests/manual/` sections refer to them by ID; the diagram describes the rules in general terms, as the previous item allows.
- Specs never defer work. When a plan leaves an issue for a later stage, record it in that stage's line in `roadmap.md`, as `references/roadmap-conventions.md` describes. A cost written in a rationale reads as accepted, so a later plan that removes it would have to treat that as reversing a decision.
- A technical decision, constraint, or mechanism that code must keep is recorded where everyone who must keep it will read it, including whoever writes code that does not exist yet:
  - In a comment beside the code, when only existing code must keep it and every change to that code passes through one place: the one file it is about, or the state or constant that the files share. The comment goes away with the code. A rationale there is plain comment text with the code it explains, and one that comes from a plan ends with the archived plan's path. Code that states the contract itself, such as one shared constant, needs no comment for it.
  - Otherwise in `architecture.md`, for example the shape of the system, such as its services, its deployment, and its data model, where the data model records what the models do not show, such as a field's unit, what a value means, which job writes or deletes a table's rows, and a rule that every new table follows; a mechanism that spans layers or services, such as holdings computed both in the frontend and in the backend; a rule that code not written yet must follow, such as a marker every new page or field sets; and a decision about a file that cannot hold a comment, such as a JSON config.

  A behavior decision stays in its capability spec, wherever its code is. `architecture.md` also holds the capability map, which lists each capability's URLs and the spec that describes it, because which spec covers a page cannot be read from the code. It restates a command, config value, or identifier from the code only as context for one of its records.
- Tested behavior of a browser or an outside service is recorded only beside the decision, constraint, or mechanism that rests on it, wherever that is recorded, as its result and where it was seen: the browser and its version, or the outside service and its environment, so a reader can tell when to test it again. A check that something works, and the date, steps, and measurements of a test, are not recorded, except a number that explains a threshold in the code. Behavior not tested yet goes in `roadmap.md` when users would hit it in normal use.

## Rationales

- Write a rationale only where a future agent reading the text would plausibly propose a rejected option again, or take the choice for a mistake and fix it, such as two related rules that treat similar cases differently, or a choice that overrides a framework's default. Every rationale is one more paragraph that a reader goes through to find the decisions that matter. So write none in either of these cases:
  - The choice is what anyone would think of first, such as disabling a button while its request runs, computing a derived value when it is read instead of storing it, or following a framework's default.
  - Every rejected option is clearly worse than the choice to a reader who does not know the discussion behind it, such as a shared axis for two indexes whose values differ by two orders of magnitude.

  A choice that departs from a 預設 rule of `ui-guidelines.md` always gets a rationale: that file asks for a concrete reason for every departure, and without it a later agent reads the exception as a screen that breaks the rule.
- Write the reason for the chosen option and, for each rejected option, the facts that rule it out, so a future agent does not propose it again. Leave out what mattered only while deciding: the option-by-option comparison, research notes, and anything the reader can infer from the choice itself. Behavior trade-offs go in the capability spec; technical trade-offs go with the decision, where "What a Spec Holds" places it.
- Write every rationale, in capability specs and `architecture.md` alike, as a blockquote that starts with `> 設計理由：`, so readers recognize it at a glance and one grep finds them all. Such a rationale that comes from a plan ends with `完整討論見 [NNNN](../plans/archive/NNNN-slug.md)。`; a rationale recorded without a plan, such as one that a change writes, ends with its last reason. Each rationale covers one decision and follows the paragraph, table, or heading it explains, so the reader knows what it is about before reading it. Never stack rationales back to back: when several would end up adjacent, give each its own subsection under a heading that names what it explains.

## Verifying Scenarios

- A scenario is verified at one or more of these levels:
  - `unit`: a pytest test under an `api-server` app's `tests/unit/` or under `scheduler/tests/unit/`, or a frontend Vitest test under `frontend/src/`.
  - `integration`: a pytest test under `tests/integration/`, which calls outside services and which CI does not run.
  - `手動`: a section in `tests/manual/`.

  Use an automated test whenever one can assert the scenario's 結果, and a manual check only for what no automated test here can assert, such as touch gestures, a real device, or the PWA; the code review checks this choice. Frontend Vitest tests run in Docker through `make test` and CI; the scenario checker reads both backend and frontend tests. The repo has no E2E test setup; a plan that needs E2E tests proposes it as a decision.

- A backend test that carries out a scenario takes the `scenario` mark with literal IDs, as in `@pytest.mark.scenario("TRADE-R8.1")` or `@pytest.mark.scenario("BILL-R2.1", "BILL-R2.2")`.
- For frontend scenario tests (for example, `frontend/src/example.test.tsx`), call `test` or `it` directly at module scope or inside an inline `describe` callback. Use an inline test callback and a literal title starting with `[ID]` or `[ID, ID]`, followed by the test name, as in `test("[MKT-R22.2] selects the earlier quote", () => { ... })`. With `test.each` or `describe.each`, keep IDs in the literal test title.
- The scenario checker rejects Vitest `.only` tests and suites.
- When a frontend test covers only part of a scenario's result, keep a manual check for the rest.
- Every scenario that needs a manual check, alone or on top of automated tests, has a section in the file of `tests/manual/` named after its spec, headed `## <scenario ID> <scenario name>`. The section states why the check is manual, then gives the steps and the expected result. Setup that every section of a file shares goes before its first section, without a `##` heading of its own. When a scenario changes or is removed, update or remove its section in the same PR.

## The Scenario Check

`make check-scenarios`, which `make test` and CI run, reads only the specs, the tests, `tests/manual/`, and `docs/plans/`, and runs the checker in `scripts/sdd/` together with that checker's own tests. It fails when any of these holds:

- A requirement has no scenario.
- A scenario has neither a test nor a `tests/manual/` section.
- A test or a section names an ID that no spec has.
- A section's name or file does not match its scenario.
- A scenario line, a `scenario` mark, or a section heading breaks the formats above.
- A scenario ID is used twice, or a requirement ID is used twice in one spec.
- A code block in a spec or a `tests/manual/` file never closes.

How strict the check is depends on where it runs:

- Locally, through `make test` and `make check-scenarios`, and on a draft PR in CI, a scenario with neither a test nor a section is only a warning, and a plan still in `docs/plans/` is accepted, so the scenario check exits without an error while a branch's work is unfinished, such as a plan's branch before its implementation, or a change's branch that was pushed for the doc review of its spec edits before its tests exist.
- Once a PR is ready for review, CI makes the first a failure again, and also fails while any plan is still in `docs/plans/`.

Two things keep a plan's PR from merging before its implementation archives the plan:

- The PR stays a GitHub draft until then.
- The ruleset of `main` requires the scenario check to pass.
