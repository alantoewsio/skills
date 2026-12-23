## What it does

`view-ideas` shows you the **Idea Backlog**. With no ids, it lists every `new` Idea as a table of id, name, Score and date added, highest Score first and oldest first on a tie. With ids, it shows each Idea's full record: status, Score, date added, linked spec or tickets, and the whole description.

It only reads. Nothing about an Idea changes when you view it, and the plain list shows `new` Ideas only: Ideas being groomed (`grooming`, `has-spec`, `has-tickets`, or the legacy `planning`) and Ideas in `development`, `uat`, `done`, `shipped` or `rejected` stay out of the way until you ask for that status or name them.

## When to reach for it

You invoke this by typing `/view-ideas`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own.

| You want | Type |
| --- | --- |
| What is waiting to be groomed, ranked | `/view-ideas` |
| What went out in a release | `/view-ideas shipped` (any status works) |
| Everything about one or more Ideas | `/view-ideas <id> <id>` |

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it.

## It's working if

- The top row of the list is the Idea [groom-next-idea](https://aihero.dev/skills-groom-next-idea) would pick.
- Naming an Idea that was merged away tells you which Idea it was merged into.

## Where it fits

A reach-for-it-anytime view over the Idea chain: `add-idea → (view-ideas / edit-idea / merge-ideas / reject-idea) → groom-idea → to-spec-idea → to-tickets-idea → implement-spec-idea`. Use it to decide what to [edit](https://aihero.dev/skills-edit-idea), [merge](https://aihero.dev/skills-merge-ideas) or [reject](https://aihero.dev/skills-reject-idea), or what to [groom](https://aihero.dev/skills-groom-idea) next. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
