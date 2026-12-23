---
"dev-skills": minor
---

The dev-skills UI's groom run now writes only through your clicks. Clicking Groom on a new Idea is the yes to moving it to `grooming`. The run works in a worktree of its own on `groom/idea-<n>`, and each glossary or ADR edit it wants arrives in the Round as a diff: ticking it writes that exact edit to the worktree, and nothing the agent reads or says writes anything.
