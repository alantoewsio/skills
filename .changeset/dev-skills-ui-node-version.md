---
"dev-skills": patch
---

`/dev-skills-ui` now checks Node.js before it starts the server. On a version too old to run it (below 22.18, or 23.0 to 23.5), or with no `node` on the PATH, it says which version it needs and which it found, and leaves a running server up. Before, it showed only a line from inside Node.
