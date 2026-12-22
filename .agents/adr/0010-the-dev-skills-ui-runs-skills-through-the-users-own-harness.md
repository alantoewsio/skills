# The dev-skills UI runs skills through the user's own harness

The dev-skills UI could only offer a skill's command to copy into a session. It may now start the skill itself, as a **Skill run**, and show the whole exchange on the page. This builds the runner that [ADR 0008](./0008-dev-skills-ui-may-write-github-directly.md) left room for. The first one is a Check button on an **Idea**, which runs a new harness-neutral skill, `/check-idea`.

The server starts the `claude` or `codex` program the user has already installed and signed in to, unmodified, so the work uses their own subscription. It never reads, stores or passes on a login or token. Skill runs are off until the user turns them on. Neither Anthropic's nor OpenAI's published terms clearly cover a local page that drives their program, so we ask both before releasing this to other people.

The helper rule of [ADR 0006](./0006-harness-specific-helpers-over-neutral-skills.md) still holds: the UI adds its reply format when it starts a skill, the skill never mentions the UI, and typing the command does the same work.

Every reply has a fixed structure: a message, evidence, whether the skill has finished, and a **Round** of zero or more questions, each with its own recommended answer and choices. Check asks one question at most, but the structure is built for grilling, where many Rounds each hold many questions.

The agent can only read until the user accepts a proposal. Each turn is a separate process, so permission to write is given for that one turn. **Issue** text can be written by anyone, so permission comes from the user's click and never from text the agent read. A typed instruction produces a new proposal, not a write.

The agent gets no shell, in either harness. It asks for commands through one tool of ours, which compares every word with the turn's list and runs the command without a shell. File reading is limited to the project and the plugin's folder. Claude reaches that tool as an MCP server it starts, and keeps its own Read, Glob and Grep, held to those folders. Codex runs through its `app-server` mode with its shell, file tools and other built-in tools turned off, and gets two tools that our server answers itself: the same command tool, and a file reader that refuses any path leading out of those folders, links and junctions included. Codex's own approvals play no part: the server approves nothing it asks.

## Considered Options

- **Hold Claude to the list with its own permission rules.** Rejected: they match the start of a command, while options such as `git log --output=<file>` turn a read into a write, and Claude Code runs some shell commands without asking.
- **Call the model APIs with a key.** Rejected: the user wants to use the subscription they already pay for.
- **Keep the check as a prompt inside the UI.** Rejected: it would break the ADR 0006 test, since deleting the UI would delete the capability.
- **Let the server write the new status itself on Accept.** Rejected: status changes stay with `set-idea-status`, at the cost of one short extra turn.
- **Show a raw chat.** Rejected: the page would have to guess when to draw buttons, and could not tell one question from the next.
- **Run Codex with no sandbox.** Rejected: its sandbox blocks `gh`, but removing it lets text in an Issue reach an agent with full access.
- **Keep Codex's shell and approve only listed commands through `app-server`.** Rejected after a test with Codex CLI 0.163.0 (#58): a command that matches an `allow` rule in the user's own `~/.codex/rules` runs without a request and outside the sandbox, and `app-server` has no switch to leave those rules out. An approved `gh` also stays in the sandbox, without network or login, unless the model itself asks to leave it. A separate Codex home folder leaves the rules out, but isn't signed in.
- **Turn Skill runs off when the server listens on the network.** Rejected: whoever exposes it to an insecure network puts a web application firewall in front.

## Consequences

- `SCOPE.md`'s helper exception names Skill runs.
- With `listen`, a leaked access token now also lets its holder start an agent on the machine.
- `claude -p` uses `ANTHROPIC_API_KEY` over the subscription whenever it is set, so the UI warns before a run that would be billed to the key. Codex runs without `OPENAI_API_KEY` and `CODEX_API_KEY`, so it is billed to the login `codex login status` reports, and the UI warns when that login is an API key.
- Codex's tools are turned off one by one, with features, `-c` settings and each MCP server of the user's settings by name, and the project is marked untrusted so its `.codex` folder counts for nothing. A later Codex may add a tool, so the server ends a turn on any item, hook or approval request it doesn't expect, refuses requests it doesn't know, and sends `environments: []` on every turn, since Codex doesn't keep it with the conversation. Each new Codex version needs its tool list checked again. `dynamicTools` and `environments` are experimental parts of `app-server`.
- Codex 0.163.0's `app-server` shows no turn's tool list before the model runs, so the item check is the only one. It starts the user's MCP servers at `thread/start`, not on `config/read`, so the process that reads their names starts none.
- Codex's commands are the server's own children, not Codex's, so they run under the same guard as a harness and are ended with everything they started on Stop, at the turn's end, and when the server dies.
- The file reader refuses network and device paths, streams, device names and short names by their spelling, before any lookup: looking up a network path on Windows already connects to its host. Claude Code 2.1.353's Read, Glob and Grep under `--restricted` were seen to refuse a network path without looking up its host.
- Accept also allows `gh label create` for each Idea status label the repo is missing: the tracker doc's Set status requires them, the server fixes their names, and Codex refused to go on without it.
- Without a shell, Codex reads a skill's `SKILL.md` with our file reader instead of loading the skill, and is told the turn's commands in every message, since its tools were fixed when the conversation began.
- Being signed in to the Claude desktop app does not sign in the `claude` program. The UI checks first and names the login command.
- The harness is a setting, for the machine or a project. With only one installed it is used without asking; with both, the user picks one. A run keeps the harness it started with.
- Skill runs are saved, so a page reload or a server restart resumes at the same Round. An Idea has at most one unfinished run.
- Check works in the project's own folder, since it changes no files. Later skills that write code each get their own worktree.
- Check may still run `git fetch origin --tags`, because `/check-idea` stops without fresh refs and it updates only the clone's view of the code host, never the working files.
