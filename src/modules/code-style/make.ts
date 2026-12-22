import type {Finding} from '../check/main.ts'
import type {OxlintError, OxlintRules} from '../oxlint/main.ts'
import type {ProjectRoot, SettingsFlags} from '../project/main.ts'
import type {TopicFile} from '../skills/main.ts'
import type {CodeStyleShape} from './main.ts'
import type {Result} from 'effect'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {Check} from '../check/main.ts'
import {Oxlint} from '../oxlint/main.ts'
import {Project} from '../project/main.ts'
import {Skills} from '../skills/main.ts'
import {CodeStyleSettings} from './schemas.ts'

/** A flag left undefined is no flag, so the `package.json` value stands. */
export type CodeStyleFlags = SettingsFlags<typeof CodeStyleSettings>

/**
 * The router and every topic, or only `paths`, the files one edit touched,
 * absolute or relative to the root, where a path that is not the router or a
 * topic is not read.
 */
export interface CodeStyleCheckInput {
  readonly root: ProjectRoot
  readonly paths?: readonly string[]
  readonly flags?: CodeStyleFlags
}

interface Document {
  readonly file: string
  readonly text: string
  readonly topic: TopicFile
}

/**
 * What one run reads once and shares across its documents: the installed
 * skills among those it asks about, the synced operator skills the router must
 * name, and the oxlint rules when a document has an enforced section.
 */
interface Run {
  readonly settings: CodeStyleSettings
  readonly installed: ReadonlySet<string>
  readonly synced: readonly string[]
  readonly rules: Option.Option<Result.Result<OxlintRules, OxlintError>>
}

interface DocumentInput {
  readonly run: Run
  readonly document: Document
}

interface SectionInput {
  readonly run: Run
  readonly rule: string
}

interface FilesInput {
  readonly root: ProjectRoot
  readonly paths: readonly string[] | undefined
  readonly settings: CodeStyleSettings
}

interface ReadInput {
  readonly root: ProjectRoot
  readonly file: string
}

interface InstalledInput {
  readonly root: ProjectRoot
  readonly names: readonly string[]
}

function routerSizeFindings(input: DocumentInput): readonly Finding[] {
  const {run, document} = input
  const {maxLines, maxLineLength} = run.settings
  const {file} = document
  const lines = document.text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  const budget: readonly Finding[] =
    lines.length > maxLines
      ? [
          {
            file,
            rule: 'router-line-budget',
            message: `The router has ${lines.length} lines, and the budget is ${maxLines}. Move the detail into a topic file or a skill, and keep a pointer line here.`,
          },
        ]
      : []
  const long = lines.flatMap((line, index): readonly Finding[] =>
    line.length > maxLineLength
      ? [
          {
            file,
            line: index + 1,
            rule: 'router-line-length',
            message: `This line has ${line.length} characters, and the limit is ${maxLineLength}. Break it, or move the detail into a topic file.`,
          },
        ]
      : []
  )
  return [...budget, ...long]
}

function missingSkills(input: DocumentInput): readonly Finding[] {
  const {run, document} = input
  return document.topic.namedSkills
    .filter(skill => !run.installed.has(skill.name))
    .map(skill => ({
      file: document.file,
      line: skill.line,
      rule: 'skill-exists',
      message: `No skill \`${skill.name}\` is installed, in ${Skills.agentDirectories.map(folder => `\`${folder}/${skill.name}/SKILL.md\``).join(' or ')}. Fix the name, or sync the skill.`,
    }))
}

function notEnforced(input: SectionInput) {
  const {run, rule} = input
  if (Option.isNone(run.rules)) return Option.none<string>()
  const rules = run.rules.value
  if (rules._tag === 'Failure')
    return Option.some(
      `Could not read the oxlint config to check \`${rule}\`: ${rules.failure.message}`
    )
  return rules.success.notEnforced(rule)
}

function enforcedFindings(input: DocumentInput): readonly Finding[] {
  const {run, document} = input
  const {file} = document
  return document.topic.enforcedSections.flatMap(section => {
    const rule: readonly Finding[] = Option.match(
      notEnforced({run, rule: section.rule}),
      {
        onNone: () => [],
        onSome: message => [
          {file, line: section.line, rule: 'enforced-by-rule', message},
        ],
      }
    )
    const prose: readonly Finding[] =
      section.body.length > 1
        ? [
            {
              file,
              line: section.line,
              rule: 'enforced-by-prose',
              message: `A rule that lint enforces gets one pointer line, and this section has ${section.body.length}. Cut it to one line: the lint message and the skill hold the detail.`,
            },
          ]
        : []
    return [...rule, ...prose]
  })
}

function unlinkedSkills(input: DocumentInput): readonly Finding[] {
  const {run, document} = input
  const named = new Set(document.topic.namedSkills.map(skill => skill.name))
  return run.synced
    .filter(name => !named.has(name) && run.installed.has(name))
    .map(name => ({
      file: document.file,
      rule: 'skill-linked',
      message: `The operator skill \`${name}\` is installed, and the router does not name it. Link it as \`/${name}\` where an agent needs it, or add it to \`operator.codeStyle.ignore\`.`,
    }))
}

/** The router's size comes first and its unlinked skills last, in today's order. */
function documentFindings(input: DocumentInput): readonly Finding[] {
  const isRouter = input.document.file === input.run.settings.router
  return [
    ...(isRouter ? routerSizeFindings(input) : []),
    ...missingSkills(input),
    ...enforcedFindings(input),
    ...(isRouter ? unlinkedSkills(input) : []),
  ]
}

function routerMissing(settings: CodeStyleSettings): Finding {
  return {
    file: settings.router,
    rule: 'router-exists',
    message: `No code style router is at ${settings.router}. Write one, or set \`operator.codeStyle.router\` to the one the project has.`,
  }
}

const filesToRead = Effect.fnUntraced(function* (input: FilesInput) {
  const {root, paths, settings} = input
  const {router, topics} = settings
  if (paths !== undefined)
    return [...new Set(paths.map(path => Files.relative({root, path})))].filter(
      file =>
        file === router ||
        (file.startsWith(`${topics}/`) && file.endsWith('.md'))
    )
  const found = yield* Files.glob({
    cwd: `${root}/${topics}`,
    pattern: '**/*.md',
  })
  return [
    router,
    ...found.map(file => Files.relative({root, path: `${topics}/${file}`})),
  ]
})

export const make = Effect.gen(function* () {
  const project = yield* Project
  const skills = yield* Skills
  const oxlint = yield* Oxlint

  const read = Effect.fnUntraced(function* (input: ReadInput) {
    const {root, file} = input
    const text = yield* Files.readText(`${root}/${file}`)
    if (Option.isNone(text)) return Option.none<Document>()
    const topic = yield* skills.topicFile({text: text.value})
    return Option.some<Document>({file, text: text.value, topic})
  })

  const installedAmong = Effect.fnUntraced(function* (input: InstalledInput) {
    const {root, names} = input
    const installed = yield* Effect.filter(
      new Set(names),
      name => skills.installed({root, name}),
      {concurrency: 'unbounded'}
    )
    return new Set(installed)
  })

  const check = Effect.fn('CodeStyle.check')(function* (
    input: CodeStyleCheckInput
  ) {
    const {root, paths, flags = {}} = input
    const settings = yield* project.settings({
      root,
      key: 'codeStyle',
      schema: CodeStyleSettings,
      flags,
    })
    const files = yield* filesToRead({root, paths, settings})
    const documents = (yield* Effect.forEach(
      files,
      file => read({root, file}),
      {concurrency: 'unbounded'}
    )).flatMap(document => Option.toArray(document))
    const hasRouter = documents.some(({file}) => file === settings.router)
    const synced = hasRouter
      ? (yield* skills.synced).filter(name => !settings.ignore.includes(name))
      : []
    const installed = yield* installedAmong({
      root,
      names: [
        ...documents.flatMap(({topic}) =>
          topic.namedSkills.map(skill => skill.name)
        ),
        ...synced,
      ],
    })
    const enforces = documents.some(
      ({topic}) => topic.enforcedSections.length > 0
    )
    const rules = enforces
      ? yield* oxlint.rules({root}).pipe(Effect.result, Effect.asSome)
      : Option.none()
    const run: Run = {settings, installed, synced, rules}
    const missing =
      paths === undefined && !hasRouter ? [routerMissing(settings)] : []
    return Check.sorted([
      ...missing,
      ...documents.flatMap(document => documentFindings({run, document})),
    ])
  })

  return {check} satisfies CodeStyleShape
})
