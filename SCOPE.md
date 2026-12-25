# Scope

This repo is the set of skills I use every day. It is curated: ideas are welcome, and each one is judged against the bar below. Issues are for tracking changes to the skills. Questions and discussion go to [GitHub Discussions](https://github.com/mattpocock/skills/discussions).

## The bar

An idea or feedback issue stays open only if it clears **both** parts:

1. **Observed failure.** It describes something that went wrong in a real session: what you ran, what the skill did, what you expected. A hypothetical improvement ("it would be better if...") does not clear this part.
2. **Fits the philosophy.** It does not match anything in [`.out-of-scope/`](./.out-of-scope/) or a past rejection, and it is not a config option, a harness-specific branch, or a tweak to suit one person's workflow. Those belong in your own `CLAUDE.md` / `AGENTS.md`, or in a fork (skills.sh gives you an editable copy).

One exception to "harness-specific": a **helper** for one harness, or one kind of harness (desktop or CLI), is in scope when it only exposes what the harness-neutral skills already do. It never changes what a skill does, and no skill depends on it or mentions it. The test: delete the helper, and every skill still works, unchanged, from a typed command. The dev-skills pane is the first such helper. [ADR 0006](./.agents/adr/0006-harness-specific-helpers-over-neutral-skills.md) records why. The dev-skills UI, the second helper, may also make GitHub writes that no skill makes (reviewing a PR, filing an Issue, fast-forwarding the local repo), still with no skill depending on it; [ADR 0008](./.agents/adr/0008-dev-skills-ui-may-write-github-directly.md) records that widening. It may also run a skill through the user's own Claude or Codex; [ADR 0010](./.agents/adr/0010-the-dev-skills-ui-runs-skills-through-the-users-own-harness.md) records that. The dev-skills UI is moving to its own repo, `alantoewsio/dev-skills-ui`, which leaves only its launcher in scope here; [ADR 0014](./.agents/adr/0014-the-dev-skills-ui-is-its-own-app-in-its-own-repo.md) records that.

Size is irrelevant: a one-word fix and a rewrite face the same bar. Reactions and +1 comments do not count towards it.

## By bucket

- **`engineering/`, `productivity/`, `planning/`, `in-progress/`**: the bar above.
- **`misc/`**: frozen and unmaintained. Every issue is closed. See [`frozen-misc-skills.md`](./.out-of-scope/frozen-misc-skills.md).
- **New skills**: proposals and contributions are closed. If the behaviour composes from existing skills, it does not get a new one. See [`new-skills.md`](./.out-of-scope/new-skills.md).

## Already decided

Each file in [`.out-of-scope/`](./.out-of-scope/) records one rejected concept and why. Read them before filing:

- [`frozen-misc-skills.md`](./.out-of-scope/frozen-misc-skills.md)
- [`harness-name-collisions.md`](./.out-of-scope/harness-name-collisions.md)
- [`mainstream-issue-trackers-only.md`](./.out-of-scope/mainstream-issue-trackers-only.md)
- [`native-question-tool.md`](./.out-of-scope/native-question-tool.md)
- [`new-skills.md`](./.out-of-scope/new-skills.md)
- [`question-limits.md`](./.out-of-scope/question-limits.md)
- [`setup-skill-verify-mode.md`](./.out-of-scope/setup-skill-verify-mode.md)
- [`subagent-recursion.md`](./.out-of-scope/subagent-recursion.md)

## Unclear issues

An issue that can't be judged against the bar gets one round of questions and the `needs-info` label. With no reply from the reporter in 14 days, it is closed. Rejections close as "not planned".
