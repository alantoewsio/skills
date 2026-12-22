---
"dev-skills": patch
---

The dev-skills UI renders every piece of reply text (question text, recommendations, choices and Side chat entries) with one Markdown renderer, tables, links, code and images included. Raw HTML shows as text, links and images keep only `http`, `https` and `mailto` addresses, and an image path inside the project shows that file, which the UI server serves read-only from the project folder and never from outside it.
