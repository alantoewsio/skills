# Issue board

The changed Layer Stack, with a board of Issues below it. The board's columns are **Dependency waves** (wave 1 can start now), and each Issue draws coloured lines to every block it touches. It exists so the user can judge at a glance whether the plan is vertical: a tracer-bullet slice fans its lines across several layers, while a horizontal slice bunches them into one band. Hovering a card isolates its lines; hovering a block lights up every Issue that touches it, which surfaces a hotspot component that every slice piles onto.

Set `"view": "board"`, `model` to the full model, `delta` to the change, and `issues` to the Issues (shape in [MODEL.md](MODEL.md)).

## When to render

Render whenever draft Issues are put to the user for approval, before anything is published, and again after each iteration on them. A board that first appears after publishing comes too late to change the plan. After publishing, render once more with the tracker's real identifiers as the Issue IDs.

Each render overwrites `.scratch/<feature-slug>/issue-board.html`.

## Building the data

- **Delta**: read `.scratch/<feature-slug>/architecture-delta.json` when a change overlay saved one for this feature. Otherwise derive the delta from the plan itself.
- **touches**: for each Issue, list every component and external it changes. Map the files and modules the Issue will edit to components through their `paths`. This mapping lives only in the board's JSON, never in the Issue bodies.
- **kind**: mark prefactors `prefactor` and the expand, migrate, and contract steps of a wide refactor `refactor-batch`, so the page does not flag them as horizontal.

The page derives each Issue's wave from `blockedBy`, and its layers-crossed count from `touches`. Feed it the raw facts rather than computing either yourself.

Done when every Issue touches at least one block, and the page shows no red banner. When the board flags an Issue **horizontal**, say so to the user alongside the draft, since it breaks the tracer-bullet rule.
