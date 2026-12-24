# Setup runs write in the project's own folder, and the server writes the drafted files

The dev-skills UI starts `/setup-dev-skills` from a project's Status page as a **Setup run**. It is the first **Skill run** about the project rather than an **Idea**, and the first whose writes land in the project's own folder. It runs there, not in a worktree, and commits nothing: the skill writes its docs and agent file for the user to review and commit, exactly as it does from the terminal. Its turns read only, as [ADR 0010](./0010-the-dev-skills-ui-runs-skills-through-the-users-own-harness.md) has every turn do, until the skill shows its draft. The page shows that draft with a diff for each file, and when the user clicks Approve, the server itself writes each drafted file whole, as shown. It refuses, writing nothing, when a file has changed since the draft was shown. One more turn then runs exactly the drafted commands through our command tool and nothing else. A draft may hold only the files and commands `/setup-dev-skills` writes, one fixed allow-list in the server that mirrors the skill; a draft holding anything else is refused before it is shown.

## Considered Options

- **Let the agent write the files on the turn after Approve**, as ADR 0010 has Accept do, where it rejected the server writing the new status itself. Rejected here: a whole file is a far larger write than one status change, and the user approved the exact text on the page. Having the server write it keeps that text from drifting between Approve and the write, and a turn given no file tool cannot write anywhere else.
- **Run setup in a worktree of its own**, as ADR 0010's consequences expect for skills that write and [ADR 0011](./0011-build-runs-get-the-harnesss-own-tools.md) does for Build. Rejected: setup's writes are the project's own configuration, meant for the folder the user works in, and a worktree branch would leave them uncommitted somewhere the user never looks.
- **Route the writes through the action registry of [ADR 0008](./0008-dev-skills-ui-may-write-github-directly.md).** Rejected: those actions are single clicks with fixed arguments, while a setup draft is a set of files and commands the skill chose, approved together, and its commands still run as a Skill run's turn under ADR 0010's command tool.

## Consequences

- A change to what `/setup-dev-skills` writes needs the same change to the allow-list, or its drafts are refused.
- The page lists what each write came to, from what the server and the commands saw, never from what the agent says. A file write the turn attempts outside the draft can't happen at all, since the harness gives that turn no file-writing tool, so only refused commands appear there.
- Writing in the user's working folder can overwrite their uncommitted changes, so the modal notes how many files are uncommitted, and Approve refuses when a drafted file changed after the draft was shown.
