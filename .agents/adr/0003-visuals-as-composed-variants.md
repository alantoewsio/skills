# Visuals ship as composed Visual variants, drawn from one harness-neutral template

Architecture Diagrams supplement existing skills (`grill-with-docs`, `to-spec`, `to-tickets`) without editing them. Each **Visual variant** (`<root>-visual`) is a user-invoked skill that calls the model-invoked `architecture-visuals` skill, then follows its untouched root. The roots are user-invoked, and no skill can call a user-invoked one, so the variant reads the root's `SKILL.md` from beside it (`../to-spec/SKILL.md`) and follows it exactly: the one sanctioned cross-folder read, recorded in `.agents/invocation.md`. Reading the root rather than copying its body means a change to the root reaches its variant with no edit. `architecture-visuals` renders every view from one self-contained HTML template (inline SVG laid out by inline JS from embedded JSON). The agent writes the JSON, then shows the file inline if its harness can display files, or prints its path as a link otherwise.

The source of truth is a committed **Architecture Model** (`docs/architecture/model.json`) written by the user-invoked `map-architecture`. Its components have stable IDs and source paths, so a change overlay is a real diff and not two independently generated pictures.

## Considered Options

- **A flag or config option inside each root skill** ("visuals: on"). Rejected: `SCOPE.md` excludes config options, and every root would grow a branch it does not need.
- **Separate desktop and CLI code paths.** Rejected: `SCOPE.md` excludes harness-specific branches. One file plus one neutral "show it however you can" instruction covers both.
- **Mermaid in markdown.** Rejected: it cannot draw the add/modify/remove overlay or coloured links from board cards to Layer Stack blocks.
- **Agent hand-writes SVG each time.** Rejected: coordinates are fragile, especially for card-to-block lines. A Node or Python renderer was also rejected because the repo has no runtime dependency today.

- **Extract `to-spec` and `to-tickets` into model-invoked skills** behind one-line wrappers, so variants could call them. Rejected: it edits the roots and adds two always-loaded descriptions that could fire on their own.
- **A two-step handoff** (run `/to-spec`, then render). Rejected: the Issue board would arrive after publishing, too late to change the plan.

## Consequences

- `architecture-visuals` attaches to a root's approval checkpoints by describing them generically ("when draft Issues are presented for approval"), not by step number, so editing a root does not silently break its variant.
- Variant output (the rendered HTML, `architecture-delta.json`, and the Issue-to-component mapping) lives in `.scratch/<feature-slug>/`. Spec and Issue bodies are unchanged.
- Without an Architecture Model, a variant still runs its root and skips only the visual, pointing at `/map-architecture`.
- Deferred: one Architecture Model per repo. A monorepo's apps appear as Service Topology nodes, and the Layer Stack covers one app chosen at map time. A model per app is a later extension.
