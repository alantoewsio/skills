---
name: to-tickets-idea
description: "to-tickets for a groomed Idea: publishes the tickets and links them to the Idea."
disable-model-invocation: true
---

1. Find the **Idea**: the id passed as an argument, or else the Idea groomed earlier in this conversation. With neither, ask once.
2. Read `../to-tickets/SKILL.md` (the `to-tickets` skill beside this one) and follow it exactly.
3. Once the tickets are published, call the Skill tool with "set-idea-status" to move the Idea to `has-tickets`, and, only if the Idea links no spec, to link every published ticket to it in the same call. An Idea that links a spec reaches its tickets through it.
4. End with the next command, the Idea's id filled in, then ask "Which next?" alone on the last line:

   ```
   Next for <id> <name>:
   1. /implement-spec-idea <id>: build every ticket on one integration branch
   ```

   When the Idea links no spec, offer `/implement-idea <ticket>` for each ticket in blocker order instead.
