// Runs the whole sync-shipped script against a fake `gh` and `git` (see
// sync-shipped-fake.mjs), and checks its report and the commands it sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../skills/engineering/sync-shipped/scripts/sync-shipped.mjs", import.meta.url));
const preload = new URL("./sync-shipped-fake.mjs", import.meta.url).href;

// The default repo, commits as [sha, parents, unix time]:
//
//   base -- squash -- merge -- rebase1 -- rebase2 -- direct -- tip   main
//        \-- side ---/                                    \-- stray  not on main
//
// v1.0.0 tags `merge`, v1.1.0-rc.1 `rebase2`, v1.1.0 `direct`; `tip` is in no
// release.
const DAY = 86_400;
const DEFAULTS = {
  main: "tip",
  commits: [
    ["base", [], 1 * DAY],
    ["side", ["base"], 2 * DAY],
    ["squash", ["base"], 3 * DAY],
    ["merge", ["squash", "side"], 4 * DAY],
    ["rebase1", ["merge"], 5 * DAY],
    ["rebase2", ["rebase1"], 6 * DAY],
    ["direct", ["rebase2"], 7 * DAY],
    ["tip", ["direct"], 9 * DAY],
  ],
  tags: [
    { name: "v1.0.0", commit: "merge", at: 4 * DAY },
    { name: "v1.1.0-rc.1", commit: "rebase2", at: 6 * DAY },
    { name: "v1.1.0", commit: "direct", at: 8 * DAY },
  ],
  releases: [],
  elsewhere: {},
  labels: ["idea", "idea:development", "idea:done", "idea:shipped", "shipped"],
  issues: [],
  prs: [],
  ran: [],
};
const day = (n) => new Date(n * DAY * 1000).toISOString();
const release = (tagName, at, isDraft = false) => ({ tagName, publishedAt: day(at), isDraft });
const closed = (number, over = {}) => ({ number, state: "CLOSED", ...over });
const idea = (number, status, linked, over = {}) => ({
  number,
  title: `Idea ${number}`,
  labels: ["idea", `idea:${status}`],
  body: `Score: 0\nLinked: ${linked}\n\nWhat it is.`,
  ...over,
});

const WRITES = /^gh (issue (edit|close|reopen|comment)|label create)/;

// Stand-in program files named `gh` and `git` in `dir`, for the script to
// find: the fake answers in their place.
const programs = (dir, names = ["gh", "git"]) => {
  mkdirSync(dir, { recursive: true });
  for (const name of names) {
    const file = join(dir, process.platform === "win32" ? `${name}.exe` : name);
    writeFileSync(file, "");
    chmodSync(file, 0o755);
  }
  return dir;
};

function world(t, state, { trackerDoc } = {}) {
  const root = mkdtempSync(join(tmpdir(), "sync-shipped-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = programs(join(root, "bin"));
  const file = join(root, "state.json");
  writeFileSync(file, JSON.stringify({ ...DEFAULTS, root, ...state }));
  if (trackerDoc !== undefined) {
    mkdirSync(join(root, "docs/agents"), { recursive: true });
    writeFileSync(join(root, "docs/agents/issue-tracker.md"), trackerDoc);
  }
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  // `path` is the PATH the script gets, `cwd` the folder it runs in.
  const execIn = ({ path = bin, cwd = root }, ...args) => {
    const before = read().ran.length;
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== "PATH"));
    const result = spawnSync(process.execPath, ["--import", preload, script, ...args], { cwd, encoding: "utf8", env: { ...env, PATH: path, SYNC_SHIPPED_FAKE: file } });
    return { ...result, writes: read().ran.slice(before).map((argv) => argv.join(" ")).filter((line) => WRITES.test(line)) };
  };
  const exec = (...args) => execIn({}, ...args);
  return {
    root,
    bin,
    execIn,
    // Each program the script started, as it named it.
    spawned: () => read().spawned ?? [],
    exec,
    labels: (number) => read().issues.find((issue) => issue.number === number).labels ?? [],
    // The report, with each list as short lines.
    sync: (...args) => {
      const result = exec("--json", ...args);
      assert.notEqual(result.stdout, "", result.stderr);
      const report = JSON.parse(result.stdout);
      const short = (items, detail) => items.map((item) => `#${item.number} ${detail(item)}`);
      return {
        status: result.status,
        stderr: result.stderr,
        writes: result.writes,
        changes: short(report.changes, (one) => `${one.from ?? "closed"} > ${one.to} ${one.release ?? "-"}`),
        untraced: short(report.untraced, (one) => one.why),
        contradictions: short(report.contradictions, (one) => one.why),
        failed: short(report.failed, (one) => one.error),
      };
    },
  };
}

test("an Issue is shipped in the earliest release that holds what landed, however it was merged", (t) => {
  const { sync, labels } = world(t, {
    issues: [closed(1), closed(2), closed(3), closed(4, { closer: { commit: "direct" } }), closed(5), closed(6)],
    prs: [
      { number: 11, commit: "merge", closes: [1] },
      { number: 12, commit: "squash", body: "Fixes #2" },
      { number: 13, commit: "rebase2", title: "Work (closes #3)" },
      { number: 15, commit: "tip", closes: [5] },
      { number: 16, commit: "stray", closes: [6] },
    ],
  });
  const report = sync();

  assert.deepEqual(report.changes, ["#1 closed > shipped v1.0.0", "#2 closed > shipped v1.0.0", "#3 closed > shipped v1.1.0-rc.1", "#4 closed > shipped v1.1.0"]);
  assert.deepEqual([report.untraced, report.failed], [[], []]);
  assert.deepEqual(report.contradictions, ["#6 it is closed, but the work of #6 isn't on the default branch"]);
  assert.deepEqual(report.writes, [1, 2, 3, 4].map((n) => `gh issue edit ${n} --add-label shipped`));
  assert.deepEqual([labels(4), labels(5)], [["shipped"], []]);
  assert.equal(report.status, 0);
});

test("published releases count over plain tags: pre-releases yes, drafts no", (t) => {
  const issues = [closed(1), closed(2)];
  const prs = [
    { number: 11, commit: "merge", closes: [1] },
    { number: 12, commit: "direct", closes: [2] },
  ];
  const published = world(t, { issues, prs, releases: [release("v1.1.0", 8, true), release("v1.1.0-rc.1", 6)] }).sync();
  const drafts = world(t, { issues, prs, releases: [release("v1.1.0", 8, true)] }).sync();

  assert.deepEqual(published.changes, ["#1 closed > shipped v1.1.0-rc.1"]);
  // Nothing published, so the version tags count.
  assert.deepEqual(drafts.changes, ["#1 closed > shipped v1.0.0", "#2 closed > shipped v1.1.0"]);
});

test("a tag that is no version is no release", (t) => {
  const { sync } = world(t, {
    tags: [{ name: "nightly", commit: "tip", at: 1 }, { name: "v4", commit: "tip", at: 1 }, { name: "app@2.0.1", commit: "merge", at: 5 }],
    issues: [closed(1), closed(2)],
    prs: [{ number: 11, commit: "merge", closes: [1] }, { number: 12, commit: "tip", closes: [2] }],
  });

  assert.deepEqual(sync().changes, ["#1 closed > shipped app@2.0.1"]);
});

test("with no releases at all, merged Ideas stop at done", (t) => {
  const { sync } = world(t, {
    tags: [],
    issues: [idea(1, "development", "#2"), closed(2), idea(3, "done", "#2", { state: "CLOSED" })],
    prs: [{ number: 11, commit: "merge", closes: [2] }],
  });
  const report = sync();

  assert.deepEqual(report.changes, ["#1 development > done -"]);
  assert.deepEqual([report.untraced, report.contradictions], [[], []]);
  assert.deepEqual(report.writes, ["gh issue close 1 --reason completed", "gh issue edit 1 --remove-label idea:development --add-label idea:done"]);
});

test("a uat Idea whose work merged moves to done; one whose pull request is still open waits", (t) => {
  const { sync } = world(t, {
    tags: [],
    issues: [idea(1, "uat", "#2"), closed(2), idea(3, "uat", "#4"), { number: 4 }],
    prs: [{ number: 11, commit: "merge", closes: [2] }],
  });
  const report = sync();

  assert.deepEqual(report.changes, ["#1 uat > done -"]);
  assert.deepEqual([report.untraced, report.contradictions], [[], []]);
  assert.deepEqual(report.writes, ["gh issue close 1 --reason completed", "gh issue edit 1 --remove-label idea:uat --add-label idea:done"]);
});

test("an Idea goes from development to shipped in one run, in the release that holds all of it", (t) => {
  const { sync } = world(t, {
    issues: [idea(1, "development", "#2, #3"), closed(2), closed(3), idea(4, "development", "#2, #5"), { number: 5 }],
    prs: [{ number: 11, commit: "squash", closes: [2] }, { number: 12, commit: "direct", closes: [3] }],
  });

  assert.deepEqual(sync().changes, ["#1 development > shipped v1.1.0", "#2 closed > shipped v1.0.0", "#3 closed > shipped v1.1.0"]);
});

test("a spec stands for its Tickets: sub-issues, `Part of #n` and `## Parent`", (t) => {
  const tickets = [closed(11), closed(12, { body: "Part of #10" }), closed(13, { body: "## Parent\n\nSpec: it #10 (Idea #1)\n\n## What\n\n#99" })];
  const prs = [{ number: 21, commit: "squash", closes: [11] }, { number: 22, commit: "merge", closes: [12] }];
  const spec = closed(10, { title: "Spec: it", children: [11] });
  const some = world(t, { issues: [idea(1, "development", "#10"), spec, ...tickets], prs: [...prs, { number: 23, commit: "tip", closes: [13] }] }).sync();
  const all = world(t, { issues: [idea(1, "development", "#10"), spec, ...tickets], prs: [...prs, { number: 23, commit: "direct", closes: [13] }] }).sync();

  assert.deepEqual(some.changes, ["#1 development > done -", "#11 closed > shipped v1.0.0", "#12 closed > shipped v1.0.0"]);
  assert.deepEqual(all.changes, ["#1 development > shipped v1.1.0", "#10 closed > shipped v1.1.0", "#11 closed > shipped v1.0.0", "#12 closed > shipped v1.0.0", "#13 closed > shipped v1.1.0"]);
});

test("a spec left open after its Tickets merged is reported, and never closed", (t) => {
  const { sync } = world(t, {
    issues: [idea(1, "development", "#10"), { number: 10 }, closed(11, { body: "Part of #10", labels: ["shipped"] })],
    prs: [{ number: 21, commit: "merge", closes: [11] }],
  });
  const report = sync();

  assert.deepEqual(report.contradictions, ["#1 #10 is still open, though all its tickets are merged"]);
  assert.deepEqual(report.writes, []);
});

test("an Issue closed as not planned never ships and never holds an Idea back", (t) => {
  const dropped = { stateReason: "NOT_PLANNED" };
  const { sync } = world(t, {
    issues: [idea(1, "development", "#2, #3"), closed(2), closed(3, dropped), idea(4, "development", "#3"), closed(5, { ...dropped, labels: ["shipped"] })],
    prs: [{ number: 11, commit: "merge", closes: [2, 3] }],
  });
  const report = sync();

  assert.deepEqual(report.changes, ["#1 development > shipped v1.0.0", "#2 closed > shipped v1.0.0"]);
  assert.deepEqual(report.untraced, ["#4 everything it links was closed without being built"]);
  assert.deepEqual(report.contradictions, ["#5 it was closed without being built, but labelled shipped"]);
});

test("an Idea that links nothing is judged by what closed it", (t) => {
  const { sync } = world(t, {
    issues: [idea(1, "development", "none", { state: "CLOSED" }), idea(2, "done", "none", { state: "CLOSED", closer: { commit: "direct" } }), idea(3, "development", "none"), idea(4, "done", "none", { state: "CLOSED" })],
    prs: [{ number: 11, commit: "tip", closes: [1] }],
  });
  const report = sync();

  assert.deepEqual(report.changes, ["#1 development > done -", "#2 done > shipped v1.1.0"]);
  assert.deepEqual(report.untraced, ["#4 no merged pull request or commit closes #4"]);
  assert.deepEqual(report.contradictions, []);
});

test("what can't be traced is listed, not guessed", (t) => {
  const { sync } = world(t, {
    issues: [idea(1, "development", "#2, #3, #4"), closed(2), closed(3), closed(4), idea(5, "development", "#99")],
    prs: [
      { number: 11, commit: "merge", closes: [2] },
      // A number in another repo, and a mention that closes nothing.
      { number: 12, commit: "merge", closes: [{ number: 3, repository: { nameWithOwner: "acme/other" } }], body: "See #4, prefixes #4" },
    ],
  });
  const report = sync();

  assert.deepEqual(report.changes, ["#2 closed > shipped v1.0.0"]);
  assert.deepEqual(report.untraced, [
    "#1 no merged pull request or commit closes #3, #4",
    "#3 no merged pull request or commit closes #3",
    "#4 no merged pull request or commit closes #4",
    "#5 #99 is not an Issue in this repo",
  ]);
  assert.equal(report.status, 0);
});

test("a status the evidence contradicts is reported and left alone", (t) => {
  const { sync } = world(t, {
    issues: [
      idea(1, "has-tickets", "#10"),
      idea(2, "done", "#11", { state: "CLOSED" }),
      idea(3, "done", "#12", { state: "CLOSED" }),
      idea(4, "shipped", "#13", { state: "CLOSED" }),
      idea(5, "development", "#10", { labels: ["idea", "idea:development", "idea:has-tickets"] }),
      closed(10, { labels: ["shipped"] }),
      { number: 11 },
      closed(12),
      closed(13),
      { number: 14, labels: ["shipped"] },
      closed(15, { labels: ["shipped"] }),
      // Not wrong: merged away, rejected, still being groomed.
      idea(6, "", "none", { state: "CLOSED", labels: ["idea"] }),
      idea(7, "rejected", "none", { state: "CLOSED", stateReason: "NOT_PLANNED" }),
      idea(8, "grooming", "none"),
    ],
    prs: [
      { number: 21, commit: "merge", closes: [10] },
      { number: 22, commit: "stray", closes: [12] },
      { number: 23, commit: "tip", closes: [13, 15] },
    ],
  });
  const report = sync();

  assert.deepEqual(report.contradictions, [
    "#1 it is has-tickets, but its work is merged",
    "#2 it is done, but #11 is still open",
    "#3 it is done, but the work of #12 isn't on the default branch",
    "#4 it is shipped, but its work is in no release",
    "#5 it carries more than one status: has-tickets, development",
    "#12 it is closed, but the work of #12 isn't on the default branch",
    "#14 it is open, but labelled shipped",
    "#15 it is labelled shipped, but its work is in no release",
  ]);
  assert.deepEqual([report.changes, report.untraced, report.writes], [[], [], []]);
});

test("the newest work decides, so an Issue reopened after a released fix doesn't ship on it", (t) => {
  const old = { commit: "squash", mergedAt: day(3) };
  const { sync } = world(t, {
    issues: [
      closed(1, { reopenedAt: day(8), closer: { commit: "tip", at: day(9) } }),
      closed(2),
      closed(3, { reopenedAt: day(8) }),
      closed(4, { reopenedAt: day(1) }),
    ],
    prs: [
      { number: 11, ...old, closes: [1, 2, 3, 4] },
      { number: 12, commit: "stray", mergedAt: day(9), closes: [2] },
    ],
  });
  const report = sync();

  assert.deepEqual(report.changes, ["#4 closed > shipped v1.0.0"]);
  assert.deepEqual(report.contradictions, ["#2 it is closed, but the work of #2 isn't on the default branch"]);
  assert.deepEqual(report.untraced, ["#3 no merged pull request or commit closes #3"]);
});

test("GitHub's own record of the closing pull request counts, when it is this repo's", (t) => {
  const { sync } = world(t, {
    issues: [closed(1, { closer: { pr: 11 } }), closed(2, { closer: { pr: 11, repo: "acme/other" } })],
    prs: [{ number: 11, commit: "merge" }],
  });
  const report = sync();

  assert.deepEqual(report.changes, ["#1 closed > shipped v1.0.0"]);
  assert.deepEqual(report.untraced, ["#2 no merged pull request or commit closes #2"]);
});

test("another repo's Issue, and text in an HTML comment, are never taken for this repo's", (t) => {
  const { sync } = world(t, {
    issues: [idea(1, "development", "acme/other#2"), closed(2), closed(3), idea(4, "development", "acme/app#2")],
    prs: [{ number: 11, commit: "merge", closes: [2], body: "<!-- for example\nCloses #3 -->" }],
  });
  const report = sync();

  assert.deepEqual(report.changes, ["#2 closed > shipped v1.0.0", "#4 development > shipped v1.0.0"]);
  assert.deepEqual(report.untraced, ["#1 acme/other#2 is not an Issue in this repo", "#3 no merged pull request or commit closes #3"]);
});

test("an Issue with sub-issues and work of its own needs both released", (t) => {
  const { sync } = world(t, {
    issues: [closed(1, { children: [2] }), closed(2)],
    prs: [{ number: 11, commit: "tip", closes: [1] }, { number: 12, commit: "merge", closes: [2] }],
  });

  assert.deepEqual(sync().changes, ["#2 closed > shipped v1.0.0"]);
});

test("an Idea whose issue was closed as not planned is reported, though its work merged", (t) => {
  const { sync } = world(t, {
    issues: [idea(1, "development", "#2", { state: "CLOSED", stateReason: "NOT_PLANNED" }), closed(2, { labels: ["shipped"] })],
    prs: [{ number: 11, commit: "merge", closes: [2] }],
  });
  const report = sync();

  assert.deepEqual(report.contradictions, ["#1 it is development, but its issue was closed as not planned"]);
  assert.deepEqual(report.writes, []);
});

test("one Idea by id touches only that Idea, and says what it waits for", (t) => {
  const { sync, exec } = world(t, {
    issues: [idea(1, "development", "#2"), closed(2), idea(3, "development", "#2"), idea(4, "development", "#5"), { number: 5 }],
    prs: [{ number: 11, commit: "merge", closes: [2] }],
  });

  assert.deepEqual(sync("1").changes, ["#1 development > shipped v1.0.0"]);
  assert.match(exec("4").stdout, /#5 is still open/);
  assert.equal(exec("2").status, 1);
  assert.match(exec("2").stderr, /#2 is not an Idea/);
});

const pending = {
  labels: ["idea", "idea:development"],
  issues: [idea(1, "development", "#2"), closed(2)],
  prs: [{ number: 11, commit: "merge", closes: [2] }],
};

test("preview reports the same changes and writes nothing, labels included", (t) => {
  const report = world(t, pending).sync("--preview");

  assert.deepEqual(report.changes, ["#1 development > shipped v1.0.0", "#2 closed > shipped v1.0.0"]);
  assert.deepEqual(report.writes, []);
});

test("a run creates the missing labels first, and a second run changes nothing", (t) => {
  const { sync } = world(t, pending);

  assert.deepEqual(sync().writes, [
    "gh label create idea:shipped --description Idea Backlog",
    "gh label create shipped --description Its merged work is in a release",
    "gh issue close 1 --reason completed",
    "gh issue edit 1 --remove-label idea:development --add-label idea:shipped",
    "gh issue edit 2 --add-label shipped",
  ]);
  const second = sync();
  assert.deepEqual([second.changes, second.writes, second.untraced, second.contradictions], [[], [], [], []]);
});

test("a failed write is reported, the rest carry on, and the run exits 1", (t) => {
  const { sync, labels } = world(t, {
    issues: [closed(1), closed(2)],
    prs: [{ number: 11, commit: "merge", closes: [1, 2] }],
    fail: [["issue", "edit", "1"]],
  });
  const report = sync();

  assert.deepEqual(report.failed, ["#1 HTTP 403: no"]);
  assert.deepEqual(report.changes, ["#2 closed > shipped v1.0.0"]);
  assert.deepEqual(labels(2), ["shipped"]);
  assert.equal(report.status, 1);
});

test("a shallow clone, or a tracker that can't be read, is reported and nothing is judged", (t) => {
  const shallow = world(t, { ...pending, shallow: true }).exec("--json");
  const offline = world(t, { ...pending, fail: [["api"]] }).exec("--json");

  assert.deepEqual([shallow.status, shallow.stdout, shallow.writes], [1, "", []]);
  assert.match(shallow.stderr, /shallow/);
  assert.deepEqual([offline.status, offline.stdout, offline.writes], [1, "", []]);
  assert.match(offline.stderr, /HTTP 403/);
});

test("a published release whose tag this clone lacks is named, and shipped work isn't doubted", (t) => {
  const report = world(t, {
    issues: [closed(1, { labels: ["shipped"] })],
    prs: [{ number: 11, commit: "tip", closes: [1] }],
    releases: [release("v2.0.0", 10)],
  }).sync();

  assert.match(report.stderr, /v2\.0\.0.*git fetch --tags/);
  assert.deepEqual([report.changes, report.contradictions], [[], []]);
});

test("a tracker longer than one page is read to the end", (t) => {
  const { sync } = world(t, {
    pageSize: 2,
    issues: [closed(1), closed(2), closed(3), closed(4), closed(5)],
    prs: [1, 2, 3, 4, 5].map((n) => ({ number: 10 + n, commit: "merge", closes: [n] })),
  });

  assert.equal(sync().changes.length, 5);
});

test("the readable report names each change and the release it is in", (t) => {
  const { exec } = world(t, pending);

  assert.equal(exec("--preview").stdout, "Would change (2)\n  Idea #1 Idea 1: development → shipped (v1.0.0)\n  Issue #2 Issue 2: shipped (v1.0.0)\n\n");
  exec();
  assert.equal(exec().stdout, "Nothing to change.\n");
  assert.equal(exec("--write").status, 1);
});

// ---------------------------------------------------------------- A separate releases repo

const trackerDoc = "## Conventions\n\n- **Releases repo**: `acme/app-releases`. This project publishes its releases there, not in this repo.\n";

test("with a releases repo, work is in the earliest release published after it merged", (t) => {
  const { sync } = world(
    t,
    {
      issues: [closed(1), closed(2), closed(3)],
      prs: [
        { number: 11, commit: "squash", mergedAt: day(3), closes: [1] },
        { number: 12, commit: "rebase2", mergedAt: day(6), closes: [2] },
        { number: 13, commit: "tip", mergedAt: day(9), closes: [3] },
      ],
      elsewhere: { "acme/app-releases": [release("2.1", 8), release("2.1-beta", 7), release("2.0", 5), release("3.0", 20, true)] },
    },
    { trackerDoc },
  );

  assert.deepEqual(sync().changes, ["#1 closed > shipped 2.0", "#2 closed > shipped 2.1-beta"]);
});

test("with a releases repo, work merged into another branch counts from when that branch landed", (t) => {
  const { sync } = world(
    t,
    {
      // `side` was merged on day 2, and reached main in `merge` on day 4.
      issues: [closed(1)],
      prs: [{ number: 11, commit: "side", mergedAt: day(2), closes: [1] }],
      elsewhere: { "acme/app-releases": [release("2.0", 3), release("2.1", 5)] },
    },
    { trackerDoc },
  );

  assert.deepEqual(sync().changes, ["#1 closed > shipped 2.1"]);
});

test("a releases repo that can't be read is reported, and nothing is written", (t) => {
  const result = world(t, pending, { trackerDoc }).exec("--json");

  assert.deepEqual([result.status, result.stdout, result.writes], [1, "", []]);
  assert.match(result.stderr, /HTTP 404/);
});

test("the template's own placeholder names no releases repo", (t) => {
  const report = world(t, pending, { trackerDoc: "- **Releases repo**: `<owner>/<repo>`. This project publishes its releases there.\n" }).sync();

  assert.equal(report.changes[0], "#1 development > shipped v1.0.0");
});

test("gh and git are started by their full path from PATH, never from the folder it runs in", (t) => {
  const { root, bin, execIn, spawned } = world(t, { issues: [closed(1)], prs: [{ number: 11, commit: "merge", closes: [1] }] });
  // The checked project carries programs of the same names, and PATH also
  // names folders by relative paths, which would lead into it.
  const project = programs(join(root, "project"));
  const empty = join(root, "empty");
  mkdirSync(empty);

  assert.equal(execIn({ cwd: project, path: [".", "project", bin].join(delimiter) }, "--preview").status, 0);
  const started = new Set(spawned());
  assert.deepEqual(
    [...started].sort(),
    ["gh", "git"].map((name) => join(bin, process.platform === "win32" ? `${name}.exe` : name)),
  );

  // With none on PATH it stops, and the project's own are never tried.
  const before = spawned().length;
  const missing = execIn({ cwd: project, path: [".", empty].join(delimiter) }, "--preview");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /no (gh|git) program on PATH/);
  assert.equal(spawned().length, before);
});
