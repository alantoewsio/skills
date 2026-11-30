# Ideas are Issues in the configured Issue tracker

An **Idea** is an ungroomed possible piece of work. Ideas live as **Issues** in whatever Issue tracker `/setup-dev-skills` configured (GitHub, GitLab, or local markdown), marked with an `idea` label (a `Type: idea` line locally). An Idea's id is the tracker's own id. The **Idea Backlog** is a view over those Issues, not a store of its own. This way, an Idea and the spec or tickets grooming produces share one id space, one place to look, and the setup choice the user has already made.

Every tracker-specific step (create, read, list by status, set status, set score, link, merge-close, create missing labels) is written once per tracker as an **Idea operations** section in the `setup-dev-skills` tracker templates, the same way Wayfinding operations are. The Idea skills read that section and never branch on the tracker themselves.

## Considered Options

- **A separate `IDEAS.md` file with its own ids (`I-01`).** Rejected: it creates a second id space next to the tracker, ignores the setup choice, and leaves a spec or ticket linking to something the tracker can't see.

## Consequences

- An Idea carries an **Idea status**, never a **Triage role**. `triage` skips Issues labelled `idea`, and an Idea only enters triage once it becomes a spec or tickets.
- On GitHub and GitLab, `done` closes an Idea as completed and `rejected` closes it as not planned. A merged-away Idea is closed as not planned with the comment "Merged into #N", because deleting Issues needs admin rights and can't be undone. Locally, a merged-away Idea's file is deleted.
- Score and links are lines in the Issue body (`Score:`, `Linked:`), because reactions can't be set to a value.
