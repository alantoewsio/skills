# Map view

The repo's whole architecture: one page, one tab per Architecture Diagram, rendered from `docs/architecture/model.json` with no delta and no Issues. It is written to `docs/architecture/index.html` and committed beside the model.

Set `"view": "map"`, `title` to the system's name, and `model` to the full model.

## Which diagrams get drawn

The page draws a diagram only when the model holds its data, so choosing a diagram means filling (or leaving out) its fields. Apply each rule, and record every diagram you leave out in `model.skipped` with its reason:

| Diagram | Drawn | Fed by |
|---|---|---|
| **Layer Stack** | Always | `layers`, `components`, `externals`, `edges` |
| **Context Diagram** | Always | `system`, `summary`, `actors`, `externals` |
| **Component Diagram** | When modules carry responsibilities worth listing (more than a name says) | `components[].responsibilities` |
| **Service Topology** | When there is more than one deployable, or a message bus | `services`, `serviceEdges` |
| **Sequence Diagram** | One per key flow, 1 to 3 flows: the paths a newcomer most needs to trace | `flows` |

Done when every diagram is either drawn or listed in `skipped`, and the page shows no red banner.
