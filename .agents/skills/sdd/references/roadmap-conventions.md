# Roadmap Conventions

`roadmap.md` has three sections:

- "功能願景" holds one subsection per unfinished feature that adds capabilities.
- "已知問題" holds one subsection per unfinished group of fixes that only fix behavior `main` already has, such as spec gaps, wrong behaviors, and screens or copy that break `ui-guidelines.md`.
- "技術改善" holds one subsection per unfinished group of work that neither adds a capability nor fixes a wrong behavior, such as dev tooling, tests, dependencies, API design, and refactors of the code or the specs.

A plan belongs to one stage of a feature, or to one known-issue or technical-improvement subsection. A plan that only changes behavior a stage already delivered, without adding a capability, belongs to that stage, as a plan that reverses one of the stage's design decisions does.

## Dependencies

The roadmap records only what work that is not done waits for:

- Each stage of a feature that is not done waits for the closest stage before it in the list that is not done, unless its line says it does not wait for that stage, such as `這個階段不用等問題回報通知完成。`.
- A stage or subsection that waits for work in another subsection says so in one sentence that links that subsection, such as `要等[訂閱流程修正](#訂閱流程修正)完成。`.
- While a stage that is not done waits directly for two or more stages of its feature that are not done, a Mermaid graph before the stage list states the dependencies between the feature's stages, in place of their lines.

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

- Use `flowchart TD`, with one rounded node, `("...")`, per stage that is not done, labeled with the stage name alone and given a snake_case ID that names the stage.
- `A --> B` means B depends on A. Draw only direct dependencies: leave out `A --> C` when another path already leads from A to C.

## Vision, Known Issues, and Technical Improvements

- A vision subsection states the feature's goal and scope, then lists its stages in order. It follows these rules:
  - Link every plan of each stage: a stage with one plan links its name, and a stage with several plans names each one after the stage name, as in `年繳方案（[plan 0005](archive/0005-annual-billing.md)、[plan 0006](archive/0006-annual-billing-refund.md)）`.
  - Mark a stage whose work is done with `（已完成）` after its name and plan links, and keep its line until the subsection is removed.
  - If the feature has only one stage, skip the list: describe the stage in the same paragraph and put its plan link there.
  - Keep it at the level of goals and stages; details belong in the stage's plan when it is written.
  - Decisions the user has already made for an unplanned stage may be recorded in that stage's line, one sentence each, so they survive until the stage's plan is written.
  - An issue that a plan leaves for a later stage goes in that stage's line, as a short paragraph stating the situation and what the stage must decide.
  - Remove the subsection when every stage is done.
- A known-issue subsection states in one sentence what its fixes achieve, then lists each issue as a short paragraph stating the situation and the intended result. It follows these rules:
  - A spec gap on `main`, or a wrong behavior that a backfill left out of a spec, that the user decided to fix later goes in the most related subsection of "已知問題"; if none fits, add a subsection.
  - Remove the subsection when its work is done.
- A technical-improvement subsection states in one sentence what its improvements achieve, then lists each improvement as a short paragraph stating the current situation and the intended result. If the subsection has only one improvement, skip the list: write the goal sentence and the improvement as one paragraph. It follows these rules:
  - Work that neither adds a capability nor fixes a wrong behavior, that the user decided to do later, goes in the most related subsection of "技術改善"; if none fits, add a subsection.
  - Remove the subsection when its work is done.
- When a stage or subsection is renamed, split, or removed, update every reference to its name in `docs/specs/` and every dependency sentence that links it in the same PR.

## Updating the Roadmap for a Plan or a Change

The roadmap on `main` changes only when the work merges: a plan or a change in an open PR updates `roadmap.md` on its own branch. A plan updates it in the plan stage, together with the specs, so the user approves the roadmap edits with the plan; a change updates it together with its code.

- A plan's branch, as step 6 of `references/plan.md` requires, links the plan at its archive path `archive/NNNN-slug.md` from the stage or subsection it belongs to, because the implementation archives the plan in the same PR. It adds that stage or subsection if the roadmap lacks it and the subsection will still hold work that is not done once the plan is done. In a known-issue or technical-improvement subsection of its own, it replaces the issues it fixed or the improvements it finished with a sentence that summarizes the work and links the archived plan, instead of removing them.
- Every PR, a plan, a change, or a trivial one, removes the issues it fixed and the improvements it finished, marks each stage it finished `（已完成）`, and removes each subsection whose work is all done. It removes the work it finished from every graph and dependency sentence.
