---
name: implement-idea
description: "implement for an Idea: marks it development while building, and done once its linked work is merged."
disable-model-invocation: true
---

1. Find the **Idea** and the work, from the argument. The issue tracker doc's **Idea operations** says how to read and list Ideas; an Issue is an Idea when it carries the `idea` label (locally, a bare number names a file in `.scratch/ideas/`, and a ticket is passed by its path).
   - **An Idea's id**: the work is what the Idea links, or, when it links nothing, the grooming of it earlier in this conversation.
   - **A spec or ticket**: the Idea is the one whose `Linked:` line names it (a ticket under a spec resolves through its spec).
   - **Neither resolves**: ask once which Idea this is. If none, follow `../implement/SKILL.md` alone and stop here.
2. Call the Skill tool with "set-idea-status" to move the Idea to `development`.
3. Read `../implement/SKILL.md` (the `implement` skill beside this one) and follow it exactly, on that work.
4. Once it finishes with the work built, check with git whether that work is on the default branch. If it is (it was built there, or has been merged), close each linked ticket this run built that is still open, the way the tracker doc closes work, and then its spec once every ticket under it is closed.
5. Decide whether everything the Idea links is now closed and on the default branch. For an Idea that links nothing, that means the work this run built.
   - **Yes**: call the Skill tool with "set-idea-status" to move the Idea to `done`.
   - **No**: leave it in `development`. Name each piece still to build, and each piece built but unmerged with its branch or pull request. Tell the user that `/sync-shipped` moves the Idea on after the merge.
