# Change

A change is made in one session. The user agrees to what it does before any code or spec text is written, and the same session then edits the specs and the code on one branch, which reaches `main` in one PR. A change may alter spec'd behavior; "Choosing a Path" in `SKILL.md` says when a plan fits better.

1. Read what the work touches, as "Recommending a Path" in `SKILL.md` lists, including the "已知問題" and "技術改善" sections of `roadmap.md` for issues the change fixes and improvements it finishes, both on `main` and in the diffs of open PRs, because a PR records the issues its reviews find on its own branch. If the change alters the behavior of a capability that has no spec on `main`, other than a bug fix whose intended behavior the user confirms, stop and tell the user that the capability needs a backfill first (see `references/backfill.md`).
2. Agree the path and settle the open questions:
   - Unless the user named the path, agree it with the user as `SKILL.md` describes.
   - Once the path is agreed, create branch `change/slug` from up-to-date `main`. When the path recommendation shares a message with the step-3 text, create the branch after the user agrees to both.
   - Settle the open questions, as "Settling Open Questions" in `SKILL.md` describes, and state each answer in the step-3 message, in the "做法" or the "Spec 變更" where it belongs, so the user's agreement covers it. A change has no file that holds the answers before that message, so if the conversation is compacted before it and an answer is lost, ask that question again.
3. Before writing any code or spec text, read `references/spec-conventions.md`, which decides what a spec may hold and how its text names who does what. Then tell the user the change's "問題", "原因", "做法", and "Spec 變更", and wait for the user to agree.
   - The "問題" states what users or the system run into now, or what behavior the change adds or alters.
   - The "原因" states what causes the problem; for a refactor, a performance change, or new behavior, it states why the change is worth making.
   - The "做法" states how the change works. In a capability that has no spec yet, it says why no behavior other than what the "問題" describes changes.
   - The "Spec 變更" covers behavior: each requirement and scenario that the change adds, alters, or removes, by ID where it has one, with what its rule becomes. A change that alters no spec'd behavior writes 「無」, and its "做法" says why the behavior stays as it was.
   - An edit that the user asks for to `ui-guidelines.md`, or to the positioning, target users, scope, or non-goals in `product.md`, belongs in the "Spec 變更" too, with the new rule text. For each screen on `main` that a new UI rule makes break it, the user decides whether this change fixes it, named in the "問題", or whether it is recorded in "已知問題" on this branch.
   - A glossary row that the change adds, and a glossary row or a definition in a spec whose meaning changes, belong in the "Spec 變更" too, under the requirements that use it.
   - Any edit to the rule of a requirement or a scenario belongs in the "Spec 變更", even when the code already behaves as the new text says. When a spec and the code disagree, the "問題" states the mismatch, and the user confirms which side is intended: if the code, the change edits the spec; if the spec, the change is a bug fix that restores it.
   - Spec edits that alter no behavior need no agreement, such as:
     - A diagram or a rationale.
     - A record of tested behavior, or a record in `architecture.md` of a mechanism the code already has.
     - Removing a rule or scenario that `references/spec-conventions.md` keeps out of a spec.
     - A scenario for a boundary of an agreed rule that `references/spec-conventions.md` asks a scenario for.
     - Renumbering the IDs the branch added, as `references/spec-conventions.md` requires.
   - A constraint that the change adds or alters where `references/spec-conventions.md` places it, such as a rule that every write goes through one service, goes in the "做法" for the user to agree to.
   - For a bug fix in a capability that has no spec yet, the "問題" states the behavior the fix restores, which the user's agreement confirms as intended.
   - If the change alters a screen in a way that the `product-designer` skill drafts, make the draft first and name it in the "做法"; the user's agreement approves it too.
   - If the change makes a legal page outdated, the "做法" names the page and gives the new text, as `SKILL.md` requires.
   - If a later step needs this text and you no longer have it word for word, such as after the conversation was compacted, write the "問題", "做法", and "Spec 變更" out again and get the user's agreement again.
4. If the change will touch anything under `docs/specs/`, edit the specs on this branch first, so they read as they will once the change merges: requirements, scenarios, rationales, glossary rows, diagrams, and `architecture.md` sections, following `references/spec-conventions.md`.
   - Records of behavior you test or of mechanisms the code adds are the exception: write them once they exist. The reviews in step 7 cover them.
   - Write a rationale only where "Rationales" in `references/spec-conventions.md` calls for one. It ends with its last reason, because no plan holds the full discussion.
   - When the branch renames or removes a scenario, rename or remove every test mark and `tests/manual/` section that names it.

   If this step edited anything, run the spec review (see `references/review.md`); otherwise the spec review in step 7 covers the later edits. Its inputs are the agreed "問題", "做法", and "Spec 變更", word for word, the branch's changes under `docs/specs/`, and the draft that the "做法" names, if any. Handle the findings as "Handling Findings" in `references/review.md` describes for a change.

5. Implement. While implementing, the following rules apply:
   - If `main` moves, merge it into the branch. A conflict in a spec whose resolution alters the agreed "Spec 變更" is agreed with the user again, as the next item describes.
   - If the "做法" or the behavior that the "Spec 變更" describes has to change, agree the new text with the user before going on. A spec edit that needs no agreement, as step 3 lists, updates the agreed text in place instead: list the update to the user in one line. The code review in step 7 runs the spec review over every spec change, including ones made after step 4.
   - If the change turns out to need what a plan buys, stop and recommend a plan, as `SKILL.md` describes.
   - In a capability that has no spec yet, the change must keep every behavior other than what the agreed "問題" describes. If it cannot, stop and tell the user that the capability needs a backfill first.
6. Test the branch:
   - Give every scenario that the branch adds or modifies a test or a `tests/manual/` section, choosing the level as `references/spec-conventions.md` describes, and update the steps of every existing section whose scenario the branch changed.
   - If the change makes a section's steps outdated, such as by renaming a command, update the section on this branch.
   - Update `roadmap.md` for each known issue the change fixes and each technical improvement it finishes, as `references/roadmap-conventions.md` describes, and record each issue or improvement that step 3 or a review decided to record in "已知問題" or "技術改善". When a fixed issue or a finished improvement is recorded only on another open PR's branch, tell the user, because that PR still adds it.
   - Run `make test`, which also runs the scenario check, and make it pass as `SKILL.md` defines.
   - List every scenario in `tests/manual/` whose behavior the change could affect, plus any check the change itself needs. Run every check you can, and fix failures before moving on. If a check fails and you cannot fix it, stop and tell the user.
   - If the branch changes what a screen shows, that is, its layout, states, or copy, tell the user which screens changed, with their URLs on `https://local.taigu.tw`, and wait until the user says they have finished polishing them before step 7. Then read the user's edits, give every added or changed scenario a test or a `tests/manual/` section, run `make test` again, and rerun every manual check that the edits could affect. An edit of the user's that changes behavior or copy that a spec states updates the "Spec 變更" with the user's agreement, and a screen that now differs from the draft that the "做法" names is listed in the PR body. Confirm with the user which differences from the draft the polishing made.
7. Run the code review (see `references/review.md`). Its inputs are the branch's changes, the "問題", "做法", and "Spec 變更" that the user agreed to, word for word, and the differences between each screen and its draft that the user confirmed in step 6. If the branch changes anything under `docs/specs/`, give the sub-agent the spec review's checklist as well, and tell it to run the spec review with all of the branch's changes under `docs/specs/` as the changes. Then:
   - Fix code that does not match the agreed text or the specs, and run every manual check that the review lists and step 6 missed.
   - Handle the findings as "Handling Findings" in `references/review.md` describes for a change.
   - If a finding shows that the change alters spec'd behavior that the agreed "Spec 變更" does not name, agree it with the user as step 5 describes.
8. Tell the user the work is ready and stop. When the user instructs a push, commit, push, and open the PR:
   - Title: `<English title>`.
   - Body: `templates/pr-change.md`, describing the final state, plus any section that another rule requires, such as the list of plans that "Rules That Apply Everywhere" in `SKILL.md` asks for when the PR edits this skill. Write it as "Rules That Apply Everywhere" in `SKILL.md` describes for a PR body. The diff shows how the change works and what it changes in the specs, so the body does not restate the "做法" or the "Spec 變更". Its "需要你注意的地方" holds only what the diff does not show: why no spec'd behavior changes, when the change alters code, config, or dependencies that run in production but no spec'd behavior; risky or hard-to-reverse operations, such as a data migration or the deploy order between the frontend and the API server, and what the user must do after merging; why this approach was chosen over another plausible one; and what a removed `tests/manual/` section checked that no test or other section checks now. Its manual checklist lists each check from step 6 and from every round of step 7 that you could not run, with the reason; an item for a scenario in `tests/manual/` starts with the scenario ID and takes its steps and expected result from that scenario's section.
