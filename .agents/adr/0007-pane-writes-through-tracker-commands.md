# The pane may write an Idea through the tracker doc's own commands

ADR 0006 let the dev-skills pane write to the **Issue tracker** only by sending a skill's slash command into the chat. That makes a small edit (fixing an **Idea**'s name, description or **Score**) cost a turn and fill the transcript with work that has nothing to do with the conversation. We now let the pane write an Idea's name, description and Score itself, from an edit form, by running the tracker doc's own commands, the same way it already reads with **List by status**. Nothing goes into the chat; the pane shows a toast and re-reads the list.

The helper rule from ADR 0006 still holds: the pane only exposes what `edit-idea` already does, no skill depends on it or mentions it, and deleting `hooks/` leaves every skill working from a typed command. What changes is the clause "it never writes to the Issue tracker itself": it may, but only through a command the tracker doc spells out, never one the pane invents. Where the doc has no single runnable command (a local-files tracker) or the command fails, Edit falls back to sending `/edit-idea <id>` into the chat.

## Considered Options

- **Send the filled-in form to the chat as `/edit-idea`.** Rejected: it keeps the chat as the only writer, but the edit still takes a turn and lands in the transcript, which is what the pane edit was meant to avoid.
- **Run `edit-idea` in the background (a headless `claude -p`).** Rejected: slow, costs tokens for a field rewrite, and fails out of sight.

## Consequences

- The GitHub and GitLab tracker templates spell **Edit name, description, score or links** as one command with `<n>`, `<name>` and `<body>` placeholders, beside **Read**'s `<n>`. The pane fills each placeholder as a whole argument and runs no shell. Changing either line's shape means updating the pane in the same change, as with **List by status**.
- A tracker doc written before this (its Edit line still prose) edits in the chat until `/setup-dev-skills` rewrites it.
- Before a save the pane reads the Idea again; if it changed since the form opened, the save is refused once and the form keeps the person's text.
- Status changes, links and merges still go through their skills in the chat.
