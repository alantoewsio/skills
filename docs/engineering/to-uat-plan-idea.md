## What it does

`to-uat-plan-idea` runs [to-uat-plan](https://aihero.dev/skills-to-uat-plan) exactly as written for an Idea in `uat`: it finds the open pull request that builds what the Idea links, and writes the UAT plan there as one comment to tick. The Idea's linked spec or tickets are the requirements each step checks. It plans only work that is ready: an Idea in any other status is refused with its status and what moves it on, and the plan itself changes no status.

## When to reach for it

You invoke this by typing `/to-uat-plan-idea <id>`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it once [implement-idea](https://aihero.dev/skills-implement-idea) or [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea) has opened the pull request and moved the Idea to `uat`. For a branch or pull request that belongs to no Idea, use plain [to-uat-plan](https://aihero.dev/skills-to-uat-plan).

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills) whose tracker doc has an `## Idea operations` section and lists the `uat` status. An older setup lacks it: re-run `/setup-dev-skills`.

## After the plan

| What you find | Next |
| --- | --- |
| A step fails | Run the Idea's implement command again with the failed steps: it takes the Idea back to `development` to fix them, and returns it to `uat` |
| Every step passes | Merge the pull request: the merge moves the Idea to `done`, through [sync-shipped](https://aihero.dev/skills-sync-shipped) when it happens elsewhere |

## Common questions

**It says the Idea isn't in `uat`, but the work is built.**
Its status is behind. If the pull request is open, run the implement command again, or [check-idea](https://aihero.dev/skills-check-idea) to see the evidence and correct the status.

## It's working if

- The plan lands on the pull request that builds the Idea, not on some other branch.
- The Idea stays in `uat` until you send failures back or merge.

## Where it fits

The acceptance step of the Idea chain: `groom-idea → (to-spec-idea → to-tickets-idea →) implement-idea or implement-spec-idea → to-uat-plan-idea → merge`. Its plain form [to-uat-plan](https://aihero.dev/skills-to-uat-plan) works on any branch. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
