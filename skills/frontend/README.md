# Frontend

Skills the Frontend team writes and hand-edits, for the libraries the team's applications are built on.

Every skill here has exactly one home, so no name in this directory appears under `vendor/` as well.
Write to the portable frontmatter floor, `name`, `description`, `license`, `compatibility`, and `metadata`, because opencode drops every other field without a word.
The frontmatter `name` and the directory name are the same string.
A skill detects the package runner from the lockfile instead of naming one, because a consumer may be on Bun or on npm.
`bun run lint:skills` fails on a hard-coded `npx`, `bunx`, `pnpm`, `yarn`, `npm` or `bun` command in inline code, a fenced block, or a script.
A line that must name one, such as a demo of an npm-only package, carries `runner-ok` in a trailing comment with the reason.

- **[react-best-practices](./react-best-practices/SKILL.md)** - Use when writing or changing client side React: an effect, derived state, a wasted re-render, a lazy chunk, or a data waterfall.
- **[react-composition](./react-composition/SKILL.md)** - Use when the API of a React component needs a shape: boolean props that multiply, a renderX prop, or parts that share state.
- **[tanstack-tools](./tanstack-tools/SKILL.md)** - Use when writing or changing code that uses a TanStack library: router, search params, loader, a query or mutation, form, a chart, or a server function.

## Install notes

`react-best-practices` tells an agent to write a real effect as `useEffect(function subscribeToResizeEvent() {}, [])`.
A consumer whose lint preset enables oxlint's `prefer-arrow-callback` sets `allowNamedFunctions: true`, because the fixer of that rule rewrites the name away.
Cerebro does not enable the rule.
