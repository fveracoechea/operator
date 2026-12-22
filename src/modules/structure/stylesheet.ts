export interface BareClass {
  readonly selector: string
  readonly line: number
}

/**
 * `rule` is a style rule, whose nested rules belong to it, `group` is an
 * at-rule whose rules stand alone, such as `@media` or `@layer`, and `opaque`
 * is any other block, such as `@utility`, `@theme`, `@keyframes` or a nested
 * rule.
 */
type Block = 'rule' | 'group' | 'opaque'

const GROUP_AT_RULE = /^@(?:media|supports|layer|container|scope)\b/u

interface SplitInput {
  readonly text: string
  readonly separator: RegExp
}

/** Splits on `separator` outside parentheses and brackets. */
function splitTopLevel(input: SplitInput) {
  const {text, separator} = input
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const char of text) {
    if ('(['.includes(char)) depth += 1
    if (')]'.includes(char)) depth -= 1
    if (depth === 0 && separator.test(char)) {
      parts.push(current)
      current = ''
    } else {
      current += char
    }
  }
  parts.push(current)
  return parts.map(part => part.trim()).filter(part => part !== '')
}

/**
 * A selector is bare when one of its compounds starts with a class, such as
 * `.landing` or `.dark .landing`, while `html.dark` qualifies the class with an
 * element.
 */
function isBareClassSelector(selector: string) {
  return splitTopLevel({text: selector, separator: /,/u}).some(complex =>
    splitTopLevel({text: complex, separator: /[\s>+~]/u}).some(compound =>
      compound.startsWith('.')
    )
  )
}

interface AtInput {
  readonly css: string
  readonly index: number
}

function lineAt(input: AtInput) {
  const {css, index} = input
  return css.slice(0, index).split('\n').length
}

/** The index just past a comment or a string that starts at `index`. */
function skipOpaque(input: AtInput) {
  const {css, index} = input
  const char = css[index]
  if (char === '/' && css[index + 1] === '*') {
    const end = css.indexOf('*/', index + 2)
    return end === -1 ? css.length : end + 2
  }
  let at = index + 1
  while (at < css.length && css[at] !== char) at += css[at] === '\\' ? 2 : 1
  return at + 1
}

/**
 * What the scan holds between two blocks: the selector or at-rule prelude read
 * so far, where it started, and whether a comment sits right above it.
 */
class Scan {
  readonly found: BareClass[] = []
  readonly stack: Block[] = []
  prelude = ''
  start = -1
  commented = false
  newlines = 0

  constructor(readonly css: string) {}

  reset() {
    this.prelude = ''
    this.start = -1
    this.commented = false
    this.newlines = 0
  }

  addToPrelude(at: number, text: string) {
    if (this.start === -1) this.start = at
    this.prelude += text
  }

  readComment() {
    if (this.start !== -1) return
    this.commented = true
    this.newlines = 0
  }

  readSpace(char: string) {
    if (char !== '\n') return
    this.newlines += 1
    if (this.newlines > 1) this.commented = false
  }

  open() {
    const text = this.prelude.trim().replaceAll(/\s+/gu, ' ')
    const parent = this.stack.at(-1)
    if (text.startsWith('@')) {
      this.stack.push(
        GROUP_AT_RULE.test(text) && parent !== 'rule' ? 'group' : 'opaque'
      )
      return
    }
    if (parent !== undefined && parent !== 'group') {
      this.stack.push('opaque')
      return
    }
    if (isBareClassSelector(text) && !this.commented)
      this.found.push({
        selector: text,
        line: lineAt({css: this.css, index: this.start}),
      })
    this.stack.push('rule')
  }

  read(index: number) {
    const {css} = this
    const char = css[index] ?? ''
    const isComment = char === '/' && css[index + 1] === '*'
    if (isComment || char === '"' || char === "'") {
      const end = skipOpaque({css, index})
      if (isComment) this.readComment()
      else this.addToPrelude(index, css.slice(index, end))
      return end
    }
    if (char === '{') {
      this.open()
      this.reset()
    } else if (char === '}') {
      this.stack.pop()
      this.reset()
    } else if (char === ';') {
      this.reset()
    } else if (this.start === -1 && /\s/u.test(char)) {
      this.readSpace(char)
    } else {
      this.addToPrelude(index, char)
    }
    return index + 1
  }
}

/**
 * Each style rule with a bare class selector and no comment right above it, at
 * the top level or inside a grouping at-rule, where the comment is the reason
 * the class cannot be a utility and a blank line between the two breaks the
 * link.
 */
function bareClassesWithoutReason(css: string): readonly BareClass[] {
  const scan = new Scan(css)
  let index = 0
  while (index < css.length) index = scan.read(index)
  return scan.found
}

export const Stylesheet = {bareClassesWithoutReason}
