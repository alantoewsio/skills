---
name: set-idea-status
description: Write an Idea's status or its linked spec and tickets to the Idea Backlog. Use when an Idea moves between new, planning, development, done and rejected, or when a spec or tickets are published for an Idea.
---

# Set Idea Status

Write one change to one **Idea**: a new **Idea status**, new links, or both. Every write an Idea skill makes to an Idea's status or links goes through here.

Use the **Idea operations** section of the issue tracker doc for every read and write. If the tracker doc has no such section, tell the user to re-run `/setup-dev-skills`, and stop.

## Transitions

| To | Allowed from | Requested by |
|---|---|---|
| `planning` | `new`, `planning` | `groom-idea` |
| `development` | `new`, `planning`, `development` | `implement-idea`, `implement-spec-idea` |
| `done` | `development` | `implement-idea`, `implement-spec-idea` |
| `rejected` | `new`, `planning` | `reject-idea` |
| `new` | `rejected` | `edit-idea`, or `groom-idea` once the user says yes |

Any other move stops here: report the Idea's current status and write nothing.

## Steps

1. Read the Idea. A merged-away Idea takes no writes: report the survivor it was merged into, and stop.
2. Check the move against the table.
3. Write the status, and match the issue's open or closed state to it, as Idea operations describes.
4. Add each new link to the `Linked:` line (replacing `none`), keeping the links already there and writing each one once.
5. Report one line: the id, the name, and what changed (`#42 Offline mode: planning → development`).
