# PROTOTYPE: dev-skills UI (Idea #27)

> Three UI variations of the dev-skills UI (homepage plus one project's status, branches, PRs, Issues and Ideas), switchable with `?variation=A|B|C`, on a throwaway Vite app (`ui/prototype-dev-skills-ui`). Throwaway: it lives on `prototype/dev-skills-ui` only and never merges.

The question it answers: **what should the dev-skills UI look like, and how should you move through it?** Each variation disagrees about layout and flow; all of them use the same widgets (below), so a widget never behaves differently between them.

## Run it

```
npm run prototype:ui          # from the repo root; opens on http://localhost:5199
npm --prefix ui/prototype-dev-skills-ui run snapshot   # re-read this repo's real state
```

- Data is a real, read-only snapshot of this repo (`src/snapshot.json`: branches, commits, CI runs, 30 PRs with diffs and comments for the newest 4, 200 Issues, labels), plus two stub projects marked `stub`: `acme/web-app` (behind, diverged, dirty tree, failing CI) and `you/old-notes` (folder missing), plus 25 filler stubs so the project lists have length.
- Every write (votes, Score, edit, add Idea, file Issue, approve, request changes, fast-forward, refresh) goes through `runAction()` in `src/data.ts`, a stub of the server's named-action registry (ADR 0008). It changes memory only, never git or GitHub. Reload to reset.
- The bottom pill switches variations (also `←` / `→` outside widgets). **state** shows the route, the snapshot time and the last actions run.
- Hash routes (`#/<project>/<section>/<id>`) stand in for the real server's `/<project>/...` paths on one port.

## The variations

| Key | Name | Shape | Primary affordance |
|---|---|---|---|
| A | Workspace | Persistent sidebar (projects, then sections with counts); every section is a list on the left and the picked item's detail on the right. PR detail has Conversation / Files changed tabs. | Pointing: pick a section, pick an item. Familiar, GitHub-like. |
| B | Dashboard | One dense board per project: sync with GitHub (behind branches with Update inline), PRs waiting on review, an Idea leaderboard with inline votes, recent Issues, recent commits. Opening anything takes over the screen as a focus view; a PR's review buttons sit in a pinned bottom bar. Homepage is project cards. | Overview first: see what wants you, act from the board, drill in only to review. |
| C | Queue | Keyboard first. Each project has one feed; its **Inbox** tab mixes branches behind, PRs waiting on review, Issues needing triage and new Ideas, each tagged with why it is there. Single-key shortcuts act on the picked item (`a` approve, `r` request changes, `u` update branch, `+`/`-` vote, Shift for 5, `e` edit, `n` file Issue). `Ctrl K` opens a palette over every project, PR, Issue and Idea. | The keyboard and the palette. |

What is the same in all three, because you settled it: recent projects run across the top as tabs in all three, as many as fit the width, most recently used first, with **More (n)** right-most linking to the homepage; the homepage lists every project, most recently used first, with a search box (name, slug or folder) and pages of 10 (12 cards in B). Opening a project makes it the most recent. Also settled in grooming: fast-forward only (refused with the reason when dirty or diverged), Approve or Request changes with an overall comment and no merge or close, line comments read-only, status changes and merges shown as commands to copy, refresh on demand.

## Interaction specs

Every widget is ui-sdk 0.1.0-beta.25 (`@ui-sdk/react`), shipped component or composed from shipped components; none was built from bare behaviors. The app had no browser widgets to reuse: the dev-skills pane draws with Claude Code mod primitives (`Box`, `Button`, `Input` in `hooks/register.tsx`), which don't run in a browser.

### ItemList
Source: ui-sdk shipped component (`Listbox`), wrapped in `src/components.tsx`
States: empty (message instead of the list), items with none selected, one selected, item disabled
Keyboard: Up/Down → move and select (automatic activation); Home/End → first/last; Page Up/Down → ten; typing → typeahead to a matching row
Focus: one tab stop; Tab enters on the selected row (or the first); roving focus; selection drives the detail view and the URL, focus stays in the list
UI behaviors: roving focus, single selection, typeahead

### Filter
Source: ui-sdk shipped component (`SegmentedControl`)
States: one option checked; indicator hidden until measured
Keyboard: Left/Right (and Up/Down) → check previous/next option; Home/End → first/last
Focus: one tab stop on the checked option; roving focus
UI behaviors: radio group, roving focus, sliding indicator

### Section tabs (Tabs)
Source: ui-sdk shipped component (`Tabs`)
States: one tab selected; panel for it shown
Keyboard: Left/Right → previous/next tab (automatic activation); Home/End → first/last
Focus: tab list is one tab stop; Tab from it moves into the panel
UI behaviors: roving focus, single selection, panel linking

### FileTree
Source: ui-sdk shipped component (`Tree`, `treeFromPaths`)
States: folders expanded (all, on open), file selected, folder focused
Keyboard: Up/Down → previous/next visible item, selecting files (automatic activation); Right → expand folder or enter it; Left → collapse or go to parent; Home/End → first/last; Enter → select
Focus: one tab stop; roving focus; selecting a file swaps the diff, focus stays in the tree
UI behaviors: roving focus, expansion, single selection, typeahead

### DiffView
Source: build without ui-sdk (static display, `src/components.tsx`)
States: unified, split; hunk headers; line comments under the line they annotate; empty when the snapshot holds no diff
Keyboard: none of its own (scrolls with the page); the layout toggle is a Filter
Focus: not focusable; links inside comments are
UI behaviors: none

### VoteControl
Source: composed from ui-sdk shipped components (`Toolbar` with `ToolbarButton`s, `NumberInput`, `Button`)
States: idle; a vote pending (button `data-pending`); down buttons disabled at Score 0; compact (votes only) or full (votes plus Set)
Keyboard: in the toolbar Left/Right → move between −10 −5 −2 −1 +1 +2 +5 +10; Enter/Space → cast; in Set, Up/Down → step by 1, Enter → set the Score
Focus: toolbar is one tab stop; Set field and Set button follow; focus stays on the pressed vote
UI behaviors: roving focus (toolbar), numeric stepping, pending action

### MarkdownField
Source: composed from ui-sdk shipped components (`Field`, `Tabs`, `Textarea`)
States: Write, Preview (empty preview says so)
Keyboard: Left/Right on the Write/Preview tabs; normal text editing in Write
Focus: label names the field; tabs then textarea
UI behaviors: roving focus (tabs), labelled field

### Dialogs (Add Idea, Edit Idea, File Issue, Approve, Request changes, Command palette)
Source: ui-sdk shipped component (`Dialog`), with `Field`, `Input`, `Select` (multiple, for labels), `NumberInput`, `Command`
States: closed, open, submitting (submit button pending), submit disabled until required fields are filled (an Idea's name; an Issue's title; a comment for Request changes). Add Idea and Edit Idea open the large size: most of the page, with the Description field growing to fill the height. Add Idea has separate Name and Description fields and starts empty each time it opens.
Keyboard: Escape → close without writing; Enter in a single-line field → submit; Tab cycles inside (focus trapped)
Focus: opens on the first field (the palette's search); closing returns focus to the control that opened it
UI behaviors: modal focus trap, dismissal, return focus

### CopyCommand
Source: ui-sdk shipped component (`Button`)
States: idle; after press a toast says `Copied <command>`, or shows the command when there is no clipboard
Keyboard: Enter/Space → copy
Focus: stays on the button
UI behaviors: press

### Toasts
Source: ui-sdk shipped component (`ToastRegion`, `Toast`, `toast()`)
States: success, info, error (errors announced at once), dismissed
Keyboard: the close button is reachable by Tab; toasts never take focus
Focus: unchanged by a toast
UI behaviors: live-region announcement, timed dismissal

### ProjectSearch
Source: ui-sdk shipped components (`InputGroup`, `Input type="search"`, `InputClear`)
States: empty (shows the total), filtering (shows "n of total"), no matches (the list says so)
Keyboard: typing filters at once and returns to page 1; Escape (native search) or the clear button empties it
Focus: takes focus when the homepage opens; clearing keeps focus in the field
UI behaviors: labelled field, clear button, live count

### Pager
Source: ui-sdk shipped component (`Pagination`)
States: hidden when everything fits on one page; current page marked; Previous or Next disabled at the ends; ellipses for long ranges
Keyboard: Tab between Previous, the page buttons and Next; Enter or Space goes to that page
Focus: stays on the pressed control
UI behaviors: pagination range, disabled steps

### ProjectTabs
Source: build without ui-sdk (links in a `nav`; each tab is a page link, so no tablist pattern), `src/components.tsx`
States: as many tabs as fit, recalculated on resize; More (n) right-most only when some don't fit; current project marked (`aria-current="page"`); a dot on a project whose default branch is behind; a missing project struck through
Keyboard: Tab moves through the tabs and More; Enter opens
Focus: none of its own beyond the links
UI behaviors: overflow measurement (a hidden copy of every tab is measured, so the visible row never reflows mid-measure). A project already showing keeps its place when you open it, so tabs never jump under the pointer; one opened from More or the homepage moves to the front.


### IdeaTrack
Source: build without ui-sdk (static display, an ordered list), `src/components.tsx`
Placement: in every Idea detail, below the row with Edit and above the votes
States per step: done (green ✓, green line into it), current (blue ● with a ring, bold, `aria-current="step"`), not yet (dashed ○, muted), skipped (dashed green –, struck through: Has spec when tickets were written straight from grooming). `planning` shows as Grooming. A rejected or merged-away Idea shows a ✕ Rejected or ✕ Merged away pill and the whole track dimmed
Keyboard: none (not interactive)
Focus: not focusable; each step reads as "<stage>, done / current stage / not yet / skipped" to a screen reader
UI behaviors: none

### Add Idea button
Source: ui-sdk shipped component (`Tooltip`, its trigger as the button), opening the Add Idea dialog
Placement: an icon-only **+** at the right end of the Ideas filter row (A); beside All Ideas in the leaderboard header (B); right-aligned above the Ideas feed (C)
States: idle; tooltip "Add idea" shown after 300 ms of hover, or at once on keyboard focus
Keyboard: Enter or Space opens the dialog; Escape hides the tooltip
Focus: named "Add idea" for screen readers; focus returns to it when the dialog closes
UI behaviors: tooltip (hover and focus), press

### IssueTrack
Source: build without ui-sdk, sharing `StatusTrack` with IdeaTrack, `src/components.tsx`
Placement: in every Issue detail, below the header row and above the body. An Issue that is an Idea shows the IdeaTrack instead
Steps: Filed → Branch → Pull request → Review → Merged → Closed. The PR is the one whose title, body or branch names the Issue (merged beats open beats closed); a branch counts if its name holds the number. Review is done once the PR is approved or merged
States: same icons and colours as IdeaTrack. A step an Issue was closed without reads as skipped. Closed as not planned shows a grey ✕ Closed: not planned pill and the track dimmed. A line under the track links the PR and its state
Keyboard, focus, UI behaviors: as IdeaTrack; the PR link is an ordinary link

### File Issue button
Source: the same icon button as Add Idea (`AddIconButton`), opening the File Issue dialog
Placement: right end of the Issues filter row (A, B focus view); right-aligned above the Issues feed (C); beside All in B's Recent Issues panel. Hover text "File issue"
Keyboard, focus, UI behaviors: as the Add Idea button

### PR modal (variation A)
Source: the shared Modal (ui-sdk `Dialog`) at the large size, holding the PR view's own header, review actions and Conversation / Files changed tabs
Opened by: the PR link under an Issue's status track. The route stays on the Issue; "Open in Pull requests →" at the foot leaves for the full PR view
States: closed, open (Files changed tab first)
Keyboard: Escape or ✕ closes; Tab stays inside the modal; the tabs and file tree keep their own keys
Focus: moves into the modal on open and returns to the PR link on close
UI behaviors: modal dialog, focus trap, dismiss

### Modal (standard for every modal)
Source: ui-sdk `Dialog` (`Modal` in `src/components.tsx`); File Issue, Add Idea, Edit Idea, Approve, Request changes and the PR modal all use it. The C command palette is not a modal form and keeps its own size
Size: 92% of the window height, up to 1100px wide; the main text field or content grows to fill it
States: closed, open, open full screen (edge to edge, square corners). Full screen resets when the modal closes
Keyboard: Escape closes; Tab stays inside; Enter or Space on the ↗ button toggles full screen
Focus: into the modal on open, back to what opened it on close. The ↗ / ↙ button sits left of ✕, named "Full screen" / "Exit full screen" with `aria-pressed`, hover text the same
UI behaviors: modal dialog, focus trap, dismiss, toggle, tooltip

### PR summary (variation A, PR page and PR modal)
Source: ui-sdk `Collapsible` (`PrSummary` in `src/views.tsx`)
States: open (title, state and review badges, branch line, +/−, on GitHub, Approve and Request changes); collapsed (one line: ▸, the title cut to fit, state and review badges)
Keyboard: Enter or Space on ▾ / ▸ toggles
Focus: the toggle is named "Collapse summary" / "Expand summary"; focus stays on it
UI behaviors: disclosure. The choice is remembered while you move between PRs and into the PR modal, until reload

### Idea PR list (variation A)
Source: build without ui-sdk, a plain list (`IdeaPrList` in `src/views.tsx`)
Placement: in the Idea detail, below the status track and above the votes; hidden when no PR is found
Finds: every PR whose title, body or branch names the Idea or one of its linked spec and tickets. Open PRs first, then merged, then closed. Each row: state badge, #number and title (opens the PR modal), review badge, and why it matched ("names this Idea", "for #22")
Also: the `linked:` numbers in the header are links to those Issues
Keyboard, focus: ordinary links; the PR modal returns focus to the link on close

### Tests summary (Status, variation A)
Source: build without ui-sdk (`TestSummary` in `src/views.tsx`); a native `<details>` for the failure list
Data: the test report of the latest CI run on the default branch (stubbed in acme/web-app; the real server would read the run's report)
States: report (total, passing, failing, skipped tiles, a pass/fail/skip bar, and "N failing" that expands to the failing tests with their files); no report ("No test report on the latest CI run of main")
Keyboard, focus: Enter or Space on "N failing" expands it; the bar is an image with a spoken summary

### Done since the last release (Status, variation A)
Source: build without ui-sdk, a table (`ReleaseTickets` in `src/views.tsx`)
Data: the last release is the newest tag on the default branch. A row is a closed Issue that a PR merged after that tag closes: GitHub's closing references, else "Closes / Fixes / Resolves #n" in the PR's text
Columns: ticket (links to the Issue), kind (bug, ticket, other), the merging PR (opens the PR modal) and its title, when it merged, and the Idea it belongs to (links to the Idea). Newest merge first
States: rows; none ("No ticket has been closed by a merged PR since v1.3.2"); no release yet (counts from the first commit). A footnote counts the merged PRs and links any that closed no ticket

