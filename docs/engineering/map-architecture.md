## What it does

`map-architecture` reads your repo and writes down its architecture as an **Architecture Model**: a committed JSON file (`docs/architecture/model.json`) of layers, components, external systems, and the dependencies between them. It then renders every Architecture Diagram that model supports onto one HTML page (`docs/architecture/index.html`), one tab per diagram.

It is a model first and pictures second. Every component gets a stable ID and the source paths it covers, so later visuals can show a change as a real diff against the same blocks rather than as two drawings that merely look different. You confirm the layering before anything is written, because where a component sits is a judgment the code doesn't state.

## When to reach for it

You invoke this by typing `/map-architecture`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own.

| Situation | What to run |
| --- | --- |
| You want a picture of how a repo is put together | `/map-architecture` |
| You want to use a visual variant and the repo has no model yet | `/map-architecture` once, then the variant |
| The architecture has moved on and a variant warns the model is stale | `/map-architecture` again: it keeps existing IDs |
| You want to find what's wrong with the architecture, not describe it | [improve-codebase-architecture](https://aihero.dev/skills-improve-codebase-architecture) |

## Prerequisites

It writes two files into the repo, `docs/architecture/model.json` and `docs/architecture/index.html`, meant to be committed together. It needs [architecture-visuals](https://aihero.dev/skills-architecture-visuals) installed, which supplies the model's shape and the renderer.

## The diagrams

The page draws a diagram only when the repo warrants it, and lists the ones it skipped with a reason:

| Diagram | Drawn |
| --- | --- |
| **Layer Stack**: horizontal layer bands holding their components, external systems in a side column | Always |
| **Context Diagram**: the system as one box among its users and external systems | Always |
| **Component Diagram**: modules with their responsibilities | When modules have responsibilities worth listing |
| **Service Topology**: deployables, gateways, buses, and stores | When there is more than one deployable or a message bus |
| **Sequence Diagram**: one key flow, step by step | For the one to three flows a newcomer most needs |

The Layer Stack is the one to know. It's the base every visual variant draws its overlay on. A Sequence Diagram is sometimes labelled a layered diagram elsewhere, but it isn't one: it shows time running down the page, not layers.

## It's working if

- The layers it proposes are ones you'd draw on a whiteboard, and you only had to move a few components.
- A re-map after a refactor shows only the components that really changed.
- The page has no red banner, and every diagram is either drawn or listed as skipped with a reason.

## Where it fits

A run-once setup, repeated when the architecture shifts. It is the precondition for the visual variants ([grill-with-docs-visual](https://aihero.dev/skills-grill-with-docs-visual), [to-spec-visual](https://aihero.dev/skills-to-spec-visual), [to-tickets-visual](https://aihero.dev/skills-to-tickets-visual)), which all draw on the model it writes. [ask-matt](https://aihero.dev/skills-ask-matt) routes you through the rest.
