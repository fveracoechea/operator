export interface FenceInput {
  readonly body: string
  readonly language?: string
}

/** Markdown's inline syntax, so model prose renders as text and never as markup. */
const INLINE = /[\\`*_[\]<>|~]/gu

const WHITESPACE = /\s+/gu

const BACKTICKS = /`+/gu

/**
 * The two starts GitHub's autolink extension turns into a link with no markup
 * around them.
 */
const AUTOLINK = /:(?=\/\/)|(?<=www)\./giu

function oneLine(text: string) {
  return text.replaceAll(WHITESPACE, ' ').trim()
}

/**
 * Text that GitHub renders, written so that model prose taken from a pull
 * request can never turn into a mention, a link, markup or a block that breaks
 * out of its place.
 */
export const Markdown = {
  oneLine,
  plain: (text: string) =>
    oneLine(text)
      .replaceAll('&', '&amp;')
      .replaceAll(INLINE, match => `\\${match}`)
      .replaceAll(AUTOLINK, match => `\\${match}`)
      .replaceAll('#', '&#35;')
      .replaceAll('@', '&#64;'),
  code: (text: string) => `\`${text.replaceAll('`', '')}\``,
  fence: (input: FenceInput) => {
    const {body, language = ''} = input
    const runs = [...body.matchAll(BACKTICKS)].map(([run]) => run.length + 1)
    const ticks = '`'.repeat(Math.max(3, ...runs))
    return `${ticks}${language}\n${body}\n${ticks}`
  },
}
