# Document Model

This file says what each document under `docs/`, `tests/manual/`, and `design/` holds, and which ones describe current behavior. Read it before reading or writing any of them, whether or not the work changes anything. Paths to files of the `sdd` skill, such as `references/spec-conventions.md`, are relative to the skill's directory, `.agents/skills/sdd/`.

<!-- prettier-ignore -->
| Path | Contains | Does Not Contain (Belongs In) |
| --- | --- | --- |
| `docs/specs/product.md` | Positioning, target users, scope (including what each pricing plan offers), non-goals, glossary | Behavior requirements (capability spec); technical choices (`architecture.md`); feature timelines (`roadmap.md`) |
| `docs/specs/architecture.md` | Current technical architecture, with inline rationale: services, deployment, data model, the feature-to-code map, and the domain rules of capabilities that have no spec yet | User-visible behavior of a capability that has a spec (capability spec); planned architecture (the branch of the plan or change that makes it); full decision discussions (archived plan); what an agent can read from the repo's files, such as commands, config values, and CI job steps (those files) |
| `docs/specs/ui-guidelines.md` | Rules that every screen and every piece of UI copy follow | Behavior of one capability (capability spec); how to design a screen (`product-designer` skill) |
| `docs/specs/<capability>.md` | Implemented behavior of one product capability | Planned behavior (the spec files on the branch of the plan or change that makes it, until its PR merges); issues left for a later plan (`roadmap.md`); a rule another requirement states (that requirement, cited by ID); technical structure (`architecture.md`); implementation details such as tables, classes, libraries (code); the text of the legal pages (code) |
| `docs/plans/NNNN-slug.md` | A plan whose PR has not merged; it exists only on that PR's branch, never on `main` | Step-by-step implementation (left to the implementer); test names (test code); manual check steps (`tests/manual/`) |
| `docs/plans/archive/NNNN-slug.md` | Done plans, and plans abandoned before each plan had a single PR | Any edit after the PR that archives it merges; current behavior (specs) |
| `docs/plans/roadmap.md` | Dependency graph, vision for unfinished features, and known issues on `main` awaiting a fix | Detailed requirements (the stage's plan); work in progress (its open PR); finished features' descriptions (specs) |
| `tests/manual/<capability>.md` | Steps and expected results for the scenarios of `<capability>.md` that need a manual check | Results of a check (PR body); scenarios that automated tests cover fully (test code) |
| `design/<feature>.html` | Interactive drafts of screens, made with the `product-designer` skill, including the details of a screen that `references/spec-conventions.md` keeps out of a spec | Rules that `references/spec-conventions.md` lets a spec hold (capability spec); production code (`frontend/`); how a screen looks once its implementation starts (`frontend/`; the draft is never updated to match the implementation, including changes made while polishing) |

Specs on the `main` branch describe only what the code on `main` implements. Two parts are the exception: the positioning, target users, scope, and non-goals in `product.md`, and the whole of `ui-guidelines.md`. They describe the intended product and bound every plan and change. A screen on `main` that breaks a rule of `ui-guidelines.md` has a bug, and fixing it restores spec'd behavior. A plan or a change writes future behavior into the spec files on its branch, and that text reaches `main` only when the PR merges together with the code that implements it.

Capabilities built before this workflow have no spec until a backfill writes one. The feature-to-code map in `architecture.md` lists every capability and links its spec once it has one. Until then, the code on `main` is the only full description of the capability's behavior, and the "Domain 規則" section of `architecture.md` holds its domain rules.

Archived plans are history. Never treat them as current guidance; read them only to understand why something is the way it is. The requirement and scenario IDs in them, and in merged PR descriptions, are the IDs of their time: an ID may since have been removed, moved to another spec, or reused.

Nothing in `docs/specs/` or `roadmap.md` is final. If you see a better approach than what they describe, including a decision the user already made, propose it before acting on it: state the trade-offs, address any recorded reason the alternative was rejected, and let the user decide. Until the user agrees, follow the documents as written.
