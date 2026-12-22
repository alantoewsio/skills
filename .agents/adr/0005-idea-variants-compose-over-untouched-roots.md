# Idea variants compose over untouched roots

An **Idea** moves to `development` when implementation starts and to `done` when it finishes. The skills that do that work (`implement`, `implement-spec`) and the ones that produce what it links to (`to-spec`, `to-tickets`) are user-invoked, so no skill can call them, and they stay unedited. Each one gets an `-idea` variant beside it in `engineering/` (`implement-idea`, `implement-spec-idea`, `to-spec-idea`, `to-tickets-idea`). The variant calls the model-invoked `set-idea-status` skill, reads its root's `SKILL.md` from beside it and follows it exactly, then calls `set-idea-status` again to record the new status or the links it produced. This extends the one sanctioned cross-folder read in [ADR 0003](./0003-visuals-as-composed-variants.md) to a second family.

Where a root already has a **Visual variant**, the Idea flow gets one too (`groom-idea-visual`, `groom-next-idea-visual`, `to-spec-idea-visual`, `to-tickets-idea-visual`). Each one follows its `-idea` sibling, reading the root's own Visual variant wherever the sibling reads the root (`groom-idea-visual`, which has no root to swap, calls `architecture-visuals` itself): a two-hop read chain, with every root and every Visual variant still untouched.

One variant writes no status, so it does not call `set-idea-status`: `to-uat-plan-idea` only reads the Idea's status (it goes on from `uat` and stops at any other) and leaves it as it was, since the plan moves nothing. It reads the status the way every Idea skill reads an Idea, through the issue tracker doc's **Idea operations**, and follows its root `to-uat-plan` exactly like the others. `set-idea-status` is the one place a status is written, and a variant that writes none has nothing to give it.

## Considered Options

- **Edit `implement` and `implement-spec` to update Idea status.** Rejected: every user of the roots would carry Idea steps they may not use.
- **Make `set-idea-status` auto-fire from its description whenever implementation starts.** Rejected: auto-invocation is unreliable, and a status that is sometimes wrong is worse than none.
- **Keep the variants in `planning/` with the other Idea skills.** Rejected: the read would have to go `../../engineering/<root>`, which breaks on installs that flatten the bucket folders.

## Consequences

- Running a plain root (`/implement`) on work linked to an Idea leaves the Idea's status alone. That is accepted.
- The groom skills, `to-spec-idea` and `to-tickets-idea` end with the next commands written out with the ids filled in, plus one closing question. They never name a harness's question tool (see `.out-of-scope/native-question-tool.md`).
