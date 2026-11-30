// Tests the pure core of the architecture-visuals template: the script tagged
// id="arch-core" inside template.html, loaded the way a browser would load it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const templatePath = new URL(
  "../../skills/engineering/architecture-visuals/template.html",
  import.meta.url,
);

function loadCore() {
  const html = readFileSync(templatePath, "utf8");
  const match = html.match(/<script id="arch-core">([\s\S]*?)<\/script>/);
  assert.ok(match, "template.html has a <script id=\"arch-core\"> block");
  const context = { globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(match[1], context);
  // Results cross from the vm realm; re-home them so strict deepEqual compares values.
  const core = {};
  for (const [name, fn] of Object.entries(context.ArchCore)) {
    core[name] = (...args) => structuredClone(fn(...args));
  }
  return core;
}

const core = loadCore();

test("waves: an Issue with no blockers sits in wave 1, each blocker pushes it one wave later", () => {
  const waves = core.computeWaves([
    { id: "1", blockedBy: [] },
    { id: "2", blockedBy: ["1"] },
    { id: "3", blockedBy: [] },
    { id: "4", blockedBy: ["2", "3"] },
  ]);
  assert.deepEqual(waves, { 1: 1, 2: 2, 3: 1, 4: 3 });
});

const model = {
  system: "Shop",
  layers: [
    { id: "ui", name: "Presentation" },
    { id: "app", name: "Application" },
    { id: "data", name: "Data Storage" },
  ],
  components: [
    { id: "web", name: "Web App", layer: "ui" },
    { id: "orders", name: "Order Service", layer: "app" },
    { id: "users", name: "User Service", layer: "app" },
    { id: "db", name: "Order DB", layer: "data" },
  ],
  externals: [{ id: "pay", name: "Payment Gateway" }],
  edges: [
    { from: "web", to: "orders", kind: "call" },
    { from: "orders", to: "db", kind: "data" },
  ],
};

test("merge: delta entries mark components, layers and edges; everything else is untouched", () => {
  const merged = core.merge(model, {
    layers: [{ id: "cache", name: "Cache", state: "added", before: "data" }],
    components: [
      { id: "redis", name: "Redis", layer: "cache", state: "added" },
      { id: "orders", state: "modified", note: "adds refunds" },
      { id: "users", state: "removed" },
    ],
    edges: [
      { from: "orders", to: "redis", kind: "data", state: "added" },
      { from: "orders", to: "db", state: "removed" },
    ],
  });
  assert.deepEqual(
    merged.layers.map((l) => [l.id, l.state]),
    [["ui", "untouched"], ["app", "untouched"], ["cache", "added"], ["data", "untouched"]],
  );
  const state = Object.fromEntries(merged.components.map((c) => [c.id, c.state]));
  assert.deepEqual(state, {
    web: "untouched", orders: "modified", users: "removed", db: "untouched", redis: "added",
  });
  assert.equal(merged.components.find((c) => c.id === "orders").note, "adds refunds");
  assert.equal(merged.components.find((c) => c.id === "orders").name, "Order Service");
  assert.deepEqual(
    merged.edges.map((e) => [e.from, e.to, e.state]),
    [["web", "orders", "untouched"], ["orders", "db", "removed"], ["orders", "redis", "added"]],
  );
});

test("merge: with no delta the model renders as-is, all untouched", () => {
  const merged = core.merge(model, undefined);
  assert.ok(merged.components.every((c) => c.state === "untouched"));
  assert.equal(merged.components.length, 4);
});

test("alignment: counts distinct layers an Issue touches, externals excluded, and flags single-layer slices as horizontal", () => {
  const merged = core.merge(model, {
    components: [{ id: "redis", name: "Redis", layer: "data", state: "added" }],
  });
  assert.deepEqual(
    core.alignment({ id: "1", touches: ["web", "orders", "db", "pay"] }, merged),
    { layersCrossed: 3, horizontal: false },
  );
  assert.deepEqual(
    core.alignment({ id: "2", touches: ["db", "redis"] }, merged),
    { layersCrossed: 1, horizontal: true },
  );
});

test("alignment: prefactors and wide-refactor batches are allowed to be horizontal", () => {
  const merged = core.merge(model);
  for (const kind of ["prefactor", "refactor-batch"]) {
    assert.deepEqual(
      core.alignment({ id: "3", kind, touches: ["orders", "users"] }, merged),
      { layersCrossed: 1, horizontal: false },
    );
  }
});

test("validate: a well-formed board has no problems", () => {
  assert.deepEqual(
    core.validate({
      view: "board",
      model,
      delta: { components: [{ id: "orders", state: "modified" }] },
      issues: [
        { id: "1", title: "A", touches: ["web", "orders"], blockedBy: [] },
        { id: "2", title: "B", touches: ["db"], blockedBy: ["1"] },
      ],
    }),
    [],
  );
});

test("validate: names every dangling reference, duplicate id and blocking cycle", () => {
  const problems = core.validate({
    view: "board",
    model: {
      ...model,
      components: [...model.components, { id: "web", name: "Dup", layer: "nope" }],
      edges: [{ from: "web", to: "ghost" }],
    },
    delta: { components: [{ id: "phantom", state: "modified" }] },
    issues: [
      { id: "1", title: "A", touches: ["missing"], blockedBy: ["2"] },
      { id: "2", title: "B", touches: ["db"], blockedBy: ["1", "9"] },
    ],
  });
  for (const needle of [
    "Duplicate id \"web\"",
    "Component \"web\" is in unknown layer \"nope\"",
    "Edge web -> ghost: unknown \"ghost\"",
    "Delta modifies unknown \"phantom\"",
    "Issue 1 touches unknown \"missing\"",
    "Issue 2 is blocked by unknown Issue \"9\"",
    "Blocking cycle",
  ]) {
    assert.ok(problems.some((p) => p.includes(needle)), `expected a problem mentioning ${needle}; got ${JSON.stringify(problems)}`);
  }
});

function overlaps(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

test("layout: bands stack top to bottom, each component sits inside its band, nothing overlaps, externals sit right of the stack", () => {
  const many = {
    ...model,
    components: [
      ...model.components,
      ...Array.from({ length: 9 }, (_, i) => ({ id: `svc${i}`, name: `Service ${i}`, layer: "app" })),
    ],
  };
  const merged = core.merge(many);
  const layout = core.layoutLayerStack(merged, 960);
  const bands = merged.layers.map((l) => layout.bands[l.id]);
  for (let i = 1; i < bands.length; i++) assert.ok(bands[i].y >= bands[i - 1].y + bands[i - 1].h);
  for (const c of merged.components) {
    const box = layout.boxes[c.id];
    const band = layout.bands[c.layer];
    assert.ok(box.x >= band.x && box.x + box.w <= band.x + band.w, `${c.id} inside band horizontally`);
    assert.ok(box.y >= band.y && box.y + box.h <= band.y + band.h, `${c.id} inside band vertically`);
  }
  const all = Object.values(layout.boxes);
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) assert.ok(!overlaps(all[i], all[j]), "boxes do not overlap");
  const stackRight = Math.max(...bands.map((b) => b.x + b.w));
  assert.ok(layout.boxes.pay.x > stackRight, "external sits right of the stack");
  assert.ok(layout.width <= 960 && layout.height >= Math.max(...all.map((b) => b.y + b.h)));
});

test("validate: layers and nodes are separate namespaces; a layer is not something an edge or Issue can touch", () => {
  const problems = core.validate({
    view: "board",
    model: {
      ...model,
      layers: [...model.layers, { id: "orders-layer", name: "X" }],
      components: [...model.components, { id: "loose", name: "No layer" }],
    },
    delta: {
      layers: [{ id: "orders", name: "Same id as a component", state: "added" }],
      edges: [{ from: "web", to: "db", state: "removed" }],
    },
    issues: [{ id: "1", title: "A", touches: ["orders-layer"], blockedBy: [] }],
  });
  assert.ok(!problems.some((p) => p.includes("Duplicate id \"orders\"")), JSON.stringify(problems));
  for (const needle of [
    "Issue 1 touches unknown \"orders-layer\"",
    "Component \"loose\" has no layer",
    "Delta removes edge web -> db, which the model does not have",
  ]) {
    assert.ok(problems.some((p) => p.includes(needle)), `expected ${needle}; got ${JSON.stringify(problems)}`);
  }
});
