#!/usr/bin/env node
// Moves Ideas to `done` or `shipped`, and labels closed Issues `shipped`, from
// the evidence on GitHub and in git. It never guesses: what it can't trace to
// a commit, and what contradicts its status, it reports and leaves alone.
//
//   node sync-shipped.mjs [<idea id>] [--preview] [--json]
//
// Needs `gh` (signed in), `git`, and a clone with full history and tags. Exits
// 1 when it can't read what it judges by, or when a write failed.
import { spawnSync } from "node:child_process";
import { accessSync, constants, readFileSync, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

const USAGE = "usage: sync-shipped [<idea id>] [--preview] [--json]";
const TRACKER_DOC = "docs/agents/issue-tracker.md";
const EARLY = ["new", "planning", "grooming", "has-spec", "has-tickets"];
// Built but not merged: still being written, or waiting on the user (`uat`).
const BUILDING = ["development", "uat"];
const STATUSES = [...EARLY, ...BUILDING, "done", "shipped", "rejected"];
const DROPPED = ["NOT_PLANNED", "DUPLICATE"];

class Stop extends Error {}

// ---------------------------------------------------------------- Reading

// A program's full path, from PATH alone; null when it isn't there. By its
// bare name Windows would look in the current folder first, which is the
// checked project's, so a `gh.exe` committed there would run instead.
const found = new Map();
const programOf = (name) => {
  if (!found.has(name)) {
    const isProgram = (file) => {
      try {
        if (process.platform !== "win32") accessSync(file, constants.X_OK);
        return statSync(file).isFile();
      } catch {
        return false;
      }
    };
    const dirs = (process.env.PATH ?? "").split(delimiter).map((dir) => dir.replace(/^"(.*)"$/, "$1")).filter(isAbsolute);
    const file = process.platform === "win32" ? `${name}.exe` : name;
    found.set(name, dirs.map((dir) => join(dir, file)).find(isProgram) ?? null);
  }
  return found.get(name);
};

const tryRun = (command, ...args) => {
  const program = programOf(command);
  if (program === null) return { ok: false, out: "", error: `there is no ${command} program on PATH` };
  const result = spawnSync(program, args, { encoding: "utf8", maxBuffer: 1024 * 1024 * 1024, windowsHide: true });
  const error = result.error?.message ?? result.stderr?.trim().split(/\r?\n/)[0];
  return { ok: result.status === 0, out: result.stdout ?? "", error: error || `${command} exited with ${result.status}` };
};

const run = (command, ...args) => {
  const result = tryRun(command, ...args);
  if (!result.ok) throw new Stop(`${command} ${args.slice(0, 2).join(" ")}: ${result.error}`);
  return result.out;
};

const lines = (text) => text.split(/\r?\n/).filter(Boolean);
const withoutComments = (text) => (text ?? "").replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, "");

// The Issues a text names: a number for one in this repo, and the text as it
// stands (`owner/name#n`) for one in another.
const refsIn = (text, repo) =>
  [...text.matchAll(/([\w.-]+\/[\w.-]+)?#(\d+)/g)].map(([whole, owner, number]) => (owner === undefined || owner === repo ? Number(number) : whole));

// Every node of a repository connection, page by page.
function readAll(repo, connection, fields) {
  const query = `query($owner: String!, $name: String!, $cursor: String) { repository(owner: $owner, name: $name) { ${connection.replace(")", ", first: 100, after: $cursor)")} { pageInfo { hasNextPage endCursor } nodes { ${fields} } } } }`;
  const key = connection.slice(0, connection.indexOf("("));
  const [owner, name] = repo.split("/");
  const nodes = [];
  let cursor = null;
  do {
    const page = ["-f", `query=${query}`, "-f", `owner=${owner}`, "-f", `name=${name}`, ...(cursor === null ? [] : ["-f", `cursor=${cursor}`])];
    const found = JSON.parse(run("gh", "api", "graphql", ...page)).data.repository[key];
    nodes.push(...found.nodes);
    cursor = found.pageInfo.hasNextPage ? found.pageInfo.endCursor : null;
  } while (cursor !== null);
  return nodes;
}

// Merged pull requests, each with the Issues it closes: GitHub's closing
// references, and Closes, Fixes or Resolves in its title or body.
const readPrs = (repo) =>
  readAll(
    repo,
    "pullRequests(states: MERGED)",
    "number title body mergedAt mergeCommit { oid } closingIssuesReferences(first: 50) { nodes { number repository { nameWithOwner } } }",
  ).map((pr) => ({
    number: pr.number,
    commit: pr.mergeCommit?.oid ?? null,
    at: Date.parse(pr.mergedAt),
    closes: new Set([
      ...pr.closingIssuesReferences.nodes.filter((one) => one.repository.nameWithOwner === repo).map((one) => one.number),
      ...[...`${pr.title}\n${withoutComments(pr.body)}`.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#(\d+)/gi)].map((match) => Number(match[1])),
    ]),
  }));

// The parents a body names: `Part of #n`, or a `## Parent` section.
const parentsIn = (body, repo) => [
  ...[...body.matchAll(/^Part of #(\d+)/gm)].map((match) => Number(match[1])),
  ...refsIn(body.match(/^##\s+Parent[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/im)?.[1] ?? "", repo),
];

const readIssues = (repo) =>
  new Map(
    readAll(
      repo,
      "issues(orderBy: {field: CREATED_AT, direction: ASC})",
      "number title body state stateReason labels(first: 100) { nodes { name } } subIssues(first: 100) { nodes { number repository { nameWithOwner } } } timelineItems(itemTypes: [CLOSED_EVENT, REOPENED_EVENT], last: 2) { nodes { __typename ... on ReopenedEvent { createdAt } ... on ClosedEvent { createdAt closer { __typename ... on Commit { oid repository { nameWithOwner } } ... on PullRequest { number repository { nameWithOwner } } } } } }",
    ).map((raw) => {
      const body = withoutComments(raw.body);
      const labels = raw.labels.nodes.map((label) => label.name);
      const closed = raw.timelineItems.nodes.findLast((event) => event.__typename === "ClosedEvent");
      const reopened = raw.timelineItems.nodes.findLast((event) => event.__typename === "ReopenedEvent");
      const issue = {
        number: raw.number,
        title: raw.title,
        isIdea: labels.includes("idea"),
        isOpen: raw.state === "OPEN",
        isDropped: raw.state !== "OPEN" && DROPPED.includes(raw.stateReason),
        isLabelled: labels.includes("shipped"),
        statuses: STATUSES.filter((status) => labels.includes(`idea:${status}`)),
        linked: [...new Set(refsIn(body.match(/^Linked:(.*)$/m)?.[1] ?? "", repo))],
        children: raw.subIssues.nodes.filter((one) => one.repository.nameWithOwner === repo).map((one) => one.number),
        parents: parentsIn(body, repo),
        reopenedAt: reopened === undefined ? 0 : Date.parse(reopened.createdAt),
        closer: closed?.closer?.repository?.nameWithOwner === repo ? { ...closed.closer, at: Date.parse(closed.createdAt) } : null,
      };
      return [issue.number, issue];
    }),
  );

// The clone's history: when each commit reached the default branch, and the
// tags by name with the commit and date of each.
function readHistory(defaultBranch) {
  const remote = `refs/remotes/origin/${defaultBranch}`;
  const local = `refs/heads/${defaultBranch}`;
  const refs = new Map(
    lines(run("git", "for-each-ref", "--format=%(refname)%09%(objectname)%09%(*objectname)%09%(creatordate:unix)", "refs/tags", remote, local)).map((line) => {
      const [name, object, peeled, date] = line.split("\t");
      return [name, { name: name.replace(/^refs\/tags\//, ""), commit: peeled || object, at: Number(date) * 1000 }];
    }),
  );
  const main = (refs.get(remote) ?? refs.get(local))?.commit;
  if (main === undefined) throw new Stop(`this clone has no ${defaultBranch} branch: run git fetch origin`);

  const parents = new Map();
  const times = new Map();
  for (const line of lines(run("git", "rev-list", "--timestamp", "--parents", "--tags", main))) {
    const [time, sha, ...rest] = line.split(" ");
    parents.set(sha, rest);
    times.set(sha, Number(time) * 1000);
  }

  // Marks everything `tip` contains that no earlier mark covers.
  const mark = (marks, tip, value) => {
    const queue = [tip];
    while (queue.length > 0) {
      const sha = queue.pop();
      if (marks.has(sha) || !parents.has(sha)) continue;
      marks.set(sha, value);
      queue.push(...parents.get(sha));
    }
  };

  // Work merged into another branch first lands when that branch does.
  const landed = new Map();
  const trunk = [];
  for (let sha = main; parents.has(sha); sha = parents.get(sha)[0]) trunk.push(sha);
  for (const sha of trunk.reverse()) mark(landed, sha, times.get(sha));

  return { landed, mark, tags: new Map([...refs.values()].filter((ref) => !ref.name.startsWith("refs/")).map((tag) => [tag.name, tag])) };
}

const readReleasesRepo = (root) => {
  try {
    return readFileSync(join(root, TRACKER_DOC), "utf8").match(/^\W*\*\*Releases repo\*\*:\s*`?([\w.-]+\/[\w.-]+)/m)?.[1] ?? null;
  } catch {
    return null;
  }
};

const publishedReleases = (...args) =>
  JSON.parse(run("gh", "release", "list", ...args, "--limit", "1000", "--json", "tagName,publishedAt,isDraft"))
    .filter((release) => !release.isDraft && release.publishedAt)
    .map((release) => ({ tag: release.tagName, at: Date.parse(release.publishedAt) }))
    .sort((a, b) => a.at - b.at);

const isVersion = (tag) => /(^|[^\w.])v?\d+\.\d+(\.\d+)*([-+].*)?$/i.test(tag);

// The releases, oldest first, and the earliest one that holds a piece of work,
// as an index into them (-1 for none yet).
function readReleases(root, history) {
  const elsewhere = readReleasesRepo(root);
  if (elsewhere !== null) {
    // That repo's tags can't be compared with these commits, so go by date.
    const releases = publishedReleases("--repo", elsewhere);
    return { releases, isComplete: true, releaseOf: (work) => releases.findIndex((release) => release.at >= Math.max(work.at, history.landed.get(work.commit))) };
  }

  const published = publishedReleases();
  const missing = published.filter((release) => !history.tags.has(release.tag)).map((release) => release.tag);
  if (missing.length > 0) console.error(`sync-shipped: not in this clone, so not counted: ${missing.join(", ")}. Run git fetch --tags.`);
  const releases =
    published.length > 0
      ? published.filter((release) => history.tags.has(release.tag))
      : [...history.tags.values()].filter((tag) => isVersion(tag.name)).sort((a, b) => a.at - b.at).map((tag) => ({ tag: tag.name, at: tag.at }));
  const first = new Map();
  releases.forEach((release, index) => history.mark(first, history.tags.get(release.tag).commit, index));
  return { releases, isComplete: missing.length === 0, releaseOf: (work) => first.get(work.commit) ?? -1 };
}

// ---------------------------------------------------------------- Judging

// What the evidence says about an Issue, by number:
//   dropped   closed without being built; counts for nothing
//   open      not closed yet
//   untraced  closed, by nothing that names a commit
//   unknown   not an Issue in this repo
//   unmerged  traced, to a commit that isn't on the default branch
//   merged    on the default branch, with `release` the index of the earliest
//             release that holds all of it, or -1
// `numbers` are the Issues that decided it; `isReady` marks a spec left open
// after all its Tickets merged.
const HOLDING = ["open", "unmerged", "untraced", "unknown"];

const explain = ({ state, numbers, isReady }) => {
  const names = numbers?.map((ref) => (typeof ref === "number" ? `#${ref}` : ref)).join(", ");
  const be = numbers?.length === 1 ? "is" : "are";
  if (state === "open") return `${names} ${be} still open${isReady ? ", though all its tickets are merged" : ""}`;
  if (state === "unmerged") return `the work of ${names} isn't on the default branch`;
  if (state === "untraced") return `no merged pull request or commit closes ${names}`;
  if (state === "unknown") return `${names} ${be} not an Issue in this repo`;
  return "its work is in no release";
};
const isUntraced = ({ state }) => state === "untraced" || state === "unknown";

function judgeWith({ issues, prs, history, releaseOf }) {
  const childrenOf = new Map();
  const addChild = (parent, child) => {
    if (issues.has(child) && !issues.get(child).isIdea) childrenOf.set(parent, (childrenOf.get(parent) ?? new Set()).add(child));
  };
  const closing = new Map();
  for (const issue of issues.values()) {
    issue.children.forEach((child) => addChild(issue.number, child));
    issue.parents.forEach((parent) => addChild(parent, issue.number));
  }
  for (const pr of prs) for (const number of pr.closes) closing.set(number, [...(closing.get(number) ?? []), pr]);

  const ownEvidence = (issue) => {
    const { closer } = issue;
    const pulls = closing.get(issue.number) ?? prs.filter((pr) => closer?.__typename === "PullRequest" && pr.number === closer.number);
    // The newest work decides: an Issue reopened since an older fix isn't
    // finished by that fix.
    const [latest] = [...pulls.filter((pr) => pr.commit !== null), ...(closer?.__typename === "Commit" ? [{ commit: closer.oid, at: closer.at }] : [])]
      .filter((work) => work.at >= issue.reopenedAt)
      .sort((a, b) => b.at - a.at);
    if (latest === undefined) return { state: "untraced", numbers: [issue.number] };
    return history.landed.has(latest.commit) ? { state: "merged", release: releaseOf(latest) } : { state: "unmerged", numbers: [issue.number] };
  };

  // All the verdicts together, the furthest from finished deciding. Work that
  // was dropped counts for nothing.
  const combine = (verdicts) => {
    const parts = verdicts.filter((part) => part.state !== "dropped");
    if (parts.length === 0) return { state: "dropped" };
    for (const state of HOLDING) {
      const held = parts.filter((part) => part.state === state);
      if (held.length > 0) return { state, numbers: [...new Set(held.flatMap((part) => part.numbers))], isReady: held.every((part) => part.isReady) };
    }
    return { state: "merged", release: parts.some((part) => part.release === -1) ? -1 : Math.max(...parts.map((part) => part.release)) };
  };

  // A spec stands for its Tickets, as long as one of them was built, with any
  // work that closed the spec itself.
  const judge = (number, seen = new Set()) => {
    const issue = issues.get(number);
    if (issue === undefined) return { state: "unknown", numbers: [number] };
    if (issue.isDropped) return { state: "dropped" };
    const tickets = [...(childrenOf.get(number) ?? [])].filter((child) => !seen.has(child) && child !== number);
    const all = issue.isIdea ? { state: "dropped" } : combine(tickets.map((ticket) => judge(ticket, new Set([...seen, number]))));
    if (issue.isOpen) return { state: "open", numbers: [number], isReady: all.state === "merged" };
    const own = ownEvidence(issue);
    if (all.state === "dropped") return own;
    return own.state === "untraced" ? all : combine([all, own]);
  };

  return { judge, judgeAll: (refs) => combine(refs.map((ref) => judge(ref))) };
}

// What to do about one Idea or Issue: a `change` to a status (`to`), or a
// `why` to report as `untraced` or `contradiction`, or only `waiting`.
function decideIdea(idea, { judge, judgeAll, isComplete }) {
  if (idea.statuses.length > 1) return { kind: "contradiction", why: `it carries more than one status: ${idea.statuses.join(", ")}` };
  const [status] = idea.statuses;
  if (status === undefined) return { kind: "waiting", why: "it has no status, so it was merged into another Idea" };

  const found = idea.linked.length > 0 ? judgeAll(idea.linked) : judge(idea.number);
  const isMerged = found.state === "merged";
  const isShipped = isMerged && found.release !== -1;

  const isBuilding = BUILDING.includes(status);
  if (!isBuilding && status !== "done" && status !== "shipped") {
    return isMerged ? { kind: "contradiction", why: `it is ${status}, but its work is merged` } : { kind: "waiting", why: `it is ${status}` };
  }
  if (found.state === "dropped") return { kind: "untraced", why: "everything it links was closed without being built" };
  if (isUntraced(found)) return status === "shipped" ? { kind: "waiting", why: "it is shipped" } : { kind: "untraced", why: explain(found) };
  if (!isMerged && isBuilding) return { kind: found.isReady ? "contradiction" : "waiting", why: explain(found) };
  if (!isMerged) return { kind: "contradiction", why: `it is ${status}, but ${explain(found)}` };
  if (idea.isDropped) return { kind: "contradiction", why: `it is ${status}, but its issue was closed as not planned` };
  if (status !== "shipped" && isShipped) return { kind: "change", to: "shipped", release: found.release };
  if (isBuilding) return { kind: "change", to: "done", release: -1 };
  if (status === "shipped" && !isShipped && isComplete) return { kind: "contradiction", why: `it is shipped, but ${explain(found)}` };
  if (idea.isOpen) return { kind: "contradiction", why: `it is ${status}, but its issue is open` };
  return { kind: "waiting", why: status === "done" ? "it is done, and its work is in no release yet" : "it is shipped" };
}

function decideIssue(issue, { judge, isComplete }) {
  if (issue.isOpen || issue.isDropped) {
    const how = issue.isOpen ? "it is open" : "it was closed without being built";
    return issue.isLabelled ? { kind: "contradiction", why: `${how}, but labelled shipped` } : { kind: "waiting", why: how };
  }
  const found = judge(issue.number);
  if (found.state === "merged" && found.release !== -1) return issue.isLabelled ? { kind: "waiting", why: "it is shipped" } : { kind: "change", to: "shipped", release: found.release };
  if (issue.isLabelled) {
    if (isUntraced(found) || (found.state === "merged" && !isComplete)) return { kind: "waiting", why: "it is shipped" };
    return { kind: "contradiction", why: `it is labelled shipped, but ${explain(found)}` };
  }
  if (isUntraced(found)) return { kind: "untraced", why: explain(found) };
  return found.state === "merged" ? { kind: "waiting", why: explain(found) } : { kind: "contradiction", why: `it is closed, but ${explain(found)}` };
}

// ---------------------------------------------------------------- Writing

// Creates the labels the run needs, then makes each change. The Idea's issue
// is closed before its label moves, so a failure halfway is retried next run.
function write(changes, issues, failed) {
  const known = new Set(JSON.parse(run("gh", "label", "list", "--limit", "1000", "--json", "name")).map((label) => label.name));
  const needed = new Set(["idea:shipped", "shipped", ...changes.map((change) => (change.kind === "idea" ? `idea:${change.to}` : "shipped"))]);
  for (const name of needed) {
    if (known.has(name)) continue;
    const description = name === "shipped" ? "Its merged work is in a release" : "Idea Backlog";
    const result = tryRun("gh", "label", "create", name, "--description", description);
    if (!result.ok) failed.push({ number: null, kind: "label", title: name, error: result.error });
  }

  return changes.filter((change) => {
    const number = String(change.number);
    const writes = [];
    if (change.kind === "idea") {
      if (issues.get(change.number).isOpen) writes.push(["issue", "close", number, "--reason", "completed"]);
      writes.push(["issue", "edit", number, "--remove-label", `idea:${change.from}`, "--add-label", `idea:${change.to}`]);
    } else {
      writes.push(["issue", "edit", number, "--add-label", "shipped"]);
    }
    for (const args of writes) {
      const result = tryRun("gh", ...args);
      if (!result.ok) {
        failed.push({ number: change.number, kind: change.kind, title: change.title, error: result.error });
        return false;
      }
    }
    return true;
  });
}

// ---------------------------------------------------------------- The run

const nameOf = (item) => (item.number === null ? `Label ${item.title}` : `${item.kind === "idea" ? "Idea" : "Issue"} #${item.number} ${item.title}`);

function print(result, waiting) {
  const section = (title, items, detail) => {
    if (items.length > 0) console.log([`${title} (${items.length})`, ...items.map((item) => `  ${nameOf(item)}: ${detail(item)}`), ""].join("\n"));
  };
  const move = (change) => `${change.from === null ? "" : `${change.from} → `}${change.to}${change.release === null ? "" : ` (${change.release})`}`;
  section(result.preview ? "Would change" : "Changed", result.changes, move);
  section("Couldn't trace to a commit", result.untraced, (item) => item.why);
  section("Contradicts its status", result.contradictions, (item) => item.why);
  section("Failed to write", result.failed, (item) => item.error);
  if (waiting !== null) console.log(`Nothing to change: ${waiting}.`);
  else if (result.changes.length + result.failed.length === 0) console.log("Nothing to change.");
}

function main(args) {
  const flags = args.filter((arg) => arg.startsWith("-"));
  const ids = args.filter((arg) => !arg.startsWith("-")).map((arg) => arg.replace(/^#/, ""));
  if (flags.some((flag) => flag !== "--preview" && flag !== "--json") || ids.length > 1 || ids.some((id) => !/^\d+$/.test(id))) throw new Stop(USAGE);
  const only = ids.length === 1 ? Number(ids[0]) : null;
  const preview = flags.includes("--preview");

  const [isShallow, root] = lines(run("git", "rev-parse", "--is-shallow-repository", "--show-toplevel"));
  if (isShallow === "true") throw new Stop("this clone is shallow, so nothing was judged: run git fetch --unshallow --tags (in a workflow, check out with fetch-depth: 0)");

  const view = JSON.parse(run("gh", "repo", "view", "--json", "nameWithOwner,defaultBranchRef"));
  const issues = readIssues(view.nameWithOwner);
  if (only !== null && issues.get(only)?.isIdea !== true) throw new Stop(`#${only} is not an Idea`);
  const prs = readPrs(view.nameWithOwner);
  const history = readHistory(view.defaultBranchRef.name);
  const { releases, isComplete, releaseOf } = readReleases(root, history);
  const evidence = { ...judgeWith({ issues, prs, history, releaseOf }), isComplete };

  const result = { preview, changes: [], untraced: [], contradictions: [], failed: [] };
  let waiting = null;
  for (const issue of only === null ? issues.values() : [issues.get(only)]) {
    const decided = issue.isIdea ? decideIdea(issue, evidence) : decideIssue(issue, evidence);
    const item = { number: issue.number, kind: issue.isIdea ? "idea" : "issue", title: issue.title };
    if (decided.kind === "change") result.changes.push({ ...item, from: issue.isIdea ? issue.statuses[0] : null, to: decided.to, release: releases[decided.release]?.tag ?? null });
    if (decided.kind === "untraced") result.untraced.push({ ...item, why: decided.why });
    if (decided.kind === "contradiction") result.contradictions.push({ ...item, why: decided.why });
    if (decided.kind === "waiting" && only !== null) waiting = decided.why;
  }

  if (!preview) result.changes = write(result.changes, issues, result.failed);
  if (flags.includes("--json")) console.log(JSON.stringify(result, null, 2));
  else print(result, waiting);
  if (result.failed.length > 0) process.exitCode = 1;
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof Stop) && !(error instanceof SyntaxError)) throw error;
  console.error(`sync-shipped: ${error.message}`);
  process.exitCode = 1;
}
