---
name: implement-idea
description: "implement for an Idea: marks it development while building, and done when its linked work is built."
disable-model-invocation: true
---

1. Find the **Idea** and the work, from the argument:
   - **An Idea's id**: the work is what the Idea links, or, when it links nothing, the grooming of it earlier in this conversation.
   - **A spec or ticket**: the Idea is the one whose `Linked:` line names it (a ticket under a spec resolves through its spec). The issue tracker doc's **Idea operations** says how to list Ideas.
   - **Neither resolves**: ask once which Idea this is. If none, follow `../implement/SKILL.md` alone and stop here.
2. Call the Skill tool with "set-idea-status" to move the Idea to `development`.
3. Read `../implement/SKILL.md` (the `implement` skill beside this one) and follow it exactly, on that work.
4. Once it finishes: if this run built everything the Idea links, call the Skill tool with "set-idea-status" to move it to `done`. If it built only part, leave it in `development`, and name the linked work still to build.
