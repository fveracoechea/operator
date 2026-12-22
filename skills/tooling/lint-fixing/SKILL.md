---
name: lint-fixing
description: 'Use when a lint error or warning has a gotcha the obvious fix misses: complexity, max-lines, import/no-namespace, promise-function-async, switch-exhaustiveness-check, no-unsafe-type-assertion, unbound-method, no-abusive-eslint-disable, or a React Compiler bailout.'
---

# Lint fixing

When one of these rules fires, read its file before you fix the code.
A rule that is absent here has no known gotcha, so fix it normally.

- `eslint/complexity`: [complexity.md](complexity.md)
- `eslint/max-lines`: [max-lines.md](max-lines.md)
- `import/no-namespace`: [no-namespace.md](no-namespace.md)
- `typescript/promise-function-async`: [promise-function-async.md](promise-function-async.md)
- `typescript/switch-exhaustiveness-check`: [switch-exhaustiveness-check.md](switch-exhaustiveness-check.md)
- `typescript/no-unsafe-type-assertion`: [no-unsafe-type-assertion.md](no-unsafe-type-assertion.md)
- `typescript/unbound-method`: [unbound-method.md](unbound-method.md)
- `unicorn/no-abusive-eslint-disable`: [no-abusive-eslint-disable.md](no-abusive-eslint-disable.md)
- `react/todo` and `react/unsupported-syntax`, the React Compiler bailouts: [react-compiler.md](react-compiler.md)
