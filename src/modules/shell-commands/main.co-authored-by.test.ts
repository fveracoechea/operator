import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Project} from '../project/main.ts'
import {ShellCommands} from './main.ts'

const layer = ShellCommands.layerNoDeps.pipe(
  Layer.provide(Layer.mock(Project, {testScripts: () => Effect.succeedNone}))
)

const TRAILER = 'Co-authored-by: Claude <noreply@anthropic.com>'

/**
 * The reason the Policy gives `command` run from a root that holds `files`,
 * where `{root}` in the command is that root's absolute path.
 */
async function coAuthoredBy(
  command: string,
  files: Record<string, string> = {}
) {
  return EffectTest.run({
    layer,
    effect: Effect.gen(function* () {
      const root = yield* Files.tempFolder
      yield* Files.writeText({path: `${root}/folder/.keep`, text: ''})
      for (const [name, text] of Object.entries(files))
        yield* Files.writeText({path: `${root}/${name}`, text})
      const shell = yield* ShellCommands
      return yield* shell.coAuthoredBy({
        command: command.replaceAll('{root}', root),
        root,
      })
    }),
  })
}

describe('ShellCommands.coAuthoredBy', () => {
  test.each([
    `git commit -m "fix: x" -m "${TRAILER}"`,
    'git commit -m "fix: x\n\nco-authored-by: Claude <noreply@anthropic.com>"',
    `git commit -m "$(cat <<'EOF'\nfix: x\n\n${TRAILER}\nEOF\n)"`,
    `git commit --amend -m "fix: x" -m "${TRAILER}"`,
    'git commit --trailer "Co-authored-by=A <a@b.c>" -m "fix: x"',
    'git commit --trailer "Co-authored-by = A <a@b.c>" -m "fix: x"',
    `git -C repo -c user.name=A commit -m "${TRAILER}"`,
    `git  -C  repo  commit -m "${TRAILER}"`,
    `git --no-pager -P --work-tree=repo commit -m "${TRAILER}"`,
    `cd repo && git add . && git commit -m "${TRAILER}"`,
    `cat > /tmp/m <<'EOF'\nfix: x\n\n${TRAILER}\nEOF\ngit commit -F /tmp/m`,
    `MSG="fix: x\n\n${TRAILER}"; git commit -m "$MSG"`,
    `git commit -F - <<'EOF'\nfix: x\n\n${TRAILER}\nEOF`,
  ])('denies %j, saying to remove the trailer', async command => {
    expect(Option.getOrThrow(await coAuthoredBy(command))).toContain(
      'Remove every Co-authored-by line'
    )
  })

  test.each([
    'git commit -F message.txt',
    'git commit --file="{root}/message.txt"',
    'git commit --amend --file message.txt',
    'git commit --file  message.txt',
    'git commit -Fmessage.txt',
    "git commit -F 'my message.txt'",
  ])('denies %j, whose message file carries the trailer', async command => {
    const message = `fix: x\n\n${TRAILER}\n`
    const files = {'message.txt': message, 'my message.txt': message}
    expect(Option.isSome(await coAuthoredBy(command, files))).toBe(true)
  })

  test.each([
    'git commit -m "fix: x"',
    'git commit -m "docs: explain the Co-authored-by policy"',
    `git log --grep "${TRAILER}"`,
    `git commit-tree HEAD^{tree} -m "${TRAILER}"`,
    `echo "${TRAILER}" > notes.txt`,
    'git commit --amend --no-edit',
    'git commit',
    'git commit -F clean.txt',
    'git commit -F missing.txt',
    'git commit -F folder',
    "git commit -F 'a\0b'",
    'grep -F trailer.txt notes && git commit -m "fix: x"',
    "git commit -F - <<'EOF'\nfix: x\nEOF",
  ])('allows %j', async command => {
    const files = {
      'clean.txt': 'fix: x\n',
      'trailer.txt': `${TRAILER}\n`,
      '-': `${TRAILER}\n`,
    }
    expect(await coAuthoredBy(command, files)).toEqual(Option.none())
  })
})
