---
"dev-skills": minor
---

Ideas gain a `shipped` status, and `done` now means one thing: everything the Idea links is closed and merged to the default branch. `/implement-idea` and `/implement-spec-idea` leave work that is still on a branch in `development` and say what is unmerged. `set-idea-status` allows `done` to `shipped`, plus a **correction** to any status except `rejected`, given evidence and your confirmation. `/view-ideas <status>` lists the Ideas in one status. The `setup-dev-skills` tracker templates name the new status and a plain `shipped` label for closed Issues: re-run `/setup-dev-skills` to update your tracker doc.
