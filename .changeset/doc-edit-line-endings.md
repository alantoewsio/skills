---
"dev-skills": patch
---

dev-skills UI: a glossary or ADR edit proposed in a groom Round now fits a file that git checked out with Windows line endings (`core.autocrlf`). Before, every such edit failed the Round with "doesn't hold the text it replaces once". An accepted edit keeps the file's own line endings.
