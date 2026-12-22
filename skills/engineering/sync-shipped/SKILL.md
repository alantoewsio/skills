---
name: sync-shipped
description: "Bring Ideas and Issues up to date after a merge or a release: done once merged, shipped once released."
disable-model-invocation: true
---

# Sync Shipped

Move each **Idea** to `done` or `shipped`, and mark each closed **Issue** `shipped`, as far as the evidence goes. `done` means merged to the default branch; `shipped` means that merged work is in a release. Never guess: work with no traceable commit, and a status the evidence contradicts, go to the user.

With an Idea's id, do that Idea only. With none, do every Idea and Issue. When the user asks to preview, write nothing.

Read the issue tracker doc first. If it has no **Idea operations** section, tell the user to re-run `/setup-dev-skills`, and stop.

## On GitHub

1. Run `git fetch origin --tags`, so the clone knows the latest merges and releases.
2. From the project's root, run [scripts/sync-shipped.mjs](scripts/sync-shipped.mjs) in this skill's folder with `node`. It takes `[<idea id>] [--preview] [--json]`, applies the rules below, writes, and prints what it did. It creates the `idea:shipped` and `shipped` labels when they are missing.
3. When it exits with an error, show the error and what fixes it. Don't apply the rules by hand instead.

## On any other tracker

Apply the rules below yourself, reading through the tracker doc. Move each Idea by calling the Skill tool with "set-idea-status", `done` first and then `shipped`, and mark Issues as the tracker doc says. Work out every change first, and show the list when previewing. If one write fails, report it and carry on with the rest.

- **GitLab**: `glab api projects/:id/issues/<n>/closed_by` lists the merge requests that close an issue. A merged one's commit is its `squash_commit_sha` or `merge_commit_sha`, whichever is on the default branch, else its `sha`. Releases are `glab api projects/:id/releases`, leaving out any with `upcoming_release` true. Create the `idea:shipped` and `shipped` labels when they are missing.
- **Local files**: an issue's commit is the one that names its file or number as closed, else the one that set its `Status:` to resolved. Releases are the version tags. A local issue has no `shipped` mark, so only Ideas change.

## The rules

**Evidence.** An Issue's evidence is the commit that landed when the merged pull request closing it was merged (a closing reference, or a Closes, Fixes or Resolves line), else the commit that closed it. When there are several, the newest decides, and nothing from before the Issue was last reopened counts. It counts only when `git merge-base --is-ancestor <commit> <default branch>` says it is on the default branch.

**Shipped.** The work is in a release when a release's tag contains that commit (`git tag --contains <commit>`). Releases are the code host's published ones, pre-releases included and drafts not; with none published, the repo's version tags. When the tracker doc names a **Releases repo**, go by date instead: the work is in the earliest release published there after it merged. Name the earliest release that holds it.

**Issues.** Mark a closed Issue `shipped` when its work is in a release. A spec counts once all its **Tickets** do. Report a closed Issue whose work isn't on the default branch. An Issue closed as not planned never gets the mark and never holds an Idea back. Never close or reopen an Issue that isn't an Idea.

**Ideas.** Judge an Idea by everything it links, a linked spec standing for its Tickets, or by what closed the Idea itself when it links nothing.

| Status | Everything it links is | Do |
|---|---|---|
| `development` or `uat` | closed and merged | Move to `done` |
| `done`, or just moved there | in a release | Move to `shipped` |
| any | contradicting the status | Report it, change nothing |

## Finish

Report what changed, naming the release each item is in. Then list, when there are any:

- **Untraced** items. For an Idea, ask the user which status is right and what shows it, then call the Skill tool with "set-idea-status" for a **correction**. For an Issue, ask whether it is in a release, and mark it as the tracker doc says on a yes.
- **Contradicting** items, each with the reason. Suggest the correction the evidence supports, and make it only on a yes to that exact move.

Done when every item is changed, or listed with a reason. Leave an item the user doesn't want to settle as it is.
