# Data shapes

Three shapes go into a page's JSON: the **model** (from `docs/architecture/model.json`), the **delta** (a proposed change), and the **issues** (draft or published Issues). Every ID is a short, stable, kebab-case string. An ID is never reused for a different thing, and it never changes once mapped.

## Model

```json
{
  "system": "Shop",
  "summary": "Online store: browse, order, pay.",
  "mappedAt": "1a2b3c4",
  "layers": [
    { "id": "presentation", "name": "Presentation Layer" },
    { "id": "domain", "name": "Business Logic Layer" }
  ],
  "components": [
    {
      "id": "orders",
      "name": "Order Service",
      "layer": "domain",
      "responsibility": "Order lifecycle",
      "responsibilities": ["Create orders", "Track status"],
      "paths": ["services/orders/**"]
    }
  ],
  "externals": [{ "id": "stripe", "name": "Payment Gateway" }],
  "actors": [{ "id": "customer", "name": "Customer" }],
  "edges": [{ "from": "orders", "to": "stripe", "kind": "call", "label": "charge" }],
  "services": [{ "id": "svc-orders", "name": "Order Service", "kind": "service", "components": ["orders"] }],
  "serviceEdges": [{ "from": "svc-orders", "to": "svc-bus", "label": "OrderPlaced" }],
  "flows": [
    {
      "id": "checkout",
      "name": "Checkout",
      "steps": [
        { "from": "customer", "to": "web", "label": "Place order" },
        { "from": "orders", "to": "web", "label": "order id", "reply": true }
      ]
    }
  ],
  "skipped": [{ "diagram": "Service Topology", "reason": "one deployable" }]
}
```

- `layers` run top to bottom: the layer that depends on the others comes first.
- `components[].paths` are globs for the source a component covers. They are how a file maps to a block, and what the staleness check compares against. Every component has at least one.
- `responsibility` is one line, shown on hover. `responsibilities` is the short list a **Component Diagram** prints in the box; leave it out and that diagram is not drawn.
- `edges[].kind` is `call` (solid), `event` (dashed), or `data` (dotted, for a store). An edge may run between components, externals, and actors.
- `actors` are people or systems that use this one. They appear in the **Context Diagram** and as lifelines in **Sequence Diagrams**.
- `services` and `serviceEdges` feed the **Service Topology**: `kind` is `gateway`, `service`, `bus`, `store`, or `external`. Leave them out when there is one deployable.
- `flows` feed one **Sequence Diagram** each. Every `from` and `to` is a component, external, or actor ID. `reply: true` draws a dashed return arrow.
- `skipped` names each Architecture Diagram not drawn, and why. The page lists them under the tabs.

## Delta

A proposed change, as changes against the model. Anything the delta does not mention is untouched.

```json
{
  "layers": [{ "id": "cache", "name": "Cache Layer", "state": "added", "before": "data", "note": "Read-through cache" }],
  "components": [
    { "id": "refunds", "name": "Refund Service", "layer": "domain", "state": "added", "paths": ["services/refunds/**"], "note": "Owns refund rules" },
    { "id": "payments", "state": "modified", "note": "Exposes refund()" },
    { "id": "mobile", "state": "removed", "note": "Retired" }
  ],
  "edges": [
    { "from": "refunds", "to": "payments", "kind": "call", "state": "added" },
    { "from": "mobile", "to": "gateway", "state": "removed" }
  ]
}
```

- `state` is `added`, `modified`, or `removed`.
- An added layer goes above the layer named in `before`, or at the bottom when `before` is absent.
- An added component needs the same fields as a model component. A modified one needs only `id` plus what changed; a changed `layer` moves it.
- `note` says what changes, in a few words. It shows on hover and in the page's change list.
- Mark an existing external as changed by listing it under `components` with its own `id`. Add a new external the same way, with `"external": true` and no `layer`.

## Issues

```json
[
  { "id": "1", "title": "Prefactor: extract payment client", "kind": "prefactor", "blockedBy": [], "touches": ["payments"] },
  { "id": "2", "title": "Refund a whole order from the web", "blockedBy": ["1"], "touches": ["web", "gateway", "refunds", "payments", "paydb"] }
]
```

- `id` is the draft number while Issues are being approved, and the tracker's identifier once they are published.
- `blockedBy` lists Issue IDs. The page derives each Issue's **Dependency wave** from it.
- `touches` lists every component and external ID the Issue changes, including ones the delta adds. It drives the coloured lines and the layers-crossed badge.
- `kind` is `slice` (the default), `prefactor`, or `refactor-batch` (an expand, migrate, or contract step of a wide refactor). Only a `slice` that touches a single layer gets flagged **horizontal**.
