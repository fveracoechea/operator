# `unicorn/no-abusive-eslint-disable`

The rule fails a disable comment that names no rule, such as `/* oxlint-disable */`, or `// oxlint-disable-next-line` with nothing after it.
Such a comment turns off every rule, the `operator/*` rules among them.
A reason after `--` does not make it pass.

## Name the rule that the line breaks

Write the rule id after the directive.
A disable of a `operator/*` rule also gives its reason after `--`, because `operator/disable-reason` fails it with none.

```ts
// oxlint-disable-next-line no-console -- the CLI prints its report
console.log(report)
```

## Put a generated file in `ignorePatterns`

A generator, such as the TanStack Router route tree, writes `/* eslint-disable */` at the top of its output on each run.
An edit of that comment does not stay, so do not edit it.
Lint has no reason to read a generated file, so list the file in `ignorePatterns` in `oxlint.config.ts`:

```ts
ignorePatterns: ['src/routeTree.gen.ts'],
```
