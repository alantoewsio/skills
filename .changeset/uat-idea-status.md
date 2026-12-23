---
"dev-skills": minor
---

A new Idea status, `uat`, says the work is built, its pull request is open, and it waits on you to try it. `/implement-idea` and `/implement-spec-idea` move an Idea to `uat` when its pull request opens, and running them again on a `uat` Idea takes it back to `development` to fix what failed. `set-idea-status` allows `development` to `uat`, `uat` to `development` and `uat` to `done`; the tracker templates name the `idea:uat` label and `/setup-dev-skills` creates it. `/sync-shipped` moves a merged `uat` Idea to `done`. `/view-ideas`, `/get-project-status`, the dev-skills pane (which lists `uat` Ideas and offers their implement skill, never Groom or Reject) and the dev-skills UI (a UAT step on the Idea track and a UAT filter) all show it.
