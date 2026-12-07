## What it does

`to-spec-idea` runs [to-spec](https://aihero.dev/skills-to-spec) exactly as written, for a groomed Idea, and then links the published [spec](https://www.aihero.dev/ai-coding-dictionary/spec) to that Idea and moves it to `has-spec`, in one write. Publishing the spec counts as approving it. Like `to-spec`, it does not interview you again: it synthesises the grooming conversation into a spec.

The spec itself comes out the same as plain `to-spec` would write it. What changes is that the Idea now points at its spec, so [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea) can find the work from the Idea's id, and [view-ideas](https://aihero.dev/skills-view-ideas) shows where the Idea went.

## When to reach for it

You invoke this by typing `/to-spec-idea [<id>]`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it straight after [groom-idea](https://aihero.dev/skills-groom-idea), in the same conversation. Without an id it uses the Idea groomed earlier in the conversation, and asks once if there was none.

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it.

## Common questions

**What happens if I run plain `/to-spec` on a groomed Idea?**
You get the same spec, but it is not linked to the Idea, the Idea stays in `grooming`, and the Idea chain loses track of it. The roots are deliberately left unaware of Ideas, so only the `-idea` variant records the link.

## It's working if

- The Idea's full record in [view-ideas](https://aihero.dev/skills-view-ideas) lists the new spec as linked, and the Idea is in `has-spec`.
- It ends with the next commands, the Idea's id already filled in.

## Where it fits

A chain step: `groom-idea → to-spec-idea → to-tickets-idea → implement-spec-idea`. It hands off to [to-tickets-idea](https://aihero.dev/skills-to-tickets-idea) to break the spec down, or to [implement-idea](https://aihero.dev/skills-implement-idea) to build it here. [to-spec-idea-visual](https://aihero.dev/skills-to-spec-idea-visual) adds an architecture overlay. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
