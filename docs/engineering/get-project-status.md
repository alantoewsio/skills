## What it does

`get-project-status` prints one compact report of where the repo stands: its open branches, open issues, open Ideas, current release, and any work waiting to be marked `done` or `shipped`. It only reads. Nothing is created, merged or deleted, even a branch it marks as safe to delete.

Each section with something to act on ends with a pointer line: the count, and the skill that acts on it where one does (`/triage`, `/groom-next-idea`, `/sync-shipped`). The report doubles as a pick-list for what to do next.

## When to reach for it

You invoke this by typing `/get-project-status`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it at the start of a working session, or whenever you want to choose the next thing to work on without opening the tracker, the branch list and the release page one by one.

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills). Ideas need its `## Idea operations` section, which a setup made before the Idea skills existed lacks; re-run `/setup-dev-skills` to add it. A source it can't read only blanks its own section.

## The report

| Section | What it shows |
| --- | --- |
| Branches | Each remote branch other than the default, with its open PR and last-commit date; merged ones marked **safe to delete**; local branches never pushed |
| Issues | Open issues that aren't Ideas, counted per triage role, plus unlabelled |
| Ideas | Open Ideas counted as `new`, being groomed, `development` and `uat`; the top-scored `new` one; each `uat` Idea with the pull request it waits on; and each Idea being groomed with its exact status and next skill |
| Release | The latest release or tag, the manifest version if it differs, commits since, and pending changesets |

A fifth section, **Waiting to be marked**, appears on GitHub when merged or released work still carries its old status, with the count and [sync-shipped](https://aihero.dev/skills-sync-shipped) as what settles it.

## Common questions

**Why does a branch I just pushed from another machine not show up?**

The report never fetches, because fetching writes refs and the report only reads. Remote branches are shown as of the last fetch; run `git fetch` first when you want them current.

**Why are `planning`, `grooming`, `has-spec` and `has-tickets` counted together?**

They are all stages of grooming, so the count stays short as `being groomed`. Each of those Ideas still gets its own line with its exact status and the skill that moves it on: [to-spec-idea](https://aihero.dev/skills-to-spec-idea) or [to-tickets-idea](https://aihero.dev/skills-to-tickets-idea) from `grooming` (or the legacy `planning`), `to-tickets-idea` from `has-spec`, and [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea) or [implement-idea](https://aihero.dev/skills-implement-idea) from `has-tickets`, depending on whether the Idea links a spec.

## It's working if

- A section you can act on ends with a pointer line (naming `/triage` or `/groom-next-idea` where they apply), and a quiet section ends without one.
- An Idea in `has-spec` is shown with `/to-tickets-idea <id>` beside it, and one in `has-tickets` with an implement command.
- When the code host or the tracker can't be reached, only the parts that need it say unavailable; the git-only parts still print.

## Where it fits

A reach-for-it-anytime standalone. It points at [triage](https://aihero.dev/skills-triage) for untriaged issues and [groom-next-idea](https://aihero.dev/skills-groom-next-idea) for the Idea Backlog. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
