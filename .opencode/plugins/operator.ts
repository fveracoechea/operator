// Operator uses its own OpenCode plugin, from source rather than the published
// package, so a change to it applies in this repo on the next restart.
// A Consumer Project names `@fveracoechea/operator` in the `plugins` array of
// `opencode.json` instead.
//
// OpenCode's loader reads the default export, which is why the rule is off
// here, exactly as it is off at the published entry point.
// oxlint-disable-next-line import/no-default-export
export {default} from '../../src/opencode-server.ts'
