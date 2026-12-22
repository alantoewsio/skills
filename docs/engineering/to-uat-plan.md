## What it does

`to-uat-plan` writes the **UAT plan** for a branch or pull request: the acceptance test a person runs on built work before it merges. It reads the diff against the merge-base, the spec, tickets or Issue the work builds, and how the project launches, then writes numbered steps, each an action, the result you should see, and the requirement it checks. The plan is only the person's half of verification: behaviour the automated tests already assert gets no step, and is listed as covered with the test that covers it.

The plan goes up as one comment on the pull request, with a checkbox and a result line per step, so you tick it as you go and the record stays beside the code it tests. With no pull request it goes to a file in `.scratch/uat-plans/` instead.

## When to reach for it

You invoke this by typing `/to-uat-plan`, with a pull request, a branch, or nothing for the current branch, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it when work is built and you are about to try it by hand. For an Idea in `uat`, use [to-uat-plan-idea](https://aihero.dev/skills-to-uat-plan-idea) instead: it finds the Idea's pull request for you. To review the code itself rather than test the behaviour, use [code-review](https://aihero.dev/skills-code-review).

## The shape of a plan

| Part | What it holds |
| --- | --- |
| Setup | How to launch the work, from `.claude/launch.json`, the project's run scripts or its README |
| One section per area | Numbered steps: what only a person can judge first (how it looks and reads, a flow across screens), then a few nearby regression checks |
| Covered by automated tests | Each behaviour a test already asserts, with that test's file |

Steps are numbered once across the whole plan, so "step 7 failed" names one step wherever you say it. Running it again on the same pull request edits the same comment and keeps your ticks on the steps that didn't change.

## Common questions

**Why are some requirements missing from the steps?**
Because a test already checks them: look in the **Covered by automated tests** list. A step a person repeats by hand is only worth it for what a test can't judge.

**What if the project has no launch config?**
The plan still gets written. Its Setup says there is none and names the command to try, which is a hint that the project could declare one.

## It's working if

- Every step tells you exactly what to do and what you should see, and names the requirement it proves.
- The steps are short, because the covered list carries what the tests already prove.
- Your ticks and notes on the pull request comment survive a second run after a fix.

## Where it fits

A chain step after the build: `implement → code-review → to-uat-plan → merge`. [implement](https://aihero.dev/skills-implement) and [implement-spec](https://aihero.dev/skills-implement-spec) build the work it plans a test for, and [to-uat-plan-idea](https://aihero.dev/skills-to-uat-plan-idea) runs it for an Idea. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
