## What it does

`sync-shipped` brings your Ideas and Issues up to date with what has merged and what has been released. An Idea in `development` or `uat` whose linked work is closed and merged to the default branch becomes `done`, so a pull request merged outside the session that built it is still recorded. An Idea or a closed Issue whose work is in a release becomes `shipped`.

It never guesses. Every change rests on a commit it found: the one that landed when the pull request merged, or the one that closed the Issue. Work it can't trace to a commit, and any status the evidence contradicts, it lists for you and leaves alone.

## When to reach for it

You invoke this by typing `/sync-shipped`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it after a merge or a release, or when [get-project-status](https://aihero.dev/skills-get-project-status) says work is waiting to be marked.

| You want | Type |
| --- | --- |
| Everything brought up to date | `/sync-shipped` |
| One Idea settled | `/sync-shipped <id>` |
| To see the changes first | `/sync-shipped`, and ask for a preview |

When one Idea's status looks wrong and you want the evidence first, use [check-idea](https://aihero.dev/skills-check-idea) instead. It covers every status, not only `done` and `shipped`.

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. On GitHub it needs `gh`, Node.js, and a clone with its full history. GitLab and local files follow the same rules, applied step by step by the agent.

## The evidence

| Your project | What counts as shipped |
| --- | --- |
| Publishes releases on GitHub or GitLab | The work's commit is contained in a published release's tag. Pre-releases count, drafts don't |
| Only pushes version tags | The commit is contained in a version tag |
| Publishes releases to a separate repo | The work merged before a release there was published. Name that repo on the **Releases repo** line of your tracker doc |
| Has no releases | Nothing ships, and Ideas stay `done` |

Merges, squashes, rebases and direct commits all work, because it looks at the commit that landed. A [spec](https://www.aihero.dev/ai-coding-dictionary/spec) counts once all its [tickets](https://www.aihero.dev/ai-coding-dictionary/ticket) do, and an Issue closed as not planned counts for nothing.

## Run it with every release

On GitHub, `/setup-dev-skills` offers to add the same script to your release workflow, as a step after the release is made. Statuses then follow each release without anyone remembering. It is a step inside that workflow because a tag pushed with GitHub's built-in workflow token starts no other workflow.

## Common questions

**Why is so much of my old work listed as untraced?**

Nothing connects it to a commit: the Issue was closed by hand, with no pull request or commit saying `Closes #n`. From now on, name the Issue in the pull request or commit that builds it. Preview the first run over an old backlog, so you can see the list before anything is written.

**An Issue was reopened and fixed again. Which fix counts?**

The newest one. An older fix that is already in a release doesn't ship an Issue that was reopened after it.

**Is it safe to run twice?**

Yes. A second run changes nothing unless something merged or was released in between.

**An Idea in `uat` wasn't moved.**

Its pull request isn't merged yet, so it is still waiting on you. Once the merge lands, the next run moves it to `done`.

**It says a spec is still open though all its tickets are merged.**

It never closes an Issue that isn't an Idea. Close the spec yourself, then run it again.

## It's working if

- Each changed item is listed with the release it is in, such as `Idea #12 Offline mode: done → shipped (v1.4.0)`.
- Right after a run, `/get-project-status` no longer shows anything waiting to be marked.
- Everything it left alone comes with a reason.

## Where it fits

The last step of the Idea chain, usually run after the [session](https://www.aihero.dev/ai-coding-dictionary/session) that built the work has ended: `groom-idea → to-spec-idea → to-tickets-idea → implement-spec-idea → sync-shipped`. [implement-idea](https://aihero.dev/skills-implement-idea) and [implement-spec-idea](https://aihero.dev/skills-implement-spec-idea) leave unmerged work in `development` for it to finish. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
