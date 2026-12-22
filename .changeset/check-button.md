---
"dev-skills": minor
---

dev-skills UI: a **Check** button on an Idea's page. Your own Claude runs `/check-idea` on it, and the page shows what it does, its evidence, and whether the status is right. A wrong one gets a proposed status to accept or decline. The agent has no shell and can only read until you accept: it runs commands from a fixed list, and reads files only in the project and the plugin. Anything else is refused and shown. Check needs Skill runs turned on in **Settings**, and asks first when a run would be billed to an API key. It asks again before a later turn when a key has appeared since.
