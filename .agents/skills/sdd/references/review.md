# Independent Review

The procedures run two kinds of review. Each procedure step names the review's inputs.

- The doc review looks for gaps and contradictions in spec changes. It runs as "Running a Doc Review" describes, against the checklist in "Doc Review".
- The code review checks the branch against what the user approved or agreed to. It runs as the Code Review Loop of the `software-architect` skill, with the additions that "Code Review" gives its aspects. Its Spec Review aspect checks the branch against the requirements it is given, as "What the Spec Review Aspect Checks" lists.

## Both Reviews

- Start a review only when every agreed edit is in place and no question about the scope of the work is waiting for the user's answer.
- "The branch's changes" means the working tree compared with the point where the branch left `main`: `git diff $(git merge-base main HEAD)`.
- "The edits since the commit that the previous round made" are `git diff <that commit>`, where that commit is the one made just before the previous round started, as the next item describes.
- Before each round starts:
  1. Stage every change on the branch with `git add -A`. Without it, `git diff` leaves out new files.
  2. Run a prose review. Which document edits it reads depends on the round:
     - Before a session's first round, it reads the branch's changes.
     - An implementation session is the exception. Before its first round, the prose review reads only the document edits that the branch made after the approval commit, without those that merges of `main` brought in; step 6 of `references/implement.md` shows how to tell them apart. The planning session's prose reviews already read everything older.
     - Before each later round, it reads the edits since the commit that the previous round made, whether that round was a doc review or a code review.
  3. Stage again, commit with a message that names the review and the round, such as `Doc review round 2`, and push.
- When the last review loop of a procedure step has stopped, check whether any document changed after the commit made before that loop's last round. If one did, run a prose review of those changes.
- To run a prose review, follow the review procedure of the `write-better` skill. If this environment doesn't have that skill, read the text yourself and fix whatever makes it hard to read.
- Fixes for what a prose review finds must leave every rule, scenario, and decision meaning what it meant before. Removing a reading that nobody intended doesn't change the meaning. In practice:
  - Skip a finding whose fix would change a meaning.
  - When text can be read two ways and the specs, the plan, or the user have already settled which one is meant, reword it so that only that reading remains.
  - When nothing has settled it, ask the user like an open question (see "Settling Open Questions" in `SKILL.md`), and rewrite the text to match the answer.
- Tell the doc review's and the code review's reviewers not to report word choice, phrasing, or punctuation in documents. They check substance; the prose review checks how the text reads.

## Running a Doc Review

- Run no doc review when no edit it would review changes the meaning of any text, and a reader can confirm that from the diff alone, such as a typo or link fix. The code review still reviews those edits.
- Start a sub-agent without this conversation's context. If your tool cannot start one, tell the user and give them the instructions to run in a new session.
- Give the sub-agent only the inputs that the procedure step names, the "Reporting Findings" section, and the whole "Doc Review" section, including its labels and the items each finding reports. Never add your own summary, reasoning, or assessment of the work: the review is worth running only because the sub-agent lacks them.
- Tell the sub-agent to report findings and not edit files.
- Check every finding against the documents and code. Never drop a finding silently: for each one you reject, tell the user why in one sentence that cites what shows it does not hold, such as the file and line that already handles the situation, or a check you ran and its result.
- If resolving findings changes the meaning of spec text, start a new round with fresh sub-agents and no inherited conversation. Each new round runs two sub-agents in parallel, because a sub-agent that starts from the previous report spends its attention on the earlier findings and misses new problems in the edits:
  - The verification sub-agent gets every earlier finding that is still open, verbatim, taken from the report that first reported it (round 1's report, or the discovery report of a later round). A finding is still open when it held, no verification report has called it resolved, and it was not settled without a fix. A finding is settled without a fix when you set it aside as adding nothing, kept it under an option that "Handling Findings" allows, or the user left it as it is or recorded it elsewhere. For a finding that an earlier verification report called not resolved or partly resolved, the sub-agent also gets the latest such report's statement of what is still unresolved. It gets them together with the round's inputs, and reports under each finding's number whether it is resolved, partly resolved, or not resolved. For a resolved finding, it writes only the number and `resolved`, with no reasoning. For one not resolved or partly resolved, it also states what is still unresolved; when the finding described a situation in which the specs go wrong, it states this as such a situation. It does not look for new findings.
  - The discovery sub-agent gets every input that the procedure step names and the checklist, but not the previous report or any summary of earlier rounds. Only the changes it reviews differ: they are the edits since the commit that the previous round made, as "Both Reviews" describes. These edits replace the changes that the procedure step names, and they include edits to every file of the round, not only `docs/specs/`, such as the plan file and drafts.

  Keep previous findings and fix summaries in the parent agent. A discovery finding that repeats an earlier finding the user already decided needs no new decision: tell the user so in one line. Unless the edits since then change what the evidence shows, reject a discovery finding that repeats one you rejected in an earlier round, with the same evidence, and tell the user in one line that you did. Handle every other discovery finding as new.

- The loop stops after the first round that leaves no finding meeting all three of these:
  - It holds.
  - It belongs to the changes rather than being pre-existing.
  - It is a Wrong Behavior finding, and its situation is not rare.

  A finding that meets them may be new, or an earlier one that the verification sub-agent reports as not resolved or partly resolved. A finding settled without a fix never keeps the loop going; the verification item above defines that term, and one example is a finding the user decided to record in `roadmap.md`.

- Once the loop has stopped, don't start another round, even if the last round reported findings that don't meet all three. The next item gives the only exception.
- Two kinds of edit come from outside the doc review loop and can change what spec text means: a fix for a code review finding, and the user's answer to a prose review question. After either one, run a doc review round:
  - Run it before the next code review round starts, or before the procedure step ends if no code review round is left.
  - It reviews the edits under `docs/specs/` since the commit that the previous round made, whether that round was a doc review or a code review. Its other inputs are the ones the procedure step names.
  - If the step's doc review loop has stopped, this round reopens it; if the step hasn't run a doc review yet, this round starts one. From there, the loop runs and stops like any other doc review loop.
- A reviewer always finds something. If every gap becomes a rule, implementation details pile up in the specs, and they create the next round's gaps. So in every round, including the last, a finding that asks the specs to gain a rule or scenario that `references/spec-conventions.md` keeps out of a spec adds nothing, as the first case of "Handling Findings" describes. Examples are which field has focus, or a scenario for a boundary that mirrors another boundary that already has one.

## Code Review

Run the Code Review Loop of the `software-architect` skill: its aspects, rounds, prompts, report formats, and stop condition apply as that skill describes. If this environment does not offer that skill, stop and tell the user. When you write each aspect's prompt:

- The command that gives the scope is the one for the branch's changes, as "Both Reviews" describes, and the Verification's command for your fixes is the one for the edits since the commit that the previous code review round made.
- Give both aspects the procedure step's inputs. The Spec Review aspect takes them as its requirements.
- Give the Standard Review aspect the items under "What the Standard Review Aspect Adds".
- Give the Spec Review aspect the items under "What the Spec Review Aspect Checks".
- Give both aspects the items on recorded choices and on rare situations in "Reporting Findings", and tell them to report a problem that they see in the code the branch touches even when `main` already has it.

The code review's reports do not mark a finding as pre-existing or rare: decide both yourself, by the definitions in "Reporting Findings", before handling the finding.

### What the Standard Review Aspect Adds

- Each decision, constraint, or mechanism that code must keep, or the tested behavior it rests on, that the branch adds or alters is recorded where and as `references/spec-conventions.md` says, and no record of changed or removed code, in a comment or in `architecture.md`, is left out of date.
- Every screen built from a draft uses the shared components in `frontend/src/components/` and the design tokens in `frontend/src/styles/`, and no class, color, or size value is copied from a draft's own CSS into `frontend/`. A look that the plan approves as a decision belongs in a token or a variant of a shared component, not in a value local to one screen.

### What the Spec Review Aspect Checks

Every code review:

- Every test asserts its scenario's 結果; `make check-scenarios` only matches scenario IDs to tests. No scenario that an automated test could assert relies on a `tests/manual/` section alone, as `references/spec-conventions.md` describes for choosing a level.
- The code respects the constraints recorded where `references/spec-conventions.md` places them, such as checking Free quotas through the entitlements service before a write, and UI code follows `ui-guidelines.md`.
- Database migrations and API changes keep the frontend in production working while the API server and the frontend deploy at different times (see the deployment section of `architecture.md`), and match what the plan's "做法要點" or the agreed "做法" says about them.
- Every legal page that the changes make outdated is updated with the text the user agreed to.
- User-visible behavior that the code adds and that no scenario describes, when `references/spec-conventions.md` lets a spec hold it, is a gap: either the code or the spec is wrong.

For an implementation, also:

- The code carries out every scenario of the specs that this branch changes, as written.
- The code follows every risky item of the plan's "做法要點", such as the deploy order or a data migration. A departure from another item that changes no spec'd behavior is an implementation choice, not a gap.
- Every screen listed in the plan's "設計稿" has every state that its draft shows, with the draft's copy, apart from the differences the user's polishing made. Layout and visual details are left to the user's polishing, so the review does not compare them.

For a change, also:

- The code follows the agreed "做法" and solves the "問題".
- The behavior the branch's spec changes describe is the agreed "Spec 變更"; spec edits that alter no behavior need no agreement, as step 3 of `references/change.md` lists. The code carries out every scenario that the branch adds or changes, as written.
- If the "做法" names a draft, the screen has every state that the draft shows, with the draft's copy, apart from the differences the user's polishing made.
- Every other behavior the specs describe stays as it was.

## Handling Findings

Handle each finding that holds by the first of these cases that applies. Where the procedures differ, the case says so.

- A finding that asks the specs to gain a rule or scenario that `references/spec-conventions.md` keeps out of a spec, whatever its label, adds nothing: list it to the user in one line and set it aside. A finding about such text already in the specs is Too Detailed instead, below.
- Too Detailed: remove the text, scenario, or rationale from the specs on the branch, together with every test mark and `tests/manual/` section that names a removed scenario, and list each removal to the user in one line. A pre-existing Too Detailed finding stays on `main` as it is; list it to the user in one line.
- Needs a Diagram, unless pre-existing: draw the diagram in the spec on the branch, and check it against the rules it summarizes.
- Missing Scenario, unless pre-existing: add the scenario to the spec on the branch, and list it to the user in one line.
- A finding about a rare situation: only rare situations whose result loses the user's data, gets an amount wrong, or breaks access control are reported, so ask the user about each one like an open question, stating that result.
- A finding that depends on untested behavior of a browser or an outside service: add no rule or scenario, and handle it by the procedure:
  - In a plan, state in "做法要點" the result the implementation must reach, and that the implementation records the tested behavior where `references/spec-conventions.md` places it.
  - In an implementation or a change, test the behavior now and record it where `references/spec-conventions.md` places it.
- A pre-existing problem: ask the user about each, like an open question, with one of these recommendations:
  - Fold it into this work, when it lies in a part of a document or of the code that the work already adds to or rewrites, such as a requirement, a section, a function, a class, or a style rule, and the fix is small.
  - Otherwise, record it in `roadmap.md` for a later plan (see `references/roadmap-conventions.md`). Record it on the branch you are working on, in the same PR as this work, so the user reviews it with the rest of the PR instead of in a separate one.
- A code review finding that the code departs from the specs, from other text that the user approved or agreed to, such as the plan or the agreed "做法", or from a recorded constraint, or that it has a correctness problem: fix the branch so that the situation goes right. Where the finding cites a text, fix what departs from it: the code, or, in a change, spec text on the branch that differs from the agreed "Spec 變更". For user-visible behavior that no scenario describes, where `references/spec-conventions.md` lets a spec hold it, settle with the user whether the code or the specs change. In an implementation, a departure from a risky item of the plan's "做法要點" that changes no spec'd behavior may stay instead, with the reason; step 7 of `references/implement.md` lists each kept departure in the PR body.
- A code review finding that a test does not assert its scenario's 結果, or that a scenario is verified at the wrong level: fix the test so that it asserts the 結果, or verify the scenario at the level that `references/spec-conventions.md` asks for.
- A code review finding that a record is missing or out of date: write or update the record where `references/spec-conventions.md` places it.
- A code review finding that a screen leaves out a state that its draft shows, or that its copy differs from the draft's: make the screen match the draft, or keep the difference and list it in the PR body as the procedure describes, with the reason.
- Any other code review finding: handle it as the `software-architect` skill describes.
- A doc review's other Wrong Behavior or Unverifiable finding:
  - In a plan, write it into "還沒定案的問題" and settle it with the user like any other open question.
  - Elsewhere, settle it with the user directly.

  When the finding involves text that a fix in an earlier round wrote, the options you give the user include revising that fix, not only the other texts.

After handling the findings, these rules apply:

- In an implementation or a change, ask the user before resolving a finding by changing any spec'd behavior. In an implementation, the outcome is a deviation too.
- In a change, when the resolution alters behavior, rewrite the affected part of the "Spec 變更" or the "做法" and get the user's agreement on the full new text, which is the agreed text from then on, including as the input of later reviews.
- In a change, a spec edit that needs no agreement, as step 3 of `references/change.md` lists, such as removing a scenario labeled Too Detailed that the "Spec 變更" names, updates the agreed text in place: list the update to the user in one line.
- In an implementation or a change, if resolving any finding of either review changes any spec text, test, or code, give every added or changed scenario a test or a `tests/manual/` section as the procedure describes, then run the checks again and make them pass, and run again every manual check of the branch, as `SKILL.md` defines them, that the fix could affect. The doc review in step 4 of `references/change.md` is the exception: no code exists yet, so step 6 of that procedure gives the scenarios their tests.

## Reporting Findings

The doc review reports its findings as this section describes. The definitions of a pre-existing problem and of a rare situation apply to the code review too.

The sub-agent decides what to report as follows:

- A problem is pre-existing when it lies outside the sentences and lines of code that the branch adds or rewrites, and `main` as it is already has it: the same situation goes wrong in the same way on `main`, or, for a problem that no situation shows, such as one that a Too Detailed finding reports, the same text or code on `main` has it. Every other problem belongs to the changes, including:
  - A problem in a sentence or line of code that the branch adds or rewrites, even when the one it replaces had the same problem.
  - A problem that only an input, state, or caller that the branch adds can reach, even when it shows up in text or code the branch leaves unchanged.
- The sub-agent reports a pre-existing problem like any other finding, marked as pre-existing, and never drops it as out of scope.
- A plan's "決策" section, and a change's agreed "做法" and "Spec 變更", record choices that are already settled. The sub-agent does not report a recorded choice again unless it contradicts spec text.
- A finding about a rare situation is not reported unless its result loses the user's data, gets an amount wrong, or breaks access control. A situation is rare when it needs several uncommon conditions at once, such as editing the same record on two devices in the minute the Standard plan expires, or occurs only while developing, such as during `make start`.

The sub-agent numbers the findings in the order it reports them, prefixed with the round, such as `2.3` for the third finding of round 2; the parent agent tells the sub-agent which round it runs. The report holds only the findings, or only `LGTM` when the round has none, and nothing about what the sub-agent checked and found sound or why it found nothing.

Every finding reports:

- Its number.
- Its label, one of those that "Doc Review" lists.
- Whether it is pre-existing: yes or no, as the first rule above decides.
- The file and line it is about. For texts that contradict each other, each of them.
- The items that its label adds, as "Doc Review" lists them.

## Doc Review

The doc review looks for gaps and contradictions that the changes bring into the specs. It covers the changes that the procedure step names, plus every existing requirement and scenario in the specs on the branch that:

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
- When the inputs include drafts, each draft shows every state that the rules describe for its screen, and nothing in it contradicts a rule, apart from the differences between a screen and its draft that the inputs list as made by the user's polishing. (Wrong Behavior)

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
