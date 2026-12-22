## What it does

`reject-idea` sets one or more Ideas to `rejected`, and reports one line per Idea. Rejecting changes the status and nothing else: the name, description, Score and links stay exactly as they were, so a rejected Idea can come back whole.

It accepts Ideas in `new` or any grooming status (`grooming`, `has-spec`, `has-tickets`, or the legacy `planning`), so you can drop an Idea at any point before development. An Idea already in development, uat, done, shipped or rejected is reported as it stands and left alone.

## When to reach for it

You invoke this by typing `/reject-idea <id> [<id> ...]`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it when you have decided not to do an Idea. To bring one back, use [edit-idea](https://aihero.dev/skills-edit-idea); to fold a duplicate into another Idea instead, use [merge-ideas](https://aihero.dev/skills-merge-ideas).

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it. On GitHub and GitLab, a rejected Idea is closed as not planned.

## Where it fits

A backlog-maintenance step: `add-idea → (view-ideas / edit-idea / merge-ideas / reject-idea) → groom-idea`. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
