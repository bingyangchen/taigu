# Plan

A plan and its implementation share one branch, `plan/NNNN-slug`, and one PR. The plan stage writes the plan file and edits the specs on the plan's branch, so the specs show the change as it will read on `main`, and reviewers read the change as a diff instead of a description of edits. The implementation stage, run later by an agent that did not write the plan (see `references/implement.md`), adds the code to the same branch and PR. The plan file lives only on that branch until the PR merges, at which point it is already archived as `done`.

## Plan Statuses

For `draft`, `approved`, and `done`, the plan's frontmatter `status` is the source of truth. Change statuses only through the procedures in this file and in `references/implement.md`.

<!-- prettier-ignore -->
| Status | Where it is represented |
| --- | --- |
| `unplanned` | A roadmap stage or subsection only; no plan file exists |
| `draft` | `status: draft` in the plan file on the plan's branch; the PR, if open, is a GitHub draft |
| `approved` | `status: approved` in the plan file on the plan's branch. The commit that sets it is the approval commit, which the PR body links. Implementation commits after it do not change the status |
| `done` | An archived plan file with `status: done`, which reaches `main` when the PR merges |
| `abandoned` | A closed PR; nothing reaches `main` |

## Writing a Plan

1. Read the documents and agree the path:
   - Read `product.md`, `architecture.md`, every affected spec, `roadmap.md`, and the output of `gh pr list --state open`, including the issues and improvements that open PRs record in the "已知問題" and "技術改善" of `roadmap.md` on their branches. If the plan adds or changes a screen or UI copy, read `ui-guidelines.md` too.
   - Unless the user asked for a plan, agree the path with the user first, as "Choosing a Path" in `SKILL.md` describes.
   - Then, if a capability that the plan changes has no spec on `main`, stop and tell the user: the plan edits that spec's requirements, so backfill the capability first (see `references/backfill.md`) and continue once the backfill PR merges.
2. Pick the ID:
   - Take the highest `NNNN` across `docs/plans/**/*.md` on `main` and the titles of all PRs, open or closed (`gh pr list --state all --limit 1000`), whether titled `[NNNN]` or the older `[plan NNNN]` and `[impl NNNN]`, then add 1.
   - Closed PRs count because an abandoned plan leaves nothing on `main`, and reusing its number would make its PR and a later plan share one ID.
   - If two plans end up with the same ID, the one merged later renumbers: its branch name, plan file name and `id`, PR title, and the links and archived-plan paths in the rationales it wrote.
3. Create branch `plan/NNNN-slug` from up-to-date `main`, and copy `templates/plan.md` to `docs/plans/NNNN-slug.md`.
4. Settle the open questions, as "Settling Open Questions" in `SKILL.md` describes. Write each answer into the plan file as soon as the user gives it, so a compacted conversation cannot lose it: a choice that step 5 lets "決策" hold goes there, and any other answer, including the outcome of any other choice, into the section of the plan it belongs to, such as "範圍". An answer that belongs in the specs or a draft moves there when step 5 or step 6 writes them.
5. Fill in the plan. Write it for an implementer in a new session, who reads the plan, the branch's changes, the code, and the documents on `main`, but not this conversation:
   - The frontmatter:
     - `specs` lists every spec file the branch changes.
     - `depends_on` lists plan IDs that must be `done` first.
   - "目標" states, in one paragraph, what users or the system can do once the plan is done. Leave how screens look and the details of rules to "範圍" and the specs, because step 9 uses this paragraph as the PR body, where those details would duplicate the rules.
   - "範圍" lists what the implementation will do, as items directly under its heading, and then, under the subheading 「刻意不做的事」, what the plan deliberately leaves out; when the plan leaves nothing out, omit that subheading. "範圍" does not list what this branch already contains when the plan is approved, such as the spec edits, the drafts, the roadmap edits, and edits to skills.
   - If the plan includes a change that the `product-designer` skill drafts (a significant feature, UI change, or layout change), make the draft as that skill describes, add it to this branch, and list it in "設計稿". The draft shows the layout, the states, and the copy, but every rule that `references/spec-conventions.md` lets a spec hold still goes in the specs, because tests and reviews check the specs; the draft alone settles the other details of the screen. Keep the draft and the specs consistent.
   - "決策" records each choice whose rationale step 6 writes, as "Rationales" in `references/spec-conventions.md` decides, with its options, trade-offs, and conclusion, so that rationale can link to the full discussion. The user makes each such choice, while settling the open questions or later through "還沒定案的問題", except one that the documents or best practice decide, such as a departure from a 預設 rule of `ui-guidelines.md` that best practice calls for: you settle that one, and the user approves it with the plan. Any other choice is not a decision: its outcome goes where step 4 puts any other answer. When no choice qualifies, the section reads 「無」.
   - "做法要點" holds the following, and no step-by-step implementation list; when the plan has none of them, it reads 「無」:
     - What the user must know before approving: architecture impact, and risky or hard-to-reverse operations (data migration, breaking API changes, deploy order between the frontend and the API server). Write only the ones the plan has, and leave out statements that one does not apply, such as 「沒有架構上的影響」 or 「前後端可以任意順序部署」: a risky operation that "做法要點" does not name is one the plan does not make.
     - What the implementation needs that only this conversation records and that the specs do not hold, such as a constraint the user stated, or behavior of a library, a browser, or an outside service that you tested while planning.
     - Each legal page that the plan makes outdated, with the new text, as `SKILL.md` requires.
   - "還沒定案的問題" holds each question that comes up after step 4. It must read 「無」 before asking the user to approve: ask the user each question there, and write each answer where step 4 says.
6. Edit the specs on this branch so they read as they will once the plan is done: requirements, scenarios, rationales, glossary rows, diagrams, and `architecture.md` sections, following `references/spec-conventions.md`. Update `roadmap.md` on this branch too, as "Updating the Roadmap for a Plan or a Change" in `references/roadmap-conventions.md` describes, so the plan leaves no roadmap edit to the implementation.
   - Write the rationale of each "決策" entry where `references/spec-conventions.md` places the decision, next to what it explains; a rationale that belongs in a code comment is written by the implementation. Its link to the archived plan opens only after the implementation archives the plan.
   - Leave the code, the tests, and the steps in `tests/manual/` to the implementation, which also updates the steps and the tests' assertions.
   - Tests and `tests/manual/` sections that name an existing scenario are the one exception, because the scenario check matches them to the specs and would stop the branch from being pushed:
     - When the branch renames a scenario, rename its `tests/manual/` heading.
     - When it removes a scenario, or renumbers one because its requirement moves to a split-off spec, remove or rename every test mark and `tests/manual/` section that names it.
7. Run the spec review (see `references/review.md`) with the branch's changes under `docs/specs/` as the changes. Its inputs are the plan file, those changes, and the drafts the plan lists in "設計稿". Handle the findings as "Handling Findings" in `references/review.md` describes for a plan.
8. If `main` has moved since the branch left it, merge `main` into the branch (never rebase; see `references/implement.md`) and resolve any conflict in a spec file as a revision of the plan, so the user approves specs that agree with `main`.
9. Tell the user the plan is ready and wait. When the user instructs a push, commit, push, and open the PR as a GitHub draft (`gh pr create --draft`):
   - Title: `[NNNN] <English title>`.
   - Body: the plan's "目標" paragraph. Do not link the plan file: the PR's changed files already show it, and GitHub does not resolve relative links in PR descriptions.

   The PR stays a draft until the implementation is done (see `references/spec-conventions.md` for what CI checks while it is a draft). Then wait for the user to approve the plan.

10. When the user approves the plan in the conversation:
    - Commit every other change on the branch first, if any remains. Then set `status: approved` in the plan file, commit only that change as `Approve plan NNNN`, and push, which the approval itself authorizes. That commit is the approval commit, which the implementation and its review compare against.
    - Put this line in the PR body, after the "目標" paragraph: `核准的 plan：[plan NNNN](https://github.com/bingyangchen/taigu/blob/<approval commit>/docs/plans/NNNN-slug.md)`.
    - Then stop: tell the user to run `/sdd implement NNNN` in a new session.

    GitHub does not let a PR's author approve it, so the user's words in the conversation are the approval, not a GitHub review or a PR comment.

## Revising a Plan

How to revise a plan depends on whether its implementation has started, that is, whether a commit after the approval commit, other than a merge of `main`, changes any file outside `docs/plans/`, `docs/specs/`, `design/`, and `tests/manual/` beyond renaming or removing the scenario IDs that tests name:

- Before the implementation starts, edit the plan and the specs on its branch. If the plan is approved, set `status: draft` first. Run the spec review with the revised parts as the changes, then get the user's approval again as step 10 describes, which records a new approval commit and replaces the link in the PR body.
- Once the implementation has started, revise the plan through step 3 of `references/implement.md`.

## Abandoning a Plan

1. List every open PR whose plan names NNNN in `depends_on`. If there are any, tell the user and wait for a decision on each: revise it on its branch as "Revising a Plan" describes, or abandon it too.
2. Close the plan's PR with a comment stating why, and which plan replaces it if any. Nothing on the branch has reached `main`, so no other file changes, except one case: if the branch records issues in "已知問題" or improvements in "技術改善" of `roadmap.md` that the plan does not finish, such as issues that a review found, ask the user whether to carry them to `main` through a trivial PR before closing, because closing the PR drops them.
3. If the branch exists locally or on `origin`, tell the user and let them decide whether to delete it; never delete it yourself.
