---
"dev-skills": minor
---

dev-skills UI: a **Check** outlives the server, whether it stops for `/dev-skills-ui stop`, a plugin update, the idle shutdown or a crash. A check waiting for your answer comes back at the same question. A turn that was cut off shows as interrupted, with **Retry**, which goes on in the same conversation. A change that was being made is never made again by itself: the page first shows what GitHub has, and **Retry** asks you again. Stopping the server, or killing it outright, ends Claude and everything it started. The idle shutdown waits while a check is working. A damaged saved check is reported on the Idea's page instead of stopping the project from loading.
