## What it does

`edit-idea` changes one Idea, named by its id: its name, its description or its Score, a vote up or down, or setting a `rejected` Idea back to `new`. You say what to change in your own words, and it shows the affected fields before and after.

On its own it moves an Idea's status in one direction only, from `rejected` back to `new`. Every other status move belongs to the skill that does the work behind it, so a status always means something actually happened.

## When to reach for it

You invoke this by typing `/edit-idea <id>`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own.

| You want | It does |
| --- | --- |
| A new name or description | Rewrites it in place |
| A vote up or down | Moves the Score by one, or by the number you give, never below 0 |
| A specific Score | Sets it to that whole number |
| A rejected Idea back on the list | Sets it to `new` |

For the other status moves:

| Move | Use |
| --- | --- |
| To `rejected` | [reject-idea](https://aihero.dev/skills-reject-idea) |
| To `grooming` | [groom-idea](https://aihero.dev/skills-groom-idea) |
| To `has-spec` | [to-spec-idea](https://aihero.dev/skills-to-spec-idea) |
| To `has-tickets` | [to-tickets-idea](https://aihero.dev/skills-to-tickets-idea) |
| To `development` or `uat` | [implement-idea](https://aihero.dev/skills-implement-idea) or [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea) |
| To `done` or `shipped` | [sync-shipped](https://aihero.dev/skills-sync-shipped), once the work is merged or released |
| A status you doubt | [check-idea](https://aihero.dev/skills-check-idea), which finds the evidence and proposes the right one |
| A status you know is wrong | A correction through [set-idea-status](https://aihero.dev/skills-set-idea-status), with your evidence and your yes |

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it.

## Where it fits

A backlog-maintenance step between capture and grooming: `add-idea → (view-ideas / edit-idea / merge-ideas / reject-idea) → groom-idea`. Votes cast here are what [groom-next-idea](https://aihero.dev/skills-groom-next-idea) ranks by. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
