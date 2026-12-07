## What it does

`ux-design` designs how a piece of UI **behaves** before anyone builds it: its states, what every key does, and where focus goes. It writes that down as an **Interaction spec**, one per **UI component** the screen needs, and then builds only the UI components that are missing.

It starts from what your app already has. Every run, it searches the code for existing UI components (ui-sdk primitives, shadcn or Radix widgets, your own hand-rolled listbox) and treats every one it finds as reusable. It never builds a second combobox beside the one you have. Only the gaps get built, from [ui-sdk](https://ui-sdk.dev/)'s **UI behaviors** where your framework supports it, and the way your app already builds widgets where it doesn't.

## When to reach for it

Type `/ux-design`, or the [agent](https://www.aihero.dev/ai-coding-dictionary/agent) reaches for it automatically when a task fits.

Reach for it when the question is how a widget or screen should *behave*: "design the interaction for this date picker", "what should the keyboard model of this tree be", "prototype this with ui-sdk". If the question is what a screen should *look like*, and you want to see several layouts side by side, use [prototype](https://aihero.dev/skills-prototype) instead.

## Two modes

| Mode | What it does | What it builds |
|---|---|---|
| **Design** | Inventories the app's UI components, writes an Interaction spec for each one the screen needs | Only the missing UI components |
| **Reuse** | Inventories the app's UI components, reads any Interaction spec captured on the issue, and names the UI components the change must use | Nothing, unless the spec or ticket asks for a new one |

You get design mode when you call it yourself. Reuse mode is for building the real feature, where staying in scope matters more than designing anything new.

## The Interaction spec outlives the code

Interaction design is a decision, not an improvisation. Keyboard and focus handling is the part of a widget most often made up on the spot and then lost: it lives only in the code, and a throwaway prototype takes it to the bin. An Interaction spec is short (states, a key-by-key table, the focus moves, the UI behaviors behind them), so it can sit on the issue next to the verdict and still be there when the real build starts.

## Common questions

**My app is on React 18. Does this force an upgrade?**
No. Each ui-sdk framework package declares the framework versions it supports (`@ui-sdk/react` wants React 19 or later), and the skill checks that range against your app. Outside it, the skill still reuses your existing UI components and builds the missing ones without ui-sdk. Upgrading a framework is never part of the job.

**Will it add ui-sdk to my dependencies without asking?**
No. It asks before installing `@ui-sdk/core` and the framework package. Inside a prototype the install lives only on the prototype's throwaway branch, so main gains the dependency only if a UI component built with it lands.

**Do I need Vercel's `ui-sdk` skill installed too?**
No. ui-sdk ships its docs inside the npm package, and the skill reads them from `node_modules`, so the docs always match the installed version. That matters while ui-sdk is in beta and its API moves between releases.

## It's working if

- Before any widget code appears, you see a list of the UI components your app already has, with paths, and the new screen's plan names which of them it reuses.
- Each new UI component arrives with a written key-by-key table, and pressing those keys in the browser does what the table says.
- Your existing listbox (or combobox, or picker) is used, not duplicated in a new folder.
- Nothing lands in your `package.json` that you didn't agree to.

## Where it fits

`ux-design` is a **reach-for-it-anytime standalone**: call it whenever a widget's behaviour needs designing. Other skills call it too:

- [prototype](https://aihero.dev/skills-prototype)'s UI branch calls it in design mode, because that settles how the widgets behave while the prototype settles what the screen looks like.
- [implement](https://aihero.dev/skills-implement) and [implement-spec](https://aihero.dev/skills-implement-spec) call it in reuse mode when the work touches UI, because the real build should reuse the app's UI components and follow the Interaction specs the prototype left on the issue.

For the rest of the set, [ask-matt](https://aihero.dev/skills-ask-matt) routes you over every skill.
