## What it does

`to-spec-visual` runs [to-spec](https://aihero.dev/skills-to-spec) exactly as written, and adds one step: once the spec is drafted and before it is published, it renders a **change overlay** of the repo's Layer Stack, marking what the spec adds, modifies, and removes.

The spec itself comes out the same. The overlay is a local file, not part of the published Issue, so the spec stays free of file paths and pictures that would go stale on the tracker.

## When to reach for it

You invoke this by typing `/to-spec-visual`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it instead of `/to-spec` when you want to sanity-check the spec's footprint on the architecture before it is published: a spec that lights up every band of the stack is a spec worth questioning.

## Prerequisites

Everything [to-spec](https://aihero.dev/skills-to-spec) needs (an issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills)), plus a committed Architecture Model from [map-architecture](https://aihero.dev/skills-map-architecture). Without the model, the spec is still written and only the picture is skipped. The overlay goes to `.scratch/<feature-slug>/architecture-change.html`, and the change to `architecture-delta.json` beside it.

## It's working if

- You see the overlay before the spec reaches the tracker, not after.
- Every module the spec's Implementation Decisions name shows up as added or modified.

## Where it fits

A chain step: `grill-with-docs-visual → to-spec-visual → to-tickets-visual → implement`. Its saved change feeds [to-tickets-visual](https://aihero.dev/skills-to-tickets-visual), whose board links Issues to the blocks this spec adds. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
