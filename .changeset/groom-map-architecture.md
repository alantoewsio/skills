---
"dev-skills": patch
---

In the grooming flyout, a visual spec or tickets step now maps the architecture first when the groom worktree has no Architecture Model, or a stale one (a file under a component's paths changed since its `mappedAt`). The rail shows **Mapping architecture** as busy while `/map-architecture` runs, and the visual skill starts by itself when it ends. The UI checks the model it returns against `MODEL.md`'s shape: a valid one is written to `docs/architecture/model.json` and committed with the grooming's glossary and ADR pull request, which the published tickets open when no spec was published; an invalid one is dropped, the stage names its problems, and the visual skill runs without diagrams. A plain spec or tickets step never maps.
