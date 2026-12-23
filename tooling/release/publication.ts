import {Effect, Option} from 'effect'

import {Files} from '../../src/lib/files.ts'
import {Subprocess} from '../../src/lib/subprocess.ts'
import {changelogSection, pendingChangesets} from '../changesets.ts'
import {repoRoot} from '../skill-tree.ts'
import {Artifact} from './artifact.ts'
import {JsrClient} from './jsr-client.ts'

/** What JSR and the remote already hold of the version `package.json` names. */
export interface PublicationState {
  readonly pending: readonly string[]
  readonly onJsr: boolean
  readonly tagged: boolean
}

/**
 * A delivery the release still owes: the JSR version, or the tag and its GitHub
 * Release.
 */
export type Step = 'jsr' | 'tag'

export type Plan =
  | {readonly status: 'held'; readonly pending: readonly string[]}
  | {readonly status: 'released'}
  | {readonly status: 'publish'; readonly steps: readonly Step[]}

export interface TagInput {
  readonly name: string
  readonly version: string
}

export interface PublishInput {
  readonly out: string
}

/**
 * The deliveries a release still owes, held while a changeset is pending, and
 * JSR first, since the tag is immutable and must never name a version nobody
 * can install.
 */
function plan(state: PublicationState): Plan {
  const {pending, onJsr, tagged} = state
  if (pending.length > 0) return {status: 'held', pending}
  const steps: Step[] = []
  if (!onJsr) steps.push('jsr')
  if (!tagged) steps.push('tag')
  return steps.length === 0 ? {status: 'released'} : {status: 'publish', steps}
}

/** Runs a command in the checkout and dies with its stderr when it fails. */
const runInCheckout = Effect.fnUntraced(function* (cmd: readonly string[]) {
  const ran = yield* Subprocess.run({cmd, cwd: repoRoot})
  if (ran.exitCode !== 0)
    return yield* Effect.die(
      `${cmd.join(' ')} exited ${ran.exitCode}:\n${ran.stderr}`
    )
  return ran.stdout.trim()
})

const isTagged = Effect.fnUntraced(function* (tag: string) {
  const remote = yield* runInCheckout([
    'git',
    'ls-remote',
    '--tags',
    'origin',
    tag,
  ])
  return remote !== ''
})

/**
 * Cuts the `v<version>` tag and the GitHub Release that carries its changelog
 * entry.
 */
const cutTag = Effect.fnUntraced(function* (input: TagInput) {
  const {name, version} = input
  const tag = `v${version}`
  const changelog = yield* Files.readText(`${repoRoot}/CHANGELOG.md`)
  const notes = Option.match(changelog, {
    onNone: () => '',
    onSome: text => changelogSection(text, version),
  })
  yield* runInCheckout(['git', 'config', 'user.name', 'github-actions[bot]'])
  yield* runInCheckout([
    'git',
    'config',
    'user.email',
    '41898282+github-actions[bot]@users.noreply.github.com',
  ])
  yield* runInCheckout(['git', 'tag', '-a', tag, '-m', tag])
  yield* runInCheckout(['git', 'push', 'origin', tag])
  yield* runInCheckout([
    'gh',
    'release',
    'create',
    tag,
    '--title',
    tag,
    '--notes',
    notes || `\`jsr:${name}@${version}\` is on JSR.`,
  ])
})

/**
 * Stages the artifact, then sends only what the release still owes, so a retry
 * of a release that stopped halfway never publishes a version twice.
 *
 * @see tooling/README.md, section `release/`
 */
const publish = Effect.fnUntraced(function* (input: PublishInput) {
  const {out} = input
  const {name, version} = yield* Artifact.stage({root: repoRoot, out})
  const pending = yield* Effect.promise(async () => pendingChangesets())
  const onJsr = yield* JsrClient.hasVersion({name, version})
  const tagged = yield* isTagged(`v${version}`)
  const planned = plan({pending, onJsr, tagged})
  if (planned.status !== 'publish') return planned
  yield* Effect.forEach(planned.steps, step =>
    step === 'jsr' ? JsrClient.publish(out) : cutTag({name, version})
  )
  return planned
})

export const Publication = {plan, publish}
