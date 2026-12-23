/**
 * OpenCode's plugin loader rule, as a Bun preload: it serves a plugin only its
 * own `effect` and `@opencode/plugin`, and fails a plugin that loads one of
 * the `@opencode/plugin` files it does not serve from its own `node_modules`
 * (`ensurePluginRuntime` in `packages/plugin/src/runtime.ts` at v2.5.1).
 */
const UNSERVED =
  /[/\\]node_modules[/\\]@opencode[/\\]plugin[/\\]dist[/\\](?:source\.|runtime|gui[/\\]|(?:[^/\\]+[/\\])?internal[/\\])/u

Bun.plugin({
  name: 'opencode-plugin-loader',
  setup(build) {
    build.onLoad({filter: UNSERVED}, args => {
      throw new Error(`${args.path} is not provided by OpenCode`)
    })
  },
})
