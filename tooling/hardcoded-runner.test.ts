import {describe, expect, test} from 'bun:test'

import {checkHardcodedRunners} from './hardcoded-runner.ts'

function md(text: string) {
  return [{path: 'tooling/x/SKILL.md', skill: 'x', text}]
}
function sh(text: string) {
  return [{path: 'tooling/x/verify.sh', skill: 'x', text}]
}

describe('checkHardcodedRunners', () => {
  test('flags a runner command in inline code', () => {
    const problems = checkHardcodedRunners(
      md('- Run `npx @tanstack/intent@latest list` from the root.')
    )
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('SKILL.md:1')
    expect(problems[0]).toContain('npx @tanstack/intent@latest list')
  })

  test('flags a runner command inside a fenced block', () => {
    const problems = checkHardcodedRunners(
      md('Then:\n\n```bash\n$ bunx esbuild --minify\n```\n')
    )
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('SKILL.md:4')
  })

  test('passes prose that names a runner, and inline code that only names one', () => {
    const problems = checkHardcodedRunners(
      md(
        'Pick the runner: `bunx` for `bun.lock`, `pnpm dlx` for `pnpm-lock.yaml`, and `npx` otherwise.\n' +
          'Then run `<runner> @tanstack/intent@latest list`.\n' +
          'npm is slower than bun here.'
      )
    )
    expect(problems).toEqual([])
  })

  test('flags a runner command in a shell script', () => {
    const problems = checkHardcodedRunners(
      sh(String.raw`old="$(npx --yes esbuild "$tmp/old.ts" --minify)"` + '\n')
    )
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('npx --yes esbuild')
  })

  test('reports the command up to the closing paren or operator', () => {
    const problems = checkHardcodedRunners(
      sh('out=$(npx foo --flag)\nnpx bar && echo done\n')
    )
    expect(problems).toHaveLength(2)
    expect(problems[0]).toContain('`npx foo --flag`')
    expect(problems[1]).toContain('`npx bar`')
  })

  test('names the exempt marker in the failure', () => {
    const problems = checkHardcodedRunners(sh('npx foo\n'))
    expect(problems[0]).toContain('runner-ok')
  })

  test('holds a skill named after a runtime to the same check', () => {
    const problems = checkHardcodedRunners([
      {
        path: 'tooling/bun/SKILL.md',
        skill: 'bun',
        text: 'Run `bun test` and `bunx tsc --noEmit`.',
      },
    ])
    expect(problems).toHaveLength(2)
  })

  test('passes a detection block', () => {
    const problems = checkHardcodedRunners(
      sh(
        [
          '# bunx has no --yes; it fetches a missing package by default.',
          'if [ -f "$root/bun.lock" ]; then',
          '  run=(bunx)',
          'elif [ -f "$root/pnpm-lock.yaml" ]; then',
          '  run=(pnpm dlx)',
          'elif command -v bunx > /dev/null 2>&1; then',
          '  run=(bunx)',
          'else',
          '  run=(npx --yes)',
          'fi',
          'out="$("$' + '{run[@]}" esbuild "$tmp/old.ts")"',
        ].join('\n')
      )
    )
    expect(problems).toEqual([])
  })

  test('skips a line carrying the exempt marker', () => {
    const problems = checkHardcodedRunners(
      sh('npx --yes cowsay hi # runner-ok: the demo is npm-only\n')
    )
    expect(problems).toEqual([])
  })

  test('reads any file that is not Markdown as code', () => {
    const problems = checkHardcodedRunners([
      {path: 'tooling/x/notes.txt', skill: 'x', text: 'npx foo\n'},
    ])
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('notes.txt:1')
  })

  test('reports every runner command on one line', () => {
    const problems = checkHardcodedRunners(
      md('Start with `pnpm <name>`, `python <path>`, or `bun <path>`.')
    )
    expect(problems).toHaveLength(2)
    expect(problems[0]).toContain('`pnpm <name>`')
    expect(problems[1]).toContain('`bun <path>`')
  })

  test('an exemption covers one command on a line, not the line', () => {
    const problems = checkHardcodedRunners(
      [
        {
          path: 'vendor/up/prototype/SKILL.md',
          skill: 'prototype',
          text: 'Start with `pnpm <name>` or `bun <path>`.',
        },
      ],
      [{skill: 'prototype', command: 'pnpm <name>', reason: 'an example'}]
    )
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('`bun <path>`')
  })

  test('passes a hit that an exemption covers by skill and command', () => {
    const problems = checkHardcodedRunners(
      [
        {
          path: 'vendor/up/prototype/SKILL.md',
          skill: 'prototype',
          text: 'Run `pnpm <name>`.',
        },
      ],
      [{skill: 'prototype', command: 'pnpm <name>', reason: 'an example'}]
    )
    expect(problems).toEqual([])
  })

  test('keeps flagging a hit the exemption names for another skill', () => {
    const problems = checkHardcodedRunners(
      [
        {
          path: 'vendor/up/other/SKILL.md',
          skill: 'other',
          text: 'Run `pnpm <name>`.',
        },
      ],
      [{skill: 'prototype', command: 'pnpm <name>', reason: 'an example'}]
    )
    expect(problems.some(problem => problem.includes('other/SKILL.md:1'))).toBe(
      true
    )
  })

  test('reports an exemption that covers nothing', () => {
    const problems = checkHardcodedRunners(md('No commands here.'), [
      {skill: 'x', command: 'npx gone', reason: 'was an example'},
    ])
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('matches no line')
  })
})
