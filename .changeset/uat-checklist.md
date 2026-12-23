---
"dev-skills": minor
---

dev-skills UI: the flyout's **UAT** stage opens once Build has opened its pull request. **Generate test plan** runs `/to-uat-plan-idea` in the Build conversation, and the plan shows as a checklist, grouped by area, read from its one pull request comment. Pass and Fail on each step, and a note on a failure, edit that comment, so the terminal and the UI read the same record. **Send failures to Build** sends the failed steps back to the Build as a revise and moves the Idea from `uat` to `development`; it is back in `uat` when the Build's turn ends with the pull request still open.
