# The dev-skills UI may make GitHub writes no skill makes

The dev-skills pane is slow to act on clicks, limited in what it can show, and tied to Claude Code. Reviewing a PR still means leaving for github.com. We add a second helper, the dev-skills UI: a browser view served by the plugin and started with `/dev-skills-ui`. It does everything the pane's Ideas tab does, and it also browses the repo, its branches, Issues and PRs. It may also make writes that no skill makes: approving a PR or requesting changes on it, filing an **Issue**, and fast-forwarding the local repo. That widens [ADR 0006](./0006-harness-specific-helpers-over-neutral-skills.md), whose helper rule allowed only what the skills already do.

The rest of 0006 still holds: no skill depends on the UI or mentions it, and deleting it leaves every skill working from a typed command. Every write goes through one registry of named actions on the server. **Idea** writes run the tracker doc's own commands, as [ADR 0007](./0007-pane-writes-through-tracker-commands.md) lets the pane do. GitHub writes run `gh`, and local-repo writes run `git`. Status changes and merges of Ideas stay with their skills, and the UI offers their commands to copy. ([ADR 0010](./0010-the-dev-skills-ui-runs-skills-through-the-users-own-harness.md) later lets the UI run a skill itself.)

## Considered Options

- **Trim the UI to what 0006 allows** (the Idea Backlog plus read-only browsing). Rejected: approving or rejecting a PR without leaving the flow is most of what the UI is for.
- **Make it a separate project**, a general GitHub client that knows about Ideas. Rejected for the reason 0006 rejected a separate UI plugin: one install should bring the skills and their UI together. [ADR 0014](./0014-the-dev-skills-ui-is-its-own-app-in-its-own-repo.md) later moves the UI to a repo of its own, still not as a general GitHub client.

## Consequences

- `SCOPE.md`'s helper exception names this widening.
- The action registry leaves room for a runner that sends a skill into a Claude session, or asks Claude, without reshaping the UI. Until that runner exists, the pane keeps its skill buttons.
- One server per machine, on a fixed port, serves every registered project under its own path. A change of address or a newer plugin version restarts it for all of them.
- On an address other than localhost, the stored token is the only thing between the network and your GitHub account, so the server warns at launch and rotates the token.
