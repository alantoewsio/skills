# `uat` is a status between `development` and `done`

[ADR 0009](./0009-shipped-is-a-status-and-done-means-merged.md) leaves built but unmerged work in `development`, so the Idea Backlog can't tell work still being written from work waiting for the user to try it. A new **Idea status**, `uat` (user acceptance testing), says the work is built, its pull request is open, and it is waiting on the user. `/implement-idea` and `/implement-spec-idea` move an Idea from `development` to `uat` once they open the pull request; merging moves it to `done`, as ADR 0009 defines `done`; failed acceptance steps send it back to `development`. A new skill pair, `/to-uat-plan` and `/to-uat-plan-idea`, writes the plan the user tests against and publishes it as a comment on the pull request, so the console and the dev-skills UI read and tick the same record.

## Considered Options

- **Keep it a state of the UI's Build run, not an Idea status.** Rejected: the pane, the CLI and `/view-ideas` would then disagree about where the Idea is, and work built from a terminal would never show as waiting.
- **Call it `testing`.** Rejected: it reads as automated tests, which run during `development`; the status is about the user's own acceptance.
- **Keep the plan only in the UI.** Rejected: no skill may depend on a UI file, and a plan made from a terminal should be the same plan.

## Consequences

- `set-idea-status` gains `development` to `uat`, `uat` to `development`, and `uat` to `done`; the tracker doc gains an `idea:uat` label, and `/setup-dev-skills` creates it.
- `/sync-shipped`, `/view-ideas`, the pane and the dev-skills UI learn `uat` in the same change.
- An Idea built before this change stays in `development` until the user moves it, or `/sync-shipped` finds its work merged.
