// What went wrong, in words, with what to do about it: the page shows this
// in place of a project it couldn't load. The raw error stays as the detail.

import { CommandError } from './project.ts'
import type { Problem, ProblemStep } from './types.ts'

export const step = (text: string, command: string | null = null): ProblemStep => ({ text, command })
const TRY_AGAIN = step('Then choose Try again.')

// A command as someone would type it.
const typed = (argv: readonly string[]): string =>
  argv.map(word => (/^[\w./:=@,-]+$/.test(word) ? word : `"${word.replaceAll('"', '\\"')}"`)).join(' ')

type Known = { matches: RegExp; program?: 'git' | 'gh'; title: string; steps: (error: CommandError) => ProblemStep[] }

// The first that matches what the command printed wins.
const KNOWN: readonly Known[] = [
  {
    program: 'git',
    matches: /not a git repository/i,
    title: "This folder isn't a git repository",
    steps: () => [step('If its .git folder was moved or deleted, put it back or clone the project again. To start a new repository here instead, run:', 'git init'), TRY_AGAIN],
  },
  {
    program: 'git',
    matches: /dubious ownership/i,
    title: "Git doesn't trust this folder",
    steps: ({ cwd }) => [
      step('Another user account owns the folder, so git refuses to read it. If you trust what is in it, run:', `git config --global --add safe.directory "${cwd.replaceAll('\\', '/')}"`),
      TRY_AGAIN,
    ],
  },
  {
    program: 'git',
    matches: /ambiguous argument 'HEAD'|does not have any commits yet|bad revision 'HEAD'|Needed a single revision/i,
    title: 'This project has no commits yet',
    steps: () => [step('Git has nothing to read until the first commit. Commit your files, or make an empty first commit:', 'git commit --allow-empty -m "First commit"'), TRY_AGAIN],
  },
  {
    program: 'gh',
    matches: /gh auth login|not logged in|HTTP 401|bad credentials/i,
    title: "GitHub's gh program isn't signed in",
    steps: () => [step('Sign in from a terminal:', 'gh auth login'), TRY_AGAIN],
  },
  {
    program: 'gh',
    matches: /no git remotes found|none of the git remotes/i,
    title: "This project isn't connected to a GitHub repo",
    steps: () => [
      step('If the repo exists on GitHub, connect the folder to it, with its own address:', 'git remote add origin https://github.com/<owner>/<repo>.git'),
      step('If it does not, create a private one from this folder:', 'gh repo create --source=. --private --remote=origin'),
      TRY_AGAIN,
    ],
  },
  {
    program: 'gh',
    matches: /could not resolve to a repository|HTTP 404/i,
    title: "GitHub can't find this project's repo",
    steps: () => [
      step('It may have been renamed or deleted, or your account may not have access. See which account gh uses:', 'gh auth status'),
      step('See which repo the folder points to:', 'git remote -v'),
      TRY_AGAIN,
    ],
  },
  {
    program: 'gh',
    matches: /disabled issues/i,
    title: 'Issues are turned off for this repo',
    steps: () => [step('The UI reads Ideas and Issues from GitHub Issues. Turn them on:', 'gh repo edit --enable-issues'), TRY_AGAIN],
  },
  {
    program: 'gh',
    matches: /rate limit/i,
    title: "GitHub's rate limit is used up",
    steps: () => [step('GitHub resets it within the hour. See when:', 'gh api rate_limit'), TRY_AGAIN],
  },
  {
    program: 'gh',
    matches: /SAML|required scopes|resource not accessible/i,
    title: 'Your GitHub sign-in may not read this repo',
    steps: () => [step('Renew the sign-in with access to repos, and authorize it for your organization if GitHub asks:', 'gh auth refresh -s repo'), TRY_AGAIN],
  },
  {
    program: 'gh',
    matches: /error connecting|could not resolve host|no such host|dial tcp|timed? ?out|connection (refused|reset)|TLS handshake|ran for longer than/i,
    title: "GitHub can't be reached",
    steps: () => [step('Check your internet connection, VPN or proxy.'), TRY_AGAIN],
  },
]

const INSTALL: Record<string, string> = { git: 'https://git-scm.com/downloads', gh: 'https://cli.github.com' }

// The server keeps the PATH it was started with, and so would one it
// restarted: only a new session's server finds a program installed since.
const missingProgram = (error: CommandError, name: string): Problem => ({
  title: `The UI can't find the ${name} program`,
  detail: error.message,
  folder: null,
  steps: [
    step(`If ${name} isn't installed, install it${INSTALL[name] === undefined ? '' : ` from ${INSTALL[name]}`}.`),
    step("Stop the UI with the button below. Its server only knows the programs that were there when it started, so restarting it from here wouldn't help."),
    step('Open a new terminal, start Claude Code in the project, and run:', '/dev-skills-ui'),
  ],
  restart: 'stop',
})

const explained = (error: unknown): Problem => {
  const detail = error instanceof Error ? error.message : String(error)

  if (error instanceof CommandError) {
    const program = error.argv[0] ?? ''

    if (error.isNotFound) {
      return missingProgram(error, program)
    }

    const known = KNOWN.find(one => (one.program === undefined || one.program === program) && one.matches.test(error.stderr))

    if (known !== undefined) {
      return { title: known.title, detail, folder: error.cwd, steps: known.steps(error), restart: null }
    }
  }

  return {
    title: "The UI couldn't read this",
    detail,
    folder: error instanceof CommandError ? error.cwd : null,
    steps: [
      step('Choose Try again: a passing problem is gone the next time.'),
      step("If it stays, choose Restart the UI. That starts its server afresh."),
      ...(error instanceof CommandError ? [step('If it still fails, run the command that failed in a terminal, to see everything it says:', typed(error.argv))] : []),
    ],
    restart: 'button',
  }
}

// `isOutdated`: the UI's own files changed since this server started, so the
// server may be failing at something already fixed.
export const problemOf = (error: unknown, isOutdated: boolean): Problem => {
  const problem = explained(error)

  return !isOutdated || problem.restart === 'stop'
    ? problem
    : {
        ...problem,
        steps: [step('The UI was updated after its server started. Choose Restart the UI first: the update may fix this.'), ...problem.steps],
        restart: 'button',
      }
}

const OPEN_IT = step("In a Claude Code session in the project's folder, run:", '/dev-skills-ui')

export const notSignedIn = (error: string): Problem => ({ title: "This browser isn't signed in to the UI", detail: error, folder: null, steps: [OPEN_IT], restart: null })
export const noProject = (error: string): Problem => ({ title: "The UI doesn't know this project", detail: error, folder: null, steps: [OPEN_IT], restart: null })
