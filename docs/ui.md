# The dev-skills pane

## What it does

The dev-skills pane is a panel that stays beside the chat in Claude Code, in the desktop app's Code tab and in the terminal. It comes with the `dev-skills` Claude Code plugin; there is nothing else to install.

It has three tabs:

| Tab | What it shows |
| --- | --- |
| **Ideas** | Every `new` and `planning` **Idea** in the **Idea Backlog**, highest Score first. Pick one or more, then Groom, Vote +, Vote -, Edit, Details, Reject, or Merge. Type `name: description` into the field to add one. **Groom next** grooms the top-scored Idea. |
| **Skills** | Every skill that only you start (the user-invoked ones), with a one-line description. Press one to run it. |
| **Glossary** | The repo's `GLOSSARY.md`, drawn as Markdown. |

Under every tab: **What next?** runs `/ask-matt`, **Status** runs `/get-project-status`, and **Architecture** runs `/architecture-visuals`.

The pane never does a skill's work itself. Every button sends the matching slash command into the chat, as if you had typed it (Groom on Idea 9 sends `/groom-idea 9`), and the conversation runs as normal. To read the Idea Backlog it runs your tracker doc's own **List by status** command, read-only, and it re-reads the list after every turn, so a change a skill makes shows up on its own.

## When to reach for it

Open it with `/dev-skills` when you want to see the backlog, or forget which skill comes next. It opens only when you ask, and closes like any other pane.

## Common questions

**Does it work in Codex, Copilot or Gemini?** Not yet. It is a Claude Code mod. The skills themselves work everywhere, with or without it.

**The Ideas tab says it can't list my Ideas.** The pane runs the **List by status** line from `docs/agents/issue-tracker.md` when that line is one command (GitHub and GitLab setups). A local-files tracker has no such command, so the pane offers a **List new Ideas in the chat** button that runs `/view-ideas` instead. That lists `new` Ideas only. With no tracker doc at all, run `/setup-dev-skills` first.

**A button says the skill isn't available.** The pane runs the plugin's own command (`/dev-skills:groom-idea`) where the session has it, else the bare name (`/groom-idea`). If neither is installed, it tells you so and runs nothing.

**Why isn't Merge offered?** `/merge-ideas` merges only `new` Ideas, so the pane offers Merge only when every Idea you picked is `new`. The first one you picked survives.

## It's working if

- `/dev-skills` opens the pane, and the Ideas tab matches what `/view-ideas` lists (plus the Ideas in `planning`).
- Pressing Groom puts `/groom-idea <id>` into the chat, and the Idea moves to `planning` in the list once the turn ends.
- Deleting the plugin's `hooks/` folder leaves every skill working, unchanged, from a typed command.

## Where it fits

A view over the Idea chain (`add-idea → view-ideas / edit-idea / merge-ideas / reject-idea → groom-idea → ...`), not a step in it. Every button runs one of those skills, and [ask-matt](https://aihero.dev/skills-ask-matt) still does the routing.
