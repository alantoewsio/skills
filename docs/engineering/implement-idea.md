## What it does

`implement-idea` runs [implement](https://aihero.dev/skills-implement) exactly as written on an Idea's work, and keeps the Idea's status true while it does: `development` when the build starts, `uat` once the work is built and its pull request is open, `done` once everything the Idea links is closed and merged to the default branch. Work built on a branch with no pull request leaves the Idea in `development`, and the run names what is still to build or to merge. After the merge, [sync-shipped](https://aihero.dev/skills-sync-shipped) moves it on. The build can start from any status before `development`: `new`, any grooming status (`grooming`, `has-spec`, `has-tickets`), or the legacy `planning`. It can also start from `uat`, which takes the Idea back to `development` to fix what your acceptance testing found.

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

**The work is built. Why is the Idea in `uat` and not `done`?**
Because its pull request is open and waits on you to try it. `done` means merged to the default branch, so you can trust it without checking pull requests. Merge, then run `/sync-shipped <id>`. Work on a branch with no pull request stays in `development` the same way.

**A step failed when I tried it. How do I send it back?**
Run `/implement-idea <id>` again with what failed. It moves the Idea from `uat` back to `development`, builds the fix, and returns it to `uat` once the pull request is updated.

**An Idea built before `uat` existed is still in `development`.**
It stays there until you move it, or `/sync-shipped` finds its work merged and moves it to `done`. Work you build directly on the default branch needs no merge: it becomes `done` as soon as its tickets are closed, which on GitHub and GitLab happens when you push the commit that names them.

**What happens if I run plain `/implement` on an Idea's work?**
The code gets built, and the Idea's status stays where it was. That is by design: `implement` knows nothing about Ideas, and only this variant moves the status.

## It's working if

- [view-ideas](https://aihero.dev/skills-view-ideas) shows the Idea in `development` while the build runs, and in `uat` once its pull request is open.
- The Idea reaches `done` only after the last of its linked tickets is on the default branch.

## Where it fits

The build step of the Idea chain, for small work or one ticket at a time: `groom-idea → (to-spec-idea → to-tickets-idea →) implement-idea`. Its sibling [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea) builds a whole spec at once. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
