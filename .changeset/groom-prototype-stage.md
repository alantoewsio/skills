---
"dev-skills": minor
---

The grooming flyout's Prototype runs `/prototype` in the grooming conversation, with no shell and no file tools that write. Its pages are self-contained HTML and JavaScript that the UI writes under `.scratch/prototypes/idea-<n>/` in the groom worktree and serves read-only, in a sandbox that runs their scripts in an opaque origin and loads nothing from anywhere. Each page shows in the Side chat as a link that opens it in the browser and a live thumbnail; changes, and rejections, are asked for there. Starting Write the spec keeps every page not rejected: the UI commits them to `prototype/idea-<n>`, pushes it, and the spec links each one. That branch never merges.
