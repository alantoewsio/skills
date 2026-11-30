---
"dev-skills": minor
---

New `planning/` bucket: the Idea Backlog. Capture ideas you aren't ready to groom as Issues in your configured tracker, each with a Score and a status (`new`, `planning`, `development`, `done`, `rejected`). `add-idea`, `view-ideas`, `edit-idea`, `reject-idea` and `merge-ideas` manage them; `groom-idea` and `groom-next-idea` run the `grill-with-docs` interview on one. New `-idea` variants (`to-spec-idea`, `to-tickets-idea`, `implement-idea`, `implement-spec-idea`) run their plain skill untouched and keep the Idea's status and linked spec or tickets current, through the model-invoked `set-idea-status`. Visual forms: `groom-idea-visual`, `groom-next-idea-visual`, `to-spec-idea-visual`, `to-tickets-idea-visual`. Re-run `/setup-dev-skills` to add the Idea operations section to your tracker doc. `triage` now skips Ideas.
