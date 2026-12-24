---
"dev-skills": patch
---

In the grooming flyout, a visual spec or tickets step now shows its diagram inline: the Spec stage shows the change overlay at its top, and the Tickets stage the Issue board, each in a frame with a link that opens it full size. The run returns the view's JSON in a new `diagram` reply field (null in every other reply); the UI escapes `</`, splices it into `architecture-visuals`'s own `template.html`, and writes the page under `.scratch/diagrams/idea-<n>/` in the groom worktree, one per view, never committed. A revised draft or board rewrites the page, and a plain re-run of the step shows no diagram, since the page left from before is not its own. When the template's own checks find a problem in the data, the UI tells the run once to fix the JSON.
