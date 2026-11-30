---
name: map-architecture
description: Map a repo's architecture into a committed Architecture Model and render every relevant Architecture Diagram from it.
disable-model-invocation: true
---

# Map Architecture

Map the repo into an **Architecture Model** (`docs/architecture/model.json`) and render it as one page of Architecture Diagrams (`docs/architecture/index.html`). The model is the foundation every visual variant draws on, so its layers and component IDs have to be ones the user agrees with and that stay put.

Call the Skill tool with "architecture-visuals" first: it holds the model's JSON shape (its `MODEL.md`), the rules for which diagrams to draw (its `MAP-VIEW.md`), and how to render and show the page.

## Process

### 1. Draft the model

Read `GLOSSARY.md` and the ADRs first: components are named in the domain's language, never after class or folder names the glossary avoids.

If `docs/architecture/model.json` already exists, this is a **re-map**: read it, and pass its components and IDs to the subagent below.

Spawn a subagent with a fresh context window to walk the codebase and draft the model in the `MODEL.md` shape. Brief it to:

- find the deployables, entry points, and data stores first, then the modules between them;
- group modules into components at the grain a newcomer would draw on a whiteboard: a few per layer, not one per file;
- give every component `paths` that cover its source, so every source file of note falls under some component;
- on a re-map, keep each existing component's ID wherever its `paths` still match, so only real change shows up as change;
- report what it could not place.

### 2. Confirm the layers with the user

Layering is a judgment call, not a fact the code states. Show the user the proposed layers, top to bottom, with the components in each, plus anything the subagent could not place. Ask them to confirm or move things. On a re-map, lead with what changed since the last mapping.

Iterate until the user approves the layering.

### 3. Write and render

1. Set `mappedAt` to the current commit (`git rev-parse --short HEAD`).
2. Write the model to `docs/architecture/model.json`.
3. Render the `map` view to `docs/architecture/index.html` and show it to the user, listing each diagram skipped and why.

Done when the model is written, the page renders with no red banner, and the user has seen it. Suggest committing both files together, since the visual variants read the committed model.
