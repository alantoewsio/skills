## What it does

`grill-with-docs-visual` runs the same interview as [grill-with-docs](https://aihero.dev/skills-grill-with-docs), and also keeps a picture of the change you're designing. At the start, and after every round of answers, it re-renders a **change overlay**: the repo's Layer Stack with each component and dependency marked added, modified, removed, or untouched.

The interview itself is unchanged. The variant follows `grill-with-docs` exactly as written and adds the renderer, so the questions, the `GLOSSARY.md` updates, and the ADRs all come out as they would without it.

## When to reach for it

You invoke this by typing `/grill-with-docs-visual`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it instead of `/grill-with-docs` when the change touches the architecture and you'd rather watch its footprint grow than hold it in your head. For a change with no architectural shape (a wording fix, a config tweak), plain [grill-with-docs](https://aihero.dev/skills-grill-with-docs) is enough.

## Prerequisites

Everything [grill-with-docs](https://aihero.dev/skills-grill-with-docs) needs, plus a committed Architecture Model from [map-architecture](https://aihero.dev/skills-map-architecture). Without the model, the interview still runs and only the picture is skipped. The overlay is written to `.scratch/<feature-slug>/architecture-change.html`, with the change itself saved beside it as `architecture-delta.json` for later steps.

## It's working if

- The overlay changes between rounds in step with what you decided.
- By the end, the overlay shows the change you'd describe if asked, and nothing you rejected.

## Where it fits

The visual form of the head of the main chain: `grill-with-docs-visual → to-spec-visual → to-tickets-visual → implement`. Its overlay carries forward: [to-tickets-visual](https://aihero.dev/skills-to-tickets-visual) reads the saved change so its Issues can link to blocks that don't exist yet. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
