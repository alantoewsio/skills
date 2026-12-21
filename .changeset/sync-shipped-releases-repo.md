---
"dev-skills": minor
---

A project that publishes its releases to a separate repo names it in the issue tracker doc, on a **Releases repo** line, and `/sync-shipped` goes by when each release was published there. `/setup-dev-skills` writes the line, and carries over the value from an existing `.dev-skills-ui.json`. The dev-skills UI reads the tracker doc first, then that file.
