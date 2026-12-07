---
"dev-skills": minor
---

`implement` and `implement-spec` now reuse the app's UI components. When the work touches UI, `implement` calls `ux-design` in reuse mode before building, and `implement-spec` puts the same call in each implementer subagent's brief. The build uses the UI components it names and follows any Interaction spec captured on the issue, and a needed component that neither exists nor was asked for is reported as a gap. `implement-idea` and `implement-spec-idea` get this through their roots.
