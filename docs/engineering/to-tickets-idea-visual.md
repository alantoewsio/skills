## What it does

`to-tickets-idea-visual` runs [to-tickets-idea](https://aihero.dev/skills-to-tickets-idea) exactly as written, with [to-tickets-visual](https://aihero.dev/skills-to-tickets-visual) in place of `to-tickets`: when the draft Issues come to you for approval, you see an **Issue board** under the Layer Stack, with each Issue drawing lines to the blocks it touches. The tickets are still linked to the Idea the same way.

## When to reach for it

You invoke this by typing `/to-tickets-idea-visual [<id>]`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it instead of `/to-tickets-idea` when the breakdown is big enough that you want to see each slice's verticality before publishing.

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section (re-run `/setup-dev-skills` if it lacks one), plus a committed Architecture Model from [map-architecture](https://aihero.dev/skills-map-architecture).

## Where it fits

A chain step: `groom-idea-visual → to-spec-idea-visual → to-tickets-idea-visual → implement-spec-idea`. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
