# Issue tracker: GitLab

Issues and specs for this repo live as GitLab issues. Use the [`glab`](https://gitlab.com/gitlab-org/cli) CLI for all operations.

## Conventions

- **Create an issue**: `glab issue create --title "..." --description "..."`. Use a heredoc for multi-line descriptions. Pass `--description -` to open an editor.
- **Read an issue**: `glab issue view <number> --comments`. Use `-F json` for machine-readable output.
- **List issues**: `glab issue list -O json` with appropriate `--label` filters.
- **Comment on an issue**: `glab issue note <number> --message "..."`. GitLab calls comments "notes".
- **Apply / remove labels**: `glab issue update <number> --label "..."` / `--unlabel "..."`. Multiple labels can be comma-separated or by repeating the flag.
- **Close**: `glab issue close <number>`. `glab issue close` does not accept a closing comment, so post the explanation first with `glab issue note <number> --message "..."`, then close.
- **Mark as shipped**: a closed issue whose merged work is in a release carries the plain `shipped` label (`glab label create --name shipped` when the project lacks it). It is not a triage role, and an issue closed without being built never gets it. `/sync-shipped` applies it.
- **Releases repo**: `<group>/<project>`. This project publishes its releases there, not in this project.
- **Merge requests**: GitLab calls PRs "merge requests". Use `glab mr create`, `glab mr view`, `glab mr note create`, etc.: `gh pr ...` with `mr` in place of `pr`, and `note create --message` in place of `comment --body`.

Infer the repo from `git remote -v`; `glab` does this automatically when run inside a clone.

## Merge requests as a triage surface

**MRs as a request surface: no.** _(Set to `yes` if this repo treats external merge requests as feature requests; `/triage` reads this flag.)_

When set to `yes`, MRs run through the same labels and states as issues, using the `glab mr` equivalents:

- **Read an MR**: `glab mr view <number> --comments` and `glab mr diff <number>` for the diff.
- **List external MRs for triage**: `glab mr list -O json`, then keep only MRs whose author is not a project member/owner (a contributor's MR, not a maintainer's in-flight work).
- **Comment / label / close**: `glab mr note create`, `glab mr update --label`/`--unlabel`, `glab mr close`.

Unlike GitHub, GitLab numbers issues and MRs separately, so `#42` is unambiguous once you know which surface the maintainer means.

## When a skill says "publish to the issue tracker"

Create a GitLab issue.

## When a skill says "fetch the relevant ticket"

Run `glab issue view <number> --comments`.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `glab issue create --label wayfinder:map`. (On GitLab tiers with native epics, an epic may hold the map instead; a labelled issue works everywhere.)
- **Child ticket**: an issue carrying `Part of #<map>` at the top of its description, linked to the map (`glab issue create --linked-issues <map> --link-type relates_to`), and labels `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: GitLab's **native blocking link**, the canonical, UI-visible representation. Add it with the `/blocked_by #<n>` quick action, posted as a note (`glab issue note <child> --message "/blocked_by #<blocker>"`). Native blocking links are a Premium/Ultimate feature; on the free tier (or where unavailable) fall back to a `Blocked by: #<n>, #<n>` line at the top of the description. A ticket is unblocked when every blocker is closed.
- **Frontier query**: list the map's children with `glab api projects/:id/issues/<map>/links`, keeping open issues that carry a `wayfinder:<type>` label; drop any with an open blocker: a native `blocked_by` link to an open issue (`glab api projects/:id/issues/<child-iid>/links`), or an open issue in the `Blocked by` line, or an assignee; first in map order wins.
- **Claim**: `glab issue update <n> --assignee @me`, the session's first write.
- **Resolve**: `glab issue note <n> --message "<answer>"`, then `glab issue close <n>`, then add a context pointer (gist + link) under the map's `## Decisions so far` heading.

## Idea operations

Used by the Idea skills (`/add-idea`, `/view-ideas`, `/groom-idea` and the rest, plus `set-idea-status`). An **Idea** is an issue labelled `idea`; its id is the issue number.

- **Labels**: an Idea carries `idea` plus exactly one status label: `idea:new`, `idea:planning`, `idea:grooming`, `idea:has-spec`, `idea:has-tickets`, `idea:development`, `idea:uat`, `idea:done`, `idea:shipped`, `idea:rejected`. Before the first Idea write of a session, list the project's labels (`glab label list`) and create any of the eleven that are missing with `glab label create --name <name>`.
- **Record**: the title is the Idea's name. The description opens with two lines, then a blank line, then the Idea's own description:

  ```
  Score: 0
  Linked: none

  <description>
  ```

  `Linked:` lists the spec or tickets grooming produced (`#42`, or `#43, #44`). The date added is the issue's `created_at`, unless the description carries an `Added: <YYYY-MM-DD>` line (a merge writes one), which wins.
- **Create**: `glab issue create --title "<name>" --description "<body>" --label idea,idea:new`.
- **Read**: `glab issue view <n> -F json`.
- **List by status**: `glab issue list --label idea,idea:<status> --all -O json`.
- **Edit name, description, score or links**: write the title and the whole description back in one command, every line you are not changing kept as it was: `glab issue update <n> --title "<name>" --description "<body>"`.
- **Set status**: `glab issue update <n> --unlabel idea:<old> --label idea:<new>`. Then match the issue's state to the status: `done`, `shipped` or `rejected` → `glab issue close <n>` (the label tells them apart); any other status on a closed issue → `glab issue reopen <n>`.
- **Merge away**: `glab issue note <n> --message "Merged into #<survivor>."`, then `glab issue update <n> --unlabel idea:new`, then `glab issue close <n>`. A closed Idea with no status label was merged away; its last note names the survivor.
