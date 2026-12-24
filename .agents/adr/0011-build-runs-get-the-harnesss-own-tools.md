# Build runs get the harness's own tools

[ADR 0010](./0010-the-dev-skills-ui-runs-skills-through-the-users-own-harness.md) gives a **Skill run** no shell: it asks for commands through one tool of ours, and may write only on the turn after the user accepts a proposal. That fits a skill that reads and files Issues, but not one that builds: implementing needs edits, tests, builds, commits and a pull request, in whatever commands the project uses. Build, the step the dev-skills UI offers after grooming, runs `/implement-spec-idea` or `/implement-idea` as a Skill run that keeps the harness's own tools, shell and sub-agents included. Its writes are held to a worktree of its own, under the harness's sandbox and the user's own permission rules, and every permission prompt the harness raises is shown in the UI as a question to approve or deny. Grooming, spec and ticket runs keep ADR 0010's rules unchanged.

## Considered Options

- **Keep Build to our command tool, with a list of the project's build and test commands.** Rejected: no fixed list covers what implementing a feature needs, and a list wide enough to build with is a shell in all but name.
- **Have Build open a real Claude Code or Codex session and only watch it.** Rejected: the user wants to approve, revise and test from the UI without switching surfaces, and a watched session can't show its permission prompts there.
- **Run Build in the project's own folder.** Rejected: an agent with a shell in the working copy can disturb uncommitted work; a worktree confines it, and removing the worktree undoes it.

## Consequences

- **Issue** text can be written by anyone, and Build now reads it with a shell in reach. The worktree, the harness's sandbox and the prompts shown in the UI are the guards; the server adds no command list of its own to Build.
- How many of those prompts reach the UI is the user's **Permission mode**, picked per project in the flyout: by default Claude's `auto` and Codex's "Approve for me", which only ask about risky actions, as the harnesses' own desktop apps do. Asking about every action proved too much to build with. The user may also pick a mode that never asks (Bypass permissions, Full access), which leaves the worktree and the sandbox as the only guards; that is their choice to make, not the server's. Every Build turn of an Idea, Send checks and UAT revisions included, runs under it, along with the permission rules of the main checkout's own `.claude` settings, which the worktree lacks.
- A Build run is started only by the user's click, never by text the agent read, as with every other write in ADR 0010.
- On Codex, Build is unavailable until its shell can run under the same guard through `app-server`; the button says why.
- Build is capped no further than any Skill run: an Idea has at most one unfinished run.
