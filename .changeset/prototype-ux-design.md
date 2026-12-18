---
"dev-skills": minor
---

`prototype`'s UI branch now designs its UI through `ux-design` before building: it reuses the app's existing UI components, builds only the missing ones (with ui-sdk where the framework supports it, after asking), and composes every UI variation from those same UI components. It switches to the prototype's throwaway branch before `ux-design` runs, so anything built or installed lands there and main gains only what the winning UI variation uses. The Interaction specs sit at the top of the prototype, and rule 6 captures them on the issue with the verdict. The switcher's URL search param is now `?variation=` (was `?variant=`), and the UI variations are exported as `VariationA`, `VariationB` and so on. The logic branch is unchanged.
