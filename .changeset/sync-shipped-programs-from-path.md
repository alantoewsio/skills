---
"dev-skills": patch
---

`sync-shipped`'s script starts `gh` and `git` by their full path from `PATH`, never from the folder it runs in. On Windows a `gh.exe` or `git.exe` committed to the checked project would otherwise run in their place. The dev-skills UI opens your browser and ends a check's programs the same way.
