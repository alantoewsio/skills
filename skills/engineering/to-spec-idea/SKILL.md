---
name: to-spec-idea
description: "to-spec for a groomed Idea: writes the spec and links it to the Idea."
disable-model-invocation: true
---

1. Find the **Idea**: the id passed as an argument, or else the Idea groomed earlier in this conversation. With neither, ask once.
2. Read `../to-spec/SKILL.md` (the `to-spec` skill beside this one) and follow it exactly.
3. Once the spec is published, call the Skill tool with "set-idea-status" once, to link the spec to the Idea and move it to `has-spec`. Publishing the spec counts as approving it.
4. End with the next commands, the Idea's id filled in, then ask "Which next?" alone on the last line:

   ```
   Next for <id> <name>:
   1. /to-tickets-idea <id>: break the spec into tickets
   2. /implement-idea <id>: build it here, now
   ```
