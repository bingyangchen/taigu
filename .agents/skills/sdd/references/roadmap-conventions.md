# Roadmap Conventions

`roadmap.md` has three sections:

- "功能願景" holds one subsection per unfinished feature that adds capabilities.
- "已知問題" holds one subsection per unfinished group of fixes that only fix behavior `main` already has, such as spec gaps, wrong behaviors, and screens or copy that break `ui-guidelines.md`.
- "技術改善" holds one subsection per unfinished group of work that neither adds a capability nor fixes a wrong behavior, such as dev tooling, tests, dependencies, API design, and refactors of the code or the specs.

## Dependencies

The roadmap holds only work that is not done, so every dependency it records is between such work:

- Each stage of a feature waits for the stage before it in the list, unless its line says it waits for another earlier stage or for none, such as `這個階段只要等年繳方案完成。` or `這個階段不用等其他階段。`.
- Work that waits for work in another subsection says so in one sentence that links that subsection, such as `要等[訂閱流程修正](#訂閱流程修正)完成。` or `要等[後台](#後台)的依平台分開的統計完成。`.
- A feature has a Mermaid graph before its stage list only while one of its stages waits directly for two or more of its stages. The graph then states the dependencies between the feature's stages, in place of the list order and the exceptions on the stage lines.

````markdown
```mermaid
flowchart TD
  annual_billing("年繳方案")
  billing_history("付款紀錄頁")
  annual_billing_refund("年繳方案的退款")
  annual_billing --> annual_billing_refund
  billing_history --> annual_billing_refund
```
````

- Use `flowchart TD`, with one rounded node, `("...")`, per stage, labeled with the stage name alone and given a snake_case ID that names the stage.
- `A --> B` means B depends on A. Draw only direct dependencies: leave out `A --> C` when another path already leads from A to C.

## Vision, Known Issues, and Technical Improvements

A subsection whose list would hold one stage, issue, or improvement skips the list and writes it, with its plan links, in the same paragraph as the opening sentence.

- A vision subsection states the goal and scope of the feature's remaining stages, then lists them in order. It follows these rules:
  - A stage with one plan links it from the stage name, and a stage with several plans names each one after the stage name, as in `年繳方案（[plan 0005](archive/0005-annual-billing.md)、[plan 0006](archive/0006-annual-billing-proration.md)）`.
  - Keep it at the level of goals and stages; details belong in the stage's plan when it is written.
  - Decisions the user has already made for an unplanned stage may be recorded in that stage's line, one sentence each, so they survive until the stage's plan is written.
  - An issue that a plan leaves for a later stage goes in that stage's line, as a short paragraph stating the situation and what the stage must decide.
- A known-issue subsection states in one sentence what its fixes achieve, then lists each issue as a short paragraph stating the situation and the intended result. A spec gap on `main`, or a wrong behavior that a backfill left out of a spec, that the user decided to fix later goes in the most related subsection of "已知問題"; if none fits, add a subsection.
- A technical-improvement subsection states in one sentence what its improvements achieve, then lists each improvement as a short paragraph stating the current situation and the intended result. Work that neither adds a capability nor fixes a wrong behavior, that the user decided to do later, goes in the most related subsection of "技術改善"; if none fits, add a subsection.
- When a stage or subsection is renamed, split, or removed, update every reference to its name in `docs/specs/` and every dependency sentence and graph that names it, in the same PR.

## Updating the Roadmap for a Plan or a Change

The roadmap on `main` changes only when the work merges: a plan or a change in an open PR updates `roadmap.md` on its own branch. A plan updates it in the plan stage, together with the specs, so the user approves the roadmap edits with the plan; a change updates it together with its code.

- A plan's branch, as step 6 of `references/plan.md` requires, adds the stages and the subsection that its feature still needs once the plan is done, if the roadmap lacks them. If the plan delivers part of a stage, the branch links the plan from that stage at its archive path `archive/NNNN-slug.md`, because the implementation archives the plan in the same PR.
- Every PR, a plan, a change, or a trivial one, removes the work it finished, whether issues, improvements, stages, or the part of a stage it delivered, and removes each subsection that no work remains in. It then makes the list order, the graphs, and the dependency sentences state correctly what the remaining work waits for.
