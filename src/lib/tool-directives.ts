type Kind = 'suppression' | 'legal' | 'knip-tag' | 'directive'

/**
 * Where `operator/jsdoc-only` finds the token: at the start of a comment, at
 * the start of any line of it, or `other` for one that the linter's own parser,
 * the form of the comment or a JSDoc tag carries.
 */
type Anchor = 'comment' | 'line' | 'other'

interface ToolDirective {
  readonly token: string
  readonly kind: Kind
  readonly anchor: Anchor
}

/**
 * Every text a tool reads inside a comment, in the words of the `no-comments`
 * skill, which a test holds to this list.
 */
const DIRECTIVES: readonly ToolDirective[] = [
  {token: 'oxlint-disable', kind: 'suppression', anchor: 'other'},
  {token: 'oxlint-enable', kind: 'suppression', anchor: 'other'},
  {token: 'eslint-disable', kind: 'suppression', anchor: 'other'},
  {token: 'eslint-enable', kind: 'suppression', anchor: 'other'},
  {token: '@ts-expect-error', kind: 'suppression', anchor: 'comment'},
  {token: '@ts-ignore', kind: 'suppression', anchor: 'comment'},
  {token: '@ts-nocheck', kind: 'suppression', anchor: 'comment'},
  {token: 'Stryker disable', kind: 'suppression', anchor: 'comment'},
  {token: 'Stryker restore', kind: 'suppression', anchor: 'comment'},
  {token: 'biome-ignore', kind: 'suppression', anchor: 'comment'},
  {token: 'istanbul ignore', kind: 'suppression', anchor: 'comment'},
  {token: 'v8 ignore', kind: 'suppression', anchor: 'comment'},
  {token: 'c8 ignore', kind: 'suppression', anchor: 'comment'},
  {token: '/*!', kind: 'legal', anchor: 'other'},
  {token: '//!', kind: 'legal', anchor: 'other'},
  {token: '@license', kind: 'legal', anchor: 'line'},
  {token: '@preserve', kind: 'legal', anchor: 'line'},
  {token: '@public', kind: 'knip-tag', anchor: 'other'},
  {token: '@internal', kind: 'knip-tag', anchor: 'other'},
  {token: '@beta', kind: 'knip-tag', anchor: 'other'},
  {token: '@alias', kind: 'knip-tag', anchor: 'other'},
  {token: 'prettier-ignore', kind: 'directive', anchor: 'comment'},
  {token: '@vitest-environment', kind: 'directive', anchor: 'line'},
  {token: '@jsx', kind: 'directive', anchor: 'other'},
  {token: '@ts-check', kind: 'directive', anchor: 'comment'},
  {token: '/// <reference', kind: 'directive', anchor: 'other'},
  {token: '@deprecated', kind: 'directive', anchor: 'other'},
  {token: '#__PURE__', kind: 'directive', anchor: 'comment'},
  {token: '@__PURE__', kind: 'directive', anchor: 'comment'},
  {token: '#__NO_SIDE_EFFECTS__', kind: 'directive', anchor: 'comment'},
  {token: '@__NO_SIDE_EFFECTS__', kind: 'directive', anchor: 'comment'},
  {token: '@vite-ignore', kind: 'directive', anchor: 'comment'},
  {token: 'webpackChunkName', kind: 'directive', anchor: 'comment'},
  {token: 'webpackIgnore', kind: 'directive', anchor: 'comment'},
  {token: 'webpackMode', kind: 'directive', anchor: 'comment'},
  {token: 'webpackPrefetch', kind: 'directive', anchor: 'comment'},
  {token: 'webpackPreload', kind: 'directive', anchor: 'comment'},
  {token: 'webpackInclude', kind: 'directive', anchor: 'comment'},
  {token: 'webpackExclude', kind: 'directive', anchor: 'comment'},
  {token: 'webpackExports', kind: 'directive', anchor: 'comment'},
  {token: 'webpackFetchPriority', kind: 'directive', anchor: 'comment'},
]

function patternOf(directive: ToolDirective) {
  const token = directive.token.replaceAll(
    /[.*+?^${}()|[\]\\/]/gu,
    String.raw`\$&`
  )
  return directive.anchor === 'line'
    ? new RegExp(String.raw`^[\s*!]*${token}\b`, 'mu')
    : new RegExp(String.raw`^\s*${token}\b`, 'u')
}

const LEADING = DIRECTIVES.filter(({anchor}) => anchor !== 'other').map(
  directive => patternOf(directive)
)

/** Why a comment text must stay, when it holds a directive anywhere. */
function kindIn(text: string) {
  return DIRECTIVES.find(({token}) => text.includes(token))?.kind
}

/** Whether a comment's text, without its delimiters, starts with a directive. */
function leads(value: string) {
  return LEADING.some(pattern => pattern.test(value))
}

/** The one list of comments a tool reads, for Comment Sicko and the lint rules. */
export const ToolDirectives = {
  tokens: DIRECTIVES.map(({token}) => token),
  kindIn,
  leads,
}
