## What it does

`to-tickets-visual` runs [to-tickets](https://aihero.dev/skills-to-tickets) exactly as written, and adds an **Issue board** every time it puts draft Issues to you for approval. The board sits under the repo's Layer Stack. Its columns are **dependency waves** (wave 1 can start now), and each Issue draws coloured lines to every block it touches.

The board is there to make vertical slicing visible. A tracer-bullet slice fans its lines across several layers; a horizontal slice bunches them into one band, and the board flags it. Because the board appears at the approval quiz, not after publishing, you can still split or merge Issues before anything reaches the tracker.

## When to reach for it

You invoke this by typing `/to-tickets-visual`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it instead of `/to-tickets` when the breakdown is big enough that you can't check every Issue's verticality by reading, or when several Issues might pile onto the same component.

## Prerequisites

Everything [to-tickets](https://aihero.dev/skills-to-tickets) needs (an issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills)), plus a committed Architecture Model from [map-architecture](https://aihero.dev/skills-map-architecture). Without the model, the Issues are still drafted and published and only the board is skipped. The board goes to `.scratch/<feature-slug>/issue-board.html`.

## Reading the board

| You see | It means |
| --- | --- |
| A card's lines spread across three or four bands | A vertical slice, as intended |
| A card flagged **horizontal** | A slice that stays in one layer: split or merge it with its neighbours |
| A prefactor or refactor batch in one band, unflagged | Allowed: those are the exceptions to vertical slicing |
| One block that lights up most cards on hover | A hotspot: Issues that will collide there |
| A long run of waves, one card each | A plan with little parallelism |

## It's working if

- You change the breakdown because of something the board showed you.
- Every published Issue's lines fan across layers, or it is a prefactor or refactor batch.

## Where it fits

A chain step: `grill-with-docs-visual → to-spec-visual → to-tickets-visual → implement`. It reads the change saved by [to-spec-visual](https://aihero.dev/skills-to-spec-visual) or [grill-with-docs-visual](https://aihero.dev/skills-grill-with-docs-visual), so Issues can link to blocks the change adds. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
