// Groom replies in the shapes the grilling corpus showed, for the server's
// and the page's tests. Every one is from this repo's own grooming of Idea
// #40 (the table of an Idea's tickets), put in the structured reply: what
// was said around the questions is `info`, each question has its id, and the
// closing recap is the `summary`. No other project's Rounds are committed.

// Round 1: findings first, then three questions, one of them with lettered options.
export const TICKETS_ROUND_1 = {
  info: [
    'Grooming **#40: Show table of tickets and their status in sequence per idea**.',
    '',
    "Here's what the current code tells us:",
    '- The Idea details page (`IdeaDetail`) shows the `Linked:` issues and the Idea\'s pull requests. It never fetches a spec\'s tickets.',
    '- No explicit implementation order is stored anywhere. The only order is implied by blocked-by links.',
    '- You can reuse `Modal`, `DiffView` and `FileTree` from the code that shows a PR\'s diff.',
  ].join('\n'),
  isFinished: false,
  summary: null,
  questions: [
    {
      id: 'Q1',
      title: 'Which tickets belong to the Idea',
      text: 'Should an Idea\'s tickets be the issues it links directly, plus the children of any spec it links? Children would be found through native sub-issues or the `Part of #n` / `## Parent` lines in an issue body.',
      recommended: 'Yes. Otherwise any Idea groomed through a spec shows an empty table.',
      choices: ['Only the issues it links directly'],
    },
    {
      id: 'Q2',
      title: 'What "implementation sequence" means',
      text: 'Nothing stores an order, so the choices are:\n\n- **(a)** Work it out from the blocked-by links, by dependency wave, then by issue number.\n- **(b)** Add an explicit numbered order to the spec when tickets are written.\n- **(c)** Use issue number only.',
      recommended: '(a). It uses data that already exists, and it does not go stale.',
      choices: ['(b)', '(c)'],
    },
    {
      id: 'Q3',
      title: "Where a ticket's diff comes from",
      text: "Today one PR covers the whole spec, so a single ticket's changes can't be recovered. Should the table link each ticket to the PR that closes it instead?",
      recommended: 'Yes: a PR column, opening that PR\'s diff.',
      choices: [],
    },
  ],
}

// Round 2: a recap of what was settled and a glossary note, then the next
// questions, numbered on from Round 1.
export const TICKETS_ROUND_2 = {
  info: [
    "I've added **Ticket** to the glossary: an Issue that `to-tickets` produced, with blocking links to the other Tickets of its spec or Idea.",
    '',
    "So far we've settled:",
    '- The table lists tickets in dependency-wave order, then by issue number.',
    '- From your change to Q3, there\'s a PR column that opens the PR\'s diff.',
  ].join('\n'),
  isFinished: false,
  summary: null,
  questions: [
    {
      id: 'Q4',
      title: 'Drop the per-ticket diff',
      text: 'Should the PR column be the only diff in the table? The cost: on a spec built in one PR, every ticket opens the same whole-spec diff.',
      recommended: 'Yes. A per-ticket diff would mean changing how `implement-spec` merges.',
      choices: [],
    },
    {
      id: 'Q5',
      title: 'What makes a PR "include" a ticket',
      text: 'Should a ticket count as included only when the PR closes it, through a closing reference?',
      recommended: 'Yes, closing references only.',
      choices: ['Any mention in the title, body or branch name'],
    },
  ],
}

// The end of grilling: the shared understanding, asked for confirmation.
export const TICKETS_SUMMARY = {
  info: 'Both rounds are settled.',
  isFinished: false,
  questions: [],
  summary: [
    '**Which tickets are shown.** An Idea\'s tickets are the issues it links, plus the children of any spec it links.',
    '',
    '**Order.** By dependency wave, worked out from the blocked-by links, then by issue number within a wave.',
    '',
    '**Diff.** Clicking a PR number opens the existing PR modal on its diff view. There\'s no per-ticket diff.',
  ].join('\n'),
}

// The same, revised after the user said in the Side chat that a cycle must not break the table.
export const TICKETS_SUMMARY_REVISED = {
  info: 'Added what happens on a cycle.',
  isFinished: false,
  questions: [],
  summary: `${TICKETS_SUMMARY.summary}\n\n**Cycles.** A cycle in the blocked-by links doesn't break the table: those tickets go in one wave after the others.`,
}
