# The dev-skills UI is its own app, in its own repo

The dev-skills UI moves out of this plugin into `alantoewsio/dev-skills-ui`, as an Electron app with its own window: the server runs while the window is open and ends with it. The app uses the skills of the `dev-skills` plugin installed in the user's own Claude or Codex, and offers to install or update that plugin when it is missing or too old. This plugin keeps `/dev-skills-ui` as a launcher that opens the app on the current project, and offers to install the app first when it is missing. The dev-skills pane stays here.

This replaces one reason in [ADR 0006](./0006-harness-specific-helpers-over-neutral-skills.md) and [ADR 0008](./0008-dev-skills-ui-may-write-github-directly.md): both kept the UI in the plugin so that one install brings everything. The app and the launcher each offer to install the other half, so the user still starts from one install. In return the UI needs no Claude Code session and no Node.js on the machine, and it is released on its own. The rest of both ADRs stands: no skill depends on the UI or mentions it.

## Considered Options

- **Keep the UI in the plugin, as a server that opens a browser tab.** We did this. Dropped because closing a tab can't end the server, so it ran on until it had been idle for a day, and because it could only be started from a Claude Code session.
- **Keep both the plugin's UI and the app.** Rejected: two copies of the same UI to maintain.
- **Bundle the skills in the app.** Rejected: the app's copy and the harness's copy would drift, and the same Idea would be groomed by different skills in each.
- **Tauri, or a single executable from Bun or Node.** Rejected: Tauri needs a Rust toolchain and still a bundled runtime for the server. The single executables bring no window and no updater. Electron covers Windows on ARM64 and macOS, and can run the plugin's own scripts without Node.js installed, at the cost of a far larger download.

## Consequences

- The app and the plugin are released separately, so each app version names the oldest plugin version it works with. Below it, Skill runs are off.
- The app relies on the names of the skills it runs, on `sync-shipped`'s preview output, and on the tracker doc's **Idea operations** format. Changing one of them here needs a matching app release.
- An update reaches the app only when this plugin's version number changes.
- The server ends with its window, so access from another device works only while the app is open.
- Until the app has been released and checked against every feature of the plugin's UI, `ui/` stays here, frozen.
