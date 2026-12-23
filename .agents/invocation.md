# Model-invoked vs user-invoked

Every `SKILL.md` in this repo is a skill. The one axis that splits them is **invocation**, who can reach it:

- **User-invoked**: reachable **only by the human typing its name**. Set `disable-model-invocation: true` in the frontmatter (Claude Code) and `policy.allow_implicit_invocation: false` in `agents/openai.yaml` (Codex). The `description` is **human-facing**: a one-line summary read by a person browsing slash-commands. Strip trigger lists ("Use when the user says…").
- **Model-invoked**: reachable by **model or user**. The default: omit `disable-model-invocation` and the `policy` block from `agents/openai.yaml`. The `description` is **model-facing** and keeps rich trigger phrasing ("Use when the user wants…, mentions…, asks for…") so auto-invocation fires. The test for whether a skill should stay model-invoked: _could the model usefully reach for this autonomously?_ (Reuse is the reason to extract a skill, not the test.)

Each harness excludes a user-invoked skill from the model's reach in its own way, so nothing but the human can fire it: no other skill can. A user-invoked skill may invoke model-invoked skills, but it can never reach another user-invoked skill.

Every skill also carries an `agents/openai.yaml` beside its `SKILL.md`. It holds Codex UI metadata: `interface.display_name` and `interface.short_description` for the skill picker, and, for user-invoked skills, the `policy.allow_implicit_invocation: false` that pairs with `disable-model-invocation`. Keep the two in sync: a skill is user-invoked in both harnesses or neither.

Bucket `README.md`s and the top-level `README.md` group entries into **User-invoked** and **Model-invoked**.

## Dependencies between them

Dependencies are expressed as an explicit instruction to **call the Skill tool** with the named skill (`Call the Skill tool with "grilling"`), not deep `../other-skill/FILE.md` cross-references, and not a bare `/skill`-style mention left for the model to interpret. Naming the tool is what gets it fired: most harnesses expose skill invocation as a tool the model calls, and spelling that out gets a higher hit rate than dropping a `/name` into prose and hoping it's read as a command. Dropping the leading `/` also keeps this harness-neutral rather than less: a skill name on its own carries no assumption about which harness's trigger syntax it belongs to. Shared reference docs live inside the skill that owns them; other skills reach that material by calling the Skill tool with it, not by linking across folders.

This is about **operative** instructions: a skill's own steps telling the agent to go run another skill right now. Router prose that just names skills for a human to pick from (`ask-matt`, bucket `README.md`s) isn't invoking anything, so it keeps `/skill`-style names as plain labels.

The Skill tool takes one skill per call. A step that needs two skills is two calls, not one call with two names: say so (`Call the Skill tool twice, for "grilling" and "domain-modeling"`), not "call it with X and Y," which reads as a single call taking both.

This whole convention only holds when the named skill is **model-invoked**. A user-invoked skill can never be reached this way, full stop: per the invariant above, no other skill can call it, including by naming it to the Skill tool. When a step's precondition is a user-invoked skill (e.g. `setup-dev-skills`), phrase it as an instruction for the human to act on: "tell the user to run `/setup-dev-skills`", never as a Skill tool call.

**The one exception is a Visual variant** (`<root>-visual`, see [ADR 0003](./adr/0003-visuals-as-composed-variants.md)). Every root it wraps (`grill-with-docs`, `to-spec`, `to-tickets`) is user-invoked, so the variant calls `architecture-visuals` with the Skill tool, then reads the root's `SKILL.md` from beside it (`../to-spec/SKILL.md`) and follows it exactly. The root stays untouched, and a change to the root reaches its variant with no edit. This works because a variant lives in the same bucket as its root, and every install keeps sibling skills side by side.

**Idea variants** (`<root>-idea`, see [ADR 0005](./adr/0005-idea-variants-compose-over-untouched-roots.md)) use the same exception. Each one calls `set-idea-status` with the Skill tool, reads its root's `SKILL.md` from beside it, and follows it exactly. `to-uat-plan-idea` writes no status, so it reads the Idea's status through the tracker doc and calls `set-idea-status` not at all (ADR 0005 records why). An `<root>-idea-visual` variant reads its `-idea` sibling and follows it, reading the root's own `-visual` variant wherever the `-idea` sibling reads the root. In `planning/`, `groom-next-idea` reads `groom-idea` beside it (and `groom-next-idea-visual` reads `groom-idea-visual`), the same sibling read for the same reason: the skill it extends is user-invoked.

**One script is shared the same way.** `sync-shipped` is user-invoked and owns `scripts/sync-shipped.mjs`, so its rules exist once ([ADR 0009](./adr/0009-shipped-is-a-status-and-done-means-merged.md)). `get-project-status` runs its preview from beside itself, `check-idea` (in `planning/`) runs its preview of one Idea and reads its rules, and `setup-dev-skills` copies it into a project's release workflow. Each does without that part when the skill isn't installed. Nothing else reaches across folders.

## Passive vs active domain work

Merely _reading_ `GLOSSARY.md` for vocabulary is a one-line prose pointer, not the `domain-modeling` skill. Only the active build/sharpen discipline (challenge terms, edge-case scenarios, write ADRs, update `GLOSSARY.md` inline) is `domain-modeling`.
