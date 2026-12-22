---
name: to-uat-plan-idea
description: "to-uat-plan for an Idea in uat: finds the pull request that builds it and writes its UAT plan there."
disable-model-invocation: true
---

1. Find the **Idea** from the argument, its id. The issue tracker doc's **Idea operations** says how to read it. No id, or one that names no Idea: ask once which Idea this is.
2. Check its status. `uat` (built, its pull request open, waiting on the user) goes on. Any other status stops here: report the status, and that the plan waits for the build. `development` and earlier move to `uat` through `/implement-idea <id>` or `/implement-spec-idea <id>`; `done` and `shipped` are already merged.
3. Find the Idea's **pull request**: the open one that builds what the Idea links. Look for the pull request whose body or commits name a linked spec or ticket (`Closes #45`, `#123`) or the Idea itself, with the tracker's own tool (`gh pr` on GitHub, `glab mr` on GitLab). One found goes on. More than one: ask once which to plan. None open: report that, and that the Idea's status may be wrong (`/check-idea <id>` judges it); stop here.
4. Read `../to-uat-plan/SKILL.md` (the `to-uat-plan` skill beside this one) and follow it exactly, on that pull request. The Idea's linked spec or tickets are the requirements.
5. Leave the Idea in `uat`: the plan changes no status. Tell the user the next move from the plan's results:
   - **A step fails**: run the Idea's implement command again (`/implement-spec-idea <id>` when it links one spec, else `/implement-idea <id>`) with the failed steps. It takes the Idea back to `development` to fix them.
   - **Every step passes**: merge the pull request. The merge moves the Idea to `done`, through `/sync-shipped` when it happens elsewhere.
