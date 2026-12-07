---
"dev-skills": minor
---

New `ux-design`: a model-invoked skill that designs how UI behaves before it is built. It searches the code for the app's existing UI components, writes an Interaction spec (states, keyboard and focus model, the UI behaviors behind them) for each one a screen needs, and builds only the missing ones, with ui-sdk where the framework supports it. A reuse mode names the UI components a change must use and builds nothing new unless asked. It asks before installing ui-sdk and reads ui-sdk's docs from the installed package.
