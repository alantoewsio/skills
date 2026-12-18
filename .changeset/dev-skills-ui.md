---
"dev-skills": minor
---

New dev-skills UI. Type `/dev-skills-ui` in Claude Code to open a browser page for the project: its sync and CI status, tickets done since the last release, a test summary, branches, pull requests with a diff to review, Issues with their tracks, and the Idea Backlog with votes and edits. One server serves every project on the machine; `listen`, `port`, `stop` and `forget` control it. The UI writes to GitHub directly ([ADR 0008](https://github.com/alantoewsio/skills/blob/main/.agents/adr/0008-dev-skills-ui-may-write-github-directly.md)). See [the docs](https://github.com/alantoewsio/skills/blob/main/docs/dev-skills-ui.md).
