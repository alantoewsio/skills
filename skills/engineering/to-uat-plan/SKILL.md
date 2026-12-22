---
name: to-uat-plan
description: "Write a UAT plan for a branch or pull request: numbered steps a person tries, published as one pull request comment to tick."
disable-model-invocation: true
---

A **UAT plan** is the acceptance test a person runs on built work before it merges: what to try, what they should see, and which requirement each step checks. It is the person's half of verification; the automated tests are the other half, and the plan names what they already cover instead of repeating it.

## 1. Pin the work

From the argument: a pull request (number or link), a branch, or nothing (the current branch).

- **The pull request**: the one given, else the open pull request for the branch, found with the tracker's own tool (`gh pr` on GitHub, `glab mr` on GitLab; the issue tracker doc names the tracker). None, or a tracker with no pull requests, is fine: the plan goes to a file in step 4.
- **The base**: the pull request's base branch, else the default branch.
- **The diff**: `git diff <base>...<head>` (three-dot, so against the merge-base), and the commits with `git log <base>..<head> --oneline`. An empty diff stops here: say there is nothing to plan.

## 2. Gather the sources

Read each, every one accounted for in the plan:

- **Requirements**: the spec, tickets or Issue the work builds. Look in the pull request body and the commit messages (`Closes #45`, `#123`), and follow a ticket to its parent spec; fetch each through the tracker doc. With none, the requirements are what the pull request body and commits say the work does.
- **The diff**: every user-visible change in it, by area (a screen, a command, an endpoint, a skill).
- **The launch config**: how a person runs the work. `.claude/launch.json` first, then the project's run scripts (`package.json` scripts and the like) and its README. With none, the plan says so and names the command you would try.
- **The automated tests**: the tests the diff adds or changes, and the existing ones over the same behaviour. A behaviour a test asserts through its seam is **covered**.

## 3. Write the steps

Group the steps by area. Number them once across the whole plan (1, 2, 3, ...), so a step's number names it everywhere.

Each step has three parts:

- **Action**: one thing a person does, concrete enough to repeat ("Run `app import data.csv` on a file with a blank row").
- **Expected**: what they should see when it works.
- **Checks**: the requirement it checks: an acceptance criterion or user story, by its ticket and number or a short quote.

Within each area, put first what only a person can judge: how it looks and reads, a flow across screens, the feel of an interaction, a real app against real data. Then add a few nearby **regression** checks: behaviour beside the change that it could have broken. Behaviour that is covered gets no step: it goes in the **Covered** list with the test that covers it. Every requirement ends up a step or covered.

## 4. Publish the plan

The plan is one record that a person ticks as they go: a checkbox and a **Result** line per step. A person ticks the box when the step passes, and writes what went wrong on its Result line when it fails.

```markdown
## UAT plan

`<head branch>` against `<base>` at `<short sha>`. Requirements: <spec, tickets or Issue links>.

### Setup

- <how to launch it, from the launch config, or "No launch config: try `<command>`">

### <Area>

- [ ] **1. <Action>**
  Expected: <what they should see>
  Checks: <requirement>
  Result:

### Covered by automated tests

- <behaviour>: `<test file>`
```

- **With a pull request**: one comment on it, with the same tool. When an earlier comment of the pull request opens with `## UAT plan`, edit that comment instead of adding a second: keep the tick and the Result line of each step whose action and expected result are unchanged, and start every other step unticked.
- **Without one**: write it to `.scratch/uat-plans/<head branch, slashes as dashes>.md`, under the same rule for an earlier plan there.

Finish by naming where the plan is, how many steps it has and how many requirements are covered, and any requirement neither a step nor a test checks.
