# Roadmap Conventions

`roadmap.md` has four sections:

- "總覽" holds one Mermaid graph for the whole project.
- "功能願景" holds one subsection per unfinished feature that adds capabilities.
- "已知問題" holds one subsection per unfinished node that only fixes behavior `main` already has, such as spec gaps, wrong behaviors, and screens or copy that break `ui-guidelines.md`.
- "技術改善" holds one subsection per unfinished node that neither adds a capability nor fixes a wrong behavior, such as dev tooling, tests, dependencies, API design, and refactors of the code or the specs.

````markdown
```mermaid
flowchart TD
  login("帳號登入<br/>已完成"):::done
  subscription("訂閱付款<br/>未規劃"):::unplanned
  multi_account("OAuth 綁定多帳號<br/>未規劃"):::unplanned
  login --> subscription --> multi_account
  classDef done fill:#4f726280,stroke:#4f726280
  classDef unplanned fill:none,stroke:#9a978f,stroke-dasharray:3 3
```
````

## The Graph

- Use `flowchart TD`. Do not group nodes into subgraphs, because a plan can span several features.
- A node stands for one stage of a feature and for every plan that works on that stage. A plan that only changes behavior the stage already delivered, without adding a capability, joins that stage's node instead of getting its own, as a plan that reverses one of the stage's design decisions does.
- Node IDs: a snake_case ID that names the stage, chosen when the node is added and kept when plans join it; a snake_case feature ID, with class `done`, for a collapsed finished feature.
- Use rounded nodes, `("...")`, never square `["..."]`.
- Labels read `<name><br/><status>`: the stage or feature name, then the status as text as well as color: `已完成` or `未規劃`. Labels carry no plan numbers, because a node can stand for several plans; the node's subsection links each plan.
- A node is `未規劃` until the stage's work is done, and `已完成` after that.
- Copy the two `classDef` lines above verbatim; do not change colors or add classes. They are tuned for both GitHub light and dark themes; the `done` fill is half-transparent so it shows as a muted green on either background, and its stroke matches its fill. `done` recedes to a muted fill, and `unplanned` stays a dashed outline.
- `A --> B` means B depends on A.
- Draw only direct dependencies: leave out `A --> C` when another path already leads from A to C, as in `A --> B --> C`. That path already implies the order, and the extra edge only adds crossings. After any change to the graph, remove the edges this rule leaves out.
- Features built before this workflow get no node: they have no plan to link. Add a node for one only when a plan depends on a stage of it that is not done.
- Keep `done` nodes until their feature is collapsed.
- If the graph becomes hard to read, collapse each finished feature into one node in a trivial PR. The collapsed node takes over every edge between the feature's nodes and nodes outside the feature.

## Vision, Known Issues, and Technical Improvements

- A vision subsection states the feature's goal and scope, then lists its stages in order. It follows these rules:
  - Link every plan of each stage: a stage with one plan links its name, and a stage with several plans names each one after the stage name, as in `年繳方案（[plan 0005](archive/0005-annual-billing.md)、[plan 0006](archive/0006-annual-billing-refund.md)）`.
  - If the feature has only one stage, skip the list: describe the stage in the same paragraph and put its plan link there.
  - Keep it at the level of goals and stages; details belong in the stage's plan when it is written.
  - Decisions the user has already made for an unplanned stage may be recorded in that stage's line, one sentence each, so they survive until the stage's plan is written.
  - An issue that a plan leaves for a later stage goes in that stage's line, as a short paragraph stating the situation and what the stage must decide.
  - Remove the subsection when every stage is done.
- A known-issue subsection states in one sentence what its fixes achieve, then lists each issue as a short paragraph stating the situation and the intended result. It follows these rules:
  - A spec gap on `main`, or a wrong behavior that a backfill left out of a spec, that the user decided to fix later goes in the most related `unplanned` subsection of "已知問題"; if none fits, add an `unplanned` node and its subsection.
  - Remove the subsection when the node's work is done.
- A technical-improvement subsection states in one sentence what its improvements achieve, then lists each improvement as a short paragraph stating the current situation and the intended result. If the node has only one improvement, skip the list: write the goal sentence and the improvement as one paragraph. It follows these rules:
  - Work that neither adds a capability nor fixes a wrong behavior, that the user decided to do later, goes in the most related `unplanned` subsection of "技術改善"; if none fits, add an `unplanned` node and its subsection.
  - Remove the subsection when the node's work is done.
- When a stage is renamed, split, or removed, update every reference to its name in `docs/specs/` in the same PR.

## Updating the Roadmap for a Plan or a Change

The roadmap on `main` changes only when the work merges: a plan or a change in an open PR updates `roadmap.md` on its own branch. A plan updates it in the plan stage, together with the specs, so the user approves the roadmap edits with the plan; a change updates it together with its code.

- A plan's branch, as step 6 of `references/plan.md` requires, does the following:
  - Adds the plan to the node that its `roadmap` field names, adding the node if it does not exist, and links the plan at its archive path `archive/NNNN-slug.md` from the node's subsection, because the implementation archives the plan in the same PR.
  - Adds edges from `depends_on`, except those "The Graph" leaves out.
  - Marks the node `已完成` if the plan finishes the stage.
  - In a known-issue or technical-improvement subsection of its own node, replaces the issues it fixed or the improvements it finished with a sentence that summarizes the work and links the archived plan. If no issue or improvement remains, it marks the node `已完成` and removes the subsection instead.
  - Removes the issues it fixed and the improvements it finished from other nodes' known-issue and technical-improvement subsections.
- Any other PR, a change or a trivial one, removes each issue it fixed and each improvement it finished from the known-issue and technical-improvement subsections. When it removes the last issue or improvement of a subsection, the node's work is done:
  - If the subsection links a plan whose `roadmap` field names this node, mark the node `已完成` and remove the subsection.
  - Otherwise, remove the node and its subsection.
- When removing a node, re-link the edges before and after it.
