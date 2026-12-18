## What it does

`implement-idea` runs [implement](https://aihero.dev/skills-implement) exactly as written on an Idea's work, and keeps the Idea's status true while it does: `development` when the build starts, `done` once everything the Idea links has been built. Built across several runs (one ticket at a time), the Idea moves to `done` on the run that leaves nothing it links unbuilt; until then it stays in `development`, and each run names the linked work still to build. The build can start from any status before `development`: `new`, any grooming status (`grooming`, `has-spec`, `has-tickets`), or the legacy `planning`.

It finds the work from whatever you hand it, so you don't have to remember which Idea a ticket came from.

| You pass | The work is | The Idea is |
| --- | --- | --- |
| An Idea's id | What the Idea links, or the grooming earlier in this conversation when it links nothing | That Idea |
| A spec or ticket | That spec or ticket | The one whose links name it (a ticket resolves through its spec) |
| Something that resolves to no Idea | As given | Asked once; with none, it runs plain `implement` |

## When to reach for it

You invoke this by typing `/implement-idea <id>`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it to build an Idea in this [session](https://www.aihero.dev/ai-coding-dictionary/session): a small Idea straight after grooming, or one ticket at a time. To build a whole spec's tickets on one integration branch, use [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea) instead.

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it.

## Common questions

**What happens if I run plain `/implement` on an Idea's work?**
The code gets built, and the Idea's status stays where it was. That is by design: `implement` knows nothing about Ideas, and only this variant moves the status.

## It's working if

- [view-ideas](https://aihero.dev/skills-view-ideas) shows the Idea in `development` while the build runs.
- The Idea reaches `done` only after the last of its linked tickets is built.

## Where it fits

The build step of the Idea chain, for small work or one ticket at a time: `groom-idea → (to-spec-idea → to-tickets-idea →) implement-idea`. Its sibling [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea) builds a whole spec at once. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
