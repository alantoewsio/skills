# Matt Pocock Skills

A collection of agent skills (slash commands and behaviors) loaded by Claude Code. Skills are organized into buckets and consumed by per-repo configuration emitted by `/setup-dev-skills`.

## Language

**Issue tracker**:
The tool that hosts a repo's issues: GitHub Issues, Linear, a local `.scratch/` markdown convention, or similar. Skills like `to-tickets`, `to-spec`, and `triage` read from and write to it.
_Avoid_: backlog manager, backlog backend, issue host

**Issue**:
A single tracked unit of work inside an **Issue tracker**: a bug, task, spec, or slice produced by `to-tickets`.
_Avoid_: ticket for any other kind of Issue (use it only for a **Ticket** or a **Decision ticket**, see below, or when quoting external systems that call them tickets)

**Ticket**:
An **Issue** that `to-tickets` produced: one slice of a groomed piece of work, with blocking edges to the other Tickets of the same spec or **Idea**. An Idea's Tickets are the ones it links, plus the children of a spec it links.
_Avoid_: task, slice (on its own)

**Decision ticket**:
A `wayfinder` unit: a child **Issue** of a `wayfinder:map` holding a *question* whose resolution is a decision, not a slice of a build to execute. The **decision** qualifier is what keeps it distinct from an implementation ticket; `wayfinder` introduces the term, then uses "ticket".

**Idea**:
An **Issue** marked as an idea: a possible piece of work captured before anyone is ready to groom it. It carries a name, a description, a date added, an **Idea status**, and a score.
_Avoid_: feature request, suggestion

**Idea Backlog**:
Every **Idea** in the **Issue tracker**, taken together. Always written as both words; it is a view over the Issue tracker, not a separate tool.
_Avoid_: backlog (on its own)

**Idea status**:
Where an **Idea** sits in its life: `new`, `grooming`, `has-spec`, `has-tickets`, `development`, `uat`, `done`, `shipped`, or `rejected`. `grooming`, `has-spec` and `has-tickets` say how far grooming has got: being groomed, spec written, tickets written. `uat` (user acceptance testing) means the work is built and waiting for the user to try it before it merges. `done` means everything the Idea links is closed and merged to the default branch; `shipped` means that merged work is also in a release. `planning` is the legacy status those three replace: it still works, and an Idea that carries it counts as being groomed, but nothing writes it any more. Separate from any **Triage role**.
_Avoid_: writing `planning` on an Idea (use `grooming`); released, as a status (use `shipped`); testing, as a status (use `uat`)

**UAT plan**:
The acceptance test a person runs on built work before it merges: numbered steps, each an action, the result they should see and the requirement it checks. It is the person's half of verification, and names what the automated tests already cover instead of repeating it. An **Idea** in `uat` waits on its UAT plan.
_Avoid_: test plan, QA checklist

**Score**:
A non-negative whole number ranking an **Idea** against the others. A vote raises or lowers it by a whole number of points (one unless another is given), never below 0; the Score can also be set outright.
_Avoid_: votes (as a separate count), priority

**Triage role**:
A canonical state-machine label applied to an **Issue** during triage (e.g. `needs-triage`, `ready-for-afk`). Each role maps to a real label string in the **Issue tracker** via `docs/agents/triage-labels.md`.

### Flows

**Flow**:
A named, structured workflow that carries work through a series of **Steps**, such as grooming an **Idea**, then writing a spec, revising it until approved, breaking it into **Issues**, implementing, and running a retro. "Workflow" is fine in prose; **Flow** is the feature's name.
_Avoid_: pipeline

**Step**:
One skill run inside a **Flow**.

**Transition**:
A way out of a **Step** that the user chooses: on to a later **Step**, or back to revise the same one (a loop), or approve and move on (a gate).

### Skill runs

**Skill run**:
One skill started from the dev-skills UI, with every turn of the exchange that follows, until the skill finishes or the user stops it. It works in the project through the user's own Claude or Codex.
_Avoid_: action (a write the UI makes itself), run (on its own, which means a CI run), session

**Build run**:
The **Skill run** that implements a groomed **Idea**, started by the user's click. Unlike every other Skill run it works with the harness's own tools, in a copy of the project of its own, and its **Permission mode** decides which of its actions are put to the user to allow or deny. It ends with a pull request open and the Idea in `uat`.
_Avoid_: build (on its own, which means compiling), implementation session

**Permission mode**:
How much a **Build run**'s harness may do without asking the user, chosen from the choices that harness offers and remembered per project. The other **Skill runs** have none, since they never ask.
_Avoid_: approval mode, approval policy (Codex's own setting, which is only part of it)

**Setup run**:
The **Skill run** of `/setup-dev-skills`, started from a project's Status page. Unlike every other Skill run it is about the project, not an **Idea**, and it writes what the skill writes in the project's own folder, as it would from the terminal. A project has at most one at a time.
_Avoid_: onboarding, setup wizard

**Round**:
The questions a **Skill run** asks together. Each question is answered on its own, by accepting its recommended answer or by giving another; the next Round comes only after this one is answered. While a Round is open, the skill may add questions to it or revise one; a revised question keeps its earlier wording, marked as replaced, so nothing changes unseen. A Skill run may take many Rounds, or none.
_Avoid_: form, batch

**Lookup**:
A fact-finding branch of a **Skill run**, started while a **Round** is open. When it finishes it may add questions to that Round or revise them; the Round cannot be answered until every Lookup has finished.
_Avoid_: sub-agent (a harness mechanism), research (a skill)

**Side chat**:
Messages between the user and a **Skill run** that are not answers to a **Round**: the skill's framing and findings, and anything the user asks or tells it along the way.
_Avoid_: chat (on its own), comment

**Grooming update**:
An **Idea**'s grooming **Skill run** taken up again after the Idea's name or description changed, to review what it has asked and been told against the new wording. It revises the open **Round**, or asks a new Round of only the questions the change affects, keeping the answers that still stand. It never changes the Idea's **Idea status**.
_Avoid_: re-groom, regrooming

**Grooming record**:
An **Idea**'s unfinished grooming as it is saved in the project's repo, so that another machine can take it up. It holds the **Rounds**, the answers, the **Side chat**, and the drafts and edits not yet published. One machine holds it at a time; the others can only read it until they take it over.
_Avoid_: sync, backup, session

### Architecture visuals

**Architecture Model**:
The committed, structured description of a repo's architecture (layers, components with stable identities, and the edges between them) from which every **Architecture Diagram** is rendered.
_Avoid_: architecture map, architecture snapshot

**Architecture Diagram**:
A picture rendered from the **Architecture Model**. One of: **Layer Stack**, **Context Diagram**, **Component Diagram**, **Service Topology**, **Sequence Diagram**.

**Layer Stack**:
An **Architecture Diagram** of horizontal layer bands, each holding its components, with downward dependency arrows and external systems in a side column. The base that every overlay is drawn on.
_Avoid_: layered diagram (ambiguous), layer cake

**Context Diagram**:
An **Architecture Diagram** showing the whole system as one box among its users and external systems.

**Component Diagram**:
An **Architecture Diagram** of modules, each listing its responsibilities, and the dependencies between them.

**Service Topology**:
An **Architecture Diagram** of separately deployed services, their data stores, gateways, and message buses.
_Avoid_: microservices diagram

**Sequence Diagram**:
An **Architecture Diagram** of one key flow: lifelines named after **Layer Stack** components, with time running down the page.
_Avoid_: layered diagram (it is not one)

**Dependency wave**:
A set of **Issues** whose blockers all sit in earlier waves; wave 1 has no blockers. The columns of the board in a `to-tickets` visual.
_Avoid_: swimlane, status column

**Visual variant**:
A user-invoked skill named `<root>-visual` that follows its root skill exactly while `architecture-visuals` supplements it with **Architecture Diagrams** at the root's own checkpoints.

### UX design

**UI behavior**:
A reusable interaction piece a widget is built from, such as roving focus, typeahead, selection, popup or drag to reorder. ui-sdk calls these behaviors.
_Avoid_: behavior (on its own)

**UI component**:
A widget in the app built from **UI behaviors**, such as a combobox, date picker or tree. It may come from ui-sdk, another library, or the app's own code.
_Avoid_: component (on its own, which means an **Architecture Model** component)

**Interaction spec**:
The written design of a **UI component**: its states, its keyboard and focus model, and the **UI behaviors** that implement it. It outlives the prototype that produced it.

**UI variation**:
One of the radically different designs a UI prototype shows on a single route, switched by a URL search param.
_Avoid_: variant (a **Visual variant** is a skill)

## Relationships

- An **Architecture Model** renders to many **Architecture Diagrams**; the **Layer Stack** is always one of them
- A **Visual variant** follows exactly one root skill and leaves it untouched
- An **Issue tracker** holds many **Issues**
- An **Issue** carries one **Triage role** at a time
- An **Idea** is an **Issue**; it carries one **Idea status** and no **Triage role**
- A closed **Issue** may be marked `shipped`, meaning its merged work is in a release; that mark is not a **Triage role**
- An **Idea** links to the spec, or to the **Issues**, that grooming it produced
- A **Decision ticket** is an **Issue** (a child of a `wayfinder:map`)
- A **UI component** is built from one or more **UI behaviors**
- An **Interaction spec** describes one **UI component**
- A UI prototype shows many **UI variations**, all composed from the same **UI components**
- A **Skill run** runs exactly one skill and holds any number of **Rounds**; a **Round** holds one or more questions
- A **Flow** holds many **Steps**; each **Step** has one or more **Transitions**, each leading to a **Step** in the same **Flow** (possibly itself, to revise)

## Flagged ambiguities

- "backlog" was previously used to mean both the *tool* hosting issues and the *body of work* inside it. Resolved: the tool is the **Issue tracker**; "backlog" is no longer used as a domain term.
- "backlog backend" / "backlog manager". Resolved: collapsed into **Issue tracker**.
- "backlog" for the store of ungroomed ideas. Resolved: it is the **Idea Backlog**, always both words, and it lives inside the **Issue tracker**.
- "component" meant both an **Architecture Model** component and a UI widget. Resolved: the UI widget is a **UI component**; a bare "component" means the architecture one.
- "behavior" meant both a skill (this file's opening line) and an interaction primitive. Resolved: the primitive is a **UI behavior**.
- "variant" for a UI prototype's alternative designs collided with **Visual variant**. Resolved: they are **UI variations**.
