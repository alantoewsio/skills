# Change overlay

The Layer Stack with a proposed change drawn on it: every component, layer, and edge marked **added** (green), **modified** (amber), **removed** (red, dashed, struck through), or **untouched** (dimmed), with a legend and a change list. The user judges the change by its shape: how much of the stack it touches, and where.

Set `"view": "overlay"`, `model` to the full model, and `delta` to the change (shape in [MODEL.md](MODEL.md)).

## When to render

Render as soon as the change has a shape, then again every time a decision reshapes it:

- **During an interview**: once at the start, from your first reading of the change, then after every round of answers. Put the round in `subtitle` ("Round 3").
- **Before publishing a written plan** (a spec): once the draft is written and before it is published, so the user sees the change before it is committed to the tracker.

Each render overwrites `.scratch/<feature-slug>/architecture-change.html`.

## The delta file

Save the delta on its own as `.scratch/<feature-slug>/architecture-delta.json` every time you render. A later Issue board reads it, so Issues can link to blocks that the change adds and that no model holds yet.

## Building the delta

- Name components with the IDs already in the model. Give a new component a fresh ID, a `layer`, and `paths` for where its code will live.
- Mark a component **modified** when its interface or responsibility changes, not when only its internals do.
- Mark an edge when a dependency appears or disappears. A modified component does not need its edges restated.

Done when every component the change touches carries a state and a `note`, and the page shows no red banner.
