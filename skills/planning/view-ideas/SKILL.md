---
name: view-ideas
description: "List the new Ideas in the Idea Backlog by Score, the Ideas in a status you give, or the full record of the Ideas you name."
disable-model-invocation: true
---

# View Ideas

Use the **Idea operations** section of the issue tracker doc for every read. If the tracker doc has no such section, tell the user to re-run `/setup-dev-skills`, and stop.

## No ids given

List every `new` **Idea** as a table of id, name, Score and date added. Highest Score first; on a tie, the oldest first.

## A status given

List every Idea in that **Idea status** (`shipped`, `uat`, `development` and so on) as the same table, in the same order. For `uat`, add a column naming the open pull request each Idea waits on. A word that is no Idea status gets the list of statuses.

## One or more ids given

For each Idea, show its full record: id, name, status, Score, date added, linked spec or tickets, and the whole description. An Idea that was merged away says so, naming the survivor where the tracker kept a "Merged into" note; an id with no Idea behind it says that.
