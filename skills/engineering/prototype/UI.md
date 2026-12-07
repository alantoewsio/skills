# UI Prototype

Generate **several radically different UI variations** on a single route, switchable from a floating bottom bar. Every UI variation is composed from the same shared **UI components**, the ones the app already has plus any ux-design builds, so the variations disagree about layout and flow, never about how a widget behaves. The user flips between UI variations in the browser, picks one (or steals bits from each), then throws the rest away.

If the question is about logic/state rather than what something looks like, this is the wrong branch. Use [LOGIC.md](LOGIC.md).

## When this is the right shape

- "What should this page look like?"
- "I want to see a few options for this dashboard before committing."
- "Try a different layout for the settings screen."
- Any time the user would otherwise spend a day picking between three vague mockups in their head.

## Two sub-shapes: strongly prefer sub-shape A

A UI prototype is much easier to judge when it's **butting up against the rest of the app**: real header, real sidebar, real data, real density. A throwaway route on its own is a vacuum: every UI variation looks fine in isolation. Default to sub-shape A whenever there's a plausible existing page to host the UI variations. Only reach for sub-shape B if the prototype genuinely has no nearby home.

### Sub-shape A: adjustment to an existing page (preferred)

The route already exists. UI variations are rendered **on the same route**, gated by a `?variation=` URL search param. The existing data fetching, params, and auth all stay. Only the rendering swaps. This is the default; pick it unless there's a specific reason not to.

If the prototype is for something that doesn't yet have a page but *would naturally live inside one* (a new section of the dashboard, a new card on the settings screen, a new step in an existing flow), it's still sub-shape A. Mount the UI variations inside the host page.

### Sub-shape B: a new page (last resort)

Only use this when the thing being prototyped genuinely has no existing page to live inside (e.g. an entirely new top-level surface, or a flow that can't be embedded anywhere sensible).

Create a **throwaway route** following whatever routing convention the project already uses. Don't invent a new top-level structure. Name it so it's obviously a prototype (e.g. include the word `prototype` in the path or filename). Same `?variation=` pattern.

Before committing to sub-shape B, sanity-check: is there really no existing page this could be embedded in? An empty route hides design problems that a populated one would expose.

In both sub-shapes the floating bottom bar is identical.

## Process

### 1. State the question and pick N

Default to **3 UI variations**. More than 5 stops being radically different and starts being noise, so cap there.

Write down the plan in one line, in the prototype's location or a top-of-file comment:

> "Three UI variations of the settings page, switchable via `?variation=`, on the existing `/settings` route."

This works whether the user is here to push back or not.

### 2. Switch to the throwaway branch

Create the prototype's throwaway branch (`prototype/<name>`) and switch to it before anything is built or installed. Every step from here, ux-design's included, writes to that branch, so main changes only when step 8 folds the winner in.

Done when the current branch is the prototype's throwaway branch.

### 3. Design the UI components with ux-design

Call the Skill tool with "ux-design" in **design mode**, naming the screen the prototype is for. It inventories the UI components the app already has, writes an **Interaction spec** for each one the screen needs, and builds only the missing ones.

Put the Interaction specs at the top of the prototype: a comment block at the top of the switcher file, or a `PROTOTYPE.md` beside it, whichever the user will open first.

Done when every UI component the screen needs exists and has its Interaction spec at the top of the prototype.

### 4. Generate radically different UI variations

Draft each UI variation. Hold each one to:

- The page's purpose and the data it has access to.
- The shared UI components from step 3, imported as they are: every widget comes from there.
- The project's styling system (TailwindCSS, plain CSS, whatever).
- A clear exported name, e.g. `VariationA`, `VariationB`, `VariationC`.

UI variations must be **structurally different**: different layout, different information hierarchy, different primary affordance, not just different colours. Three slightly-tweaked card grids isn't a UI prototype, it's wallpaper. If two drafts come out too similar, redo one with explicit "do not use a card grid" guidance.

### 5. Wire them together

Create a single switcher component on the route:

```tsx
// pseudo-code, adapt to the project's framework
const variation = searchParams.get('variation') ?? 'A';
return (
  <>
    {variation === 'A' && <VariationA {...data} />}
    {variation === 'B' && <VariationB {...data} />}
    {variation === 'C' && <VariationC {...data} />}
    <PrototypeSwitcher variations={['A','B','C']} current={variation} />
  </>
);
```

For sub-shape A (existing page): keep all the existing data fetching above the switcher; only the rendered subtree changes per UI variation.

For sub-shape B (new page): the throwaway route under `/prototype/<name>` mounts the same switcher.

### 6. Build the floating switcher

A small fixed-position bar at the bottom-centre of the screen with three pieces:

- **Left arrow**: cycles to the previous UI variation (wraps around).
- **Variation label**: shows the current `?variation=` key and, if the UI variation exports a name, that name too. e.g. `B (Sidebar layout)`.
- **Right arrow**: cycles forward (wraps around).

Behaviour:

- Clicking an arrow updates the URL search param (use the framework's router, e.g. `router.replace` on Next, `navigate` on React Router, etc) so the UI variation is shareable and reload-stable.
- Keyboard: `←` and `→` arrow keys also cycle. Don't intercept arrow keys when an `<input>`, `<textarea>`, or `[contenteditable]` is focused.
- Visually distinct from the page (e.g. high-contrast pill, subtle shadow) so it's obviously not part of the design being evaluated.
- Hidden in production builds: gate on `process.env.NODE_ENV !== 'production'` or an equivalent check, so a stray prototype merge can't ship the bar to users.

Put the switcher in a single shared component so both sub-shapes can reuse it. Locate it wherever shared UI lives in the project.

### 7. Hand it over

Surface the URL (and the `?variation=` keys). The user will flip through whenever they get to it. The interesting feedback is usually **"I want the header from B with the sidebar from C"**, which is the actual design they want.

### 8. Capture the answer and clean up

Once a UI variation has won, capture the answer (which UI variation and why) and the prototype by the [SKILL](SKILL.md)'s rule 6. Commit the full set of UI variations to the throwaway branch from step 2: it is the primary source, and variation components and the switcher left in main rot fast and confuse the next reader. Then bring only the winner to main:

- **Sub-shape A**: fold the winning UI variation into the existing page, without the losing UI variations or the switcher.
- **Sub-shape B**: promote the winning UI variation to a real route, without the throwaway route or the switcher.

A UI component ux-design built reaches main only with a winner that uses it.

## Anti-patterns

- **UI variations that differ only in colour or copy.** That's a tweak, not a prototype. Real UI variations disagree about structure.
- **Sharing layout between UI variations.** Shared UI components and a shared `<Header>` are the point; a shared `<Layout>` defeats it. Each UI variation should be free to throw out the layout.
- **A widget rebuilt per UI variation.** Three comboboxes that each handle keys differently turn a layout question into a widget question. Every UI variation imports the one from step 3.
- **Wiring UI variations to real mutations.** Read-only prototypes are fine. If a UI variation needs to mutate, point it at a stub: the question is "what should this look like", not "does the backend work".
- **Promoting the prototype directly to production.** The variation code was written under prototype constraints (no tests, minimal error handling). Rewrite it properly when you fold it in.
