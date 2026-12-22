---
"dev-skills": minor
---

The grooming flyout's Write the spec runs `/to-spec-idea` in the grooming conversation and shows the spec draft rendered, with Approve and Revise (Revise goes to the same conversation). Approve lets that one turn publish exactly that draft, move the Idea to `has-spec` and link it. Then the UI commits the glossary and ADR edits accepted during grooming on `groom/idea-<n>`, opens the pull request and merges it when nothing stands in the way. Failing or running checks, a conflict, or a merge GitHub refuses leave the spec published and show the pull request with the reason and Retry merge; a merge is never forced.
