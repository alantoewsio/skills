---
"dev-skills": minor
---

New `/to-uat-plan` and `/to-uat-plan-idea` skills. `/to-uat-plan` writes a UAT plan for any branch or pull request: numbered steps a person tries, each with its expected result and the requirement it checks, grouped by area, with what only a person can judge first and a few nearby regression checks. Behaviour the automated tests cover is listed as covered. The plan goes up as one pull request comment with a checkbox and a result line per step, or to a file when there is no pull request. `/to-uat-plan-idea <id>` finds an Idea's pull request and writes its plan there, and refuses an Idea that is not in `uat`. The dev-skills pane and the dev-skills UI offer it for an Idea in `uat`.
