## What it does

`groom-idea` takes one Idea, named by id, and runs the [grill-with-docs](https://aihero.dev/skills-grill-with-docs) interview on it until you and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) share one understanding of the work. The interview opens by stating the Idea's id, name and description, so you start from what you captured rather than from a blank page. Terms that resolve go to `GLOSSARY.md` and hard decisions to ADRs, exactly as in `grill-with-docs`.

Grooming is the step that moves an Idea to `grooming`. An Idea that already has a spec or tickets (`has-spec`, `has-tickets`) keeps its status, so a second pass never hides how far it got. It ends by writing out the next commands with the Idea's id filled in (spec, tickets, or build it now) and asking which you want, so the Idea's link and status follow it through the rest of the chain.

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

## It's working if

- The first question builds on the Idea's own description instead of asking you to restate it.
- The Idea is in `grooming` once the interview starts, unless it was already further along.
- The session ends with a numbered list of next commands carrying the Idea's id.

## Where it fits

The grooming step of the Idea chain: `add-idea → (view-ideas / edit-idea / merge-ideas / reject-idea) → groom-idea → to-spec-idea → to-tickets-idea → implement-spec-idea`. It is to the Idea chain what [grill-with-docs](https://aihero.dev/skills-grill-with-docs) is to the main build chain, and it hands its conversation to [to-spec-idea](https://aihero.dev/skills-to-spec-idea), or to [implement-idea](https://aihero.dev/skills-implement-idea) when the work is small. [groom-idea-visual](https://aihero.dev/skills-groom-idea-visual) adds an architecture overlay. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
