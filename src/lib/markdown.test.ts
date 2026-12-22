import {describe, expect, test} from 'bun:test'

import {Markdown} from './markdown.ts'

describe('Markdown.plain', () => {
  test('turns no mention, link, emphasis, issue reference or HTML live', () => {
    expect(
      Markdown.plain('@org/team see [x](https://e.vil) *now* #12 <b>|~`_\\')
    ).toBe(
      '&#64;org/team see \\[x\\](https\\://e.vil) \\*now\\* &#35;12 \\<b\\>\\|\\~\\`\\_\\\\'
    )
  })

  test('breaks the scheme of a bare URL, so GitHub autolinks none of them', () => {
    expect(
      Markdown.plain('see https://e.vil/a?b=1 or HTTP://E.VIL, ftp://e.vil')
    ).toBe('see https\\://e.vil/a?b=1 or HTTP\\://E.VIL, ftp\\://e.vil')
  })

  test('breaks a bare www address, so GitHub autolinks none of them', () => {
    expect(Markdown.plain('at www.e.vil and (WWW.e.vil)')).toBe(
      'at www\\.e.vil and (WWW\\.e.vil)'
    )
  })

  test('leaves a colon and a dot that start no autolink as they are', () => {
    expect(Markdown.plain('note: a/b.ts at 1:2')).toBe('note: a/b.ts at 1:2')
  })

  test('folds every run of whitespace to one space, so the text stays one line', () => {
    expect(Markdown.plain('  one\n\ttwo\r\n three  ')).toBe('one two three')
  })

  test('escapes an ampersand before it writes its own entities', () => {
    expect(Markdown.plain('a & @b')).toBe('a &amp; &#64;b')
  })
})

describe('Markdown.code', () => {
  test('is inline code that no backtick in the text can close', () => {
    expect(Markdown.code('a`b`c')).toBe('`abc`')
  })
})

describe('Markdown.oneLine', () => {
  test('folds whitespace and trims, and escapes nothing', () => {
    expect(Markdown.oneLine(' *a*\n  @b ')).toBe('*a* @b')
  })
})

describe('Markdown.fence', () => {
  test('is a block in the language given', () => {
    expect(Markdown.fence({body: 'const a = 1', language: 'ts'})).toBe(
      '```ts\nconst a = 1\n```'
    )
  })

  test('outruns the longest backtick run in the body, so the body cannot close it', () => {
    expect(Markdown.fence({body: 'a ```` b'})).toBe('`````\na ```` b\n`````')
  })
})
