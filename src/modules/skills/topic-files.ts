import type {
  EnforcedSection,
  NamedSkill,
  Opinion,
  TopicFile,
  TopicProblem,
} from './schemas.ts'

import {Effect} from 'effect'

export interface TopicFileInput {
  readonly text: string
}

export interface ReviewerTextInput {
  readonly text: string
  readonly only?: readonly string[]
}

export interface AnchorInput {
  readonly heading: string
}

interface ProseLine {
  readonly number: number
  readonly text: string
}

interface Section {
  readonly heading: string
  readonly line: number
  readonly body: readonly string[]
}

interface OpenOpinion {
  readonly heading: string
  readonly line: number
  readonly body: string[]
}

interface OpenSection {
  readonly rule: string
  readonly line: number
  readonly level: number
  readonly body: ProseLine[]
}

const FENCE = /^\s*(`{3,}|~{3,})/u

/**
 * A `/<name>` in backticks; a bare `/tmp` or an alpha step such as `/10` is no
 * skill.
 */
const SKILL_COMMAND = /`\/([a-z][a-z\d-]*)`/gu

const SKILL_PATH = /\.(?:claude|agents)\/skills\/([a-z\d][a-z\d-]*)/gu

const HEADING = /^(#{1,6})\s/u

const ENFORCED_BY = /Enforced by:\s*`?([@\w/-]+)`?/u

const OPINION = /^##\s+(.+?)\s*#*$/u

const TITLE = /^#\s/u

const STRENGTH = /^Strength: (principle|opinion)$/u

/** The lines outside fenced code blocks, where prose and headings live. */
function proseLines(text: string) {
  let fence: string | undefined = undefined
  const lines: ProseLine[] = []
  for (const [index, line] of text.split('\n').entries()) {
    const marker = FENCE.exec(line)?.[1]
    if (
      marker !== undefined &&
      (fence === undefined || marker.startsWith(fence))
    )
      fence = fence === undefined ? marker : undefined
    else if (fence === undefined) lines.push({number: index + 1, text: line})
  }
  return lines
}

function namedSkills(lines: readonly ProseLine[]): readonly NamedSkill[] {
  return lines.flatMap(line =>
    [...line.text.matchAll(SKILL_COMMAND), ...line.text.matchAll(SKILL_PATH)]
      .map(match => ({name: match[1] ?? '', line: line.number}))
      .filter(skill => skill.name !== '')
  )
}

/**
 * A section ends at the next heading of its level or higher, so a sub-heading
 * is a body line.
 */
function openSections(lines: readonly ProseLine[]): readonly OpenSection[] {
  const sections: OpenSection[] = []
  let current: OpenSection | undefined = undefined
  for (const line of lines) {
    const level = HEADING.exec(line.text)?.[1]?.length
    if (
      level !== undefined &&
      (current === undefined || level <= current.level)
    ) {
      const rule = ENFORCED_BY.exec(line.text)?.[1]
      current =
        rule === undefined
          ? undefined
          : {rule, line: line.number, level, body: []}
      if (current !== undefined) sections.push(current)
    } else if (current !== undefined && line.text.trim() !== '')
      current.body.push(line)
  }
  return sections
}

function enforcedSections(
  lines: readonly ProseLine[]
): readonly EnforcedSection[] {
  return openSections(lines).map(({rule, line, body}) => ({
    rule,
    line,
    body: body.map(item => item.text),
  }))
}

/** The anchor GitHub gives a Markdown heading. */
function slug(heading: string) {
  return heading
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}\s_-]/gu, '')
    .replaceAll(/\s/gu, '-')
}

function opinionSections(text: string): readonly Section[] {
  const sections: OpenOpinion[] = []
  for (const {number, text: line} of proseLines(text)) {
    const heading = OPINION.exec(line)?.[1]
    if (heading !== undefined) sections.push({heading, line: number, body: []})
    else if (!TITLE.test(line)) sections.at(-1)?.body.push(line.trim())
  }
  return sections
}

function strengthOf(body: readonly string[]) {
  for (const line of body) {
    const strength = STRENGTH.exec(line)?.[1]
    if (strength === 'principle' || strength === 'opinion') return strength
  }
  return undefined
}

function opinionsOf(text: string): readonly Opinion[] {
  const enforced = new Map(
    enforcedSections(proseLines(text)).map(section => [
      section.line,
      section.rule,
    ])
  )
  return opinionSections(text).map(({heading, line, body}) => {
    const enforcedBy = enforced.get(line)
    const strength = strengthOf(body)
    const opinion = {heading, anchor: slug(heading), line}
    if (enforcedBy !== undefined) return {...opinion, enforcedBy}
    return strength === undefined ? opinion : {...opinion, strength}
  })
}

function formProblems(section: Section): readonly string[] {
  const {heading, body} = section
  const has = (lead: string) => body.some(line => line.startsWith(lead))
  return [
    ...(has('Evidence: ')
      ? []
      : [
          `"${heading}" has no "Evidence:" line. Add the evidence that triggers it.`,
        ]),
    ...(has('Not a finding: ')
      ? []
      : [
          `"${heading}" has no "Not a finding:" line. Add the case where the rule stops.`,
        ]),
    ...(strengthOf(body) === undefined
      ? [
          `"${heading}" has no strength. Add the line "Strength: principle" or "Strength: opinion".`,
        ]
      : []),
  ]
}

function pointerProblems(section: Section): readonly string[] {
  const lines = section.body.filter(line => line !== '').length
  return lines > 1
    ? [
        `A rule that lint enforces gets one pointer line, and this section has ${lines}. Cut it to one line: the lint message and the skill hold the detail.`,
      ]
    : []
}

function opinionProblems(text: string): readonly TopicProblem[] {
  const opinions = opinionsOf(text)
  const first = new Map<string, number>()
  return opinionSections(text).flatMap((section, index) => {
    const {anchor, enforcedBy} = opinions[index] ?? {
      anchor: slug(section.heading),
    }
    const earlier = first.get(anchor)
    if (earlier === undefined) first.set(anchor, section.line)
    const duplicate =
      earlier === undefined
        ? []
        : [
            `"${section.heading}" has the anchor #${anchor}, which line ${earlier} has too. Give each opinion its own heading.`,
          ]
    const form =
      enforcedBy === undefined
        ? formProblems(section)
        : pointerProblems(section)
    return [...form, ...duplicate].map(message => ({
      line: section.line,
      message,
    }))
  })
}

/** Every line from each cut opinion's heading up to the next opinion. */
function unownedLines(text: string, only: readonly string[]) {
  const total = text.split('\n').length
  const opinions = opinionsOf(text)
  return opinions.flatMap((opinion, index) =>
    only.includes(opinion.anchor)
      ? []
      : Array.from(
          {length: (opinions[index + 1]?.line ?? total + 1) - opinion.line},
          (_, offset) => opinion.line + offset
        )
  )
}

function reviewerText(input: ReviewerTextInput) {
  const {text, only} = input
  const cut = new Set([
    ...openSections(proseLines(text)).flatMap(section => [
      section.line,
      ...section.body.map(line => line.number),
    ]),
    ...(only === undefined ? [] : unownedLines(text, only)),
  ])
  return text
    .split('\n')
    .filter((_, index) => !cut.has(index + 1))
    .join('\n')
    .replaceAll(/\n{3,}/gu, '\n\n')
}

/** Reading a Topic File, as operations of the Skills service. */
export const TopicFiles = {
  topicFile: (input: TopicFileInput) =>
    Effect.sync((): TopicFile => {
      const lines = proseLines(input.text)
      return {
        namedSkills: namedSkills(lines),
        enforcedSections: enforcedSections(lines),
        opinions: opinionsOf(input.text),
      }
    }),
  opinionProblems: (input: TopicFileInput) =>
    Effect.sync(() => opinionProblems(input.text)),
  reviewerText: (input: ReviewerTextInput) =>
    Effect.sync(() => reviewerText(input)),
  anchor: (input: AnchorInput) => Effect.sync(() => slug(input.heading)),
}
