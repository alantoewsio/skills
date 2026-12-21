# The dev-skills UI runs skills through the user's own harness

The dev-skills UI could only offer a skill's command to copy into a session. It may now start the skill itself, as a **Skill run**, and show the whole exchange on the page. This builds the runner that [ADR 0008](./0008-dev-skills-ui-may-write-github-directly.md) left room for. The first one is a Check button on an **Idea**, which runs a new harness-neutral skill, `/check-idea`.

The server starts the `claude` or `codex` program the user has already installed and signed in to, unmodified, so the work uses their own subscription. It never reads, stores or passes on a login or token. Skill runs are off until the user turns them on. Neither Anthropic's nor OpenAI's published terms clearly cover a local page that drives their program, so we ask both before releasing this to other people.

The helper rule of [ADR 0006](./0006-harness-specific-helpers-over-neutral-skills.md) still holds: the UI adds its reply format when it starts a skill, the skill never mentions the UI, and typing the command does the same work.

Every reply has a fixed structure: a message, evidence, whether the skill has finished, and a **Round** of zero or more questions, each with its own recommended answer and choices. Check asks one question at most, but the structure is built for grilling, where many Rounds each hold many questions.

The agent can only read until the user accepts a proposal. Each turn is a separate process, so permission to write is given for that one turn. **Issue** text can be written by anyone, so permission comes from the user's click and never from text the agent read. A typed instruction produces a new proposal, not a write.

The agent gets no shell. It asks for commands through one tool of ours, which compares every word with the turn's list and runs the command without a shell. File reading is limited to the project and the plugin's folder.

## Considered Options

- **Hold Claude to the list with its own permission rules.** Rejected: they match the start of a command, while options such as `git log --output=<file>` turn a read into a write, and Claude Code runs some shell commands without asking.
- **Call the model APIs with a key.** Rejected: the user wants to use the subscription they already pay for.
- **Keep the check as a prompt inside the UI.** Rejected: it would break the ADR 0006 test, since deleting the UI would delete the capability.
- **Let the server write the new status itself on Accept.** Rejected: status changes stay with `set-idea-status`, at the cost of one short extra turn.
- **Show a raw chat.** Rejected: the page would have to guess when to draw buttons, and could not tell one question from the next.
- **Run Codex with no sandbox.** Rejected: its sandbox blocks `gh`, but removing it lets text in an Issue reach an agent with full access. We use Codex's `app-server` mode instead, approving only listed commands. That mode is experimental and untested here; if it can't do this, Claude ships alone.
- **Turn Skill runs off when the server listens on the network.** Rejected: whoever exposes it to an insecure network puts a web application firewall in front.

## Consequences

- `SCOPE.md`'s helper exception names Skill runs.
- With `listen`, a leaked access token now also lets its holder start an agent on the machine.
- `claude -p` uses `ANTHROPIC_API_KEY` over the subscription whenever it is set, so the UI warns before a run that would be billed to the key.
- Being signed in to the Claude desktop app does not sign in the `claude` program. The UI checks first and names the login command.
- Skill runs are saved, so a page reload or a server restart resumes at the same Round. An Idea has at most one unfinished run.
- Check works in the project's own folder, since it changes no files. Later skills that write code each get their own worktree.
- Check may still run `git fetch origin --tags`, because `/check-idea` stops without fresh refs and it updates only the clone's view of the code host, never the working files.
