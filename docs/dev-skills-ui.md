# The dev-skills UI

## What it does

The dev-skills UI is a browser page for the projects you work on with dev-skills. It comes with the `dev-skills` Claude Code plugin, and you start it from a Claude Code session with `/dev-skills-ui`. The command starts one small server for the whole machine (port 4747 unless you pick another), adds the session's project to it, and opens that project's page in your browser.

Every project you have run `/dev-skills-ui` from is listed on the homepage (`/`), most recently used first, with its folder and whether its default branch is behind GitHub. Each project lives at its own address: `/<repo>/` first, then `/<owner>-<repo>/` when two projects share a repo name, then a `-2` suffix. Open projects sit in tabs across the top.

A project page has six sections:

| Section | What it shows |
| --- | --- |
| **Status** | Whether the default branch is in sync with GitHub (with an **Update** button when it can fast-forward), the latest CI run, how much work is waiting to be marked `done` or `shipped`, the tickets done since the last release, a summary of the latest test report, and recent commits. Its setup button runs `/setup-dev-skills` for the project (see **Setup** below). |
| **Branches** | Local branches with their last commit and how far each is ahead of or behind its upstream. |
| **Pull requests** | Open, closed or all pull requests. Pick one to read its conversation and its changed files as a file tree and a diff (unified or split), then **Approve** or **Request changes**. |
| **Issues** | Issues filtered by state and by kind (tickets or other), each with a track of where it stands (filed, branch, pull request, review, merged, closed, shipped). **File Issue** files a new one. |
| **Ideas** | The **Idea Backlog** by Score, filtered to the active Ideas, the ones in `uat` (built, the pull request open, waiting for you to try it), done, shipped, rejected or all. Pick an Idea to see its track through grooming, its tickets in the order they get built (each with its status and the pull requests that close it, which open on their diff), the pull requests that build it, vote it up or down, set its Score, edit it, and copy the next skill to run for it. **Check** has your own Claude or Codex judge whether its status is right, and **Groom** grooms it in a flyout beside the list. The **+** button adds one. When the project's tracker doc is missing, or its commands aren't ones the UI can run, the list and each Idea say so, with a link to the setup button on the Status page. |
| **Settings** | Whether **Skill runs** are on, in Claude or Codex, and with which model, for the machine and for this project, and whether each is installed and signed in. The **Permission mode** a Build runs in is set per project, from the grooming flyout's footer. |

Reads come from `git` and `gh` in the project's folder, and from your tracker doc's own **Idea operations** commands. Writes go through a fixed set of actions: adding, editing and voting on Ideas (through the tracker doc's commands), filing an Issue and reviewing a pull request (through `gh`), and updating the default branch (through `git`). A **Setup run** also writes the files of the draft you approve, in the project's own folder. No skill knows the UI exists ([ADR 0006](../.agents/adr/0006-harness-specific-helpers-over-neutral-skills.md)); it writes to GitHub directly by design ([ADR 0008](../.agents/adr/0008-dev-skills-ui-may-write-github-directly.md)).

A **Skill run** is a skill the UI starts in your own installed Claude or Codex, on your own login ([ADR 0010](../.agents/adr/0010-the-dev-skills-ui-runs-skills-through-the-users-own-harness.md)). Skill runs are off until you turn them on in **Settings**.

The first one is **Check**, on every Idea's page except one that was merged away. It runs `/check-idea` on that Idea and shows what the agent does, then its answer: the evidence, and whether the status is right. When it is wrong, the page shows the status it proposes:

- **Accept** lets the agent make that one change to that one Idea, through `set-idea-status`. Then the server reads the Idea itself and shows the status it really has.
- **Decline** ends the check and changes nothing.
- **Send** gives it an answer in your own words, such as what it missed. That leads to a new proposal and never to a write, whatever you type.

**Stop** ends a check that is still working. If it was making a change, the page says what was and wasn't written. The Ideas list marks an Idea whose check needs your answer. Earlier questions stay on the page, collapsed, with what you answered. You can leave the page and come back, or open it in a second tab, and find the same check. A check also outlives the server: after `/dev-skills-ui stop`, a plugin update or a crash, it is back where it was, and a turn that was cut off has a **Retry** button.

The questions a Skill run asks together are a **Round**. Check asks one at a time, but the page can take a Round of many, for the skills that come later. Each question then has its recommended answer, the other choices, and **In my own words**:

- **Accept all** gives the recommended answer to the questions you haven't answered and leaves the others alone.
- **Submit** turns on once every question is answered. If you accepted a change, the page shows it again right above the button, and the button says so.
- **Reply without finishing** asks or tells the agent something first. Your answers are kept, and nothing is written.

**Groom**, on the page of an Idea that `/groom-idea` would groom, runs `/groom-idea` and opens the grooming flyout on the right of the page. It starts at 40% of the window; drag its left edge, or focus the edge and use the arrow keys, to resize it down to 420px. Below a 900px window it covers the page. Its width, and the split between its two sections, are kept for the project.

- **Rounds**, on top, lists the open Round as compact rows: each question's id and title, two lines of its text, and the recommendation, or your own answer. A row opens in place to the whole question, with an accept box, the other choices and a field for your own answer. Once you type your own answer, an orange pencil takes the accept box's place, on the row and in the card. Clicking it accepts the recommendation after all: that hides your typed answer and never sends it; unticking brings it back. Clearing the field brings the accept box back. Answering the open question, by ticking accept or by leaving the field with text in it, closes it and opens the next unanswered one, wrapping round to earlier ones; with none left, focus goes to **Submit**. A choice fills the field and puts you in it, so you can add to it before you move on. Paste or drop images (png, jpg, gif, webp) or documents (pdf, md, txt, csv, json and code files, up to 10 MB each) into the field: they show as thumbnails above your text, open on a click, and come off with their ×, or with Delete or Backspace on a focused one. They are kept in the run's own data folder, never your project, and the run may read them there. A click on the question's header row, its description (not a link in it) or **Close** closes it again. **Submit** sends the Round once every question has an answer, and the Round folds to one line, such as "Round 2: 7 questions, 5 accepted, 2 answered", that opens to what you sent.
- **Side chat**, below, shows everything the run says that is not a question, grouped by Round. Each Round's group folds when the next one starts. Files pasted or dropped into its message field go with the message, as they do with an answer.

Each stage's main actions stay in view in a bar pinned to the bottom of the top section, with its content scrolling above: the Rounds' **Submit** bar with its count of unanswered questions, the Shared understanding card's next stages, **Approve** and **Revise** on the Spec and Tickets (the revise form takes their place while you revise), and UAT's test plan, **Build and launch** and **Merge PR** buttons as one bar. Collapsing the section hides its bar too.

Your answers are saved as you type, so a reload or a restarted server finds the Round where you left it; the agents a restart cut short run again, and Submit waits for them as before. **Close** leaves the run going: the Idea's row then reads something like "Grooming: Round 1, 5 unanswered", and a click on it, or **Open grooming** on the Idea's page, opens the flyout again. **Stop** asks before it ends the run. The groom run writes only through your clicks. Clicking **Groom** on a `new` Idea is your yes to moving it to `grooming`. The run works in a worktree of its own on the branch `groom/idea-<n>`, so your working copy is never touched, and each glossary or ADR edit it wants arrives in the Round as a diff: ticking its accept box and submitting writes exactly that edit to the worktree. A question that edits a doc or moves the Idea's status is accepted one by one: **Accept remaining recommendations** and the Submit prompt leave it for you. Answering in your own words, or replying in the Side chat, writes nothing.

When grilling ends, **Prototype** on the Shared understanding card runs `/prototype` in the same conversation to build self-contained pages, which the UI writes under `.scratch/prototypes/idea-<n>/` in the groom worktree. Each shows in the Side chat as a link that opens it in your browser and a live thumbnail; the UI serves them read-only, in a sandbox that lets their scripts run and reach nothing. Ask for changes, or reject a page, in the Side chat. Starting **Write the spec** keeps every page you have not rejected: the UI commits them to `prototype/idea-<n>`, pushes it, and the spec links each one. That branch never merges.

When grilling ends, **Write the spec** on the Shared understanding card runs `/to-spec-idea` in the same conversation and shows the draft, rendered, in the flyout's Spec stage. The shared understanding names the layers of the Layer Stack the change touches, and beside the next stages an **Include architecture visuals** switch is on for a Cross-layer change (more than one layer) and off otherwise. Flip it before you start: on, Write the spec runs `/to-spec-idea-visual` instead. **Break into tickets** then runs `/to-tickets-idea-visual` after a visual spec and `/to-tickets-idea` after a plain one; with no spec, it follows the switch. Before a visual skill starts, the UI checks the Architecture Model (`docs/architecture/model.json`) in the groom worktree. When there is none, or a file under a component's paths changed since its `mappedAt`, it runs `/map-architecture` first: the rail shows the stage as busy, **Mapping architecture**, and the visual skill starts by itself when mapping ends. A model that checks out against the shape in `architecture-visuals`'s `MODEL.md` is written to the worktree and lands with the glossary and ADR edits; one that doesn't is dropped, the stage names its problems, and the visual skill runs without diagrams. A visual spec or tickets returns its diagram's JSON, which the UI puts into `architecture-visuals`'s own template and writes under `.scratch/diagrams/idea-<n>/` in the groom worktree, one page per view, never committed. The Spec stage shows the change overlay inline at its top, and the Tickets stage the Issue board, each in a frame with a link that opens it full size; a revised draft or board carries a revised diagram, and the page is rewritten. When the template's own checks (the page's red banner) find a problem in the data, the UI sends the run back once to fix the JSON, and the stage says it is fixing the diagram. **Revise** sends what to change to the grooming conversation; **Approve and publish** publishes exactly that draft, links it to the Idea and moves it to `has-spec`. The UI then commits the glossary and ADR edits you accepted, and any Architecture Model it mapped, on `groom/idea-<n>`, opens a pull request and merges it. Failing or running checks, a conflict, or a merge GitHub refuses leave the spec published and show the pull request with the reason and **Retry merge**; the UI never forces a merge.

**Build it**, on the Shared understanding card, starts a Build run: `/implement-spec-idea` when the Idea links a spec, `/implement-idea` otherwise, in a conversation of its own. It ends the groom run, and the flyout's rail moves on to the **Build** stage; **Rounds** still shows the grooming. Build works in a git worktree of its own on the branch `build/idea-<n>`, made from the default branch, so your working copy is never touched. Unlike every other Skill run, it keeps your harness's own tools, shell and sub-agents included, under its sandbox and your own permission rules, and each permission prompt shows in the Build stage to **Allow** or **Deny**, the command itself first (the agent's description of it apart, marked as its words) and a file write as the diff it would make; the Idea's row says how many are waiting. When Build has opened its pull request, the Idea moves to `uat`. On Codex, Build it is disabled and says why: Codex's shell can't yet run under the same guard.

How many of those prompts reach you is the Build's **Permission mode**, picked from the menu at the bottom right of the flyout, beside the token count, at every stage. It lists the choices of the harness a new run would start with (none when Settings hasn't settled which one that is), each with a line saying what it lets the agent do. The choices that never ask show in warning colour:

| Harness | Choices | Default |
| --- | --- | --- |
| Claude | Ask permissions, Accept edits, **Auto**, Bypass permissions (warning) | Auto: only actions Claude flags as risky come to the page |
| Codex | Ask for approval, **Approve for me**, Full access (warning) | Approve for me (saved only, until Build runs on Codex) |

The choice is saved for the project, one per harness. It applies to every turn of the Build conversation: the first, **Send failing checks to Build**, and the revise turn after UAT failures. A change made while a turn runs takes effect from its next tool call. A Build also applies the `allow`, `deny` and `ask` permission rules from your checkout's own `.claude/settings.json` and `.claude/settings.local.json`, committed or not, and nothing else from them, so it asks no more than a native session in the project would. When Claude can't use Auto, the turn still runs, in Ask permissions, and the Build stage says why; Auto then shows greyed out with that reason, and your saved choice stays Auto.

Once the pull request is open, the rail's **UAT** stage is there to try it. **Build and launch** shows the words it runs, then runs them from the Build's worktree: the project's own `.claude/launch.json` (your checkout's, which the Build never writes), or else a launch command you save for the project when it asks. When the Build's worktree declares other words, they are shown and not run. A launch config only the Build's worktree declares runs only after you confirm its words, since the Build may have written it. What the program prints shows below it, and **Stop** ends it. **Merge PR** asks first, then merges only when the pull request's checks pass and only at the commit they ran on, by the first merge method the repo allows (merge commit, squash, then rebase); it deletes the branch and the worktree and moves the Idea to `done`. When a check fails, the checks are listed, and **Send failing checks to Build** has Build go on in its own conversation to fix them.

**Setup** is the button on the Status page, under the sync status. It reads **Set up dev skills** while the project's tracker doc is missing or its commands aren't ones the UI can run, **Re-run setup** once it is set up, and **Setup in progress: resume** while a Setup run is unfinished. It starts a **Setup run**: `/setup-dev-skills` for the project, not for an Idea, in the project's own folder ([ADR 0013](../.agents/adr/0013-setup-runs-write-in-the-projects-own-folder.md)). A project has one at a time. The run opens in the Setup modal, with the same two sections as the grooming flyout:

- **Rounds** holds each section the skill presents as a question, with its recommendation and the other choices it offers. Above them, a note counts the project's uncommitted files, since setup writes its files beside them. Once you pick a tracker other than GitHub, another note says that the UI's Ideas, PRs and Issues pages won't work with it.
- **Side chat** shows what the skill found (the remote, existing docs, the agent file, glossary and ADR folders) and takes your messages.

Where the skill shows its draft, the modal shows each file it would write as a diff against the file as it is now (a new file against nothing) and each command word for word. A draft may hold only the files and commands `/setup-dev-skills` writes; anything else fails the turn. **Revise** sends what to change through the Side chat, and the agent gives the whole draft again. **Approve and write** has the server write exactly those files, then one more turn runs exactly those commands. Setup ends on a list of what each write came to: the files written, the labels created, the other commands run, and any command the draft didn't hold, refused, each with its error when it failed. Nothing is committed: no branch, no pull request. The project's page then reads the project again, so the button and any tracker note follow, and its GitHub repo is worked out again from its remote, so a remote setup has just added works at once. Closing the modal leaves the run going; the button reopens it, and so does a reload. **Stop** asks before it ends the run.

## When to reach for it

- You want to look over a project's state without spending a chat turn on it: what is open, what CI said, what shipped since the last release.
- You review pull requests and want a diff with a file tree, outside the terminal.
- You keep several projects on one machine and want them in one place.
- You doubt that an Idea's status is right and want the evidence, without starting a session.
- You want to vote on or tidy Ideas while a long session is busy.
- A project has no tracker doc yet, or you want to redo its setup, without starting a session.

For grooming, building or shipping, run the skills in Claude Code as usual: the Ideas section copies the right command for you.

## Common questions

**What can I pass to `/dev-skills-ui`?**

| You type | What happens |
| --- | --- |
| `/dev-skills-ui` | Starts the server on localhost if it is not running, adds this project, and opens its page. |
| `/dev-skills-ui listen` | Listens on every network address, so other machines can reach it. |
| `/dev-skills-ui listen <ip>` | Listens on that one address. Anything that is not an IP address falls back to localhost, with a note. |
| `/dev-skills-ui port <n>` | Uses port `n`, and remembers it. Combine it with `listen`. |
| `/dev-skills-ui stop` | Stops the server. |
| `/dev-skills-ui stop rotate` | Stops the server and makes a new access token, so every open page has to be reopened from Claude Code. |
| `/dev-skills-ui forget` | Takes this project off the homepage. |

**Who can open it?** Only a browser holding the access token. The page `/dev-skills-ui` opens carries the token in its address once; the server trades it for a cookie and drops it from the address. Every write must also come from the page itself.

**Is it safe to `listen` on the network?** It has no TLS, so the token and everything you read cross the network in the clear. Anyone who gets the token can also turn on Skill runs and start an agent on your machine. The command warns you of both each time. Starting or restarting it beyond localhost always makes a new token, and so does coming back to localhost afterwards.

**Why did it restart?** The server restarts when you ask for a different address or port, or when the plugin has been updated since it started. Otherwise `/dev-skills-ui` reuses the running server and only opens the page.

**How do the machine and project settings fit together?** **This machine** sets the defaults, and **This project** overrides them one by one. Pick **Machine default** to drop an override. With no model named, the harness uses its own setting; a project can also pick, say, **Claude's own setting** while the machine names a model. They are saved in the plugin's data folder, apart from the server's address and token, so changing one never touches the other.

**Why does a Build ask me about so much?** Its Permission mode decides. Pick **Auto** (the default on Claude) to have Claude approve safe actions itself, or **Accept edits** to stop the prompts for file edits only. Rules you have built up in native sessions apply too: a Build reads the permission rules from your checkout's `.claude` settings, even when the folder is gitignored, so a command your own sessions allow is allowed here, and one they deny stays denied.

**Auto is greyed out in the Permission mode menu.** Claude couldn't use it on a Build turn: the `claude` program is too old, or your plan, model or setup doesn't include it, and the menu says which. That turn ran in Ask permissions, with a note in the Build stage. Updating `claude` makes Auto pickable again on its own; for a plan or setup change, restart the server with `/dev-skills-ui stop` and `/dev-skills-ui`. Your saved choice stays Auto meanwhile, so a project that never left it goes back to Auto by itself.

**I changed the Permission mode mid-turn and the Build stage shows a note.** Claude refused the change, for example Bypass permissions on a session it wasn't started in. The note says why and which mode the turn runs in instead. The next turn starts in your new choice.

**Which harness does a check use, Claude or Codex?** The one **Settings** names. With none named, the one installed; with both installed, the page asks you to pick one first. A check keeps the harness it started with, even if you change the setting meanwhile.

**Settings says Claude isn't signed in, but I use it every day.** Being signed in to the Claude desktop app doesn't sign in the `claude` program. Run `claude auth login` in a terminal and come back to the page, which checks again. The check also ignores the session that started the server, including its login. For Codex, run `codex login`.

**Settings says Skill runs would be billed to an API key.** For Codex, it was signed in with a key: run `codex logout`, then `codex login`, to use your ChatGPT plan. Codex runs never take a key from `OPENAI_API_KEY` or `CODEX_API_KEY`. Claude uses an API key over your subscription whenever it has one, most often from the `ANTHROPIC_API_KEY` variable. Unset it, run `/dev-skills-ui stop`, and start the UI from a new session. A key set in Claude's own settings files doesn't count, because Skill runs leave those files out. The page asks before every turn that would be billed to a key, not only before the first: if a key appears partway through a check, answering, replying or **Retry** asks first, and once you agree it doesn't ask again for that check.

**What can a check do on my machine?** Read, and nothing else until you accept a proposal. It changes none of your working files. The one command that writes anything locally is `git fetch origin --tags`, which updates your clone's copy of GitHub's branches and tags, as any fetch does. The agent has no shell. It can read files in the project and in the plugin's own folder, and it can ask for commands from a fixed list: the reads that `/check-idea` names, that fetch, and the sync script's preview of that one Idea. The server compares every word of a command with that list, so extra options, pipes and other commands are refused, and the page shows what was refused. Your own Claude settings, permission rules, hooks and MCP servers are left out, and so are the project's. Codex can't start without your own settings file, so its shell, file tools, sub-agents, web search, hooks and plugins are turned off, each MCP server named there is turned off by name, and the project counts as untrusted, so its `.codex` folder is ignored. Codex approves nothing in a check: it asks the server for every command and file, and a turn that does anything else is ended. The server refuses a network path, a device name, a file's hidden stream or a Windows short name by its spelling, without looking it up, since looking up a network path already connects to that machine.

**What does Accept allow?** The change you were shown, on that Idea, for the agent's next turn only: swapping the status label, closing or reopening the Issue to match, and creating the Idea labels the repo lacks, as the tracker doc says to before a first write. The server writes out those exact commands itself, from the proposal's data and the Idea as it is on GitHub, never from the agent's text. Any other write is refused, and the turn after it can only read again. A proposal for another Idea, from a status the Idea doesn't have, or to `rejected` fails the check, so there is nothing to accept.

**Does Accept all accept a change too?** Yes, when a question you haven't answered proposes one. The page says so beside the button, and again above **Submit**. Nothing is sent or written until you submit, so you can still pick another answer.

**Are my answers saved before I submit?** Yes, as you give them, so they survive a reload or a server restart. After a reply without finishing, the agent may change a question; that one needs a new answer, and the unchanged ones keep theirs.

**I accepted, and got a new proposal instead.** The Idea's status, links or open state changed after the check read it. Nothing was written, and the new proposal goes by what the Idea has now.

**It says the change wasn't written, or only part of it.** The page goes by what GitHub has, not by what the agent says. Open **What it did** for the reason, then use **Check again**.

**It says that question is no longer waiting for an answer.** You, or a second tab, already answered it. The page then shows where the check stands.

**Which model does a check use?** The one named in **Settings**. With none named, Codex uses the model in its own settings, and Claude the one you picked in Claude: the server reads the `model` line of Claude's `settings.json`, and nothing else from that file, because a check otherwise leaves your settings out. Other settings there, such as the effort level, don't apply.

**The check failed.** The page shows the harness's own error, such as a usage limit or a model you can't use, and links to **Settings**. **Retry** tries that turn again in the same conversation; **Check again** starts over.

**The server stopped while a check was working.** Stopping the server, for `/dev-skills-ui stop`, an update or the idle shutdown, ends Claude or Codex and everything it started, the commands the server was running for Codex included, and keeps the check. So does a crash, or a server that is killed outright: the harness, those commands and what they started end with it. When the server is back, a check that was waiting for your answer still waits at the same question, and one that was working says it was interrupted. **Retry** goes on in the same conversation.

**It was interrupted while making a change.** Before you click anything, the page reads the Idea on GitHub and says what was and wasn't written. **Retry** never makes the change again by itself. If it wasn't written, it asks you the same question again, and only a new **Accept** writes. If it was, the check finishes. If the Idea has changed since, the agent reads it again and proposes anew.

**It says the last check of an Idea can't be read.** Its saved file is damaged, or comes from another version of the plugin. The rest of the project is fine. **Check** starts a new one, which replaces that file.

**Does the UI see my login?** No. It asks Claude's own `claude auth status`, or `codex login status`, whether you are signed in and how you are billed, and keeps nothing else from the answer: not your email, not your organization, and never a token.

**Which Codex version does it work with?** It was checked with Codex CLI 0.163.0. Codex's tools are turned off one by one, so a later version may bring a new one; a check then ends with an error that names what Codex used, instead of letting it through.

**When does it stop on its own?** After 24 hours with no requests and no check working. Change that under **Settings**, in **Server**: it applies to every project on the machine, from the next minute on. A check that waits for your answer doesn't keep it up: it is saved, and comes back with the server.

**It says it needs a newer Node.js.** The server runs on the `node` on your PATH, and needs Node.js 22.18 or newer (on the 23 line, 23.6). Older versions can't run its TypeScript files. The command names the version it found and changes nothing: a server that is already running stays up. Upgrade Node.js, restart Claude Code so it finds the new one, and run `/dev-skills-ui` again.

**The port is taken.** The command says so and changes nothing. Pick another with `/dev-skills-ui port <n>`.

**Where does the test summary come from?** From the latest CI run on the default branch: the server downloads its artifact named `test-report` with `gh run download` and reads the JUnit-style XML inside. A project whose CI publishes no such artifact shows a note in place of the summary.

**What counts as done since the last release?** Closed Issues that a pull request merged after the newest release tag closed (by GitHub's closing references, or a `Closes`, `Fixes` or `Resolves #n` line in the pull request). A footnote counts the merged pull requests that closed no ticket.

**What does "waiting to be marked" mean?** Work that has merged, or gone out in a release, while its Idea or Issue doesn't say so yet. The count is what `/sync-shipped` would change; copy that command into a session to settle it. The count takes a few seconds and shows up after the rest of the page. If it can't be worked out, the page says why.

**A track ends at Closed or Done, with Shipped still empty.** The work is finished but not marked as released. In a project that makes no releases it stays that way.

**My releases are published to a separate repo.** Name it on a **Releases repo** line in `docs/agents/issue-tracker.md`; `/setup-dev-skills` writes it for you. An older `.dev-skills-ui.json` at the project's root (`{"releases": "<owner>/<repo>"}`) still works here when the tracker doc names none, but `/sync-shipped` and the waiting count read only the tracker doc. The last release is then that repo's newest published release, pre-releases included, read with `gh release list`. Without either, or when that repo can't be read, it is the newest tag on the default branch.

**Does setup commit anything?** No. It writes its files in the project's own folder, uncommitted, as `/setup-dev-skills` does from the terminal, and creates any labels it drafted. Review the changes and commit them yourself. When the folder already has uncommitted files, the modal says how many before you approve.

**Approve says a file has changed since the draft was shown.** You, or something else, edited a file the draft writes after the draft appeared. Nothing was written. Ask in the Side chat for a revised draft, which is shown against the file as it is now.

**I picked GitLab, local markdown or another tracker.** Setup still writes its docs for that tracker, but the UI's Ideas, PRs and Issues pages read GitHub, so they won't work for that project. The modal says so once you pick it.

**Someone else edited the Idea while I had the form open.** Saving refuses and keeps your text, so you can compare and save again.

**Does it work offline?** It shows what `git` already has locally, but GitHub reads and every write need `gh` to reach GitHub.

## It's working if

- `/dev-skills-ui` opens the project's page in your browser, and the reply names the address.
- The homepage lists every project you have started it from.
- Voting on an Idea in the UI changes its Score on the tracker, and the change shows in the dev-skills pane after the next turn.
- **Settings** shows Skill runs off the first time you open it, and says whether Claude and Codex are installed and signed in.
- **Check** on an Idea ends with evidence and an answer, and nothing on GitHub changes until you press **Accept**.
- After **Accept**, the Idea's status and track on the page change without a reload.
- After `/dev-skills-ui stop` and `/dev-skills-ui` again, a check that was waiting for your answer is still there, at the same question.
- **Groom** on an Idea opens the flyout with the first Round, and after you close it, the Idea's row says which Round is waiting and how many questions are unanswered.
- **Build it** moves the flyout to the Build stage, each command Build's harness would ask you about waits there for **Allow** or **Deny**, and once its pull request is open the Idea reads `uat`.
- A Build in **Auto** asks you about far fewer commands than one in **Ask permissions**, and the menu at the flyout's bottom right still shows your choice after a reload.
- **Merge PR** on the UAT stage merges nothing while a check fails, and lists the failing checks instead.
- On a project with no tracker doc, the Status page's button reads **Set up dev skills**, and its run ends on a list of what it wrote, with nothing committed.
- Opening the address from another browser, without the token, is refused.
