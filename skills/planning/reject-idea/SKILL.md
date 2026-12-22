---
name: reject-idea
description: "Set one or more Ideas to rejected, leaving their contents as they are."
disable-model-invocation: true
---

# Reject Idea

Set each **Idea** named by id to `rejected`. Name, description, Score and links stay exactly as they are; `/edit-idea` can set it back to `new` later.

For each id, call the Skill tool with "set-idea-status" to move it to `rejected`. It accepts an Idea in `new`, `planning`, `grooming`, `has-spec` or `has-tickets`, and reports the status of any other (`development`, `uat`, `done`, `shipped`) without changing it.

Report one line per Idea.
