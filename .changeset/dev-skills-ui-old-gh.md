---
"dev-skills": patch
---

dev-skills UI: a project loads again with an older `gh` (2.54, for one). That `gh` has no `closingIssuesReferences` field for pull requests and refused the whole read, so the project page showed only `Unknown JSON field` and no sections. The UI now reads what each pull request closes through GitHub's GraphQL API instead.
