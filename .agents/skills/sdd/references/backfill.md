# Backfill <capability>

A backfill writes the spec of a capability that `main` already implements, describing what the code does, and changes no behavior. `<capability>` is the spec's filename without `.md`, chosen as `references/spec-conventions.md` describes.

Preconditions, all of which must hold; otherwise stop and tell the user:

- The capability has no spec on `main`.
- No `backfill/<capability>` branch exists locally or on `origin`.
- No open `[backfill]` PR covers the capability.

1. Create branch `backfill/<capability>` from up-to-date `main`.
2. Read the capability, starting from its row in the capability map of `architecture.md`:
   - Its code: the frontend pages that `frontend/src/router.tsx` maps its URLs to and the components they use, the backend app under `api-server/main/`, and the scheduler jobs that touch its data.
   - Its existing tests.
   - Everything `product.md`, `architecture.md`, and `ui-guidelines.md` say about it.
3. Copy `templates/spec.md` to `docs/specs/<capability>.md` and describe what the code on `main` does, as the user sees it, including errors, quota limits, and the differences between the Free and Standard plans.
   - Pick a prefix that no spec has used, number the requirements from R1, and number each requirement's scenarios from 1.
   - Write a rationale only for a decision whose reason the user gives you or a commit message or merged PR records, and only where "Rationales" in `references/spec-conventions.md` calls for one; that section also gives its form.
4. Wherever `main` behaves in a way that looks wrong, such as contradicting `product.md`, `ui-guidelines.md`, or another rule of the capability, do not write that behavior as a rule. List each case to the user with your recommendation, and act on the user's decision for each:
   - Fix it first with a change (see `references/change.md`), then rebase this branch onto `main` after the fix merges and describe the fixed behavior.
   - Leave the case out of the spec and record it in `roadmap.md` for a later plan (see `references/roadmap-conventions.md`).
   - Describe it as it is, because the user confirms it is intended.
5. Move each rule of this capability from the "Domain 規則" section of `architecture.md` into the spec, written as a requirement, and change every reference to the moved rule, such as one in the glossary of `product.md`, to cite the requirement by ID. Link the spec from the capability's row in the capability map.
6. Test the spec:
   - For each scenario, find the existing tests that assert its 結果, and name the scenario in them (see `references/spec-conventions.md`).
   - Write a section in `tests/manual/` for every scenario that no test covers.
   - Run `make test` and make it pass as `SKILL.md` defines, and run every manual check you can, as step 4 of `references/implement.md` describes.
   - A manual check that fails means the spec misdescribes `main` or `main` has a bug: fix the spec, or handle the bug as step 4 of this procedure does.
7. Run the code review (see `references/review.md`). Its inputs are the branch's changes. Handle the findings as "Handling Findings" in `references/review.md` describes for a backfill.
8. Tell the user the work is ready and stop. When the user instructs a push, commit, push, and open the PR:
   - Title: `[backfill] <English capability name>`.
   - Body: `templates/pr-backfill.md`.
