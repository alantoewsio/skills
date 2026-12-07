---
name: ux-design
description: Design the interaction of UI components (states, keyboard and focus model) from what the app already has, and build only the missing ones, with ui-sdk where the framework supports it. Use when the user wants interaction or UX design for a UI component or screen, wants to prototype UI with ui-sdk, or when a prototype or implementation touches UI.
---

# UX design

Design how UI **behaves** before anyone builds it, starting from what the app already has.

- **UI behavior**: one reusable interaction piece, such as roving focus, typeahead, selection, a popup or drag to reorder.
- **UI component**: a widget built from UI behaviors (combobox, date picker, tree). It may come from ui-sdk, another library, or the app's own code.
- **Interaction spec**: the written design of one UI component: its states, its keyboard and focus model, and the UI behaviors that implement it.
- **UI variation**: one of a UI prototype's alternative designs. Every UI variation composes from the same UI components, so variations differ in layout and flow, never in widget details.

## Pick the mode

The caller names the mode. Called directly with none named, use design mode.

| Mode | Called from | Builds |
|---|---|---|
| **Design** | `prototype`'s UI branch, or directly | Only the UI components that don't exist yet |
| **Reuse** | `implement` or `implement-spec`, when the work touches UI | Nothing, unless the spec or ticket asks for a new UI component |

## 1. Inventory what the app has (both modes)

Search the code every run; there is no catalog to trust. Look for:

- ui-sdk: `@ui-sdk/` imports and `definePrimitive` calls.
- The app's component folders (`components/`, `ui/`, `widgets/`, whatever the project uses).
- Widget libraries in the dependency manifest and their generated code: shadcn (`components.json`), Radix, React Aria, Headless UI, MUI, and the like.
- Hand-rolled widgets: elements carrying `role="listbox"`, `"combobox"`, `"menu"`, `"dialog"`, `"tree"`, `"grid"`, `"tablist"`, and their key handlers.

If you hand the search to a subagent, start it with a fresh context window.

Done when you hold an **inventory**: each UI component found, its path, its source (ui-sdk, a named library, hand-rolled), and the UI behaviors it covers. Everything in the inventory counts as reusable, whether or not ui-sdk built it; ui-sdk only fills gaps.

Reuse mode continues at [Reuse mode](#reuse-mode).

## 2. Write an Interaction spec per UI component (design mode)

List every UI component the screen needs. For each, write:

```md
### <UI component name>
Source: reuse `<path>` | ui-sdk shipped component | build from ui-sdk UI behaviors | build without ui-sdk
States: <every state, e.g. closed, open, open with no results, disabled, loading>
Keyboard: <key → effect, one row per key>
Focus: <where focus starts, where it goes on open, select, close and dismiss; roving focus or active-descendant>
UI behaviors: <the behaviors that implement it>
```

For a reused UI component, read its code and record what it already does; the spec describes it, it doesn't redesign it.

Called from a prototype, hand the specs to the prototype, which places them. Called directly, show them in the conversation and offer to capture them on the issue, since the Interaction spec outlives any prototype.

Done when every UI component the screen needs has an Interaction spec naming its source.

## 3. Build only the missing UI components (design mode)

Work down the sources, first match wins:

1. **In the inventory**: use it as it is. One combobox per app.
2. **Shipped by ui-sdk**: use the shipped component, styled to match the app.
3. **Not shipped**: build it from ui-sdk UI behaviors.
4. **Framework unsupported, or ui-sdk declined**: build it the way the app already builds widgets, without ui-sdk.

Done when every UI component in the specs exists and each key in its Keyboard row does what the spec says when you press it.

## ui-sdk

**Support.** ui-sdk needs one of these, at or above the floor, read from the app's dependency manifest:

| Framework | Package | Floor |
|---|---|---|
| React | `@ui-sdk/react` | React 19 |
| Vue | `@ui-sdk/vue` | Vue 3.5 (Nuxt 4 or later as a module) |
| Svelte | `@ui-sdk/svelte` | Svelte 5.33 |
| Solid | `@ui-sdk/solid` | Solid 2 |
| Angular | `@ui-sdk/angular` | Angular 21 |
| No framework | `@ui-sdk/web` (Web Components) | none |

Below the floor (React 18, Vue 2, Svelte 4, Solid 1, Angular 20 or older), keep the framework as it is: reuse the inventory and build without ui-sdk.

**Install.** Ask the user before installing `@ui-sdk/core` and the framework package, at matching versions (the `beta` dist-tag keeps them matched). Inside a prototype, install only on the prototype's throwaway branch, so main gains the dependency only if a validated UI component lands. ui-sdk is Apache-2.0, so the dependency carries no license constraint.

**Docs.** The installed package is the reference; ui-sdk is in beta and its API moves between releases, so take every API name from it:

1. Read `node_modules/@ui-sdk/<framework>/docs/llms.txt` first: rendering conventions and an index of every shipped component.
2. Read only the `docs/components/<name>.md` pages the task needs.
3. To build a component ui-sdk doesn't ship, read `docs/rendering.md`, and search `docs/core.md` by heading: it is too large to read whole.
4. The docs and the `.d.ts` types are the API. `node_modules/@ui-sdk/core/skills/ui-sdk/SKILL.md` is a usable guide, so Vercel's separate `ui-sdk` skill needs no install. Where any guide disagrees with the installed docs, the docs win.

## Reuse mode

After the inventory:

1. Read any Interaction spec captured on the issue: the ticket, its parent spec, and their comments, plus any prototype branch they point at.
2. Name the UI components the change must use: each one with its path, and the Interaction spec it follows.
3. Build a new UI component only when the spec or ticket asks for one, through design mode's steps 2 and 3 for that component. A needed UI component that neither exists nor was asked for is a gap: report it to the caller.

Done when the caller holds the list of UI components the change must use, and every gap is named.
