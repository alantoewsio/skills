## What it does

`groom-next-idea-visual` picks the top-scored `new` Idea the way [groom-next-idea](https://aihero.dev/skills-groom-next-idea) does, then grooms it the way [groom-idea-visual](https://aihero.dev/skills-groom-idea-visual) does: the same interview, with a Layer Stack **change overlay** re-rendered after every round.

## When to reach for it

You invoke this by typing `/groom-next-idea-visual`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it when you want the backlog to choose the Idea and a picture of where it lands while you groom it.

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section (re-run `/setup-dev-skills` if it lacks one), plus a committed Architecture Model from [map-architecture](https://aihero.dev/skills-map-architecture).

## Where it fits

The grooming step of the visual Idea chain: `groom-next-idea-visual → to-spec-idea-visual → to-tickets-idea-visual → implement-spec-idea`. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
