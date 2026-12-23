#!/usr/bin/env bun
import {Effect} from 'effect'

/**
 * Claude Code runs a Hook on every tool call, so `operator claude-hooks <hook>`
 * loads the Hooks alone; every other call loads the whole of `src/cli.ts`.
 */
const dispatch = Effect.gen(function* () {
  const [command, name, ...rest] = Bun.argv.slice(2)
  if (command === 'claude-hooks' && name !== undefined && rest.length === 0) {
    const light = yield* Effect.promise(() => import('./hooks.ts'))
    if (light.isHook(name)) {
      light.runHook(name)
      return
    }
  }
  yield* Effect.promise(() => import('./cli.ts'))
})

await Effect.runPromise(dispatch)
