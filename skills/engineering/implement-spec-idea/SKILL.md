---
name: implement-spec-idea
description: "implement-spec for an Idea: marks it development while building, and done when the spec is built."
disable-model-invocation: true
---

1. Find the **Idea** and its spec, from the argument:
   - **An Idea's id**: the spec is the one the Idea links.
   - **A spec**: the Idea is the one whose `Linked:` line names it. The issue tracker doc's **Idea operations** says how to list Ideas.
   - **Neither resolves**: ask once which Idea this is. If none, follow `../implement-spec/SKILL.md` alone and stop here.
2. Call the Skill tool with "set-idea-status" to move the Idea to `development`.
3. Read `../implement-spec/SKILL.md` (the `implement-spec` skill beside this one) and follow it exactly, on that spec.
4. Once it finishes with the spec built, call the Skill tool with "set-idea-status" to move the Idea to `done`.
