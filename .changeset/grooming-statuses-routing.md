---
"dev-skills": minor
---

`/get-project-status` and `/ask-matt` follow the grooming statuses. `planning`, `grooming`, `has-spec` and `has-tickets` count together as "being groomed", each such Idea is shown at its exact status, and the next skill comes from that status: `/to-spec-idea` or `/to-tickets-idea` from `grooming` (or `planning`), `/to-tickets-idea` from `has-spec`, and `/implement-spec-idea` or `/implement-idea` from `has-tickets`. `/reject-idea` accepts an Idea in any grooming status, and `/edit-idea` points each grooming status at the skill that sets it.
