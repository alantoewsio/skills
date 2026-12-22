---
name: implement-idea
description: "implement for an Idea: marks it development while building, uat once its pull request opens, and done once its linked work is merged."
disable-model-invocation: true
---

1. Find the **Idea** and the work, from the argument. The issue tracker doc's **Idea operations** says how to read and list Ideas; an Issue is an Idea when it carries the `idea` label (locally, a bare number names a file in `.scratch/ideas/`, and a ticket is passed by its path).
   - **An Idea's id**: the work is what the Idea links, or, when it links nothing, the grooming of it earlier in this conversation.
   - **A spec or ticket**: the Idea is the one whose `Linked:` line names it (a ticket under a spec resolves through its spec).
   - **Neither resolves**: ask once which Idea this is. If none, follow `../implement/SKILL.md` alone and stop here.
2. Call the Skill tool with "set-idea-status" to move the Idea to `development` (from `uat` too: building again is how failed acceptance steps get fixed).
3. Read `../implement/SKILL.md` (the `implement` skill beside this one) and follow it exactly, on that work. Name each ticket the work finishes in the commit that finishes it, or in the pull request (`Closes #<n>`, where the tracker closes issues that way): that is what `/sync-shipped` later traces to a release.
4. Once it finishes with the work built, and that work is on the default branch, close the tickets it finished only where the tracker doesn't close them from the commit itself (local files). On GitHub and GitLab the push does it, and closing one by hand first loses the trace.
5. Check with git and the tracker whether everything the Idea links is now closed and on the default branch. For an Idea that links nothing, that means the work this run built.
   - **Yes**: call the Skill tool with "set-idea-status" to move the Idea to `done`.
   - **No, and the work is built with its pull request open** (opened by this run, or already open for this work): call the Skill tool with "set-idea-status" to move the Idea to `uat`. Name the pull request, and tell the user the Idea waits on them to try it; the merge moves it to `done`, through `/sync-shipped` when it happens elsewhere.
   - **No, otherwise**: leave it in `development`. Name each piece still to build, and each piece built but unmerged with its branch or pull request, or as waiting for the push that closes it. Tell the user that `/sync-shipped` moves the Idea on after that.
