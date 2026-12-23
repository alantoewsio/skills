## What it does

`check-idea` tells you whether one Idea carries the right **Idea status**. It compares the status with what the Idea links and with the branches, pull requests and releases on your code host, and shows you the evidence.

It writes nothing until you accept a proposal. If the status is right, you get the evidence and that is the end of it. If it is wrong, it proposes the right one as a single question. If the evidence doesn't settle it, it asks about the missing fact instead of guessing.

## When to reach for it

You invoke this by typing `/check-idea <id>`, and the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) won't reach for it on its own. Reach for it when you doubt an Idea's status and don't want to compare it with the pull requests by hand.

| You want | Use |
| --- | --- |
| One Idea's status checked, whatever it is | `check-idea` |
| Everything brought up to date after a merge or a release | [sync-shipped](https://aihero.dev/skills-sync-shipped) |
| A status set that you already know is right | [set-idea-status](https://aihero.dev/skills-set-idea-status) |
| An Idea rejected | [reject-idea](https://aihero.dev/skills-reject-idea) |

## Prerequisites

An issue tracker configured by [setup-dev-skills](https://aihero.dev/skills-setup-dev-skills), whose tracker doc has an `## Idea operations` section. To judge `done` and `shipped` it uses the rules of [sync-shipped](https://aihero.dev/skills-sync-shipped), so install that too. On GitHub it also needs `gh`, Node.js, and a clone with its full history. It runs `git fetch origin --tags` first, which updates only what that clone knows of GitHub and changes none of your files.

## The evidence for each status

| Status | Right when |
| --- | --- |
| `new`, `grooming` | It links nothing. Evidence can't tell the two apart, so the one it has stays |
| `has-spec` | It links an open [spec](https://www.aihero.dev/ai-coding-dictionary/spec) that has no [tickets](https://www.aihero.dev/ai-coding-dictionary/ticket) |
| `has-tickets` | It has tickets, and none is started |
| `development` | A branch, a pull request or a closed ticket exists, but work remains |
| `uat` | The work is built and its pull request is open, waiting on you |
| `done` | Everything it links is closed and merged to the default branch |
| `shipped` | All of that work is in a release |
| `rejected` | It stays, unless work on it went ahead anyway. Then it proposes `new` |

The evidence comes from the code host, never from what you have checked out, so the answer is the same on every machine.

## Answering a proposal

| You say | It does |
| --- | --- |
| Yes | Reads the Idea again, then writes that one change. If the status or links changed in the meantime, it makes a new proposal instead |
| No | Changes nothing |
| Anything else, such as "the work is in #57" | Looks again and makes a new proposal |

## Common questions

**It asked me a question instead of proposing a status. Why?**

The evidence fits no status. The usual causes are tickets closed by hand, with no pull request or commit to trace them to, and a spec left open after all its tickets merged.

**My Idea is in development, but it doesn't seem to see my branch.**

Work that was never pushed isn't on the code host. It mentions a local branch it recognises and asks you whether the build is under way.

## It's working if

- Every answer lists its evidence, and you can open each ticket, pull request or release it names.
- Declining leaves the Idea exactly as it was.
- An accepted proposal reports one line, such as `#42 Offline mode: development → done`.

## Where it fits

A reach-for-it-anytime check on the Idea chain. [sync-shipped](https://aihero.dev/skills-sync-shipped) moves many Ideas on after a merge or a release; this one looks at a single Idea in any status, and explains itself. [ask-matt](https://aihero.dev/skills-ask-matt) routes the rest.
