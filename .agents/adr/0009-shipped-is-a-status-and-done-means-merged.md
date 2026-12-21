# `shipped` is a status, and `done` means merged

`/implement-idea` marks an **Idea** `done` once its work is committed, even on a branch, and nothing looks at the Idea again when that work merges or goes out in a release. So `done` could mean three different things. We now give it one: everything the Idea links is closed and merged to the default branch. A new **Idea status**, `shipped`, says that merged work is also in a release. `/implement-idea` and `/implement-spec-idea` leave unmerged work in `development`.

A merge or a release usually happens after the session that built the work has ended, so no existing skill can record it. A new skill, `/sync-shipped`, scans the Ideas and Issues and moves each one to `done` or `shipped` as the evidence allows. It is safe to run again. It runs a script that a project's release workflow can also run as a step, which `/setup-dev-skills` offers to add, so the rules exist once.

Work counts as shipped when the commit that merged it is contained in a release tag. The commit is found through the pull request or commit that closed the **Issue**. Work with no traceable commit is reported to the user, never guessed. Where releases are published to a separate repo, its tags can't be compared with the project's commits, so work merged before a release was published counts as in it. Pre-releases count.

## Considered Options

- **Let `done` require a release.** Rejected: a project with no releases could never finish an Idea, and every Idea already `done` would need judging again.
- **Show the release only as evidence, with no new status.** Rejected: "merged" and "users have it" are different answers, and the backlog should show which one holds.
- **Rely on someone running the skill.** Rejected as the only trigger: it gets forgotten. `/get-project-status` and the dev-skills UI still say when work is waiting to be marked.
- **Trigger the script on a tag push.** Rejected: a tag pushed with GitHub's built-in workflow token starts no other workflow, so it has to be a step inside the release workflow.

## Consequences

- A closed Issue gets a plain `shipped` label, which is not a **Triage role**. A spec is shipped once all its **Tickets** are. Issues closed as not planned never get the label and never hold an Idea back.
- The releases repo moves from `.dev-skills-ui.json` to the issue tracker doc, because no skill may depend on a UI file. The UI still reads the old file as a fallback, and `/setup-dev-skills` reads it once, to carry its value over.
- `set-idea-status` gains `done` to `shipped`, and a **correction**: with evidence and the user's confirmation, an Idea may move to any status except `rejected`, which stays with `/reject-idea`.
- The script takes one Idea as well as all of them, so a later flow that opens, merges and releases a pull request can set the status itself.
