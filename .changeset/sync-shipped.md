---
"dev-skills": minor
---

New `/sync-shipped`: brings every Idea and Issue (or one Idea by id) up to date after a merge or a release. Ideas whose linked work is closed and merged become `done`; Ideas and closed Issues whose work is in a release become `shipped`. On GitHub it runs one script, with a preview, that is safe to repeat. What it can't trace to a commit, and what contradicts its status, it lists for you to decide.
