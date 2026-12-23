import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {ProjectRoot} from '../project/main.ts'
import {Structure} from './main.ts'

const STYLESHEET = 'src/styles.css'

const checked = Effect.fn('StructureStylesheetTest.checked')(function* (
  css: string
) {
  const root = yield* Files.tempFolder
  yield* Files.writeText({path: `${root}/${STYLESHEET}`, text: css})
  const structure = yield* Structure
  return yield* structure.check({root: ProjectRoot.make(root)})
})

async function check(css: string) {
  return EffectTest.run({layer: Structure.layer, effect: checked(css)})
}

/** The selector each finding names, in the order of the stylesheet. */
async function bare(css: string) {
  const findings = await check(css)
  return findings.map(
    finding =>
      /^`(?<selector>.+)` is a bare class/u.exec(finding.message)?.groups
        ?.selector
  )
}

describe('the stylesheet-class-reason rule', () => {
  test('a bare class with a comment right above it passes', async () => {
    expect(
      await bare(
        "/* The class only appears in the chart library's output. */\n.ts-chart-host {\n  color: red;\n}\n"
      )
    ).toEqual([])
  })

  test('a bare class in a compound selector fails, with its line', async () => {
    const findings = await check(
      ':root {\n  --x: 1;\n}\n\n.dark .landing-surface {\n  color: red;\n}\n'
    )
    expect(findings.map(({line}) => line)).toEqual([5])
    expect(findings[0]?.message).toStartWith(
      '`.dark .landing-surface` is a bare class'
    )
  })

  test('a blank line between the comment and the rule breaks the link', async () => {
    expect(await bare('/* why */\n\n.a {\n}\n')).toEqual(['.a'])
  })

  test('a comment above a selector list that ends in a class covers it', async () => {
    expect(await bare('/* why */\n:root,\n.dark {\n  --x: 1;\n}\n')).toEqual([])
  })

  test('a comment inside the previous rule does not count as above', async () => {
    expect(await bare('.a { /* why */ }\n.b {\n}\n')).toEqual(['.a', '.b'])
  })

  test('a class qualified by an element, an attribute or a pseudo-class is not bare', async () => {
    expect(
      await bare(
        'html.dark {\n}\n[data-open] {\n}\n:where(.dark) {\n}\nbody {\n}\n'
      )
    ).toEqual([])
  })

  test('rules inside @media and @layer are checked', async () => {
    expect(
      await bare(
        '@media (width > 40rem) {\n  .wide {\n  }\n}\n@layer components {\n  /* why */\n  .card {\n  }\n}\n'
      )
    ).toEqual(['.wide'])
  })

  test('@utility, @theme, @keyframes and nested rules are not', async () => {
    const css = [
      '@import "tailwindcss";',
      '@custom-variant dark (&:where(.dark, .dark *));',
      '@utility glass {\n  .inner { color: red; }\n}',
      '@theme {\n  --color-x: red;\n}',
      '@keyframes spin {\n  from { opacity: 0; }\n}',
      '/* why */\n.parent {\n  .child { color: red; }\n  &.active { color: blue; }\n}',
      '',
    ].join('\n')
    expect(await bare(css)).toEqual([])
  })

  test('a comment inside a selector is not its reason, and is not part of it', async () => {
    expect(await bare('.a /* why */ .b {\n}\n')).toEqual(['.a .b'])
  })

  test('a string in a selector is part of it, and gives its line', async () => {
    const findings = await check('\n"x" .a[title="{"] {\n}\n')
    expect(findings.map(({line}) => line)).toEqual([2])
    expect(findings[0]?.message).toStartWith(
      '`"x" .a[title="{"]` is a bare class'
    )
  })

  test('a brace inside a string or a comment does not open a block', async () => {
    expect(
      await bare('/* { */\n.a::after {\n  content: "}";\n}\n.b {\n}\n')
    ).toEqual(['.b'])
  })
})
