# Roadmap Conventions

`roadmap.md` has three sections:

- "功能願景" holds one subsection per unfinished feature that adds capabilities.
- "已知問題" holds one subsection per unfinished group of fixes that only fix behavior `main` already has, such as spec gaps, wrong behaviors, and screens or copy that break `ui-guidelines.md`.
- "技術改善" holds one subsection per unfinished group of work that neither adds a capability nor fixes a wrong behavior, such as dev tooling, tests, dependencies, API design, and refactors of the code or the specs.

A plan belongs to one stage of a feature, or to one known-issue or technical-improvement subsection. A plan that only changes behavior a stage already delivered, without adding a capability, belongs to that stage, as a plan that reverses one of the stage's design decisions does.

## Dependencies

The roadmap records only dependencies on work that is not done, and only where a reader needs them:

- The stages of a feature are a numbered list, which means each stage depends on the one before it.
- When a feature's stages do not form one chain, such as when a stage depends on several stages, or several stages depend only on the same stage, draw one Mermaid graph in the feature's subsection, before the list. Draw nothing for a feature whose stages form one chain.
- When a subsection or stage depends on another subsection or a stage of another feature, write one sentence in the dependent one that names what it waits for and links its subsection, such as `要等[訂閱流程修正](#訂閱流程修正)完成。`. When the work it waits for is done, remove the sentence.

A stage graph looks like this:

````markdown
```mermaid
flowchart TD
  usage_recording("記錄使用情況<br/>已完成"):::done
  admin_console("後台<br/>已完成"):::done
  issue_report_notification("問題回報通知<br/>未規劃"):::unplanned
  per_platform_stats("依平台分開的統計<br/>未規劃"):::unplanned
  usage_recording --> admin_console
  admin_console --> issue_report_notification
  admin_console --> per_platform_stats
  classDef done fill:#4f726280,stroke:#4f726280
  classDef unplanned fill:none,stroke:#9a978f,stroke-dasharray:3 3
```
````

- Use `flowchart TD`, with one node per stage of the feature and nothing else.
- Node IDs are snake_case names of the stages.
- Use rounded nodes, `("...")`, never square `["..."]`.
- Labels read `<stage name><br/><status>`: the status as text as well as color, `已完成` or `未規劃`. Labels carry no plan numbers; the stage list links each plan.
- Copy the two `classDef` lines above verbatim; do not change colors or add classes. They are tuned for both GitHub light and dark themes; the `done` fill is half-transparent so it shows as a muted green on either background, and its stroke matches its fill.
- `A --> B` means B depends on A.
- Draw only direct dependencies: leave out `A --> C` when another path already leads from A to C, as in `A --> B --> C`. After any change to the graph, remove the edges this rule leaves out.
- Keep the graph in step with the stage list. When the stages come to form one chain, remove the graph.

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

- A plan's branch, as step 6 of `references/plan.md` requires, does the following:
  - Links the plan, at its archive path `archive/NNNN-slug.md`, from the stage or subsection it belongs to, adding the stage or subsection if it does not exist, because the implementation archives the plan in the same PR.
  - Records each dependency in `depends_on` on work that is not done, as "Dependencies" describes.
  - If the plan finishes its stage, marks the stage `（已完成）`, and updates the feature's graph if it has one. If that was the feature's last stage, removes the subsection instead.
  - In a known-issue or technical-improvement subsection of its own, replaces the issues it fixed or the improvements it finished with a sentence that summarizes the work and links the archived plan. If no issue or improvement remains, it removes the subsection instead.
  - Removes the issues it fixed and the improvements it finished from other known-issue and technical-improvement subsections.
- Any other PR, a change or a trivial one, removes each issue it fixed and each improvement it finished from the known-issue and technical-improvement subsections, and removes a subsection when its last issue or improvement is gone.
- When a stage or subsection is done or removed, remove the dependency sentences that link it.
