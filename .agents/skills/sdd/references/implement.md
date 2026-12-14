# Implement <id>

Run this procedure in a session that did not write or revise the plan. The implementation is where gaps in the plan show, and an agent that remembers the planning fills them from that memory instead of from the plan and the specs. If this conversation wrote or revised plan NNNN, stop and tell the user to start a new session.

Preconditions, all of which must hold; otherwise stop and tell the user:

- An open PR whose branch holds `docs/plans/NNNN-*.md` with `status: approved` and whose body links the approval commit.
- No change to `docs/plans/` or `docs/specs/` on the branch after the approval commit except what merges of `main` brought in, unless the implementation already started.
- Every plan in `depends_on` archived as `done` on `main`.

1. Check out the PR's branch. If `main` has moved since the branch left it, merge `main` into the branch; never rebase, because rebasing rewrites the approval commit. Tell the user to use only "Update with merge commit" if GitHub offers to update the branch, for the same reason. A merge conflict in a spec file means `main` and the plan disagree: resolve it as a revision under step 3.
2. Write code against the specs on the branch. Build each screen listed in "設計稿" from its draft as the `product-designer` skill describes.
3. When the plan turns out wrong, the following rules apply. Every change to the plan or the specs after the approval commit is a deviation; step 7 lists the ones the user needs to know about.
   - If it is wrong in a way that changes spec'd behavior, stop and ask the user, laid out like a decision in the plan: options, trade-offs, and your recommendation. Change the plan and the specs on this branch only after the user agrees.
   - Changes that alter no spec'd behavior need no approval, such as an implementation detail, a scenario for a boundary of an existing rule that `references/spec-conventions.md` asks a scenario for, or removing a rule or scenario that `references/spec-conventions.md` keeps out of a spec.
4. Test the branch:
   - Give every scenario that the branch adds or modifies a test or a `tests/manual/` section, choosing the level as `references/spec-conventions.md` describes. A test names the scenario ID as `references/spec-conventions.md` describes, and a `tests/manual/` section has concrete steps against the actual implementation and the expected result taken from the scenario.
   - Update the steps of every existing section whose scenario the branch changed.
   - Run the checks and make them pass, as `SKILL.md` defines.
   - List every `tests/manual/` section whose scenario the implementation could affect, other than the sections that the branch adds or changes.
   - Run every manual check you can, including the sections on that list (start the app with `make start`, open `https://local.taigu.tw`, drive a browser), and fix failures before moving on. If a check fails and you cannot fix it, stop and tell the user.
5. Before the review, make sure the branch contains all of the following, then run the checks again and make them pass:
   - The code, the tests, and the `tests/manual/` sections from step 4.
   - Every deviation, in the specs and the plan.
   - Each decision, constraint, or mechanism that code must keep, or the tested behavior it rests on, that the implementation adds or alters, those in "決策" and "做法要點" included, recorded where and as `references/spec-conventions.md` says, and no record of changed or removed code left out of date.
   - Each legal page that "做法要點" names, with the new text.
   - The plan with `status: done`, moved to `docs/plans/archive/` with `git mv`, and without its "還沒定案的問題" section, which only had to read 「無」 before approval. Once a PR is ready for review, CI fails while any plan is still in `docs/plans/`.
   - `roadmap.md` matching every deviation that changes which roadmap work the plan finishes; the plan stage already made the other roadmap edits, apart from the issues and improvements that a review in this implementation records on this branch, as "Handling Findings" in `references/review.md` describes, which are not deviations.
6. If the branch adds or changes a frontend screen, do not start the doc review or the code review yet. Tell the user which screens changed, with their URLs on `https://local.taigu.tw`, and wait until the user says they have finished polishing them; the user may edit the code on this branch in the meantime. Then read the user's edits:
   - Where they change behavior or copy that a spec states, confirm with the user and update the spec on this branch to match, which is a deviation.
   - Where a screen now differs from its draft in "設計稿", that difference is a deviation too, recorded in the PR body and not by editing the draft.
   - Give every added or changed scenario a test or a `tests/manual/` section as in step 4, run the checks again, and rerun every manual check that the edits could affect.

   Compute the deviations. Merges of `main` bring other PRs' changes into the branch, so a plain diff from the approval commit is not the list of deviations; compute them by comparing the branch's own changes then and now, `git diff $(git merge-base <approval commit> main) <approval commit>` against `git diff $(git merge-base main HEAD) HEAD`, for example with `git range-diff` or by reading the two diffs side by side.

   Run the doc review (see `references/review.md`) first when either of these holds, with the changes it names:
   - A merge of `main` after the approval commit changed a spec file that the branch also changes: all of the branch's changes under `docs/specs/`.
   - Otherwise, when the deviations change spec text: the spec deviations.

   Its other inputs are the plan as of the approval commit (`git show <approval commit>:docs/plans/<file>`), the deviations, the drafts the plan lists in "設計稿", and the differences between each screen and its draft that the user's polishing made, as the reading of the user's edits above found.

   Then run the code review (see `references/review.md`). Its inputs are:
   - The branch's changes.
   - The plan and the specs as of the approval commit (`git show <approval commit>:<path>`).
   - The deviations.
   - The differences between each screen and its draft that the user's polishing made, as the reading of the user's edits above found.

   Handle the findings of both reviews as "Handling Findings" in `references/review.md` describes for an implementation, which includes running the checks and the manual checks again after any fix.

7. Once the last review loop stops and the wording review that follows it, as "Both Reviews" in `references/review.md` describes, reopens none, commit and push, rewrite the PR body from `templates/pr-plan.md`, mark the PR ready for review (`gh pr ready`), and tell the user the work is ready. Write the body against the approval commit, not the branch's history: describe the final state, and leave out problems that were found and fixed on the branch. Write it as "Rules That Apply Everywhere" in `SKILL.md` describes for a PR body.
   - The body keeps the "目標" paragraph, the link to the approval commit, and any section that another rule requires, such as the list of plans that "Rules That Apply Everywhere" in `SKILL.md` asks for when the PR also edits this skill. The link points at the commit, not the branch, because GitHub deletes the branch on merge, and the plan file moves to the archive.
   - "與 Plan 不同的地方" lists the following, as they stand after the last review round. Draw them from the spec and plan deviations recomputed as step 6 describes, from the differences between a screen and its draft that step 6's reading of the user's edits found or that the code review reported and you kept, and from the departures from "做法要點" that the code review reported and you kept. Leave other implementation choices out: the user does not approve them, and the diff shows them.
     - Each one that changes spec'd behavior.
     - Each difference between a screen and its draft in "設計稿".
     - Each departure from a risky item in "做法要點", such as the deploy order or a data migration.
   - "需要你注意的地方" holds what the user must do after merging, such as rebuilding a dev image, and what a removed `tests/manual/` section checked that no test or other section checks now.
   - "需要你做的手動檢查" lists each `tests/manual/` section that you could not run and that either the branch adds or changes or whose scenario the implementation, as it stands after the last review round, could affect, with the steps and expected result from that section and the reason you could not run it.
