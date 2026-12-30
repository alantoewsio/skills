---
"dev-skills": patch
---

`/dev-skills-ui` now opens the dev-skills UI desktop app on the current project when that app is installed (Windows), in the window that is already open if there is one. Before, it always started the plugin's own UI in the browser, even with the app installed. With an option (`listen`, `port`, `stop`, `forget`) it still goes to the plugin's own UI.
