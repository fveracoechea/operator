/**
 * A file a consumer receives, where `path` is relative to `skills/` with
 * forward slashes and `skill` is the directory name of the skill the file
 * belongs to.
 */
export interface SkillFile {
  path: string
  skill: string
  text: string
}

export interface RunnerHit {
  path: string
  skill: string
  line: number
  command: string
}

/**
 * A runner command the check tolerates in a skill whose text this repo cannot
 * edit, with the reason, matched on the exact command the check reports so an
 * upstream change to the line re-opens the question.
 */
export interface RunnerExemption {
  skill: string
  command: string
  reason: string
}

/**
 * A skill whose subject is one runtime names it on every line, so the check
 * would fail it for doing its job.
 */
const RUNNER_SUBJECT_SKILLS = new Set(['operator-init'])

/** A line carrying this token is exempt. */
export const EXEMPT_MARKER = 'runner-ok'

const RUNNER = 'npx|bunx|npm|pnpm|yarn|bun'

/**
 * `pnpm dlx` is the runner, so it standing alone names a tool rather than
 * running one.
 */
const RUNNER_SUBCOMMANDS = new Set(['dlx', 'exec', 'x'])

/**
 * A runner in command position: after a line start, a shell operator, a
 * subshell, a quote, or a keyword that takes a command. `run=(npx --yes)` is an
 * array assignment, which is what a detection block writes, and it stays out.
 */
const COMMAND = new RegExp(
  String.raw`(?:^|[;&|!'"]|\$\(|(?<![=\w])\(|\b(?:then|do|else|exec|command|time|env)\b)\s*(?:\$\s+)?(${RUNNER})\s+([^\n'"\`);&|]+)`,
  'g'
)

const INLINE_CODE = new RegExp(
  String.raw`\`(?:\$\s+)?(${RUNNER})\s+([^\`]+)\``,
  'g'
)

const FENCE = /^\s*(`{3,}|~{3,})/

/** Whether `args` runs something, rather than finishing the runner's own name. */
function runsSomething(args: string): boolean {
  return args
    .trim()
    .split(/\s+/)
    .some(token => token !== '' && !RUNNER_SUBCOMMANDS.has(token))
}

/**
 * Every runner command `pattern` finds in `line`, so an exemption covers one
 * command and not the whole line it sits on.
 */
function runnersIn(pattern: RegExp, line: string): string[] {
  return [...line.matchAll(pattern)]
    .filter(match => runsSomething(match[2]))
    .map(match => `${match[1]} ${match[2].trim()}`)
}

/**
 * Every hard-coded runner command in a Markdown file, where only inline code
 * and fenced code lines count because prose mentions a runner freely.
 */
function scanMarkdown(text: string): [number, string][] {
  const hits: [number, string][] = []
  let fence = false

  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (line.includes(EXEMPT_MARKER)) continue

    if (FENCE.test(line)) {
      fence = !fence
      continue
    }

    for (const hit of runnersIn(fence ? COMMAND : INLINE_CODE, line)) {
      hits.push([index + 1, hit])
    }
  }

  return hits
}

/**
 * Every hard-coded runner command in any file that is not Markdown, where a
 * comment line is prose.
 */
function scanCode(text: string): [number, string][] {
  const hits: [number, string][] = []

  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (line.includes(EXEMPT_MARKER)) continue
    if (/^\s*(#|\/\/|\*)/.test(line)) continue

    for (const hit of runnersIn(COMMAND, line)) hits.push([index + 1, hit])
  }

  return hits
}

/**
 * Every hard-coded runner command across `files`, in file then line order,
 * except in a skill about one runtime.
 */
export function findHardcodedRunners(files: SkillFile[]): RunnerHit[] {
  return files.flatMap(file => {
    if (RUNNER_SUBJECT_SKILLS.has(file.skill)) return []

    const hits = file.path.endsWith('.md')
      ? scanMarkdown(file.text)
      : scanCode(file.text)

    return hits.map(([line, command]) => ({
      path: file.path,
      skill: file.skill,
      line,
      command,
    }))
  })
}

/**
 * One problem per hit that no exemption covers, and one per exemption that
 * covers nothing, so a stale entry cannot settle in the manifest.
 *
 * @see tooling/README.md, section `hardcoded-runner.ts`
 */
export function checkHardcodedRunners(
  files: SkillFile[],
  exemptions: RunnerExemption[] = []
): string[] {
  function covers(exemption: RunnerExemption, hit: RunnerHit) {
    return exemption.skill === hit.skill && exemption.command === hit.command
  }

  const hits = findHardcodedRunners(files)
  const problems = hits
    .filter(hit => !exemptions.some(exemption => covers(exemption, hit)))
    .map(
      hit =>
        `${hit.path}:${hit.line} hard-codes \`${hit.command}\`. A skill detects the runner from the ` +
        `lockfile instead of naming one. A line that must name one carries \`${EXEMPT_MARKER}\`.`
    )

  const stale = exemptions
    .filter(exemption => !hits.some(hit => covers(exemption, hit)))
    .map(
      exemption =>
        `The runner exemption for \`${exemption.command}\` in ${exemption.skill} matches no line. ` +
        `Upstream changed the text, so remove the entry or update it.`
    )

  return [...problems, ...stale]
}
