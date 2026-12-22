---
"dev-skills": minor
---

dev-skills UI: the flyout's **UAT** stage opens once Build's pull request is open. **Build and launch** shows the words it runs, then runs the project's launch config (the project's own `.claude/launch.json`, or a launch command saved for the project) from the Build's worktree; a launch config only the worktree declares runs only once its words are confirmed. It shows what the program prints, and stops on **Stop**; with no config it offers to set up a launch command. **Merge PR** asks first, then merges only when the checks pass and only at the commit they ran on, by the first merge method the repo allows, deletes the branch and the worktree, and moves the Idea to `done`. Failing checks are listed with an offer to send them back to Build.
