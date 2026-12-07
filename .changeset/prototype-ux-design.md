---
"dev-skills": minor
---

`prototype`'s UI branch now designs its UI through `ux-design` before building: it reuses the app's existing UI components, builds only the missing ones (with ui-sdk where the framework supports it, after asking), and composes every UI variation from those same UI components. The Interaction specs sit at the top of the prototype, and rule 6 captures them on the issue with the verdict. The logic branch is unchanged.
