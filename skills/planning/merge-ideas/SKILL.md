---
name: merge-ideas
description: "Merge two or more new Ideas into the first one listed, combining their descriptions and Scores."
disable-model-invocation: true
---

# Merge Ideas

Fold two or more **Ideas**, named by id, into one. The first id listed is the **survivor**; the rest are merged away.

Use the **Idea operations** section of the issue tracker doc for every read and write. If the tracker doc has no such section, tell the user to re-run `/setup-dev-skills`, and stop.

1. Read every Idea. Each one must be `new`; otherwise name the ones that aren't, and stop.
2. Draft the survivor:
   - **Name**: the survivor's own.
   - **Description**: one tight description that carries every element of every description. Each point appears once, however many Ideas raised it.
   - **Score**: the sum of all their Scores.
   - **Date added**: the earliest among them.
3. Show the draft beside the Ideas it replaces, and wait for the user to approve or edit it.
4. Write the survivor: description and Score, plus an `Added:` line when the earliest date is not its own.
5. Merge away each of the others, pointing at the survivor.
6. Report the survivor's id and the ids merged into it.
