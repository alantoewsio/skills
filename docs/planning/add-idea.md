## What it does

`add-idea` captures an **Idea** in the **Idea Backlog**: a possible piece of work you are not ready to think through yet. It writes a name and a description, sets the status to `new` and the Score to 0, and reports the new id.

It does not groom. Capture is meant to be quick, so the only questions it asks are for a missing name, or for your approval of a description it drafted from the conversation. The thinking happens later, in [groom-idea](https://aihero.dev/skills-groom-idea).

## When to reach for it

You invoke this by typing `/add-idea`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it the moment an idea surfaces that you don't want to lose and don't want to chase now.

| You type | It does |
| --- | --- |
| `/add-idea <name>: <description>` | Writes both as given |
| `/add-idea <name>` | Drafts a description from the conversation so far, and writes it once you approve or edit it |
| `/add-idea` | Asks for the name |

To change an Idea after capture, use [edit-idea](https://aihero.dev/skills-edit-idea).

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. A setup made before the Idea skills existed lacks it: re-run `/setup-dev-skills` to add it. Each Idea is an Issue in that tracker, labelled `idea`, and its id is the tracker's own id.

## It's working if

- Capturing an Idea takes one line and no interview.
- The Idea shows up in [view-ideas](https://aihero.dev/skills-view-ideas) with Score 0.

## Where it fits

The head of the Idea chain: `add-idea → (view-ideas / edit-idea / merge-ideas / reject-idea) → groom-idea → to-spec-idea → to-tickets-idea → implement-spec-idea`. Its neighbours are [view-ideas](https://aihero.dev/skills-view-ideas), to see what you have captured, and [groom-idea](https://aihero.dev/skills-groom-idea), for when an Idea is ready to be thought through. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
