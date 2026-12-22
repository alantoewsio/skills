---
name: edit-idea
description: "Change an Idea's name, description or Score, vote on it, or set a rejected Idea back to new."
disable-model-invocation: true
---

# Edit Idea

Change one **Idea**, named by its id. The user says what to change in their own words.

Use the **Idea operations** section of the issue tracker doc for every read and write. If the tracker doc has no such section, tell the user to re-run `/setup-dev-skills`, and stop.

| Change | What to write |
|---|---|
| Name or description | The new text, in place |
| Vote up or down (by one, or by a number given) | Score plus or minus that many, never below 0 |
| Set the Score | The given whole number, 0 or more |
| Back to `new` from `rejected` | Call the Skill tool with "set-idea-status" |

Every other status move belongs to another skill: rejecting to `/reject-idea`, `grooming` to `/groom-idea`, `has-spec` to `/to-spec-idea`, `has-tickets` to `/to-tickets-idea`, `development` and `uat` to `/implement-idea` and `/implement-spec-idea`, and `done` and `shipped` to those two and `/sync-shipped`. Point the user there. When they say the status it has is wrong, call the Skill tool with "set-idea-status" for a **correction**, giving it their evidence and their confirmation of the exact move.

1. Read the Idea, and show the fields the change touches as they stand.
2. Write the change.
3. Show the same fields after.
