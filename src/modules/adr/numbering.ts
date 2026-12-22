import type {Entry} from '../git/main.ts'
import type {AdrChange, AdrEntry, AdrFinding} from './schemas.ts'

export const ADR_FOLDER = 'docs/adr'

/** `docs/adr/NNNN-slug.md`, an ADR file that holds its number. */
const NUMBERED = /^docs\/adr\/(\d{4})-[^/]+\.md$/u

const TITLE = /^# ADR-(\d{4}):/u

const REFERENCE = /\bADR-(\d{4})\b/gu

/** The facts of the head that the numbering checks read. */
export interface NumberingInput {
  readonly changes: readonly AdrChange[]
  readonly entries: readonly Entry[]
  readonly texts: ReadonlyMap<string, string>
}

function blocking(quote: string, requires: string): AdrFinding {
  return {severity: 'blocking', check: 'numbering', quote, requires}
}

function numberOf(path: string) {
  return NUMBERED.exec(path)?.[1]
}

function listed(numbers: readonly string[]) {
  if (numbers.length < 2) return numbers.join('')
  return `${numbers.slice(0, -1).join(', ')} and ${numbers.at(-1) ?? ''}`
}

function titleFinding(path: string, text: string) {
  const number = numberOf(path)
  if (number === undefined) return []
  const title = titleOf(text)
  if (TITLE.exec(title)?.[1] === number) return []
  return [
    blocking(
      title,
      `The title line is "# ADR-${number}: <the decision>", with the number of its file name.`
    ),
  ]
}

function titleOf(text: string) {
  return text.split('\n').find(line => line.startsWith('# ')) ?? ''
}

/**
 * The ADR-NNNN a file names outside its title line, which the title check
 * reads.
 */
function namedIn(text: string) {
  const body = text.replace(titleOf(text), '')
  const named = [...body.matchAll(REFERENCE)].flatMap(([, number]) =>
    number === undefined ? [] : [number]
  )
  return [...new Set(named)]
}

function referenceFindings(text: string, numbers: ReadonlySet<string>) {
  return namedIn(text)
    .filter(number => !numbers.has(number))
    .map(number =>
      blocking(
        `ADR-${number}`,
        `Every ADR-NNNN names an ADR in docs/adr, and there is no ADR-${number}.`
      )
    )
}

/** A reference an ADR the change left alone holds to a number it deleted. */
function deletedFindings(text: string, deleted: ReadonlySet<string>) {
  return namedIn(text)
    .filter(number => deleted.has(number))
    .map(number =>
      blocking(
        `ADR-${number}`,
        `Every ADR-NNNN names an ADR in docs/adr, and this change deletes ADR-${number}.`
      )
    )
}

function zeroFinding(path: string) {
  if (numberOf(path) !== '0000') return []
  return [blocking(path, 'ADRs are numbered from 0001, so no ADR holds 0000.')]
}

/** The numbered ADR files of the head. */
function numberedFiles(entries: readonly Entry[]) {
  return entries
    .filter(({path, kind}) => kind === 'file' && numberOf(path) !== undefined)
    .map(({path}) => path)
}

/** The numbers the change deleted that no ADR of the head holds. */
function deletedNumbers(input: Omit<NumberingInput, 'texts'>) {
  const {changes, entries} = input
  const held = new Set(numberedFiles(entries).map(path => numberOf(path)))
  return new Set(
    changes.flatMap(({status, path}) => {
      const number = numberOf(path)
      return status === 'deleted' && number !== undefined && !held.has(number)
        ? [number]
        : []
    })
  )
}

function suiteFindings(files: readonly string[]) {
  const byNumber = new Map<string, string[]>()
  for (const path of files) {
    const number = numberOf(path) ?? ''
    byNumber.set(number, [...(byNumber.get(number) ?? []), path])
  }
  const numbers = [...byNumber.keys()].toSorted()
  const highest = Number(numbers.at(-1) ?? 0)
  const missing = Array.from({length: highest}, (_, index) =>
    String(index + 1).padStart(4, '0')
  ).filter(number => !byNumber.has(number))
  const gaps =
    missing.length === 0
      ? []
      : [
          blocking(
            numbers.join(', '),
            `ADRs are numbered from 0001 with no gaps, and ${listed(missing)} ${missing.length === 1 ? 'is' : 'are'} missing.`
          ),
        ]
  const twice = [...byNumber]
    .filter(([, paths]) => paths.length > 1)
    .map(([number, paths]) =>
      blocking(
        paths.toSorted().join(', '),
        `Each ADR has its own number, and ${number} is used twice.`
      )
    )
  return [...gaps, ...twice]
}

/**
 * The checks that need no judgment: each changed ADR is a regular file whose
 * title line holds the number of its file name and that names only ADRs that
 * exist, no other ADR names a number the change deleted, and the numbers in
 * `docs/adr` run from 0001 with no gap or repeat.
 */
export function numberingFindings(input: NumberingInput): AdrEntry[] {
  const {changes, entries, texts} = input
  const kinds = new Map(entries.map(({path, kind}) => [path, kind]))
  const files = numberedFiles(entries)
  const numbers = new Set(files.map(path => numberOf(path) ?? ''))
  const perFile = changes
    .filter(({status}) => status !== 'deleted')
    .map(({path}): AdrEntry => {
      if (kinds.get(path) === 'link')
        return {
          path,
          findings: [
            {
              severity: 'blocking',
              check: 'regular-file',
              quote: path,
              requires:
                'An ADR is a regular file in docs/adr, so a link is not reviewed.',
            },
          ],
        }
      const text = texts.get(path) ?? ''
      return {
        path,
        findings: [
          ...zeroFinding(path),
          ...titleFinding(path, text),
          ...referenceFindings(text, numbers),
        ],
      }
    })
  const changed = new Set(changes.map(({path}) => path))
  const deleted = deletedNumbers({changes, entries})
  const unchanged = files
    .filter(path => !changed.has(path))
    .map((path): AdrEntry => ({
      path,
      findings: deletedFindings(texts.get(path) ?? '', deleted),
    }))
  const suite: AdrEntry = {path: ADR_FOLDER, findings: suiteFindings(files)}
  return [...perFile, ...unchanged, suite].filter(
    ({findings}) => findings.length > 0
  )
}

/**
 * The ADRs whose text the numbering checks read: the changed ones, and every
 * numbered one when the change deleted a number another ADR may still name.
 */
export function textPaths(input: Omit<NumberingInput, 'texts'>) {
  const {changes, entries} = input
  const files = new Set(
    entries.filter(({kind}) => kind === 'file').map(({path}) => path)
  )
  const changed = changes
    .filter(({status, path}) => status !== 'deleted' && files.has(path))
    .map(({path}) => path)
  if (deletedNumbers(input).size === 0) return changed
  return [...new Set([...changed, ...numberedFiles(entries)])]
}
