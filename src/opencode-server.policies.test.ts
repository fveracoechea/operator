import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {
  GPT,
  outcomes,
  patch,
  reasons,
  served,
  shell,
  skill,
  texts,
  verdicts,
  write,
} from './fixtures/opencode-calls.ts'
import {EffectTest} from './lib/effect-test.ts'
import {Files} from './lib/files.ts'

const ADR_DENIAL = 'written through the `domain-modeling` skill'

const NPM_DENIAL = '`npm` is not installed'

const PRETTIER_DENIAL = 'does not use Prettier'

describe('the shell Policies, in permission evaluation', () => {
  test('a package manager is denied, and the agent reads the Bun alternative', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({calls: [shell('npm install')]})
        expect(verdicts(got)).toEqual(['failed'])
        expect(reasons(got)).toContain(
          'This project is Bun only: `npm` is not installed. Use `bun install`'
        )
      }),
    }))

  test('Prettier is denied with the actionable reason', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({calls: [shell('prettier --version')]})
        expect(verdicts(got)).toEqual(['failed'])
        expect(reasons(got)).toContain(PRETTIER_DENIAL)
      }),
    }))

  test('one blocked subcommand denies the whole command', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          calls: [shell('git --version && npm install')],
        })
        expect(verdicts(got)).toEqual(['failed'])
        expect(reasons(got)).toContain(NPM_DENIAL)
      }),
    }))

  test('a command that only mentions a blocked program, or an ADR path, runs', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          calls: [
            shell('echo "drop npm and prettier"'),
            shell('cat docs/adr/0001.md || true'),
          ],
        })
        expect(verdicts(got)).toEqual(['ran', 'ran'])
      }),
    }))

  test('a commit whose message carries a Co-authored-by trailer is denied, also when an earlier part of the command writes the message file, and a clean commit runs', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const trailer = 'Co-authored-by: Claude <noreply@anthropic.com>'
        const got = yield* outcomes({
          calls: [
            shell(
              `git commit -m "$(cat <<'EOF'\nfix: x\n\n${trailer}\nEOF\n)"`
            ),
            shell(
              `cat > message.txt <<'EOF'\nfix: x\n\n${trailer}\nEOF\ngit commit -F message.txt`
            ),
            shell('git commit -m "fix: x" || true'),
          ],
        })
        expect(verdicts(got)).toEqual(['failed', 'failed', 'ran'])
        expect(reasons(got)).toContain('Remove every Co-authored-by line')
      }),
    }))

  test("a bare bun test is denied, naming the project's test script, and bun run test runs", async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          files: {'package.json': '{"scripts": {"test": "echo tested"}}'},
          calls: [shell('bun test src'), shell('bun run test')],
        })
        expect(verdicts(got)).toEqual(['failed', 'ran'])
        expect(reasons(got)).toContain(
          'Run `bun run test`, which runs `echo tested`'
        )
        expect(texts(got)[1]).toContain('tested')
      }),
    }))

  test('the first command a Policy denies gives the reason, whichever Policy denies a later one', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          files: {'package.json': '{"scripts": {"test": "echo tested"}}'},
          calls: [shell('bun test src && prettier --version')],
        })
        expect(verdicts(got)).toEqual(['failed'])
        expect(reasons(got)).toContain('Run `bun run test`')
        expect(reasons(got)).not.toContain(PRETTIER_DENIAL)
      }),
    }))
})

describe('the ADR gate, in permission evaluation', () => {
  test('a write under docs/adr is denied and writes nothing, and one outside runs', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {directory, calls} = yield* served({})
        const ran = yield* calls([
          write('docs/adr/0099-new.md'),
          write('src/a.ts'),
        ])
        const adr = yield* Files.exists(`${directory}/docs/adr/0099-new.md`)
        const other = yield* Files.exists(`${directory}/src/a.ts`)
        expect(verdicts(ran.outcomes)).toEqual(['failed', 'ran'])
        expect(reasons(ran.outcomes)).toContain(ADR_DENIAL)
        expect({adr, other}).toEqual({adr: false, other: true})
      }),
    }))

  test('a patch that touches an ADR and another file is denied whole', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {directory, calls} = yield* served({model: GPT})
        const ran = yield* calls([
          patch(
            '*** Add File: src/b.ts',
            '+export const b = 1',
            '*** Add File: docs/adr/0099-b.md',
            '+# B'
          ),
        ])
        const other = yield* Files.exists(`${directory}/src/b.ts`)
        expect(verdicts(ran.outcomes)).toEqual(['failed'])
        expect(reasons(ran.outcomes)).toContain(ADR_DENIAL)
        expect(other).toBe(false)
      }),
    }))
})

describe('the ADR grant', () => {
  test('loading domain-modeling grants its session only, and lifts no other Policy', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {calls} = yield* served({skills: ['domain-modeling']})
        const granted = yield* calls([
          write('docs/adr/0098-before.md'),
          skill('domain-modeling'),
          write('docs/adr/0099-new.md'),
          shell('npm install'),
        ])
        const sibling = yield* calls([write('docs/adr/0100-other.md')])
        expect(verdicts(granted.outcomes)).toEqual([
          'failed',
          'ran',
          'ran',
          'failed',
        ])
        expect(reasons(granted.outcomes)).toContain(NPM_DENIAL)
        expect(verdicts(sibling.outcomes)).toEqual(['failed'])
        expect(reasons(sibling.outcomes)).toContain(ADR_DENIAL)
        expect(reasons(sibling.outcomes)).toContain('docs/adr-guide.md')
      }),
    }))

  test('unrelated and retired Skills do not grant, even when they load', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          skills: ['bun', 'adr'],
          calls: [
            skill('bun'),
            write('docs/adr/0099-new.md'),
            skill('adr'),
            write('docs/adr/0099-new.md'),
          ],
        })
        expect(verdicts(got)).toEqual(['ran', 'failed', 'ran', 'failed'])
        expect(reasons(got)).toContain(ADR_DENIAL)
      }),
    }))

  test('a skill load that fails does not grant', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          calls: [skill('domain-modeling'), write('docs/adr/0099-new.md')],
        })
        expect(verdicts(got)).toEqual(['failed', 'failed'])
        expect(reasons(got)).toContain(ADR_DENIAL)
      }),
    }))
})

describe('options.disable', () => {
  test('turns off each named Policy and keeps the others on, with nothing logged', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {calls, operatorLogs} = yield* served({
          files: {'package.json': '{"scripts": {"test": "echo tested"}}'},
          options: {disable: ['block-prettier', 'bun-run-test', 'adr-gate']},
        })
        const ran = yield* calls([
          shell('prettier --version || true'),
          shell('bun test src || true'),
          write('docs/adr/0099-new.md'),
          shell('npm install'),
        ])
        expect(verdicts(ran.outcomes)).toEqual(['ran', 'ran', 'ran', 'failed'])
        expect(reasons(ran.outcomes)).toContain(NPM_DENIAL)
        expect(operatorLogs()).toEqual([])
      }),
    }))

  test('a disabled bun-only lets a package manager run, and block-prettier stays on', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          options: {disable: ['bun-only']},
          calls: [shell('npm --version || true'), shell('prettier --version')],
        })
        expect(verdicts(got)).toEqual(['ran', 'failed'])
        expect(reasons(got)).toContain(PRETTIER_DENIAL)
      }),
    }))

  test('the retired format-on-save name is accepted and logged, so the other names in the list still apply', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {calls, operatorLogs} = yield* served({
          options: {disable: ['format-on-save', 'block-prettier']},
        })
        const ran = yield* calls([shell('prettier --version || true')])
        expect(verdicts(ran.outcomes)).toEqual(['ran'])
        expect(operatorLogs().map(entry => entry.level)).toEqual(['Info'])
        expect(operatorLogs()[0]?.message).toContain(
          "format-on-save is gone from the plugin; set OpenCode's formatter config instead"
        )
      }),
    }))

  test.each([
    ['an unknown name', ['block-prettier', 'eslint']],
    ['a string', 'block-prettier'],
    ['a non-string entry', ['block-prettier', 1]],
  ])('%s logs one warning and keeps every Policy on', async (_name, disable) =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {calls, operatorLogs} = yield* served({options: {disable}})
        const ran = yield* calls([shell('prettier --version')])
        expect(verdicts(ran.outcomes)).toEqual(['failed'])
        expect(operatorLogs().map(entry => entry.level)).toEqual(['Warn'])
        expect(operatorLogs()[0]?.message).toContain(
          'operator: options.disable must be an array of block-prettier, bun-only, bun-run-test, no-co-authored-by, adr-gate, structure, code-style; got '
        )
      }),
    })
  )
})
