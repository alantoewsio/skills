## What it does

`groom-idea-visual` runs [groom-idea](https://aihero.dev/skills-groom-idea) exactly as written, and adds a **change overlay** of the repo's Layer Stack: rendered at the start of the interview, and again after every round, so you watch the design's footprint on the architecture shift as decisions land. Its closing list of next commands offers the `-visual` form of each step that has one.

## When to reach for it

You invoke this by typing `/groom-idea-visual <id>`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it instead of `/groom-idea` when the Idea touches enough of the system that you want to see where it lands while you shape it.

## Prerequisites

Everything [groom-idea](https://aihero.dev/skills-groom-idea) needs (an issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section; re-run `/setup-dev-skills` if it lacks one), plus a committed Architecture Model from [map-architecture](https://aihero.dev/skills-map-architecture).

## Where it fits

The grooming step of the visual Idea chain: `groom-idea-visual → to-spec-idea-visual → to-tickets-idea-visual → implement-spec-idea`. [groom-next-idea-visual](https://aihero.dev/skills-groom-next-idea-visual) does the same for the top-scored Idea. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
