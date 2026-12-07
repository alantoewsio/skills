# ui-sdk

## Support

Pick the framework package that matches the app: `@ui-sdk/react`, `@ui-sdk/vue`, `@ui-sdk/svelte`, `@ui-sdk/solid`, `@ui-sdk/angular`, or `@ui-sdk/web` (Web Components) for an app with no framework. Check its peer-dependency range against the version in the app's dependency manifest:

```sh
npm view @ui-sdk/<framework> peerDependencies
```

An app outside the range keeps its framework as it is (React 18 against `@ui-sdk/react`'s `react >=19`, for one): reuse the inventory and build without ui-sdk.

## Install

Ask the user before installing `@ui-sdk/core` and the framework package, at matching versions (the `beta` dist-tag keeps them matched). Inside a prototype, install only on the prototype's throwaway branch, so main gains the dependency only if a validated UI component lands.

## Docs

The installed package is the reference; ui-sdk is in beta and its API moves between releases, so take every API name from it:

1. Read `node_modules/@ui-sdk/<framework>/docs/llms.txt` first: rendering conventions and an index of every shipped component.
2. Read only the `docs/components/<name>.md` pages the task needs.
3. To build a component ui-sdk doesn't ship, read `docs/rendering.md`, and search `docs/core.md` by heading: it is too large to read whole.
4. The installed docs and the `.d.ts` types are the API, over any other guide.
