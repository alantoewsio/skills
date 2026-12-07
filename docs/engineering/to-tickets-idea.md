## What it does

`to-tickets-idea` runs [to-tickets](https://aihero.dev/skills-to-tickets) exactly as written for an Idea, breaking the work into tracer-bullet [tickets](https://www.aihero.dev/ai-coding-dictionary/ticket) and publishing them. Once they are published it always moves the Idea to `has-tickets`. It links the tickets to the Idea only when the Idea links no spec: an Idea with a spec already reaches its tickets through that spec, so a second set of links would only duplicate it.

## When to reach for it

You invoke this by typing `/to-tickets-idea [<id>]`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Without an id it uses the Idea groomed earlier in the conversation, and asks once if there was none.

| The Idea | It links | It offers next |
| --- | --- | --- |
| Links a spec (from [to-spec-idea](https://aihero.dev/skills-to-spec-idea)) | Nothing new | [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea), to build every ticket on one integration branch |
| Links no spec (straight from grooming) | Every published ticket | [implement-idea](https://aihero.dev/skills-implement-idea) for each ticket, in blocker order |

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it.

## It's working if

- The Idea is in `has-tickets`, whether or not it links a spec.
- It ends with the next commands, the Idea's id or ticket ids already filled in.

## Where it fits

A chain step: `groom-idea → to-spec-idea → to-tickets-idea → implement-spec-idea`. It can also follow [groom-idea](https://aihero.dev/skills-groom-idea) directly, skipping the spec. [to-tickets-idea-visual](https://aihero.dev/skills-to-tickets-idea-visual) adds an Issue board. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
