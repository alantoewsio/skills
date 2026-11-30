## What it does

`architecture-visuals` renders **Architecture Diagrams** from the repo's Architecture Model as one self-contained HTML page. It has three views: the full **map** of the architecture, a **change overlay** that marks each block of the Layer Stack added, modified, removed, or untouched, and an **Issue board** that links each Issue to the blocks it touches.

The agent never draws. The skill ships one HTML template that lays out the SVG itself; the agent only writes the JSON it renders, and the page flags any broken reference in a red banner. The same file works in every [harness](https://www.aihero.dev/ai-coding-dictionary/harness): shown inline where the harness can display files, opened from a link where it can't.

## When to reach for it

Type `/architecture-visuals`, or the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) reaches for it automatically when a task fits. In practice you meet it through the skills that call it:

| You run | It renders |
| --- | --- |
| [map-architecture](https://aihero.dev/skills-map-architecture) | The map view, committed to `docs/architecture/index.html` |
| [grill-with-docs-visual](https://aihero.dev/skills-grill-with-docs-visual) | The change overlay, after every round |
| [to-spec-visual](https://aihero.dev/skills-to-spec-visual) | The change overlay, before the spec is published |
| [to-tickets-visual](https://aihero.dev/skills-to-tickets-visual) | The Issue board, at each approval step |

## Prerequisites

The overlay and board views need a committed Architecture Model, written by [map-architecture](https://aihero.dev/skills-map-architecture). Without one, the skill skips the picture and tells you to run it. Change overlays and boards are written under `.scratch/<feature-slug>/`, beside any local Issues.

## Reading the views

- **Change overlay**: green is added, amber modified, red and dashed removed, dimmed untouched. A change that lights up one corner of the stack is contained; one that lights up every band is wide.
- **Issue board**: columns are **dependency waves** (wave 1 can start now). Each Issue's coloured lines fan out to the blocks it touches. A tracer-bullet slice fans across several layers; a slice whose lines bunch into one band is horizontal, and gets flagged. Hover a card to isolate its lines, or a block to see every Issue that piles onto it.

## It's working if

- You can tell whether a plan is vertical from the board without reading the Issue bodies.
- The page opens offline, with no red banner.
- A stale model shows a warning at the top instead of silently drawing the old architecture.

## Where it fits

The renderer underneath [map-architecture](https://aihero.dev/skills-map-architecture) and the visual variants, the way [grilling](https://aihero.dev/skills-grilling) is the interview underneath `grill-me` and `grill-with-docs`. [ask-matt](https://aihero.dev/skills-ask-matt) maps the whole set.
