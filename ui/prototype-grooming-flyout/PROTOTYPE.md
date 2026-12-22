# PROTOTYPE: grooming flyout (Idea #8)

> Three UI variations of the grooming flyout, switchable with `?variation=A|B|C`, mounted over a copy of the dev-skills UI's Ideas page (real stylesheet, real `IdeaRow`, mock data). Throwaway: it lives on `prototype/grooming-flyout` only and never merges.

The question it answers: **what should the grooming flyout look like, and how should you move through a grooming, from the first Round to UAT?** Everything grooming settled is the same in all three (below); the variations disagree about how the Rounds region is laid out and how the later stages (Prototype, Spec, Tickets, Build, UAT) sit in the flyout.

## Verdict

**C (Checklist) won**, with three changes made during review:

- A collapsed row shows its id and title, then up to two lines of the question text (Markdown flattened to plain text, tables left out), then one line with the recommendation, or your own answer, marked ➡️, ✓ or ✎.
- An open question closes back to its row from a click anywhere on its header row, a click on its description (except on a link in it), or its Close button. The accept box, chips and answer field never close it, and closing puts focus back on the row.
- Everything else in C stands: the rail of stage icons down the flyout's left edge, and the Build band above the token footer while a Build runs.

A (Timeline) and B (Stepper) were not taken. The implementation builds C from the Interaction specs below, not from this code, which was written under prototype rules (no tests, scripted data).

## Run it

```
npm run prototype:flyout      # from the repo root; opens on http://localhost:5198
```

- Press **Groom** on Idea #8 (the only Idea with mock content). The flyout opens on Round 1 with two Lookups running; after a few seconds one revises Q4 and adds Q9, and Submit unlocks when both finish.
- Everything is in memory and scripted: answers go nowhere, agents are timers, the spec, tickets, build numbers and test plan are canned. Reload to reset. Only the flyout width and split are saved (`localStorage`), as grooming settled.
- The bottom pill switches variations (also `←` / `→` outside fields). **state** shows the run state and has **Jump to** buttons for every stage, so you don't have to wait for the timers.

## The variations

| Key | Name | Rounds region | Later stages |
|---|---|---|---|
| A | Timeline | Every question of the current Round as a full card, one after another; earlier Rounds collapsed above. | Appended below the Rounds as sections in one scroll, newest open: Shared understanding, Prototype, Spec, Tickets, Build, UAT. |
| B | Stepper | One question at a time, with a rail of question chips (answered, open, updated) and Previous / Next. A Round picker reaches earlier Rounds. | A stepper across the top of the flyout (Grill, Prototype, Spec, Tickets, Build, UAT); each stage is its own view in the top section. |
| C | Checklist | Dense rows: accept box, id and title, then up to two lines of the question text, then the recommendation (or your answer) on one line; a row opens inline to the question and its answer field. | A narrow rail of stage icons down the flyout's left edge; Build's dashboard stays as a band above the token footer whenever a Build runs. |

What is the same in all three, because grooming settled it: the flyout opens on the right from Groom, 40% of the window by default, resizable from its left edge (minimum 420px), full width below 900px; closing it never stops the run, and the Idea's row shows a badge that reopens it. The top section (Rounds, 75%) and the bottom (Side chat, 25%) share a draggable divider; each section's header stays pinned above its own scroll. Every question has an accept box and a growing Markdown answer field with attachment thumbnails; ticking accept hides and disables the text and never sends it; choices are chips that fill the field; a revised question keeps its original wording collapsed and disabled. The bulk toggle reads "Accept remaining recommendations", then "Undo accept remaining". Submit shows the unanswered count, asks before accepting the rest, and is disabled while any Lookup runs. The Side chat groups entries by Round and collapses each group when the next Round starts. The footer counts tokens across every run, with a breakdown on hover.

## Interaction specs

Every widget is ui-sdk 0.1.0-beta.25 (`@ui-sdk/react`) where ui-sdk ships one, or reused from `ui/client`. The one built without ui-sdk is the Markdown composer: ui-sdk ships no rich-text editor.

### Flyout (page split)
Source: ui-sdk shipped component (`Resizable`, horizontal), `autoSaveId="grooming-flyout"`
States: closed (page only); open beside the page (40% default, `minSize="420px"`); full width below 900px (no handle); resizing
Keyboard: on the handle, Left/Right → resize by a step; Home/End → min/max; Enter → collapse/restore; Escape during a drag → undo the drag. In the flyout, Escape does nothing (it is not a dialog); the Close button closes it.
Focus: opening moves focus to the flyout's title; closing returns it to the Groom button (or the row badge) that opened it. Not modal: the page stays usable.
UI behaviors: resizable panels, keyboard separator, saved layout

### Section split (Rounds over Side chat)
Source: ui-sdk shipped component (`Resizable`, vertical), `autoSaveId="grooming-split"`; both panels `collapsible` to their header's height
States: 75/25 (default); Rounds collapsed (chat full height); chat collapsed; resizing
Keyboard: on the handle, Up/Down → resize; Enter → collapse/restore the Rounds panel. Each section header also has a collapse button (Enter/Space).
Focus: the handle is one tab stop between the two sections. Headers are outside the scroll, so they never scroll away.
UI behaviors: resizable panels, collapsible panel, sticky section header

### Question card
Source: built from ui-sdk `Checkbox`, `Collapsible`, `Button` (chips) and the Markdown composer
States: unanswered; accepted (by you, or by the bulk toggle); answered in your own words; updated (a Lookup revised it: badge, accept box cleared, your text kept, earlier wording collapsed and disabled); new (added by a Lookup); withdrawn (greyed, never sent); read-only (a submitted Round)
Keyboard: Space on the accept box → toggle; Tab → accept box, then each choice chip, then the answer field; Enter/Space on a chip → fill the field with that choice (and clear accept); Enter/Space on "Earlier wording" → expand the original
Focus: no focus moves on its own; unticking accept puts focus in the restored answer field
Opened from a compact row: the title is a button (`aria-expanded="true"`) that closes the card back to its row, as do the Close button and a click anywhere on the header row; a click on the description closes it too, unless it lands on a link in it. The accept box, chips and answer field never close it. Closing puts focus back on the row.
UI behaviors: checkbox, disclosure, button

### Markdown composer
Source: built without ui-sdk (ui-sdk ships no rich-text editor): a `contenteditable` with `role="textbox"` and `aria-multiline="true"`
States: empty (placeholder); has text; has attachments (thumbnail row above the text); disabled and hidden (accept ticked: content kept, not shown, not sent); grown (1 line up to 10, then it scrolls)
Keyboard: typing `**x**`, `*x*`, `` `x` `` or `[t](url)` formats in place when the closing mark is typed; `- ` or `1. ` at the start of a line starts a list; Ctrl/Cmd+B and Ctrl/Cmd+I toggle bold and italic; Enter → new line (question fields), or send (chat; Shift+Enter → new line); paste → images and documents become attachments, Markdown text is formatted; on a focused thumbnail, Enter → open it, Delete or Backspace → remove it
Focus: Tab enters the text; thumbnails are tab stops before the text, each with its remove button shown on hover or focus
UI behaviors: live Markdown shortcuts, paste handling, auto-grow, removable tokens

### Bulk accept toggle
Source: ui-sdk shipped component (`Button`); not `Toggle`, because its label changes with its state
States: "Accept remaining recommendations" (some unanswered); "Undo accept remaining" (after use, until you change one it ticked); disabled (nothing unanswered and nothing to undo)
Keyboard: Enter/Space → apply or undo
Focus: stays on the button
UI behaviors: button

### Submit bar
Source: ui-sdk shipped components (`Button`, `AlertDialog`)
States: ready; waiting for Lookups (disabled, says how many); unanswered (live count under the button); asking ("Accept the recommendation for the N unanswered questions?"); sent
Keyboard: Enter/Space → submit; in the alert dialog, Tab cycles Accept and send / Go back, Escape → Go back
Focus: Go back moves focus to the first unanswered question's accept box; Accept and send moves it to the next Round's first question when it arrives
UI behaviors: button, alert dialog (focus trap, return focus)

### Agent indicator
Source: built from plain elements; `aria-live="polite"` on the count only
States: none running (hidden in the Round, "Idle" in Build); running (one animated icon per agent, its label and its live time)
Keyboard: none (not interactive)
Focus: never takes focus
UI behaviors: live region

### Side chat
Source: built from ui-sdk `Collapsible` (one per Round group), the app's `Markdown`, and the Markdown composer (send on Enter)
States: group open (current Round); group collapsed (earlier Rounds); entry from the agent; entry from you, sent or queued (a turn is running); prototype entry (link plus a live, sandboxed thumbnail)
Keyboard: Enter/Space on a group header → expand/collapse; Enter in the composer → send
Focus: sending keeps focus in the composer; the list scrolls to the new entry
UI behaviors: disclosure, live region for new agent entries

### Stage panels
Source: ui-sdk shipped components (`Button`, `Collapsible`, `ToggleGroup` for Pass/Fail, `Tooltip` for the token breakdown) and the app's `Markdown`
States: Shared understanding (pinned, with Prototype, Write the spec, Break into tickets, Build it); Spec (draft, approving, published with the glossary PR merged or failed with Retry merge); Tickets (board by dependency wave, approving, created); Build (running dashboard, finished); UAT (no plan, generating, plan with Pass/Fail per step, failures sent, merging, done)
Keyboard: Left/Right in a Pass/Fail group → move between Pass and Fail; Enter/Space → press
Focus: a stage that finishes moves no focus; its first button is the next tab stop
UI behaviors: buttons, toggle group, tooltip, disclosure
