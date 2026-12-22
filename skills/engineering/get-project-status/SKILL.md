---
name: get-project-status
description: "Report where the project stands: open branches, open issues, open Ideas, the current release, and work waiting to be marked done or shipped."
disable-model-invocation: true
---

# Get Project Status

Print one compact **status report** of this repo, in chat. The report is read-only: every command here reads, nothing is created, edited, merged or deleted, and remote refs are used as they stand (no fetch), so say "as of the last fetch" beside them.

Where each part comes from:

- **Issues and Ideas**: the issue tracker doc (`docs/agents/issue-tracker.md`): its conventions for listing issues, and its **Idea operations** section for Ideas. Triage roles and their label strings come from `docs/agents/triage-labels.md`.
- **Branches**: git, plus the code host's CLI (`gh`, `glab`) for pull requests.
- **Release**: the code host's releases, git tags, and the repo's main manifest.

When a source can't be read, only the parts that need it say **unavailable** and why; everything else still prints.

## Sections

1. **Branches**
   - Each remote branch other than the default: its open PR (or "no PR") and the date of its last commit. A branch is **merged, safe to delete** when git shows it merged into the default branch, or its PR was merged (a squash or rebase merge leaves no merge in git).
   - One line listing local branches that were never pushed. With no remote, that is every local branch, still checked for merged into the default.
2. **Issues**: open **Issues** that are not Ideas, counted per triage role (every role in `triage-labels.md` except `wontfix`), plus unlabelled.
   - Without `triage-labels.md`, give the open total alone.
   - On a local tracker, an issue is a file under `.scratch/<feature>/issues/`, and its `Status:` line is its triage role. A file with `Status: wontfix` or `Status: resolved` is not open.
3. **Ideas**: open Ideas counted in four groups: `new`, **being groomed** (`planning`, `grooming`, `has-spec` and `has-tickets` together), `development` and `uat`. Then the top-scored `new` Idea (on a tie, the oldest), one line per `uat` Idea with the open pull request it waits on (`#8 Graphical grilling (uat) → PR #88`), and one line per Idea being groomed: its id, name, exact status and next skill (`#12 Dark theme (has-spec) → /to-tickets-idea 12`):
   - `grooming` or `planning` (legacy, treated as `grooming`): `/to-spec-idea <id>`, or `/to-tickets-idea <id>` when the Idea is small enough to skip the spec.
   - `has-spec`: `/to-tickets-idea <id>`.
   - `has-tickets`: `/implement-spec-idea <id>` when its `Linked:` line links a spec, else `/implement-idea <id>`.
4. **Release**: the latest release on the code host, or else the latest git tag; the version in the main manifest (`package.json`, `pyproject.toml`, `Cargo.toml` or similar) when it differs; the number of commits on the default branch since that release; and the count of pending changesets when the repo uses them. With no release and no tag, say "no release yet" and give the manifest version alone.
5. **Waiting to be marked** (GitHub only): how many Ideas and Issues have been merged or released without their status saying so. From the project's root, run `node <path to ../sync-shipped/scripts/sync-shipped.mjs, beside this skill> --preview --json`, which writes nothing, and count its `changes`. Print the section only when the count is above zero. On another tracker, or when that script isn't installed, leave the section out.

## Pointers

End each section that has something to act on with one pointer line: the count, then the skill that acts on it where one does. For example:

- `3 needs-triage → /triage` (only when `triage-labels.md` exists)
- `top new Idea #7 Offline mode → /groom-next-idea; all of them → /view-ideas`
- `2 merged branches, safe to delete`
- `12 unreleased commits, 2 changesets pending`
- `4 waiting to be marked done or shipped → /sync-shipped`

A section with nothing to act on gets no pointer.
