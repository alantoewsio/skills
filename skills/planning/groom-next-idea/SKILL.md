---
name: groom-next-idea
description: "Groom the top-scored new Idea in the Idea Backlog."
disable-model-invocation: true
---

# Groom Next Idea

Use the **Idea operations** section of the issue tracker doc to list every `new` **Idea**. If the tracker doc has no such section, tell the user to re-run `/setup-dev-skills`, and stop.

Pick the one with the highest Score; on a tie, the oldest. With no `new` Ideas, say the Idea Backlog has none, and stop.

State the pick's id, name and Score. Then read `../groom-idea/SKILL.md` (the `groom-idea` skill beside this one) and follow it exactly, with that id.
