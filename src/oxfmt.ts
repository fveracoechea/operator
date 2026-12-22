import type {OxfmtConfig} from 'oxfmt'

/**
 * The directories the skills sync writes into a consumer project, plus husky,
 * since formatting the copied skills fights the sync on every run.
 */
export const defaultIgnorePatterns = ['.agents', '.claude', '.husky']

/**
 * Team Markdown is one sentence per line, which any reflow value joins back
 * into paragraphs.
 */
const PROSE_WRAP = 'preserve'

/**
 * Sorts the declarations, while the `sort-imports` lint rule sorts the
 * specifiers inside each one, and full sorting needs both.
 */
const SORT_IMPORTS: OxfmtConfig['sortImports'] = {
  newlinesBetween: true,
  order: 'asc',
  sortSideEffects: false,
  internalPattern: ['@/'],
  customGroups: [],
  groups: [
    'type',
    'side_effect_style',
    'side_effect',
    'internal',
    ['external', 'builtin'],
    ['parent', 'sibling', 'index'],
    'unknown',
  ],
}

/**
 * The Frontend team's oxfmt settings, which a project spreads into
 * `defineConfig` and overrides where it needs to, most often `ignorePatterns`.
 *
 * @see docs/adr/0011-operator-is-typescript-and-its-tools-run-under-bun.md
 */
export const oxfmtConfig: OxfmtConfig = {
  arrowParens: 'avoid',
  bracketSameLine: false,
  bracketSpacing: false,
  embeddedLanguageFormatting: 'auto',
  endOfLine: 'lf',
  htmlWhitespaceSensitivity: 'css',
  ignorePatterns: defaultIgnorePatterns,
  insertFinalNewline: true,
  jsdoc: {lineWrappingStyle: 'balance', preferCodeFences: true},
  objectWrap: 'preserve',
  overrides: [],
  printWidth: 80,
  proseWrap: PROSE_WRAP,
  quoteProps: 'as-needed',
  semi: false,
  singleQuote: true,
  sortImports: SORT_IMPORTS,
  sortPackageJson: false,
  sortTailwindcss: {
    functions: ['cn', 'cva', 'twMerge', 'clsx'],
  },
  tabWidth: 2,
  trailingComma: 'es5',
  useTabs: false,
}
