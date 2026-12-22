import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const PALETTE = 'operator(no-numbered-palette)'
const ALPHA = 'operator(alpha-steps)'
const BADGE = 'operator(badge-variant)'

/** One component per case, so each file is one fixture. */
function component(className: string) {
  return `export function C() {\n  return <div className=${className} />\n}\n`
}

describe('the Mystique color rules', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'src/inline.tsx': component('"rounded-md bg-emerald-500 p-2"'),
        'src/cva-map.ts': [
          "import {cva} from 'class-variance-authority'",
          "export const outcome = cva('inline-flex', {",
          "  variants: {tone: {coverage: 'text-teal-400', saving: 'text-success'}},",
          '})',
          '',
        ].join('\n'),
        'src/variant.tsx': component(
          '"dark:text-emerald-400 hover:bg-red-500"'
        ),
        'src/template.tsx':
          'export function T(props: {on: boolean}) {\n  return <p className={`p-2 ${props.on ? "a" : "b"} border-rose-300`} />\n}\n',
        'src/keyword.tsx': component(
          '"text-white bg-black border-transparent fill-current stroke-inherit"'
        ),
        'src/semantic.tsx': component(
          '"text-success bg-warning/10 border-destructive text-muted-foreground"'
        ),
        'src/layout.tsx': component(
          '"grid-cols-12 gap-4 w-1/2 z-50 top-10 duration-300 delay-150 p-500"'
        ),
        'src/no-shade.tsx': component('"from-primary to-accent"'),

        'src/alpha-allowed.tsx': component(
          '"bg-warning/10 hover:bg-warning/20 text-sm/6 w-1/2 bg-linear-to-br/srgb"'
        ),
        'src/alpha-other.tsx': component('"bg-primary/8 ring-info/35"'),

        'src/badge-class.tsx':
          'export function B() {\n  return <Badge className="text-warning bg-warning/10">Late</Badge>\n}\n',
        'src/badge-cn.tsx':
          "export function B(props: {late: boolean}) {\n  return <Mystique.Badge className={cn('px-2', props.late && 'bg-badge-red-background')}>Late</Mystique.Badge>\n}\n",
        'src/badge-variant.tsx':
          'export function B() {\n  return <Badge variant="warning" className="px-2 text-xs">Late</Badge>\n}\n',
        'src/not-badge.tsx':
          'export function B() {\n  return <Chip className="text-warning">Late</Chip>\n}\n',

        'src/mono-tag-class.tsx':
          'export function B() {\n  return <MonoTag tone="neutral" className="bg-tag-brand">MSA</MonoTag>\n}\n',
        'src/mono-tag-brand-foreground.tsx':
          'export function B() {\n  return <MonoTag tone="neutral" className="text-brand-foreground">MSA</MonoTag>\n}\n',
        'src/mono-tag-brand-soft.tsx':
          'export function B() {\n  return <MonoTag tone="neutral" className="bg-brand-soft">MSA</MonoTag>\n}\n',
        'src/mono-tag-brand-fill.tsx':
          'export function B() {\n  return <MonoTag tone="neutral" className="bg-brand-fill">MSA</MonoTag>\n}\n',
        'src/constructor.tsx':
          'export function B() {\n  return <x.constructor className="text-warning">MSA</x.constructor>\n}\n',
        'src/status-tag-class.tsx':
          'export function B() {\n  return <StatusTag status="muted" className="text-destructive bg-destructive/10">Overdue</StatusTag>\n}\n',
        'src/count-pill-cn.tsx':
          "export function B(props: {on: boolean}) {\n  return <Mystique.CountPill className={cn('ml-1', props.on && 'bg-secondary')}>3</Mystique.CountPill>\n}\n",
        'src/label-layout.tsx':
          'export function B() {\n  return (\n    <>\n      <MonoTag tone="neutral" className="ml-2 shrink-0">MSA</MonoTag>\n      <StatusTag status="success" className="ml-2">Active</StatusTag>\n      <CountPill variant="neutral" className="ml-1">3</CountPill>\n    </>\n  )\n}\n',
      },
    })
    diagnostics = await lint(project)
  })

  test.each([
    ['an inline className', 'src/inline.tsx'],
    ['a string in a cva map', 'src/cva-map.ts'],
    ['a variant-prefixed class', 'src/variant.tsx'],
    ['a class in a template literal', 'src/template.tsx'],
  ])('%s with a numbered palette class fails', (_case, file) => {
    expect(codesFor(diagnostics, file, PALETTE)).toEqual([PALETTE])
  })

  test.each([
    ['keyword colors with no shade', 'src/keyword.tsx'],
    ['semantic tokens', 'src/semantic.tsx'],
    ['layout utilities with numbers', 'src/layout.tsx'],
    ['a hue name with no shade', 'src/no-shade.tsx'],
  ])('%s pass the palette rule', (_case, file) => {
    expect(codesFor(diagnostics, file, PALETTE)).toEqual([])
  })

  test('the default alpha steps pass, and a size or a fraction is not an alpha', () => {
    expect(codesFor(diagnostics, 'src/alpha-allowed.tsx', ALPHA)).toEqual([])
    expect(codesFor(diagnostics, 'src/semantic.tsx', ALPHA)).toEqual([])
  })

  test('another alpha step fails, once per class', () => {
    expect(codesFor(diagnostics, 'src/alpha-other.tsx', ALPHA)).toEqual([
      ALPHA,
      ALPHA,
    ])
    const [message] = messagesFor(diagnostics, 'src/alpha-other.tsx', ALPHA)
    expect(message).toContain('`bg-primary/8`')
    expect(message).toContain('/10, /20')
  })

  test('a Badge colored through className fails, through cn() too', () => {
    expect(codesFor(diagnostics, 'src/badge-class.tsx', BADGE)).toEqual([BADGE])
    expect(codesFor(diagnostics, 'src/badge-cn.tsx', BADGE)).toEqual([BADGE])
  })

  test('a Badge with a variant and layout classes passes, and so does another component', () => {
    expect(codesFor(diagnostics, 'src/badge-variant.tsx', BADGE)).toEqual([])
    expect(codesFor(diagnostics, 'src/not-badge.tsx', BADGE)).toEqual([])
  })

  test('a MonoTag, a StatusTag and a CountPill colored through className fail', () => {
    expect(codesFor(diagnostics, 'src/mono-tag-class.tsx', BADGE)).toEqual([
      BADGE,
    ])
    expect(codesFor(diagnostics, 'src/status-tag-class.tsx', BADGE)).toEqual([
      BADGE,
    ])
    expect(codesFor(diagnostics, 'src/count-pill-cn.tsx', BADGE)).toEqual([
      BADGE,
    ])
  })

  test.each([
    ['a tag token', 'src/mono-tag-class.tsx'],
    ['a brand foreground', 'src/mono-tag-brand-foreground.tsx'],
    ['a brand soft fill', 'src/mono-tag-brand-soft.tsx'],
    ['a brand fill', 'src/mono-tag-brand-fill.tsx'],
  ])('a label colored with %s alone fails', (_case, file) => {
    expect(codesFor(diagnostics, file, BADGE)).toEqual([BADGE])
  })

  test('a JSX name that only an Object prototype holds passes', () => {
    expect(codesFor(diagnostics, 'src/constructor.tsx', BADGE)).toEqual([])
  })

  test('a label with only layout classes passes', () => {
    expect(codesFor(diagnostics, 'src/label-layout.tsx', BADGE)).toEqual([])
  })

  test('the message names the prop that colors that label', () => {
    for (const [file, prop] of [
      ['src/badge-class.tsx', '`variant`'],
      ['src/mono-tag-class.tsx', '`tone`, such as `tone="neutral"`'],
      ['src/status-tag-class.tsx', '`status`, such as `status="warning"`'],
      ['src/count-pill-cn.tsx', '`variant`, such as `variant="neutral"`'],
    ] as const)
      expect(messagesFor(diagnostics, file, BADGE).at(0)).toContain(prop)
  })

  test('the Badge message says Badge is deprecated and names its replacements', () => {
    const [message] = messagesFor(diagnostics, 'src/badge-class.tsx', BADGE)
    expect(message).toContain('deprecated')
    expect(message).toContain('`MonoTag`')
    expect(message).not.toContain('variant="warning"')
  })

  test('each message ends with the mystique pointer', () => {
    for (const [file, code] of [
      ['src/inline.tsx', PALETTE],
      ['src/alpha-other.tsx', ALPHA],
    ] as const)
      expect(messagesFor(diagnostics, file, code).at(0)).toEndWith(
        'See the `mystique` skill, topic `color-and-variants.md`.'
      )
    for (const file of ['src/badge-class.tsx', 'src/mono-tag-class.tsx'])
      expect(messagesFor(diagnostics, file, BADGE).at(0)).toEndWith(
        'See the `mystique` skill, topic `components.md`.'
      )
  })
})

describe('a project that allows other alpha steps', () => {
  test('its steps replace the default', async () => {
    const project = await consumerProject({
      config: spreadConfig({
        rules: {'operator/alpha-steps': ['error', {steps: [15, 30]}]},
      }),
      files: {
        'src/a.tsx': component('"bg-primary/15 bg-primary/30"'),
        'src/b.tsx': component('"bg-primary/10"'),
      },
    })
    const diagnostics = await lint(project)
    expect(codesFor(diagnostics, 'src/a.tsx', ALPHA)).toEqual([])
    expect(codesFor(diagnostics, 'src/b.tsx', ALPHA)).toEqual([ALPHA])
  })
})
