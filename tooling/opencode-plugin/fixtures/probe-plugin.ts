import type {Plugin} from '@opencode/plugin'

import {appendFileSync} from 'node:fs'
import {join} from 'node:path'

/**
 * A second plugin in the e2e consumer, which records each permission check
 * that reaches the evaluate hook so a test can pin the resources OpenCode
 * hands the gates, written out as an object because `Plugin.define` returns
 * its argument and the consumer then needs no `@opencode/plugin` install.
 */
const probe = {
  id: 'probe',
  async setup(ctx: Plugin.Context) {
    const file = join(ctx.location.directory, 'evaluated.jsonl')
    await ctx.permission.hook('evaluate', event => {
      const {action, resources} = event
      appendFileSync(file, `${JSON.stringify({action, resources})}\n`)
    })
  },
}

// oxlint-disable-next-line import/no-default-export -- OpenCode loads a plugin from its module's default export
export default probe
