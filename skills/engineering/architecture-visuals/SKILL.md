---
name: architecture-visuals
description: "Render Architecture Diagrams (Layer Stack, change overlay, Issue board) from the repo's Architecture Model as one self-contained HTML page. Use when a visual variant calls it, or when the user asks to see the architecture, or how a planned change or set of Issues lands on it."
---

# Architecture Visuals

Draw a repo's architecture, and how a change lands on it, as one self-contained HTML page. The page is [`template.html`](template.html): a renderer that lays out inline SVG from embedded JSON. Your job is the JSON, never the drawing: copy the template, replace only the JSON inside `<script id="architecture-data">`, and leave the rest of the file as it is.

Use the vocabulary in `GLOSSARY.md`: **Architecture Model**, **Layer Stack**, **Dependency wave**, and the rest.

## The Architecture Model

The source of truth is `docs/architecture/model.json`, committed in the repo and written by `map-architecture`. Every view renders from it, so components keep the same IDs from run to run and a change overlay is a real diff. [MODEL.md](MODEL.md) holds the JSON shape for the model, the delta, and the Issues.

- **No model?** Finish whatever the calling skill is doing (its spec, its Issues, its interview) and skip only the visual. Tell the user in one line to run `/map-architecture` to get visuals next time.
- **Stale model?** Run `git diff --name-only <mappedAt> HEAD` and count the changed files that match any component's `paths`. If any do, add a warning to the page's `warnings` ("N files changed under mapped paths since <mappedAt>; the Architecture Model may be stale.") and render anyway. Re-mapping is the user's call, never yours.

## Views

Pick the view the caller names, then read its reference file before writing any JSON:

| View | Reference | Shows | Written to |
|---|---|---|---|
| `map` | [MAP-VIEW.md](MAP-VIEW.md) | Every Architecture Diagram the model supports, as tabs | `docs/architecture/index.html` |
| `overlay` | [CHANGE-OVERLAY.md](CHANGE-OVERLAY.md) | The Layer Stack with each component and edge marked added, modified, removed, or untouched | `.scratch/<feature-slug>/architecture-change.html` |
| `board` | [ISSUE-BOARD.md](ISSUE-BOARD.md) | The changed Layer Stack above a board of Issues in Dependency waves, each linked by coloured lines to the blocks it touches | `.scratch/<feature-slug>/issue-board.html` |

`<feature-slug>` is the kebab-case name of the feature being planned. Reuse an existing `.scratch/` folder when one already matches the feature, so the overlay, the delta, the board, and any local Issues sit together.

## Rendering

1. Copy `template.html` (beside this file) to the view's destination, overwriting any earlier render of the same view.
2. Replace the JSON inside `<script type="application/json" id="architecture-data">` with your own: `view`, `title`, `subtitle`, `generatedAt` (an ISO date), `warnings`, `model`, and, for `overlay` and `board`, `delta`; for `board`, `issues`. Write `<\/` wherever a string contains `</`, so the JSON cannot close its script tag.
3. Show it to the user. If your harness can display a local HTML file inline, display it there; otherwise give the file's absolute path as a clickable `file://` link.

The page checks its own data: any dangling ID, duplicate, or blocking cycle shows as a red banner listing each problem. A page with a red banner is not done. Fix the JSON and render again.

On the first render, say what the page shows in one sentence. On a re-render, a one-line pointer ("Overlay updated") is enough, since the user already has the file open.
