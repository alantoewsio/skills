## What it does

`groom-next-idea` picks the `new` Idea with the highest Score (the oldest, on a tie), states its id, name and Score, and then grooms it exactly as [groom-idea](https://aihero.dev/skills-groom-idea) does.

You don't choose the Idea; the Score does. That is the point: votes you cast with [edit-idea](https://aihero.dev/skills-edit-idea) decide what gets worked on next.

## When to reach for it

You invoke this by typing `/groom-next-idea`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it when you have time to groom and no particular Idea in mind. To groom a specific one, use [groom-idea](https://aihero.dev/skills-groom-idea).

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it.

## It's working if

- The Idea it picks is the top row of [view-ideas](https://aihero.dev/skills-view-ideas).

## Where it fits

The grooming step of the Idea chain, in place of `groom-idea`: `add-idea → (view-ideas / edit-idea / merge-ideas / reject-idea) → groom-next-idea → to-spec-idea → to-tickets-idea → implement-spec-idea`. [groom-next-idea-visual](https://aihero.dev/skills-groom-next-idea-visual) adds an architecture overlay. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
