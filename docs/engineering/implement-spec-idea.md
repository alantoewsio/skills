## What it does

`implement-spec-idea` runs [implement-spec](https://aihero.dev/skills-implement-spec) exactly as written on the spec an Idea links: every ticket built by its own [subagent](https://www.aihero.dev/ai-coding-dictionary/subagent), merged onto one integration branch. Around that it moves the Idea to `development` when the build starts, to `uat` once the spec is built and its pull request is ready for review, and to `done` once the spec is merged to the default branch. An Idea in `uat` waits on you to try the work; [sync-shipped](https://aihero.dev/skills-sync-shipped) moves it to `done` after the merge. An integration branch with no pull request leaves the Idea in `development`.

You can start from either end. Pass the Idea's id and it builds the spec the Idea links; pass the spec and it finds the Idea whose links name it. When neither resolves to an Idea, it asks once, and with none it runs plain `implement-spec`.

## When to reach for it

You invoke this by typing `/implement-spec-idea <id>`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it once [to-spec-idea](https://aihero.dev/skills-to-spec-idea) and [to-tickets-idea](https://aihero.dev/skills-to-tickets-idea) have published a spec and its tickets. For an Idea with no spec, or one ticket at a time, use [implement-idea](https://aihero.dev/skills-implement-idea) instead.

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it.

## Common questions

**A step failed when I tried it. How do I send it back?**
Run `/implement-spec-idea <id>` again with what failed. It moves the Idea from `uat` back to `development`, builds the fix on the same integration branch, and returns it to `uat`.

**What happens if I run plain `/implement-spec` on an Idea's spec?**
The spec gets built, and the Idea's status stays put. That is by design: `implement-spec` knows nothing about Ideas, and only this variant moves the status.

## It's working if

- [view-ideas](https://aihero.dev/skills-view-ideas) shows the Idea in `development` while the build runs, and in `uat` from when its pull request is ready until it is merged.

## Where it fits

The last step of the Idea chain: `add-idea → groom-idea → to-spec-idea → to-tickets-idea → implement-spec-idea`. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
