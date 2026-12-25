---
name: groom-idea
description: "Groom an Idea from the Idea Backlog: the grill-with-docs interview, seeded with the Idea's name and description."
disable-model-invocation: true
---

# Groom Idea

Groom one **Idea**, named by id, into a shared understanding ready for a spec, tickets or a build.

Use the **Idea operations** section of the issue tracker doc for every read. If the tracker doc has no such section, tell the user to re-run `/setup-dev-skills`, and stop.

1. Read the Idea, and go by its status:

   | Status | Do |
   |---|---|
   | `new`, `planning`, `grooming`, `has-spec`, `has-tickets` | Carry on |
   | `rejected` | Ask whether to groom it anyway. On a yes, call the Skill tool with "set-idea-status" to set it back to `new`, then carry on; on a no, stop |
   | `development`, `uat`, `done`, `shipped` | Report the status, and stop |

2. If the Idea is in `new` or `planning`, call the Skill tool with "set-idea-status" to move it to `grooming`. An Idea in `grooming`, `has-spec` or `has-tickets` keeps its status, so a second pass never hides the spec or tickets it already has.
3. Call the Skill tool twice, for "grilling" and "domain-modeling". The plan to grill is the Idea: open by stating its id, name and description.
4. In the shared understanding, name the layers of the **Layer Stack** the change touches: from the repo's **Architecture Model** when it has one, or else from the code. Two or more layers make it a **Cross-layer change** (see `GLOSSARY.md`).
5. Once the user confirms the shared understanding, end with the next commands, the Idea's id filled in, then ask "Which next?" alone on the last line. For a change within one layer:

   ```
   Next for <id> <name>:
   1. /to-spec-idea <id>: write the spec
   2. /to-tickets-idea <id>: break it into tickets
   3. /implement-idea <id>: build it here, now
   ```

   For a Cross-layer change, offer the visual variants of the spec and tickets, and name the layers on one line beneath:

   ```
   Next for <id> <name>:
   1. /to-spec-idea-visual <id>: write the spec, with architecture visuals
   2. /to-tickets-idea-visual <id>: break it into tickets, with architecture visuals
   3. /implement-idea <id>: build it here, now
   A Cross-layer change: it touches <layer>, <layer> and <layer>.
   ```
