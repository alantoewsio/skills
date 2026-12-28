# Dev Skills

Agent skills for real engineering, not vibe coding.

> [!NOTE]
> Dev Skills is a fork of [mattpocock/skills](https://github.com/mattpocock/skills) by [Matt Pocock](https://www.aihero.dev). The skills, and the "Why These Skills Exist" write-up below, are his work, and all credit for them goes to him. To follow his changes and new skills, join [his newsletter](https://www.aihero.dev/s/skills-newsletter).

Developing real applications is hard. Approaches like GSD, BMAD, and Spec-Kit try to help by owning the process. But while doing so, they take away your control and make bugs in the process hard to resolve.

These skills are designed to be small, easy to adapt, and composable. They work with any model. They're based on decades of engineering experience. Hack around with them. Make them your own. Enjoy.

## Installation (30-second setup)

A plugin updates itself. [skills.sh](https://skills.sh) copies editable files into your project, and you update them by hand. Pick one per agent, because installing both gives you every skill twice.

### 1. Get the skills

<details>
<summary><strong>Claude Code</strong></summary>

```bash
claude plugin marketplace add alantoewsio/skills
claude plugin install dev-skills@dev-skills
```

Then, once, run `/plugin`, open **Marketplaces**, and enable auto-update for `dev-skills`. Third-party marketplaces don't update by default. Until then, update with `claude plugin marketplace update dev-skills`.

</details>

<details>
<summary><strong>Codex</strong></summary>

```bash
codex plugin marketplace add alantoewsio/skills
codex plugin add dev-skills@dev-skills
```

Updates itself at startup.

</details>

<details>
<summary><strong>GitHub Copilot</strong> (CLI and VS Code)</summary>

```bash
copilot plugin marketplace add alantoewsio/skills
copilot plugin install dev-skills@dev-skills
```

Then, once, add to `~/.copilot/settings.json`:

```json
{
  "extraKnownMarketplaces": {
    "dev-skills": { "source": { "source": "github", "repo": "alantoewsio/skills" }, "autoUpdate": true }
  }
}
```

In VS Code, run **Chat: Install Plugin From Source** and enter `https://github.com/alantoewsio/skills`. It updates daily.

</details>

<details>
<summary><strong>Gemini CLI</strong> (manual updates)</summary>

```bash
gemini skills install https://github.com/alantoewsio/skills.git --path skills/engineering
gemini skills install https://github.com/alantoewsio/skills.git --path skills/productivity
gemini skills install https://github.com/alantoewsio/skills.git --path skills/planning
```

Re-run all three commands to update.

</details>

<details>
<summary><strong>Any other agent, or editable files</strong> (manual updates)</summary>

```bash
npx skills@latest add alantoewsio/skills -a <agent>  # cursor, opencode, devin, windsurf, amp, pi; omit -a to choose
```

When the installer asks which skills to take, include `setup-dev-skills`. To update, run `npx skills@latest update`, and re-run `add` to pick up new skills.

To install one skill exactly as it was at a commit, pin the installer and use the full SHA:

```bash
npx skills@1.10.1 add https://github.com/alantoewsio/skills/tree/<full-sha>/skills/engineering/domain-modeling --copy
```

`skills-lock.json` records the commit it came from.

</details>

### 2. Run `/setup-dev-skills`

In your agent, run it once per repo. It will:

- Ask you which issue tracker you want to use (GitHub, GitLab, local files, or anything else you describe)
- Ask you what labels you apply to tickets when you triage them (`/triage` uses labels)
- Ask you where you want to save any docs we create

### 3. Bam - you're ready to go.

### Optional: the dev-skills pane (Claude Code)

The Claude Code plugin also brings a pane. Type `/dev-skills` to open it beside the chat, in the desktop app's Code tab or the terminal. It lists your Idea Backlog by Score, with buttons to add, vote on, groom, edit, reject or merge Ideas, plus the skills only you start, your `GLOSSARY.md`, and a **What next?** button that runs `ask-matt`. Every button just runs the matching slash command in the chat, so the skills work the same with or without it. See [docs/ui.md](./docs/ui.md).

## Why These Skills Exist

_This section is Matt Pocock's original write-up, in his words._

I built these skills as a way to fix common failure modes I see with Claude Code, Codex, and other coding agents.

### #1: The Agent Didn't Do What I Want

> "No-one knows exactly what they want"
>
> David Thomas & Andrew Hunt, [The Pragmatic Programmer](https://www.amazon.co.uk/Pragmatic-Programmer-Anniversary-Journey-Mastery/dp/B0833F1T3V)

**The Problem**. The most common failure mode in software development is misalignment. You think the dev knows what you want. Then you see what they've built - and you realize it didn't understand you at all.

This is just the same in the AI age. There is a communication gap between you and the agent. The fix for this is a **grilling session** - getting the agent to ask you detailed questions about what you're building.

**The Fix** is to use:

- [`/grill-me`](./skills/productivity/grill-me/SKILL.md) - for non-code uses
- [`/grill-with-docs`](./skills/engineering/grill-with-docs/SKILL.md) - same as [`/grill-me`](./skills/productivity/grill-me/SKILL.md), but adds more goodies (see below)

These are my most popular skills. They help you align with the agent before you get started, and think deeply about the change you're making. Use them _every_ time you want to make a change.

### #2: The Agent Is Way Too Verbose

> With a ubiquitous language, conversations among developers and expressions of the code are all derived from the same domain model.
>
> Eric Evans, [Domain-Driven-Design](https://www.amazon.co.uk/Domain-Driven-Design-Tackling-Complexity-Software/dp/0321125215)

**The Problem**: At the start of a project, devs and the people they're building the software for (the domain experts) are usually speaking different languages.

I felt the same tension with my agents. Agents are usually dropped into a project and asked to figure out the jargon as they go. So they use 20 words where 1 will do.

**The Fix** for this is a shared language. It's a document that helps agents decode the jargon used in the project.

<details>
<summary>
Example
</summary>

Here's an example [glossary](https://github.com/mattpocock/course-video-manager/blob/076a5a7a182db0fe1e62971dd7a68bcadf010f1c/CONTEXT.md) (still named `CONTEXT.md` at that pinned commit, from before the skills renamed the convention), from my `course-video-manager` repo. Which one is easier to read?

- **BEFORE**: "There's a problem when a lesson inside a section of a course is made 'real' (i.e. given a spot in the file system)"
- **AFTER**: "There's a problem with the materialization cascade"

This concision pays off session after session.

</details>

This is built into [`/grill-with-docs`](./skills/engineering/grill-with-docs/SKILL.md). It's a grilling session, but that helps you build a shared language with the AI, and document hard-to-explain decisions in ADR's.

It's hard to explain how powerful this is. It might be the single coolest technique in this repo. Try it, and see.

> [!TIP]
> A shared language has many other benefits than reducing verbosity:
>
> - **Variables, functions and files are named consistently**, using the shared language
> - As a result, the **codebase is easier to navigate** for the agent
> - The agent also **spends fewer tokens on thinking**, because it has access to a more concise language

### #3: The Code Doesn't Work

> "Always take small, deliberate steps. The rate of feedback is your speed limit. Never take on a task that’s too big."
>
> David Thomas & Andrew Hunt, [The Pragmatic Programmer](https://www.amazon.co.uk/Pragmatic-Programmer-Anniversary-Journey-Mastery/dp/B0833F1T3V)

**The Problem**: Let's say that you and the agent are aligned on what to build. What happens when the agent _still_ produces crap?

It's time to look at your feedback loops. Without feedback on how the code it produces actually runs, the agent will be flying blind.

**The Fix**: You need the usual tranche of feedback loops: static types, browser access, and automated tests.

For automated tests, a red-green-refactor loop is critical. This is where the agent writes a failing test first, then fixes the test. This helps give the agent a consistent level of feedback that results in far better code.

I've built a **[`/tdd`](./skills/engineering/tdd/SKILL.md) skill** you can slot into any project. It encourages red-green-refactor and gives the agent plenty of guidance on what makes good and bad tests.

For debugging, I've also built a **[`/diagnosing-bugs`](./skills/engineering/diagnosing-bugs/SKILL.md)** skill that wraps best debugging practices into a disciplined loop, gated phase by phase.

### #4: We Built A Ball Of Mud

> "Invest in the design of the system _every day_."
>
> Kent Beck, [Extreme Programming Explained](https://www.amazon.co.uk/Extreme-Programming-Explained-Embrace-Change/dp/0321278658)

> "The best modules are deep. They allow a lot of functionality to be accessed through a simple interface."
>
> John Ousterhout, [A Philosophy Of Software Design](https://www.amazon.co.uk/Philosophy-Software-Design-2nd/dp/173210221X)

**The Problem**: Most apps built with agents are complex and hard to change. Because agents can radically speed up coding, they also accelerate software entropy. Codebases get more complex at an unprecedented rate.

**The Fix** for this is a radical new approach to AI-powered development: caring about the design of the code.

This is built in to every layer of these skills:

- [`/to-spec`](./skills/engineering/to-spec/SKILL.md) quizzes you about which modules you're touching before creating a spec

And crucially, [`/improve-codebase-architecture`](./skills/engineering/improve-codebase-architecture/SKILL.md) surveys a codebase for deepening opportunities and hands you the candidates. I recommend running it on your codebase once every few days. It is a survey, not a rescue: on a genuinely old codebase it will find real candidates, but it won't untangle the mud for you.

### Summary

Software engineering fundamentals matter more than ever. These skills are my best effort at condensing these fundamentals into repeatable practices, to help you ship the best apps of your career. Enjoy.

## Reference

These split on one axis: who can invoke them. **User-invoked** skills are reachable only when you type them (e.g. `/grill-me`); their job is to orchestrate. **Model-invoked** skills can be invoked by you _or_ reached for automatically by the agent when the task fits; they hold the reusable discipline. A user-invoked skill may invoke model-invoked skills, but never another user-invoked one.

### Engineering

Daily code work.

**User-invoked**

- **[ask-matt](./skills/engineering/ask-matt/SKILL.md)**: Ask which skill or flow fits your situation. A router over the user-invoked skills in this repo.
- **[grill-with-docs](./skills/engineering/grill-with-docs/SKILL.md)**: Grilling session that also builds your project's domain model, sharpening terminology and updating `GLOSSARY.md` and ADRs inline.
- **[triage](./skills/engineering/triage/SKILL.md)**: Move issues through a state machine of triage roles.
- **[improve-codebase-architecture](./skills/engineering/improve-codebase-architecture/SKILL.md)**: Scan a codebase for deepening opportunities, present them as a visual HTML report, then grill through whichever one you pick.
- **[setup-dev-skills](./skills/engineering/setup-dev-skills/SKILL.md)**: Configure this repo for the engineering skills (issue tracker, triage labels, domain doc layout). Run once per repo before using the other engineering skills.
- **[to-spec](./skills/engineering/to-spec/SKILL.md)**: Turn the current conversation into a spec and publish it to the issue tracker. No interview, just synthesizes what you've already discussed.
- **[to-tickets](./skills/engineering/to-tickets/SKILL.md)**: Break any plan, spec, or conversation into a set of tracer-bullet tickets, each declaring its blocking edges, written as text in a local file, or as native blocking links on a real tracker.
- **[implement](./skills/engineering/implement/SKILL.md)**: Build the work described by a spec or set of tickets, driving `/tdd` before it changes behaviour and closing out with `/code-review` before committing.
- **[implement-spec](./skills/engineering/implement-spec/SKILL.md)**: Implement a whole spec on one integration branch. Works the tickets as a task graph, running implementer subagents across the ready frontier for maximum concurrency, then closes out with `/code-review`.
- **[wayfinder](./skills/engineering/wayfinder/SKILL.md)**: Plan a huge chunk of work, more than one agent session can hold, as a shared map of decision tickets on the issue tracker, and resolve them one at a time until the way to the destination is clear.
- **[retro](./skills/engineering/retro/SKILL.md)**: Suggest improvements to the coding agent's environment (navigation, automated checks, coding standards, steering files, tooling) after a session, most severe first.
- **[get-project-status](./skills/engineering/get-project-status/SKILL.md)**: Report where the project stands: open branches (merged ones marked safe to delete), open issues per triage role, open Ideas (`new`, being groomed with each one's exact status and next skill, in development, in uat), work waiting to be marked done or shipped, and the current release with what is waiting to ship. Read-only.
- **[sync-shipped](./skills/engineering/sync-shipped/SKILL.md)**: Bring Ideas and Issues up to date after a merge or a release: `done` once merged to the default branch, `shipped` once in a release. Lists what it can't trace instead of guessing.
- **[map-architecture](./skills/engineering/map-architecture/SKILL.md)**: Map a repo's architecture into a committed Architecture Model and render every relevant Architecture Diagram from it (Layer Stack, Context, Component, Service Topology, Sequence).
- **[grill-with-docs-visual](./skills/engineering/grill-with-docs-visual/SKILL.md)**: `grill-with-docs`, plus a live Layer Stack overlay of the change, re-rendered after every round.
- **[to-spec-visual](./skills/engineering/to-spec-visual/SKILL.md)**: `to-spec`, plus a Layer Stack overlay of what the spec adds, modifies, and removes, shown before it is published.
- **[to-tickets-visual](./skills/engineering/to-tickets-visual/SKILL.md)**: `to-tickets`, plus an Issue board linking each draft Issue to the Layer Stack blocks it touches, so you can judge how vertical the plan is.
- **[to-spec-idea](./skills/engineering/to-spec-idea/SKILL.md)**: `to-spec` for a groomed Idea: writes the spec and links it to the Idea.
- **[to-tickets-idea](./skills/engineering/to-tickets-idea/SKILL.md)**: `to-tickets` for a groomed Idea: publishes the tickets and links them to the Idea.
- **[implement-idea](./skills/engineering/implement-idea/SKILL.md)**: `implement` for an Idea: marks it development while building, uat once its pull request opens, and done once its linked work is merged.
- **[implement-spec-idea](./skills/engineering/implement-spec-idea/SKILL.md)**: `implement-spec` for an Idea: marks it development while building, uat once its pull request opens, and done once the spec is merged.
- **[to-uat-plan](./skills/engineering/to-uat-plan/SKILL.md)**: Write a UAT plan for a branch or pull request: numbered steps a person tries, each with its expected result and the requirement it checks, published as one pull request comment to tick.
- **[to-uat-plan-idea](./skills/engineering/to-uat-plan-idea/SKILL.md)**: `to-uat-plan` for an Idea in `uat`: finds the pull request that builds it and writes its UAT plan there.
- **[to-spec-idea-visual](./skills/engineering/to-spec-idea-visual/SKILL.md)**: `to-spec-idea`, plus the `to-spec-visual` change overlay.
- **[to-tickets-idea-visual](./skills/engineering/to-tickets-idea-visual/SKILL.md)**: `to-tickets-idea`, plus the `to-tickets-visual` Issue board.

**Model-invoked**

- **[prototype](./skills/engineering/prototype/SKILL.md)**: Build a throwaway prototype to answer a design question, either a single shareable HTML file for state/logic questions, or several radically different UI variations toggleable from one route.
- **[ux-design](./skills/engineering/ux-design/SKILL.md)**: Design the interaction of a UI component or screen (states, keyboard and focus model) as an Interaction spec, reusing the UI components the app already has and building only the missing ones, with ui-sdk where the framework supports it.
- **[diagnosing-bugs](./skills/engineering/diagnosing-bugs/SKILL.md)**: Disciplined diagnosis loop for hard bugs and performance regressions: build a feedback loop that goes red on this bug → minimise → hypothesise → instrument → fix → regression-test.
- **[research](./skills/engineering/research/SKILL.md)**: Investigate a question against high-trust primary sources and capture the findings as a cited Markdown file in the repo, run as a background agent.
- **[tdd](./skills/engineering/tdd/SKILL.md)**: Test-driven development with a red-green-refactor loop. Builds features or fixes bugs one vertical slice at a time.
- **[domain-modeling](./skills/engineering/domain-modeling/SKILL.md)**: Actively build and sharpen a project's domain model: challenge terms against the glossary, stress-test with edge-case scenarios, and update `GLOSSARY.md` and ADRs inline.
- **[codebase-design](./skills/engineering/codebase-design/SKILL.md)**: Shared discipline and vocabulary for designing deep modules: a lot of behaviour behind a small interface, placed at a clean seam, testable through that interface.
- **[code-review](./skills/engineering/code-review/SKILL.md)**: Two-axis review of the diff since a fixed point: **Standards** (does it follow the repo's coding standards, plus a Fowler smell baseline?) and **Spec** (does it faithfully implement the originating issue/spec?), run as parallel sub-agents so neither pollutes the other.
- **[pr](./skills/engineering/pr/SKILL.md)**: The shape a pull request body should take: a summary as the smallest visual that makes the change clear, before/after evidence that it works, and a merge-danger call (one-way or two-way door, plus blast radius).
- **[wizard](./skills/engineering/wizard/SKILL.md)**: Generate an interactive bash wizard that walks a human through steps only they can perform: provisioning infrastructure, setting up credentials or CI secrets, walking an unfamiliar third-party dashboard, or running a one-off migration or cutover.
- **[architecture-visuals](./skills/engineering/architecture-visuals/SKILL.md)**: Render Architecture Diagrams (Layer Stack, change overlay, Issue board) from the repo's Architecture Model as one self-contained HTML page, shown inline where the harness can, or as a link.

### Planning

The Idea Backlog: ideas you aren't ready to groom yet, kept as Issues in your tracker.

**User-invoked**

- **[add-idea](./skills/planning/add-idea/SKILL.md)**: Capture an idea in the Idea Backlog for later, without grooming it.
- **[view-ideas](./skills/planning/view-ideas/SKILL.md)**: List the new Ideas by Score, the Ideas in a status you give, or the full record of the Ideas you name.
- **[edit-idea](./skills/planning/edit-idea/SKILL.md)**: Change an Idea's name, description or Score, vote on it, or set a rejected Idea back to new.
- **[check-idea](./skills/planning/check-idea/SKILL.md)**: Check whether one Idea's status is right against what is merged and released, and propose the right one with its evidence. Writes nothing until you accept.
- **[reject-idea](./skills/planning/reject-idea/SKILL.md)**: Set one or more Ideas to rejected, leaving their contents as they are.
- **[merge-ideas](./skills/planning/merge-ideas/SKILL.md)**: Merge two or more new Ideas into the first one listed, combining their descriptions and Scores.
- **[groom-idea](./skills/planning/groom-idea/SKILL.md)**: Groom an Idea: the `grill-with-docs` interview, seeded with the Idea's name and description, ending with the next commands filled in.
- **[groom-next-idea](./skills/planning/groom-next-idea/SKILL.md)**: `groom-idea` on the top-scored new Idea.
- **[groom-idea-visual](./skills/planning/groom-idea-visual/SKILL.md)**: `groom-idea`, plus a live Layer Stack overlay of the change, re-rendered after every round.
- **[groom-next-idea-visual](./skills/planning/groom-next-idea-visual/SKILL.md)**: `groom-next-idea`, plus the same live overlay.

**Model-invoked**

- **[set-idea-status](./skills/planning/set-idea-status/SKILL.md)**: Write an Idea's status or its linked spec and tickets. Every Idea skill and `-idea` variant writes status and links through it.

### Productivity

General workflow tools, not code-specific.

**User-invoked**

- **[grill-me](./skills/productivity/grill-me/SKILL.md)**: Get relentlessly interviewed about a plan or design until every branch of the design tree is resolved.
- **[handoff](./skills/productivity/handoff/SKILL.md)**: Compact the current conversation into a handoff document so another agent can continue the work.
- **[teach](./skills/productivity/teach/SKILL.md)**: Teach the user a new skill or concept over multiple sessions, using the current directory as a stateful teaching workspace.
- **[to-questionnaire](./skills/productivity/to-questionnaire/SKILL.md)**: Turn a decision you can't answer alone into a Markdown questionnaire for the one person who can, filled in async, or together over a meeting. It grills you about the send (who it's for, what you need back), not the subject.
- **[wait-what](./skills/productivity/wait-what/SKILL.md)**: Fire this the moment a message doesn't land. The agent re-pitches it with the context you're missing, in plain English, using your `GLOSSARY.md` vocabulary.

**Model-invoked**

- **[grilling](./skills/productivity/grilling/SKILL.md)**: Interview the user relentlessly about a plan, decision, or idea until every branch of the design tree is resolved. The reusable interview primitive behind `grill-me`, `grill-with-docs`, `triage`, `wayfinder` and `improve-codebase-architecture`.
- **[writing-for-agents](./skills/productivity/writing-for-agents/SKILL.md)**: Writing documents for agents: skills, AGENTS.md/CLAUDE.md, and any doc an agent reaches by a pointer.
