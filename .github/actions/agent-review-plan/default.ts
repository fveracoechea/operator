/**
 * Prints the default of one `agent-review.yml` input, so the plan can tell a
 * caller's own value from one it left out.
 */
const [path = '', name = ''] = Bun.argv.slice(2)
const keys = ['on', 'workflow_call', 'inputs', name, 'default']
const value = keys.reduce<unknown>(
  (node, key) =>
    typeof node === 'object' && node !== null
      ? Reflect.get(node, key)
      : undefined,
  Bun.YAML.parse(await Bun.file(path).text())
)
process.stdout.write(typeof value === 'string' ? value : '')
