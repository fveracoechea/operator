import type {Plugin} from '@oxlint/plugins'

import {LintRules} from './modules/lint-rules/main.ts'

/**
 * The jarvis oxlint plugin, which oxlint loads from the default export, and
 * whose rule messages each end with the skill topic that explains the fix.
 *
 * @see docs/adr/0015-jarvis-ships-a-shared-oxlint-config.md
 */
const plugin: Plugin = {meta: {name: 'jarvis'}, rules: LintRules.rules}

// oxlint-disable-next-line import/no-default-export -- oxlint loads a JS plugin from its default export
export default plugin
