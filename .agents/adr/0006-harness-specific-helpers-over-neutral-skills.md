# Harness-specific helpers over harness-neutral skills

The skills are harness-neutral text, and `SCOPE.md` turns away harness-specific branches. A desktop UI that guides the user (a live **Idea Backlog**, the next skill one click away) can only be built with one harness's extension mechanism. We allow it, on one condition: a harness-specific (or harness-type-specific, such as desktop vs CLI) helper is in scope when it only exposes capabilities the harness-neutral skills already provide. It never changes what a skill does, and no skill depends on it or mentions it. The test: delete the helper, and every skill still works, unchanged, from a typed command.

The first helper is a Claude Code mod (the dev-skills pane, `hooks/` and `types/` at the plugin root), shipped inside the `dev-skills` plugin so one install brings skills and UI together. Every write it offers sends a skill's slash command into the session, except an **Idea**'s name, description and Score, which [ADR 0007](./0007-pane-writes-through-tracker-commands.md) lets it write through the tracker doc's own commands. Where it reads, it reads repo files or the same tracker operations the skills use. A Codex UI waits for Codex to render MCP Apps reliably, and will be a second view over the same core.

## Considered Options

- **Keep the repo text-only.** Rejected: the failures are about the chat surface itself (remembering the next step, following a structured process in a linear transcript, extending a process with your own Steps), and text cannot fix them.
- **Ship the UI as its own plugin or repo.** Rejected: the user wants one install that brings everything, and a mod degrades safely (no surface, no pane) where it cannot draw. This still holds for the pane; [ADR 0014](./0014-the-dev-skills-ui-is-its-own-app-in-its-own-repo.md) moves the dev-skills UI to a repo of its own.
- **Build an MCP App first, for both Claude and Codex.** Rejected for now: Codex Desktop widgets were reported broken in August 2026, and an inline card scrolls away with the chat instead of staying in view.

## Consequences

- `SCOPE.md` names this exception beside its "harness-specific branch" rule.
- A skills.sh install gets the skills without the UI. That is accepted.
- Codex reads a `.claude-plugin` plugin's `hooks/hooks.json` as its own command hooks and does not know the mod's `modules` key, so a Codex install may log a hooks parse warning. The skills still load.
- The UI holds no routing of its own: its **What next?** runs `ask-matt`.
