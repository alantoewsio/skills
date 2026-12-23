# Issue tracker: Local Markdown

Issues and specs for this repo live as markdown files in `.scratch/`.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`
- The spec is `.scratch/<feature-slug>/spec.md`
- Implementation issues are one file per ticket at `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`, never a single combined tickets file
- Triage state is recorded as a `Status:` line near the top of each issue file (see `triage-labels.md` for the role strings)
- Comments and conversation history append to the bottom of the file under a `## Comments` heading

## When a skill says "publish to the issue tracker"

Create a new file under `.scratch/<feature-slug>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `.scratch/<effort>/map.md` (the Notes / Decisions-so-far / Fog body).
- **Child ticket**: `.scratch/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `.scratch/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then add a context pointer (gist + link) under the `## Decisions so far` heading in `map.md`.

## Idea operations

Used by the Idea skills (`/add-idea`, `/view-ideas`, `/groom-idea` and the rest, plus `set-idea-status`). An **Idea** is one file under `.scratch/ideas/`; its id is the file's number.

- **Record**: `.scratch/ideas/<NN>-<slug>.md`, where the slug comes from the name:

  ```
  # <name>

  Type: idea
  Status: new
  Added: <YYYY-MM-DD>
  Score: 0
  Linked: none

  <description>
  ```

  `Status:` is one of `new`, `planning`, `grooming`, `has-spec`, `has-tickets`, `development`, `uat`, `done`, `shipped`, `rejected`. `Linked:` lists the spec or tickets grooming produced, as paths (`.scratch/<feature-slug>/spec.md`, or the ticket files).
- **Create**: the next id is one more than the number in `.scratch/ideas/LAST_ID` (create it holding `0` if missing), padded to at least two digits; write the file, then write the new number back to `LAST_ID`, so a merged-away id is never reused.
- **Read**: read the file whose name starts with the id.
- **List by status**: scan `.scratch/ideas/*.md` for files with the matching `Status:` line.
- **Edit name, description, score or links**: rewrite the heading or the lines in place. Renaming leaves the filename alone.
- **Set status**: rewrite the `Status:` line. That line is also the open or closed state: `done` and `shipped` are closed as completed, `rejected` as not planned.
- **Merge away**: delete the file.
