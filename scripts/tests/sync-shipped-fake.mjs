// Preloaded with `node --import` before the sync-shipped script: stands in
// for `gh` and `git` with a small tracker and repo held in a JSON file, so
// the whole script runs unchanged. Writes change that file, so a second run
// sees what the first one did. Every command is recorded in `ran`.
import childProcess from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename } from "node:path";

const file = process.env.SYNC_SHIPPED_FAKE;
const state = JSON.parse(readFileSync(file, "utf8"));
const save = () => writeFileSync(file, JSON.stringify(state));
const answer = (status, stdout = "", stderr = "") => ({ status, stdout, stderr });
const after = (argv, flag) => argv[argv.indexOf(flag) + 1];
const page = (nodes, first) => ({ nodes: nodes.slice(0, first), pageInfo: { hasNextPage: false, endCursor: null } });

const closerOf = (closer) => {
  if (closer === undefined) return null;
  const repository = { nameWithOwner: closer.repo ?? "acme/app" };
  return closer.pr === undefined ? { __typename: "Commit", oid: closer.commit, repository } : { __typename: "PullRequest", number: closer.pr, repository };
};

function graphql(argv) {
  const query = argv.find((arg) => arg.startsWith("query="));
  const cursor = Number(argv.find((arg) => arg.startsWith("cursor="))?.slice("cursor=".length) ?? 0);
  const size = state.pageSize ?? 100;
  const paged = (all) => ({
    nodes: all.slice(cursor, cursor + size),
    pageInfo: { hasNextPage: cursor + size < all.length, endCursor: String(cursor + size) },
  });
  const repository = query.includes("pullRequests(")
    ? {
        pullRequests: paged(
          state.prs.map((pr) => ({
            number: pr.number,
            title: pr.title ?? "A change",
            body: pr.body ?? "",
            mergedAt: pr.mergedAt ?? "2026-01-01T00:00:00Z",
            mergeCommit: pr.commit === undefined ? null : { oid: pr.commit },
            closingIssuesReferences: page(
              (pr.closes ?? []).map((one) =>
                typeof one === "number" ? { number: one, repository: { nameWithOwner: "acme/app" } } : one,
              ),
              50,
            ),
          })),
        ),
      }
    : {
        issues: paged(
          state.issues.map((issue) => ({
            number: issue.number,
            title: issue.title ?? `Issue ${issue.number}`,
            body: issue.body ?? "",
            state: issue.state ?? "OPEN",
            stateReason: issue.stateReason ?? (issue.state === "CLOSED" ? "COMPLETED" : null),
            labels: { nodes: (issue.labels ?? []).map((name) => ({ name })) },
            subIssues: { nodes: (issue.children ?? []).map((number) => ({ number, repository: { nameWithOwner: "acme/app" } })) },
            timelineItems: {
              nodes: [
                ...(issue.reopenedAt === undefined ? [] : [{ __typename: "ReopenedEvent", createdAt: issue.reopenedAt }]),
                ...(issue.state === "CLOSED" ? [{ __typename: "ClosedEvent", createdAt: issue.closer?.at ?? "2026-01-01T00:00:00Z", closer: closerOf(issue.closer) }] : []),
              ],
            },
          })),
        ),
      };
  return answer(0, JSON.stringify({ data: { repository } }));
}

function gh(argv) {
  const [topic, verb] = argv;
  if (state.fail?.some((prefix) => prefix.every((word, index) => argv[index] === word))) return answer(1, "", "HTTP 403: no");
  if (topic === "repo") return answer(0, JSON.stringify({ nameWithOwner: "acme/app", defaultBranchRef: { name: "main" } }));
  if (topic === "api") return graphql(argv);
  if (topic === "release") {
    const releases = argv.includes("--repo") ? state.elsewhere[after(argv, "--repo")] : state.releases;
    return releases === undefined ? answer(1, "", "HTTP 404: Not Found") : answer(0, JSON.stringify(releases));
  }
  if (topic === "label" && verb === "list") return answer(0, JSON.stringify(state.labels.map((name) => ({ name }))));
  if (topic === "label" && verb === "create") {
    state.labels.push(argv[2]);
    return answer(0);
  }
  const issue = state.issues.find((one) => one.number === Number(argv[2]));
  if (topic === "issue" && verb === "close") {
    issue.state = "CLOSED";
    issue.stateReason = "COMPLETED";
    return answer(0);
  }
  if (topic === "issue" && verb === "edit") {
    const add = argv.includes("--add-label") ? after(argv, "--add-label") : null;
    const remove = argv.includes("--remove-label") ? after(argv, "--remove-label") : null;
    if (add !== null && !state.labels.includes(add)) return answer(1, "", `'${add}' not found`);
    issue.labels = [...(issue.labels ?? []).filter((name) => name !== remove), ...(add === null ? [] : [add])];
    return answer(0);
  }
  return answer(1, "", `the fake gh has no answer for: ${argv.join(" ")}`);
}

function git(argv) {
  if (argv[0] === "rev-parse") return answer(0, `${state.shallow === true}\n${state.root}\n`);
  if (argv[0] === "for-each-ref") {
    const refs = [
      ...Object.entries(state.branches ?? { "refs/remotes/origin/main": state.main }).map(([name, sha]) => `${name}\t${sha}\t\t0`),
      ...state.tags.map((tag) => `refs/tags/${tag.name}\tobject-of-${tag.name}\t${tag.commit}\t${tag.at ?? 0}`),
    ];
    return answer(0, refs.join("\n") + "\n");
  }
  if (argv[0] === "rev-list") return answer(0, state.commits.map(([sha, parents, at]) => [at ?? 0, sha, ...parents].join(" ")).join("\n") + "\n");
  return answer(1, "", `the fake git has no answer for: ${argv.join(" ")}`);
}

// The script starts programs by their full path: each is answered by its
// name, and recorded as it was named.
childProcess.spawnSync = (command, argv, options = {}) => {
  if (options.shell) throw new Error("commands must not run through a shell");
  const name = basename(command).replace(/\.exe$/i, "");
  state.ran.push([name, ...argv]);
  state.spawned = [...(state.spawned ?? []), command];
  const result = name === "gh" ? gh(argv) : name === "git" ? git(argv) : answer(1, "", `unexpected command ${command}`);
  save();
  return result;
};
syncBuiltinESMExports();
