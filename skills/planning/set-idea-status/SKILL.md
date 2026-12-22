---
name: set-idea-status
description: Write an Idea's status or its linked spec and tickets to the Idea Backlog. Use when an Idea moves between new, grooming, has-spec, has-tickets, development, uat, done, shipped and rejected, when a wrong status needs correcting, or when a spec or tickets are published for an Idea.
---

# Set Idea Status

Write one change to one **Idea**: a new **Idea status**, new links, or both. Every write an Idea skill makes to an Idea's status or links goes through here, except the script `/sync-shipped` runs on GitHub, which follows the same table.

Use the **Idea operations** section of the issue tracker doc for every read and write. If the tracker doc has no such section, tell the user to re-run `/setup-dev-skills`, and stop.

## Transitions

| To | Allowed from |
|---|---|
| `grooming` | `new`, `planning`, `grooming` |
| `has-spec` | `grooming`, `planning`, `has-spec` |
| `has-tickets` | `grooming`, `planning`, `has-spec`, `has-tickets` |
| `development` | `new`, `planning`, `grooming`, `has-spec`, `has-tickets`, `development`, `uat` |
| `uat` | `development`, and only when the work is built and its pull request is open |
| `done` | `development`, `uat`, and only when everything the Idea links is closed and its work is on the default branch |
| `shipped` | `done`, and only when that work is in a release |
| `rejected` | `new`, `planning`, `grooming`, `has-spec`, `has-tickets` |
| `new` | `rejected` |

`planning` is the legacy status the three grooming statuses replace: an Idea already in it moves on as if it were in `grooming`, but no move targets it.

`uat` (user acceptance testing) says the work is built, its pull request is open, and it waits on the user to try it. Failed acceptance steps send it back to `development`; the merge moves it to `done`.

Any other move stops here: report the Idea's current status and write nothing.

## Corrections

A **correction** fixes a status that is wrong. It may move an Idea from any status to any other except `rejected`, whatever the table says. It needs both of these:

- **Evidence**, given by the caller: the merge commit, release, branch or closed ticket that shows the right status.
- **The user's confirmation of that exact move**, given in this conversation after they saw the evidence.

With either one missing, write nothing and say which. A move the table refuses never becomes a correction on its own: the caller has to ask for one. Rejecting stays with `/reject-idea`.

## Steps

1. Read the Idea. A merged-away or missing Idea takes no writes: say so (naming the survivor, where the tracker kept a "Merged into" note), and stop.
2. Check the move against the table, or, for a correction, that it has its evidence and confirmation.
3. Write the status, and match the issue's open or closed state to it, as Idea operations describes.
4. Add each new link to the `Linked:` line (replacing `none`), keeping the links already there and writing each one once.
5. Report one line: the id, the name, and what changed (`#42 Offline mode: has-spec → development`).
