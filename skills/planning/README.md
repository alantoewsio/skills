# Planning

Skills for the **Idea Backlog**: capture ideas you aren't ready to groom, rank them, and groom the best one into a spec when you are. Ideas live as Issues in the tracker `/setup-dev-skills` configured.

## User-invoked

Reachable only when you type them (Claude Code: `disable-model-invocation: true`; Codex: `policy.allow_implicit_invocation: false` in `agents/openai.yaml`).

- **[add-idea](./add-idea/SKILL.md)**: Capture an idea in the Idea Backlog for later, without grooming it.
- **[view-ideas](./view-ideas/SKILL.md)**: List the new Ideas by Score, the Ideas in a status you give, or the full record of the Ideas you name.
- **[edit-idea](./edit-idea/SKILL.md)**: Change an Idea's name, description or Score, vote on it, or set a rejected Idea back to new.
- **[check-idea](./check-idea/SKILL.md)**: Check whether one Idea's status is right against what is merged and released, and propose the right one with its evidence. Writes nothing until you accept.
- **[reject-idea](./reject-idea/SKILL.md)**: Set one or more Ideas to rejected, leaving their contents as they are.
- **[merge-ideas](./merge-ideas/SKILL.md)**: Merge two or more new Ideas into the first one listed, combining their descriptions and Scores.
- **[groom-idea](./groom-idea/SKILL.md)**: Groom an Idea: the `grill-with-docs` interview, seeded with the Idea's name and description, ending with the next commands filled in.
- **[groom-next-idea](./groom-next-idea/SKILL.md)**: `groom-idea` on the top-scored new Idea.
- **[groom-idea-visual](./groom-idea-visual/SKILL.md)**: `groom-idea`, plus a live Layer Stack overlay of the change, re-rendered after every round.
- **[groom-next-idea-visual](./groom-next-idea-visual/SKILL.md)**: `groom-next-idea`, plus the same live overlay.

## Model-invoked

Model- or user-reachable (rich trigger phrasing so the model can reach for them).

- **[set-idea-status](./set-idea-status/SKILL.md)**: Write an Idea's status or its linked spec and tickets. Every Idea skill and `-idea` variant writes status and links through it.
