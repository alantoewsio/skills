# The dev-skills pane

## What it does

The dev-skills pane is a panel that stays beside the chat in Claude Code, in the desktop app's Code tab and in the terminal. It comes with the `dev-skills` Claude Code plugin; there is nothing else to install.

It has three tabs:

| Tab | What it shows |
| --- | --- |
| **Ideas** | Every **Idea** in the **Idea Backlog** that is `new`, being groomed (`grooming`, `has-spec`, `has-tickets`, or the legacy `planning`), or in `uat` (built, its pull request open, waiting for you to try it), highest Score first, each with its status beside its Score. Pick one or more, then Groom, Vote +, Vote -, Edit, Details, Reject, or Merge. A `uat` Idea is built, so it offers no Groom or Reject. A single Idea being groomed also offers the skills that come next for its status (below). Type `name: description` into the field to add one. **Groom next** grooms the top-scored `new` Idea. |
| **Skills** | Every skill that only you start (the user-invoked ones), with a one-line description. Press one to run it. |
| **Glossary** | The repo's `GLOSSARY.md`, drawn as Markdown. |

Pick one Idea being groomed, or in `uat`, and the pane offers its next steps as buttons, each sending that skill with the Idea's id:

| Status | Next-step buttons |
| --- | --- |
| `grooming`, `planning` | `to-spec-idea`, `to-spec-idea-visual`, `to-tickets-idea`, `to-tickets-idea-visual`, `implement-idea` |
| `has-spec` | `to-tickets-idea`, `to-tickets-idea-visual`, `implement-idea` |
| `has-tickets` | `implement-spec-idea` when the Idea links a spec, else `implement-idea` |
| `uat` | `to-uat-plan-idea`, to write the plan you test it by; then the same implement skill, to fix what failed when you tried it: it takes the Idea back to `development` |

A `new` Idea has none: Groom is its next step.

After the three tabs, the top row has two buttons that are not tabs:

- **Setup** runs `/setup-dev-skills`, for when the tracker doc is missing or stale.
- **Reload** brings the pane and the skills up to the latest version without leaving the session. For a plugin installed from a marketplace it runs `claude plugin marketplace update <marketplace>` and then `claude plugin update dev-skills@<marketplace>`, then sends `/reload-plugins`. For a plugin read from a local folder (a folder marketplace, as when you installed from your own checkout, or `--plugin-dir`) there is nothing to fetch, so it only sends `/reload-plugins`, which re-reads the folder. A toast names the version loaded (`Reloaded dev-skills 1.4.0.`), or the step that failed and its error; after a failed step nothing is reloaded.

Under every tab: **What next?** runs `/ask-matt`, **Status** runs `/get-project-status`, and **Architecture** runs `/architecture-visuals`.

The pane never does a skill's work itself. Almost every button sends the matching slash command into the chat, as if you had typed it (Groom on Idea 9 sends `/groom-idea 9`), and the conversation runs as normal. To read the Idea Backlog it runs your tracker doc's own **List by status** command, read-only, and it re-reads the list after every turn, so a change a skill makes shows up on its own.

Every button that sends a command has a Copy icon (⧉) right after it. Press it to copy that command instead of sending it, so you can paste it into another session: it copies exactly what the button would send, plugin prefix included (`/dev-skills:implement-idea 14`), and a toast says `Copied /dev-skills:implement-idea 14`. Where the surface you pressed it on has no clipboard path, the toast shows the whole command instead, for you to select and copy by hand. Details sends `/view-ideas` with the picked ids, so it has one too. Buttons that send nothing (Edit, Vote +, Vote -, Clear, Refresh) have no Copy icon, and neither has Reload, whose updates run outside the chat.

The exceptions are **Edit**, **Vote +** and **Vote -**, which leave the chat alone. **Edit** opens a form in the pane with the Idea's name, description and Score as the tracker holds them; **Save** writes them back with your tracker doc's own **Read** and **Edit** commands and shows a toast. The votes write the Score the same way, one up or down, never below 0. The chat sees nothing, and Claude doesn't spend a turn on it.

It also names the session after the **Idea** you are working on. Type `/groom-idea 42` and the session is named `Grooming idea #42 - Offline mode`, the name read from the same list. The other Idea skills do the same:

| You type | The session is named |
| --- | --- |
| `/groom-idea <id>`, `/groom-next-idea` | `Grooming idea #<id> - <name>` |
| `/to-spec-idea <id>` | `Writing spec for idea #<id> - <name>` |
| `/to-tickets-idea <id>` | `Writing tickets for idea #<id> - <name>` |
| `/implement-idea <id>`, `/implement-spec-idea <id>` | `Implementing idea #<id> - <name>` |

The `-visual` variants count too, and so does an Idea in any grooming status (`grooming`, `has-spec`, `has-tickets`, or the legacy `planning`) as well as `new`. Implementing also names the session for an Idea in `development` or `uat`. This works whether or not the pane is open.

## When to reach for it

Open it with `/dev-skills` when you want to see the backlog, or forget which skill comes next. It opens only when you ask, and closes like any other pane.

## Common questions

**Does it work in Codex, Copilot or Gemini?** Not yet. It is a Claude Code mod. The skills themselves work everywhere, with or without it.

**The Ideas tab says it can't list my Ideas.** The pane runs the **List by status** line from `docs/agents/issue-tracker.md` when that line is one command (GitHub and GitLab setups). A local-files tracker has no such command, so the pane offers a **List new Ideas in the chat** button that runs `/view-ideas` instead. That lists `new` Ideas only. With no tracker doc at all, run `/setup-dev-skills` first.

**A button says the skill isn't available.** The pane runs the plugin's own command (`/dev-skills:groom-idea`) where the session has it, else the bare name (`/groom-idea`). If neither is installed, it tells you so and runs nothing.

**Edit sent `/edit-idea` into the chat instead of opening the form.** The form needs your tracker doc's **Read** and **Edit name, description, score or links** lines to each be one command, the Edit one with `<n>`, `<name>` and `<body>` in it. A local-files tracker has no such command, and a tracker doc written before the form still spells Edit out in prose. Re-run `/setup-dev-skills` to rewrite it. Until then, and whenever reading the Idea fails, Edit and the votes run `/edit-idea` in the chat as before. So does a vote the tracker refuses to write. A Save the tracker refuses stays in the form with the error, so your text isn't lost.

**Save said the Idea changed since I opened it.** Something else (a skill in the chat, a teammate on GitHub) changed the Idea while your form was open. The pane refuses that first save, keeps your text in the form, and shows what the Idea holds now. Press **Save** again to write your text over it, or **Cancel** to keep theirs.

**Where did my half-typed edit go?** Picking another Idea, **Clear** or **Cancel** throws the form away. Nothing is written until you press **Save** (or Enter in a field).

**How does the pane tell whether a `has-tickets` Idea links a spec?** From its `Linked:` line. `to-spec-idea` links the one spec, and `to-tickets-idea` links tickets only to an Idea that links no spec, so one link reads as the spec (and offers `implement-spec-idea`), several as tickets (and offer `implement-idea`). An Idea whose tickets came to a single ticket, with no spec, reads as linking a spec; type `/implement-idea <ticket>` yourself for that one.

**Copy said it couldn't copy, and showed the command.** The surface you pressed it on had no way to reach a clipboard. The desktop app often has none yet, so this is the expected fallback, not a bug: copy the command from the toast. In the terminal, Copy writes the clipboard as `/copy` does.

**How does Reload know where the plugin came from?** It runs `claude plugin list --json`, read-only, and looks for the installed `dev-skills` whose folder is the one this session runs. If that entry is a copy the install made, it came from a marketplace and gets updated. If the entry says it is read from a folder, or no installed entry runs from this folder (a `--plugin-dir` session), it is local, and Reload only reloads it.

**Reload said it failed at `claude plugin update`.** The toast carries the first line of the error. A marketplace that declares an install command needs you to confirm it, which the pane can't do: run `claude plugin update dev-skills@<marketplace>` in a terminal, then `/reload-plugins`.

**Why isn't Merge offered?** `/merge-ideas` merges only `new` Ideas, so the pane offers Merge only when every Idea you picked is `new`. The first one you picked survives.

**The session kept its old name.** The mod never replaces a name you gave the session (with `/rename`, `--name`, or the sidebar). It renames only a session with no name of its own, or one it named itself, so a session that moves from grooming to implementing follows along. It also leaves the name alone when the number you typed is not an Idea (a ticket's number, say), when you named no id (`/to-spec-idea` alone, or a spec or ticket path), and on `/groom-next-idea` when the tracker can't be listed. A tracker it can't list (local files) still gets `Grooming idea #42`, without the name.

**Does a pane button name the session too?** Only if Claude Code treats the pane's command as a submitted prompt, as it does a typed one. Typing the command always works.

## It's working if

- `/dev-skills` opens the pane, and the Ideas tab matches what `/view-ideas` lists, plus the Ideas being groomed, each with its status.
- Pressing Groom puts `/groom-idea <id>` into the chat, and the Idea moves to `grooming` in the list once the turn ends.
- Picking a `has-spec` Idea offers `to-tickets-idea`, `to-tickets-idea-visual` and `implement-idea`, and pressing one puts that command, with the Idea's id, into the chat.
- Pressing the Copy icon after Groom on Idea 9 copies `/dev-skills:groom-idea 9` (or toasts it, where the surface has no clipboard) and puts nothing into the chat.
- Pressing Setup puts `/setup-dev-skills` into the chat; pressing Reload toasts `Reloaded dev-skills <version>`, and the session's plugins reload.
- Pressing Edit on a GitHub or GitLab tracker opens a form; Save changes the Idea on the tracker and in the list, and nothing appears in the chat.
- Typing `/groom-idea <id>` in a fresh session names it `Grooming idea #<id> - <name>` in the session list.
- Deleting the plugin's `hooks/` folder leaves every skill working, unchanged, from a typed command.

## Where it fits

A view over the Idea chain (`add-idea → view-ideas / edit-idea / merge-ideas / reject-idea → groom-idea → ...`), not a step in it. Every button runs one of those skills, and [ask-matt](https://aihero.dev/skills-ask-matt) still does the routing.
