---
"dev-skills": minor
---

dev-skills UI: the Status page has a setup button (**Set up dev skills**, **Re-run setup**, or **Setup in progress: resume**) that runs `/setup-dev-skills` for the project in a Setup modal, with Rounds and a Side chat. The modal notes the project's uncommitted files and, for a tracker other than GitHub, that the Ideas, PRs and Issues pages won't work with it. The skill's draft shows each file as a diff and each command word for word; **Approve and write** has the server write exactly those files in the project's own folder, uncommitted, and refuses when a file changed since the draft was shown, then one turn runs exactly the drafted commands. Setup ends on a list of what each write came to, reads the project again and works out its GitHub repo again from its remote. The Ideas pages link to the setup button when the tracker doc is missing or can't be run.
