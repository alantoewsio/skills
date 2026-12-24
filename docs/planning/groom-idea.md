## What it does

`groom-idea` takes one Idea, named by id, and runs the [grill-with-docs](https://aihero.dev/skills-grill-with-docs) interview on it until you and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) share one understanding of the work. The interview opens by stating the Idea's id, name and description, so you start from what you captured rather than from a blank page. Terms that resolve go to `GLOSSARY.md` and hard decisions to ADRs, exactly as in `grill-with-docs`.

Grooming is the step that moves an Idea to `grooming`. An Idea that already has a spec or tickets (`has-spec`, `has-tickets`) keeps its status, so a second pass never hides how far it got. The shared understanding names the layers of the Layer Stack the change touches, read from the repo's Architecture Model or, without one, from the code. It ends by writing out the next commands with the Idea's id filled in (spec, tickets, or build it now) and asking which you want, so the Idea's link and status follow it through the rest of the chain.

## When to reach for it

You invoke this by typing `/groom-idea <id>`, and the agent won't reach for it on its own. Reach for it when an Idea is ready to be thought through. To groom whichever `new` Idea ranks highest, use [groom-next-idea](https://aihero.dev/skills-groom-next-idea) instead.

| The Idea is | It does |
| --- | --- |
| `new` or `planning` | Moves it to `grooming`, and grooms it |
| `grooming`, `has-spec` or `has-tickets` | Grooms it, and leaves the status as it is |
| `rejected` | Asks whether to groom it anyway, and sets it back to `new` on a yes |
| `development`, `uat`, `done` or `shipped` | Reports the status, and stops |

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it. Like `grill-with-docs`, it writes `GLOSSARY.md` and ADRs into your repo.

## The closing list

Which spec and tickets commands it offers turns on one judgement: whether the groomed change is a **Cross-layer change**, one that touches more than one layer of the Layer Stack.

| The change touches | It offers |
| --- | --- |
| One layer | `/to-spec-idea <id>`, `/to-tickets-idea <id>`, `/implement-idea <id>` |
| Two or more layers | `/to-spec-idea-visual <id>`, `/to-tickets-idea-visual <id>`, `/implement-idea <id>`, and a line naming the layers |

The plain commands still work on a Cross-layer change; the visual ones are the suggestion, because seeing the change on the architecture is where it pays.

## Common questions

**Why did it offer the `-visual` commands this time?**
The shared understanding named two or more layers, which makes it a Cross-layer change. The note under the list says which layers.

**What if the repo has no Architecture Model?**
It judges the layers from the code. Grooming never maps the architecture itself. Without a model, a visual skill finishes the calling skill's work (its spec or its tickets) and skips only the visual, with a one-line tip to run [map-architecture](https://aihero.dev/skills-map-architecture) for visuals next time.

## It's working if

- The first question builds on the Idea's own description instead of asking you to restate it.
- The Idea is in `grooming` once the interview starts, unless it was already further along.
- The session ends with a numbered list of next commands carrying the Idea's id.
- A change that spans layers ends with the `-visual` spec and tickets commands and a line naming those layers; a change within one layer ends with the plain ones.

## Where it fits

The grooming step of the Idea chain: `add-idea → (view-ideas / edit-idea / merge-ideas / reject-idea) → groom-idea → to-spec-idea → to-tickets-idea → implement-spec-idea`. It is to the Idea chain what [grill-with-docs](https://aihero.dev/skills-grill-with-docs) is to the main build chain, and it hands its conversation to [to-spec-idea](https://aihero.dev/skills-to-spec-idea), or to [implement-idea](https://aihero.dev/skills-implement-idea) when the work is small. [groom-idea-visual](https://aihero.dev/skills-groom-idea-visual) adds an architecture overlay. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
