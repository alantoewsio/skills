# Engineering

Skills I use daily for code work.

## User-invoked

Reachable only when you type them (Claude Code: `disable-model-invocation: true`; Codex: `policy.allow_implicit_invocation: false` in `agents/openai.yaml`).

- **[ask-matt](./ask-matt/SKILL.md)**: Ask which skill or flow fits your situation. A router over the user-invoked skills in this repo.
- **[grill-with-docs](./grill-with-docs/SKILL.md)**: Grilling session that also builds your project's domain model, sharpening terminology and updating `GLOSSARY.md` and ADRs inline.
- **[triage](./triage/SKILL.md)**: Move issues through a state machine of triage roles.
- **[improve-codebase-architecture](./improve-codebase-architecture/SKILL.md)**: Scan a codebase for deepening opportunities, present them as a visual HTML report, then grill through whichever one you pick.
- **[setup-dev-skills](./setup-dev-skills/SKILL.md)**: Configure this repo for the engineering skills (issue tracker, triage labels, domain doc layout). Run once per repo.
- **[to-spec](./to-spec/SKILL.md)**: Turn the current conversation into a spec and publish it to the issue tracker.
- **[to-tickets](./to-tickets/SKILL.md)**: Break any plan, spec, or conversation into a set of tracer-bullet tickets, each declaring its blocking edges, whether as text in a local file or as native blocking links on a real tracker.
- **[implement](./implement/SKILL.md)**: Build the work described by a spec or set of tickets, driving `/tdd` before it changes behaviour and closing out with `/code-review` before committing.
- **[implement-spec](./implement-spec/SKILL.md)**: Implement a whole spec on one integration branch. Works the tickets as a task graph, running implementer subagents across the ready frontier for maximum concurrency, then closes out with `/code-review`.
- **[wayfinder](./wayfinder/SKILL.md)**: Plan a huge chunk of work (more than one agent session can hold) as a shared map of decision tickets on the issue tracker, resolved one at a time until the way to the destination is clear.
- **[retro](./retro/SKILL.md)**: Suggest improvements to the coding agent's environment (navigation, automated checks, coding standards, steering files, tooling) after a session, most severe first.
- **[get-project-status](./get-project-status/SKILL.md)**: Report where the project stands: open branches, open issues per triage role, open Ideas (`new`, being groomed with each one's exact status and next skill, in development, in uat), work waiting to be marked done or shipped, and the current release. Read-only.
- **[sync-shipped](./sync-shipped/SKILL.md)**: Bring Ideas and Issues up to date after a merge or a release: `done` once merged to the default branch, `shipped` once in a release. Lists what it can't trace instead of guessing.
- **[map-architecture](./map-architecture/SKILL.md)**: Map a repo's architecture into a committed Architecture Model and render every relevant Architecture Diagram from it.
- **[grill-with-docs-visual](./grill-with-docs-visual/SKILL.md)**: `grill-with-docs`, plus a live Layer Stack overlay of the change, re-rendered after every round.
- **[to-spec-visual](./to-spec-visual/SKILL.md)**: `to-spec`, plus a Layer Stack overlay of what the spec adds, modifies, and removes, shown before it is published.
- **[to-tickets-visual](./to-tickets-visual/SKILL.md)**: `to-tickets`, plus an Issue board linking each draft Issue to the Layer Stack blocks it touches.
- **[to-spec-idea](./to-spec-idea/SKILL.md)**: `to-spec` for a groomed Idea: writes the spec and links it to the Idea.
- **[to-tickets-idea](./to-tickets-idea/SKILL.md)**: `to-tickets` for a groomed Idea: publishes the tickets and links them to the Idea.
- **[implement-idea](./implement-idea/SKILL.md)**: `implement` for an Idea: marks it development while building, uat once its pull request opens, and done once its linked work is merged.
- **[implement-spec-idea](./implement-spec-idea/SKILL.md)**: `implement-spec` for an Idea: marks it development while building, uat once its pull request opens, and done once the spec is merged.
- **[to-uat-plan](./to-uat-plan/SKILL.md)**: Write a UAT plan for a branch or pull request: numbered steps a person tries, each with its expected result and the requirement it checks, published as one pull request comment to tick.
- **[to-uat-plan-idea](./to-uat-plan-idea/SKILL.md)**: `to-uat-plan` for an Idea in `uat`: finds the pull request that builds it and writes its UAT plan there.
- **[to-spec-idea-visual](./to-spec-idea-visual/SKILL.md)**: `to-spec-idea`, plus the `to-spec-visual` change overlay.
- **[to-tickets-idea-visual](./to-tickets-idea-visual/SKILL.md)**: `to-tickets-idea`, plus the `to-tickets-visual` Issue board.

## Model-invoked

Model- or user-reachable (rich trigger phrasing so the model can reach for them).

- **[prototype](./prototype/SKILL.md)**: Build a throwaway prototype to answer a design question: a single shareable HTML file for state/logic, or several toggleable UI variations.
- **[ux-design](./ux-design/SKILL.md)**: Design the interaction of a UI component or screen as an Interaction spec, reusing the app's existing UI components and building only the missing ones, with ui-sdk where the framework supports it.

- **[diagnosing-bugs](./diagnosing-bugs/SKILL.md)**: Disciplined diagnosis loop for hard bugs and performance regressions: build a feedback loop that goes red on this bug → minimise → hypothesise → instrument → fix → regression-test.
- **[research](./research/SKILL.md)**: Investigate a question against high-trust primary sources and capture the findings as a cited Markdown file in the repo, run as a background agent.
- **[tdd](./tdd/SKILL.md)**: Test-driven development with a red-green-refactor loop. Builds features or fixes bugs one vertical slice at a time.
- **[domain-modeling](./domain-modeling/SKILL.md)**: Actively build and sharpen a project's domain model by challenging terms, stress-testing with scenarios, and updating `GLOSSARY.md` and ADRs inline.
- **[codebase-design](./codebase-design/SKILL.md)**: Shared discipline and vocabulary for designing deep modules: small interfaces, clean seams, testable through the interface.
- **[code-review](./code-review/SKILL.md)**: Two-axis review of the diff since a fixed point: **Standards** (does it follow the repo's coding standards, plus a Fowler smell baseline?) and **Spec** (does it faithfully implement the originating issue/spec?), run as parallel sub-agents.
- **[pr](./pr/SKILL.md)**: The shape a pull request body should take: a summary as the smallest visual that makes the change clear, before/after evidence that it works, and a merge-danger call (one-way or two-way door, plus blast radius).
- **[wizard](./wizard/SKILL.md)**: Generate an interactive bash wizard that walks a human through steps only they can perform: provisioning infrastructure, setting up credentials or CI secrets, walking an unfamiliar third-party dashboard, or running a one-off migration or cutover.
- **[architecture-visuals](./architecture-visuals/SKILL.md)**: Render Architecture Diagrams (Layer Stack, change overlay, Issue board) from the repo's Architecture Model as one self-contained HTML page.
