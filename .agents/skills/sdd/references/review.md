# Independent Review

The procedures run two kinds of review, each in a sub-agent that does not share the conversation's context. Each procedure step names the review's inputs.

- The spec review looks for gaps and contradictions in spec changes.
- The code review checks the branch against what the user approved or agreed to.

## Running a Review

- Start a review only when every agreed edit is in place and no question about the scope of the work is waiting for the user's answer.
- Start a sub-agent without this conversation's context. If your tool cannot start one, tell the user and give them the instructions to run in a new session.
- Check which skills this environment offers. If one fits the review, tell the sub-agent to use it, and add each checklist item below that the skill does not cover. Without a fitting skill, give the checklists themselves. One sub-agent runs every check of a review. The report format in "Reporting Findings" and the review's labels apply whether or not a skill runs the review, and replace a fitting skill's own report format and length limits, because the stop rule and "Handling Findings" depend on them.
- If the fitting skill itself hands the review to sub-agents without your conversation context, run the skill yourself instead of inside a sub-agent, because some tools do not let a sub-agent start another. The rules in this section then apply to the sub-agents that the skill starts: besides what the skill tells them, each gets what the next item gives a sub-agent. Tell them to number their findings from 1 without the round prefix, in place of the numbering that "Reporting Findings" describes. When you combine their reports, merge findings that report the same problem into one, then number all of them in one sequence prefixed with the round.
- Give the sub-agent only the inputs that the procedure step names, the "Reporting Findings" section, and the checklists. For a spec review, the checklist is the whole "Spec Review" section. For a code review, it is the whole "Code Review" section, plus the whole "Spec Review" section when the code review runs the spec review. Each section is given whole, including its labels and the items each finding reports, apart from the checklist items that a fitting skill covers, as the item on fitting skills above says. Never add your own summary, reasoning, or assessment of the work: the review is worth running only because the sub-agent lacks them.
- "The branch's changes" means the working tree compared with the point where the branch left `main`: `git diff $(git merge-base main HEAD)` for tracked files, plus the new files that `git ls-files --others --exclude-standard` lists. Do not point the sub-agent at a commit range; it misses uncommitted work.
- Tell the sub-agent to report findings and not edit files.
- Check every finding against the documents and code. Never drop a finding silently: for each one you reject, tell the user why in one sentence that cites what shows it does not hold, such as the file and line that already handles the situation, or a test or check you ran and its result.
- When a round's report arrives, and before resolving its findings, commit every change on the branch locally, including new files (`git add -A`), without pushing, with a message that names the review and the round, such as `Spec review round 2`, so that the next round can tell what changed since.
- If resolving findings changes the meaning of spec text or changes code beyond comments and formatting, or what a comment records as a decision, constraint, or mechanism that code must keep, or the tested behavior it rests on, start a new round of the same review with fresh sub-agents and no inherited conversation. Each new round runs two sub-agents in parallel, because a sub-agent that starts from the previous report spends its attention on the earlier findings and misses new problems in the edits:
  - The verification sub-agent gets every earlier finding that is still open, verbatim, taken from the report that first reported it (round 1's report, or the discovery report of a later round). A finding is still open when it held, no verification report has called it resolved, and it was not settled without a fix. A finding is settled without a fix when you set it aside as adding nothing, kept it under an option that "Handling Findings" allows, or the user left it as it is or recorded it elsewhere. For a finding that an earlier verification report called not resolved or partly resolved, the sub-agent also gets the latest such report's statement of what is still unresolved. It gets them together with the round's inputs, and reports under each finding's number whether it is resolved, partly resolved, or not resolved. For a resolved finding, it writes only the number and `resolved`, with no reasoning. For one not resolved or partly resolved, it also states what is still unresolved; when the finding described a situation in which the specs or the code go wrong, it states this as such a situation. It does not look for new findings.
  - The discovery sub-agent gets every input that the procedure step names and the checklists, but not the previous report or any summary of earlier rounds. Only the changes it reviews differ: they are the edits since the commit that the previous round made before its findings were resolved: `git diff <that commit>` for tracked files, plus the new files that `git ls-files --others --exclude-standard` lists. These edits replace the changes that the procedure step names, and they include edits to every file of the round, not only `docs/specs/`, such as the plan file and drafts.

  Keep previous findings and fix summaries in the parent agent. A discovery finding that repeats an earlier finding the user already decided needs no new decision: tell the user so in one line. Unless the edits since then change what the evidence shows, reject a discovery finding that repeats one you rejected in an earlier round, with the same evidence, and tell the user in one line that you did. Handle every other discovery finding as new.

- A review loop stops once a round leaves no finding that holds, belongs to the changes rather than being pre-existing, and is either a Wrong Behavior finding that is not rare or a Test Gap finding. Such a finding may be new, or an earlier one that the verification sub-agent reports as not resolved or partly resolved. A finding settled without a fix, as the verification item above defines it, such as one the user decided to record in `roadmap.md`, does not count. Once the loop stops, start no further round, even if the round reported other findings, except a round that the wording review below starts, which reopens the loop under this stop rule. A reviewer always finds something, and turning every gap into a rule pulls implementation details into the spec, which creates the next round's gaps. So in every round, and in the last one, a finding that asks the specs to gain a rule or scenario they should not hold, such as which field has focus or a boundary that mirrors one with a scenario, adds nothing, as the first case of "Handling Findings" describes.
- Reviews check substance, not wording: tell the sub-agent not to report word choice, phrasing, or punctuation.
- Once a round needs no further round, review the wording of the documents the branch adds or changes, once, with a writing skill for the documents' language if this environment offers one. The wording review changes wording only:
  - Drop every suggestion that would change what a rule, scenario, or decision says.
  - If it shows that a text can be read two ways, rewrite the text to the meaning already decided.
  - If that meaning was never decided, ask the user, as an open question, and handle the answer like any other change, which starts another round of the review.

## Handling Findings

Handle each finding that holds by the first of these cases that applies. Where the procedures differ, the case says so.

- A finding that asks the specs to gain a rule or scenario that `references/spec-conventions.md` keeps out of a spec, whatever its label, adds nothing: list it to the user in one line and set it aside. A finding about such text already in the specs is Too Detailed instead, below.
- Too Detailed: remove the text, scenario, or rationale from the specs on the branch, and with a removed rationale that links to a plan's "決策", that entry, writing its outcome where step 4 of `references/plan.md` says, together with every test mark and `tests/manual/` section that names a removed scenario, and list each removal to the user in one line. A pre-existing Too Detailed finding stays on `main` as it is; list it to the user in one line.
- In a backfill:
  - A finding that the spec does not match `main`: fix the spec text.
  - A finding that shows `main` behaves wrongly, including a pre-existing problem about the capability's own behavior: handle it as step 4 of `references/backfill.md` does.
- Needs a Diagram, unless pre-existing: draw the diagram in the spec on the branch, and check it against the rules it summarizes.
- Missing Scenario, unless pre-existing: add the scenario to the spec on the branch, and list it to the user in one line.
- A rare Wrong Behavior finding: only rare findings whose result loses the user's data, gets an amount wrong, or breaks access control are reported, so ask the user about each one like an open question, stating that result.
- A finding that depends on untested behavior of a browser or an outside service: add no rule or scenario, and handle it by the procedure:
  - In a plan, state in "做法要點" the result the implementation must reach, and that the implementation records the tested behavior where `references/spec-conventions.md` places it.
  - In an implementation or a change, test the behavior now and record it where `references/spec-conventions.md` places it.
  - In a backfill, ask the user how to settle it, because testing an outside service such as ECPay may need the user's account or a real payment.
- A pre-existing problem: ask the user about each, like an open question, with one of these recommendations:
  - Fold it into this work, when it lies in a part of a document or of the code that the work already adds to or rewrites, such as a requirement, a section, a function, a class, or a style rule, and the fix is small.
  - Otherwise, record it in `roadmap.md` for a later plan (see `references/roadmap-conventions.md`). Record it on the branch you are working on, in the same PR as this work, so the user reviews it with the rest of the PR instead of in a separate one. Only when you are working on `main` itself, record it through its own trivial PR.
- A code review's Wrong Behavior finding: fix the branch so that the situation goes right. Where the finding cites a text, fix what departs from it: the code, or, in a change, spec text on the branch that differs from the agreed "Spec 變更". For user-visible behavior that no scenario describes, where `references/spec-conventions.md` lets a spec hold it, settle with the user whether the code or the specs change. In an implementation, a departure from the plan's "做法要點" that changes no spec'd behavior may stay instead; step 7 of `references/implement.md` says which departures the PR body lists.
- Test Gap: fix the test so that it asserts its scenario's 結果, or verify the scenario at the level that `references/spec-conventions.md` asks for.
- Missing Record: write or update the record where `references/spec-conventions.md` places it.
- Draft Difference: make the screen match the draft, or keep the difference and list it in the PR body as the procedure describes, with the reason.
- Code Quality: fix the code, or tell the user in one sentence why you leave it.
- A spec review's other Wrong Behavior or Unverifiable finding, or in a backfill any other gap or contradiction:
  - In a plan, write it into "還沒定案的問題" and settle it with the user like any other open question.
  - Elsewhere, settle it with the user directly.

  When the finding involves text that a fix in an earlier round wrote, the options you give the user include revising that fix, not only the other texts.

After handling the findings, these rules apply:

- In an implementation or a change, ask the user before resolving a finding by changing any spec'd behavior. In an implementation, the outcome is a deviation too.
- In a change, when the resolution alters behavior, rewrite the affected part of the "Spec 變更" or the "做法" and get the user's agreement on the full new text, which is the agreed text from then on, including as the input of later reviews.
- In a change, a spec edit that needs no agreement, as step 3 of `references/change.md` lists, such as removing a scenario labeled Too Detailed that the "Spec 變更" names, updates the agreed text in place: list the update to the user in one line.
- In an implementation, a change, or a backfill, if resolving any finding of either review changes any spec text, test, or code, give every added or changed scenario a test or a `tests/manual/` section as the procedure describes, then run the checks again and make them pass, and rerun every manual check you can run. The spec review in step 4 of `references/change.md` is the exception: no code exists yet, so step 6 of that procedure gives the scenarios their tests.

## Reporting Findings

Both reviews report their findings as this section describes. A code review that also runs the spec review reports the findings of each review under its own heading, "Spec Review" and "Code Review", because "Handling Findings" treats a label differently in each review.

The sub-agent decides what to report as follows:

- A problem is pre-existing when it lies outside the sentences and lines of code that the branch adds or rewrites, and `main` as it is already has it: the same situation goes wrong in the same way on `main`, or, for a problem that no situation shows, such as one that a Too Detailed, Test Gap, or Code Quality finding reports, the same text or code on `main` has it. Every other problem belongs to the changes, including:
  - A problem in a sentence or line of code that the branch adds or rewrites, even when the one it replaces had the same problem.
  - A problem that only an input, state, or caller that the branch adds can reach, even when it shows up in text or code the branch leaves unchanged.
- The sub-agent reports a pre-existing problem like any other finding, marked as pre-existing, and never drops it as out of scope.
- A plan's "決策" section, and a change's agreed "做法" and "Spec 變更", record choices the user made or approves with the plan. The sub-agent does not report a recorded choice's conclusion again unless it contradicts spec text; whether its rationale may be written is still checked as Too Detailed.
- A rare Wrong Behavior finding is not reported unless its result loses the user's data, gets an amount wrong, or breaks access control. A finding is rare when its situation needs several uncommon conditions at once, such as editing the same record on two devices in the minute the Standard plan expires, or occurs only while developing, such as during `make start`.

The sub-agent numbers the findings in the order it reports them, prefixed with the round, such as `2.3` for the third finding of round 2; the parent agent tells the sub-agent which round it runs. The report holds only the following, in this order, and nothing about what the sub-agent checked and found sound or why it found nothing:

- Each review's findings, under the review's own heading when the report holds both reviews. A review with no finding in the round writes only `LGTM` there.
- The lists that the review's section asks for, each under its own heading. A list with no entries is written as `None`.

Every finding reports:

- Its number.
- Its label, one of those that its review's section lists.
- Whether it is pre-existing: yes or no, as the first rule above decides.
- The file and line it is about. For texts that contradict each other, each of them.
- The items that its label adds, as its review's section lists them.

## Spec Review

The spec review looks for gaps and contradictions that the changes bring into the specs. It covers the changes that the procedure step names, plus every existing requirement and scenario in the specs on the branch that:

1. Refers to a changed requirement by ID, or uses a term or definition that the changes alter.
2. Handles an input or state that a changed requirement also handles.
3. Has a scenario whose 前提 or 結果 depends on a changed rule.

Checklist, each item followed by the label of the findings it produces:

- How every input or state that the changes add or alter combines with the existing rules that handle the same input or state: for example, a record added while the user is at a Free quota, after the Standard trial has ended, for a stock that has no price yet, or for a date the market was closed. If an affected spec opens with a flowchart, start from the inputs and states it routes. (Wrong Behavior)
- For each situation that the changes touch, applying at once every rule that handles it gives a single result, and every scenario's 結果 follows from its requirement's rule. (Wrong Behavior)
- No changed text restates a rule that another requirement states; it cites that requirement by ID instead. (Too Detailed)
- Spec text outside the requirements, such as definitions and flowcharts, agrees with the requirements. (Wrong Behavior)
- No requirement conflicts with the scope or non-goals in `product.md`, with a rule in `ui-guidelines.md`, or with a constraint or tested behavior recorded where `references/spec-conventions.md` places it. (Wrong Behavior)
- Every scenario's 結果 can be judged as met or not met. (Unverifiable)
- Every boundary of a rule that the changes add or alter has its own scenario when `references/spec-conventions.md` asks for one. (Missing Scenario)
- The changes hold no rule or scenario that `references/spec-conventions.md` keeps out of a spec, and no rationale that its "Rationales" section says not to write. (Too Detailed)
- The changes have every diagram that `references/spec-conventions.md` asks for. (Needs a Diagram)
- Each diagram agrees with the rules it summarizes. (Wrong Behavior)
- When the inputs include drafts, each draft shows every state that the rules describe for its screen, and nothing in it contradicts a rule. (Wrong Behavior)

The labels are:

- Wrong Behavior

  Two texts contradict each other, including a diagram that disagrees with the rules; the specs leave a situation wrong or unspecified; or a draft leaves out a state that the rules describe for its screen, or shows something that a rule contradicts.

- Unverifiable

  A scenario's 結果 cannot be judged as met or not met.

- Too Detailed

  A rule or scenario that `references/spec-conventions.md` keeps out of a spec, including text that restates a rule another requirement states instead of citing that requirement by ID, or a rationale that its "Rationales" section says not to write.

- Needs a Diagram

  Text that `references/spec-conventions.md` asks to come with a diagram has none.

- Missing Scenario

  A boundary of a rule has no scenario, although `references/spec-conventions.md` asks for one there and the rule decides the result at that boundary. When the rule leaves the result at the boundary unspecified or open to two readings, the finding is Wrong Behavior instead.

Each label adds the items below:

- Wrong Behavior:
  - Whether it is rare.
  - The concrete situation in which the specs go wrong, such as what the user does and what the specs then say or leave unsaid.
  - When the result depends on behavior of a browser or an outside service, such as ECPay, the market data source, or Google sign-in, that is not recorded where `references/spec-conventions.md` places it: that the result depends on it, and the result to aim for, not a new rule or scenario.
- Unverifiable: why the 結果 cannot be judged as met or not met.
- Too Detailed: the rule of `references/spec-conventions.md` that keeps the text out of a spec.
- Needs a Diagram: the rules that the diagram would summarize, and the kind of diagram.
- Missing Scenario: the rule and the boundary that has no scenario.

## Code Review

The items below cover only what this workflow adds. They do not replace a general review of correctness and code quality: tell the sub-agent to run one too, and to report what it finds under the labels below.

Every code review checks the following, each item followed by the label of the findings it produces:

- Every test asserts its scenario's 結果. `make check-scenarios` only matches scenario IDs to tests. (Test Gap)
- No scenario that an automated test could assert relies on a `tests/manual/` section alone, as `references/spec-conventions.md` describes for choosing a level. (Test Gap)
- Each decision, constraint, or mechanism that code must keep, or the tested behavior it rests on, that the change adds or alters is recorded where and as `references/spec-conventions.md` says, and no record of the changed or removed code, in a comment or in `architecture.md`, is left out of date. (Missing Record)
- The code respects the constraints recorded where `references/spec-conventions.md` places them, such as checking Free quotas through the entitlements service before a write, and UI code follows `ui-guidelines.md`. (Wrong Behavior)
- Database migrations and API changes keep the frontend in production working while the API server and the frontend deploy at different times (see the deployment section of `architecture.md`), and match what the plan's "做法要點" or the agreed "做法" says about them; one that "做法要點" or the "做法" does not name is a departure. (Wrong Behavior)
- Every legal page that the changes make outdated is updated with the text the user agreed to. (Wrong Behavior)

For an implementation, the sub-agent also:

- Checks that the code carries out every scenario of the specs that this branch changes, as written, and reports user-visible behavior that no scenario describes when `references/spec-conventions.md` lets a spec hold it: either the code or the spec is wrong. (Wrong Behavior)
- Checks that every screen listed in the plan's "設計稿" has every state that its draft shows, with the draft's copy. Layout and visual details are left to the user's polishing, so the sub-agent does not compare them. (Draft Difference)
- Checks that every screen built from a draft uses the shared components in `frontend/src/components/` and the design tokens in `frontend/src/styles/`, and reports each class, color, or size value copied from a draft's own CSS into `frontend/`. A look that the plan approves as a decision belongs in a token or a variant of a shared component, not in a value local to one screen. (Code Quality)
- Lists every deviation from the approval commit, in the plan, the specs, and the code, computed as step 6 of `references/implement.md` describes.
- Lists every `tests/manual/` section whose scenario the implementation could affect, other than the sections that the branch adds or changes.

For a change, the sub-agent also:

- Checks that the code follows the agreed "做法" and solves the "問題". (Wrong Behavior)
- Checks that the behavior the branch's spec changes describe is the agreed "Spec 變更"; spec edits that alter no behavior need no agreement, as step 3 of `references/change.md` lists. Also checks that the code carries out every scenario that the branch adds or changes, as written. (Wrong Behavior)
- If the "做法" names a draft, checks that the screen has every state that the draft shows, with the draft's copy, apart from the differences the user's polishing made (Draft Difference), and runs the check on shared components and tokens from the implementation list above against the screen (Code Quality).
- Checks that every other behavior the specs describe stays as it was. In a capability that has no spec yet, every behavior other than what the agreed "問題" describes stays as it was. (Wrong Behavior)
- Reports user-visible behavior that the code adds and that no scenario describes, when `references/spec-conventions.md` lets a spec hold it: either the code or the spec is wrong. (Wrong Behavior)
- Lists every `tests/manual/` section whose scenario the change could affect.

For a backfill, the sub-agent also:

- Checks every scenario against the code on `main`, and reports each one that the code does not carry out as written, citing the code. (Wrong Behavior)
- Reports user-visible behavior of the capability that no scenario describes and that `references/spec-conventions.md` lets a spec hold. (Wrong Behavior)
- Runs the spec review with every requirement of the new spec as the changes.

Each list that the items above ask for goes after the findings, under its own heading and without numbers.

The labels are:

- Wrong Behavior

  In a concrete situation, the code's result breaks the specs, other text that the user approved or agreed to, such as the plan or the agreed "做法", or a constraint recorded where `references/spec-conventions.md` places it; the code has a correctness problem, such as an unhandled exception, lost data, or a missed permission check; or the code has user-visible behavior that no scenario describes, where `references/spec-conventions.md` lets a spec hold it.

- Test Gap

  A test does not assert its scenario's 結果, or a scenario that an automated test could assert relies on a `tests/manual/` section alone.

- Missing Record

  A decision, constraint, or mechanism that code must keep, or the tested behavior it rests on, that the change adds or alters is not recorded where and as `references/spec-conventions.md` says, or a record of changed or removed code is out of date.

- Draft Difference

  A screen leaves out a state that its draft shows, or its copy differs from the draft's.

- Code Quality

  Code breaks a coding standard that the repo or this workflow documents, or has a code smell. Both are judgment calls.

Each label adds the items below:

- Wrong Behavior:
  - Whether it is rare.
  - The concrete situation: the input or action, what the code does, and what the text it breaks requires, citing that text. For behavior that no scenario describes, the scenario that the specs lack takes the place of the text.
  - When the result depends on behavior of a browser or an outside service that is not recorded where `references/spec-conventions.md` places it: that the result depends on it, and the result to aim for.
- Test Gap: the scenario, and what the test leaves unasserted or the level that should verify it.
- Missing Record: what is missing or out of date, and where `references/spec-conventions.md` places the record.
- Draft Difference: the state or copy, as the draft shows it and as the code does.
- Code Quality: the standard or smell, and how the code breaks the standard or where it shows the smell.
