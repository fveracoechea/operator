/**
 * Where a local agent writes and runs its scripts, relative to the checkout,
 * which `.operator/` keeps out of git.
 */
export const SCRATCH = '.operator/scratch/*'

/** The `gh api` flags that write, denied after the read-only `gh api` allow. */
const GH_API_WRITES = [
  'gh api *-X*',
  'gh api *--method*',
  'gh api *-f *',
  'gh api *-F *',
  'gh api *--field*',
  'gh api *--raw-field*',
  'gh api *--input*',
]

const ALLOW = 'allow'
const DENY = 'deny'

export const ci = {
  name: 'ci',
  permission: {
    '*': DENY,
    read: ALLOW,
    grep: ALLOW,
    glob: ALLOW,
    external_directory: DENY,
    bash: DENY,
    edit: DENY,
    webfetch: DENY,
    websearch: DENY,
    task: DENY,
  },
  prompt: [
    'You run under the ci Profile.',
    'You may read, grep and glob the checkout, load the skills your instructions name, and call your report tool, and nothing else.',
    'A claim you cannot confirm with these tools fails your keep test.',
  ].join(' '),
} as const

export const local = {
  name: 'local',
  permission: {
    '*': DENY,
    read: ALLOW,
    grep: ALLOW,
    glob: ALLOW,
    external_directory: ALLOW,
    webfetch: ALLOW,
    websearch: ALLOW,
    bash: {
      '*': DENY,
      'gh pr view*': ALLOW,
      'gh pr diff*': ALLOW,
      'gh pr checks*': ALLOW,
      'gh issue view*': ALLOW,
      'gh issue list*': ALLOW,
      'gh search*': ALLOW,
      'gh run view*': ALLOW,
      'gh api *': ALLOW,
      ...Object.fromEntries(GH_API_WRITES.map(command => [command, DENY])),
      'bun test*': ALLOW,
      'bun run typecheck': ALLOW,
      'git log*': ALLOW,
      'git show*': ALLOW,
      'git diff*': ALLOW,
      'git blame*': ALLOW,
      'operator * --help': ALLOW,
      [`bun ${SCRATCH}`]: ALLOW,
      [`python3 ${SCRATCH}`]: ALLOW,
      [`bash ${SCRATCH}`]: ALLOW,
    },
    edit: {'*': DENY, [SCRATCH]: ALLOW},
    task: {'*': DENY, explore: ALLOW},
  },
  prompt: [
    'You run under the local Profile.',
    'Beyond reading the checkout you may fetch and search the web, read outside the repo, run read-only gh commands and the shell commands that verify, and write and run scripts in .operator/scratch/.',
    'You never change the checkout and never post.',
  ].join(' '),
} as const
