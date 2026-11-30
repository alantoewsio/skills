## What it does

`merge-ideas` folds two or more Ideas into one. The first id you list is the **survivor**; the others are merged away into it. The survivor keeps its own name, and takes one description that carries every point from every Idea exactly once, the sum of all their Scores, and the earliest date added among them.

You approve the merged draft before anything is written, and every Idea must still be `new`. Merging is for duplicates found while the backlog is still raw, not for work already being groomed or built.

## When to reach for it

You invoke this by typing `/merge-ideas <survivor> <id> [<id> ...]`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it when two Ideas describe the same work, or one is a piece of another. For an Idea you simply don't want, use [reject-idea](https://aihero.dev/skills-reject-idea) instead.

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it. On GitHub and GitLab, a merged-away Idea is closed as not planned with a comment naming the survivor; in a local tracker, its file is deleted.

## It's working if

- The survivor's description is shorter than the descriptions it replaces put together, and loses nothing.
- The survivor's Score equals the sum of the Scores you merged.
- [view-ideas](https://aihero.dev/skills-view-ideas) on a merged-away id names the survivor.

## Where it fits

A backlog-maintenance step: `add-idea → (view-ideas / edit-idea / merge-ideas / reject-idea) → groom-idea`. Summing Scores means a duplicate's votes are never lost, so the merged Idea ranks where its combined support puts it for [groom-next-idea](https://aihero.dev/skills-groom-next-idea). [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
