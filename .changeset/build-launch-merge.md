---
"dev-skills": minor
---

dev-skills UI: the flyout's **UAT** stage opens once Build's pull request is open. **Build and launch** runs the project's launch config (`.claude/launch.json` in the Build's worktree, or a launch command saved for the project) from the worktree, shows what it prints, and stops on **Stop**; with no config it offers to set up a launch command. **Merge PR** asks first, then merges only when the checks pass, by the repo's default merge method, deletes the branch and the worktree, and moves the Idea to `done`. Failing checks are listed with an offer to send them back to Build.
