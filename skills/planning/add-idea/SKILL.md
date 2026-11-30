---
name: add-idea
description: "Capture an idea in the Idea Backlog for later, without grooming it."
disable-model-invocation: true
---

# Add Idea

Capture an **Idea** you are not ready to groom yet. Capture is quick: the only questions are a missing name or the approval of a drafted description.

Use the **Idea operations** section of the issue tracker doc for every read and write. If the tracker doc has no such section, tell the user to re-run `/setup-dev-skills`, and stop.

1. Read the name and description from the arguments (`<name>: <description>`).
   - Name only: draft a description from the conversation so far, show it, and write it once the user approves or edits it.
   - Nothing at all: ask for the name.
2. Create the Idea with status `new` and Score 0.
3. Report its id and name.
