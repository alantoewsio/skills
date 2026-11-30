---
name: get-project-status
description: "Report where the project stands: open branches, open issues, open Ideas, and the current release."
disable-model-invocation: true
---

# Get Project Status

Print one compact **status report** of this repo, in chat. The report is read-only: every command here reads, and nothing is created, edited, merged or deleted.

Read issues and Ideas through the issue tracker doc (`docs/agents/issue-tracker.md`): its conventions for listing issues, `docs/agents/triage-labels.md` for the triage role labels, and its **Idea operations** section for Ideas. Branches and the release come from git and the tracker's CLI.

When a source can't be read (no remote, the CLI not signed in, no tracker doc, no Idea operations section), that one section says **unavailable** and why; every other section still prints.

## Sections

1. **Branches**
   - Each remote branch other than the default: its open PR (or "no PR") and the date of its last commit. A branch already merged into the default branch is marked **merged, safe to delete**.
   - One line listing local branches that were never pushed.
2. **Issues**: open issues that are not Ideas, counted per triage role (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`), plus unlabelled.
3. **Ideas**: open Ideas counted per status (`new`, `planning`, `development`), and the top-scored `new` Idea (on a tie, the oldest).
4. **Release**: the latest release on the tracker, or else the latest git tag; the version in the main manifest (`package.json`, `pyproject.toml`, `Cargo.toml` or similar) when it differs; the number of commits on the default branch since that release; and the count of pending changesets when the repo uses them.

## Pointers

End each section that has something to act on with one pointer line naming the count and the command that acts on it, for example:

- `3 needs-triage → /triage`
- `top new Idea #7 Offline mode → /groom-next-idea`
- `2 merged branches → safe to delete`
- `12 unreleased commits, 2 changesets pending`

A section with nothing to act on gets no pointer.
