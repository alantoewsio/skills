---
name: implement-spec-idea
description: "implement-spec for an Idea: marks it development while building, uat once its pull request opens, and done once the spec is merged."
disable-model-invocation: true
---

1. Find the **Idea** and its spec, from the argument:
   - **An Idea's id**: the spec is the one the Idea links.
   - **A spec**: the Idea is the one whose `Linked:` line names it. The issue tracker doc's **Idea operations** says how to list Ideas.
   - **Neither resolves**: ask once which Idea this is. If none, follow `../implement-spec/SKILL.md` alone and stop here.
2. Call the Skill tool with "set-idea-status" to move the Idea to `development` (from `uat` too: building again is how failed acceptance steps get fixed).
3. Read `../implement-spec/SKILL.md` (the `implement-spec` skill beside this one) and follow it exactly, on that spec. Name each ticket the work finishes in the commit that finishes it, or in the pull request (`Closes #<n>`, where the tracker closes issues that way): that is what `/sync-shipped` later traces to a release.
4. Once it finishes with the spec built, check with git and the tracker whether everything the Idea links is closed and on the default branch. An integration branch or an open pull request is not.
   - **Yes**: call the Skill tool with "set-idea-status" to move the Idea to `done`.
   - **No, and the spec is built with its pull request open and ready for review**: call the Skill tool with "set-idea-status" to move the Idea to `uat`. Name the pull request, and tell the user the Idea waits on them to try it; the merge moves it to `done`, through `/sync-shipped` when it happens elsewhere.
   - **No, otherwise**: leave it in `development`. Name each piece still to build, and each piece built but unmerged with its branch or pull request. Tell the user that `/sync-shipped` moves the Idea on after the merge.
