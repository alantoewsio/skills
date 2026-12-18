---
"dev-skills": minor
---

The dev-skills pane edits Ideas without touching the chat. **Edit** opens a form with the Idea's name, description and Score; **Save** writes them straight to the tracker, and refuses once if the Idea changed while the form was open. **Vote +** and **Vote -** write the Score the same way. The GitHub and GitLab tracker templates now spell the Edit operation as one command (`<n>`, `<name>`, `<body>`) so the pane can run it; re-run `/setup-dev-skills` to get it, or the pane keeps sending `/edit-idea` into the chat ([ADR 0007](https://github.com/alantoewsio/skills/blob/main/.agents/adr/0007-pane-writes-through-tracker-commands.md)).
