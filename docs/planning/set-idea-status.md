## What it does

`set-idea-status` writes one change to one Idea: a new **Idea status**, new links to a spec or tickets, or both. Every Idea skill that moves a status or records a link goes through it, so the rules for which moves are allowed live in one place. The one exception is the script [sync-shipped](https://aihero.dev/skills-sync-shipped) runs on GitHub, which follows the same rules.

It refuses any move outside those rules, unless you confirm a **correction**: it reports the Idea's current status and writes nothing. An Idea that was merged away takes no writes at all; it says so instead, naming the survivor where the tracker kept a "Merged into" note.

## When to reach for it

Type `/set-idea-status`, or the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) reaches for it automatically when a task fits. In practice you rarely call it yourself: the other Idea skills call it at the right moments.

| To | Allowed from | Normally moved by |
| --- | --- | --- |
| `grooming` | `new`, `planning`, `grooming` | [groom-idea](https://aihero.dev/skills-groom-idea) |
| `has-spec` | `grooming`, `planning`, `has-spec` | [to-spec-idea](https://aihero.dev/skills-to-spec-idea) |
| `has-tickets` | `grooming`, `planning`, `has-spec`, `has-tickets` | [to-tickets-idea](https://aihero.dev/skills-to-tickets-idea) |
| `development` | `new`, `planning`, `grooming`, `has-spec`, `has-tickets`, `development`, `uat` | [implement-idea](https://aihero.dev/skills-implement-idea), [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea) |
| `uat` | `development`, once the work is built and its pull request is open | [implement-idea](https://aihero.dev/skills-implement-idea), [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea) |
| `done` | `development`, `uat`, once the work is merged to the default branch | [implement-idea](https://aihero.dev/skills-implement-idea), [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea), [sync-shipped](https://aihero.dev/skills-sync-shipped) |
| `shipped` | `done`, once that work is in a release | [sync-shipped](https://aihero.dev/skills-sync-shipped) |
| `rejected` | `new`, `planning`, `grooming`, `has-spec`, `has-tickets` | [reject-idea](https://aihero.dev/skills-reject-idea) |
| `new` | `rejected` | [edit-idea](https://aihero.dev/skills-edit-idea), or [groom-idea](https://aihero.dev/skills-groom-idea) once you say yes |

No move targets `planning`. It is the legacy status the three grooming statuses replace: an Idea already in it keeps working and moves on as if it were in `grooming`, so it dies out without a migration.

`uat` (user acceptance testing) sits between `development` and `done`: the work is built, its pull request is open, and it waits on you to try it. A failed step sends it back to `development` through the implement skill; the merge moves it to `done`.

## Corrections

Sometimes the recorded status is simply wrong. A **correction** can move an Idea to any status except `rejected`, whatever the table says, but only with evidence for the right status and your yes to that exact move. A move the table refuses is never treated as a correction by itself. [check-idea](https://aihero.dev/skills-check-idea) finds that evidence for you and asks for the correction when you accept its proposal.

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it. On GitHub and GitLab it also opens or closes the Issue to match: `done` and `shipped` close it as completed, `rejected` as not planned.

## It's working if

- Each change reports one line, such as `#42 Offline mode: has-spec → development`.
- Links accumulate on the Idea: a new link is added beside the old ones, never in place of them.

## Where it fits

The shared primitive under the whole Idea chain, called by the groom skills and every `-idea` variant. The `-idea` variants of [to-spec](https://aihero.dev/skills-to-spec), [to-tickets](https://aihero.dev/skills-to-tickets), [implement](https://aihero.dev/skills-implement) and [implement-spec](https://aihero.dev/skills-implement-spec) exist so that this call happens without those roots changing. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
