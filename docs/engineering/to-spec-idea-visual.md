## What it does

`to-spec-idea-visual` runs [to-spec-idea](https://aihero.dev/skills-to-spec-idea) exactly as written, with [to-spec-visual](https://aihero.dev/skills-to-spec-visual) in place of `to-spec`: before the spec is published, you see a **change overlay** of the repo's Layer Stack marking what the spec adds, modifies and removes. The spec is still linked to the Idea, and the closing next commands offer [to-tickets-idea-visual](https://aihero.dev/skills-to-tickets-idea-visual).

## When to reach for it

You invoke this by typing `/to-spec-idea-visual [<id>]`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it instead of `/to-spec-idea` when you want to check the spec's footprint on the architecture before it reaches the tracker.

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section (re-run `/setup-dev-skills` if it lacks one), plus a committed Architecture Model from [map-architecture](https://aihero.dev/skills-map-architecture).

## Where it fits

A chain step: `groom-idea-visual → to-spec-idea-visual → to-tickets-idea-visual → implement-spec-idea`. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
