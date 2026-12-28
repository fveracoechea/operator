---
name: tanstack-tools
description: 'Use when writing or changing code that uses a TanStack library: router, search params, loader, a query or mutation, store, form, a chart, or a server function.'
---

# TanStack tools

Read the topic file for the change in front of you.
A change that spans two libraries reads two files.

**The validation boundary is the feature's boundary Schema: zod, or Effect Schema through `Schema.toStandardSchemaV1` once the feature is on Effect.**
Untrusted data gets a Schema, and data a feature sends or receives parses with the one in the feature's `schemas.ts`.
The Schema is the runtime parse and, through `z.infer<typeof X>` or `typeof X.Type`, the type, so write no guard and no parallel `interface`.
TanStack Router and Form take a Standard Schema directly, with no adapter; add `zod` (v4) when the project lacks it.
A feature moves from zod to Effect Schema in one pull request, its forms with it, never project-wide in one step.

**A feature owns its `queryOptions`, `mutationOptions`, `selectors` and `formOptions` as groups on its interface object.**
The feature's own files import a group through its relative path, such as `./query-options`, and every other caller reads it off the object, as in `Invoices.queryOptions.list()`.
A capability, such as the HTTP client for a backend, exposes none of these groups.
The `deep-modules` skill, topic `sub-modules.md`, owns the group files, their folders and the interface object.

**Every server data read goes through `@tanstack/react-query`, and a loader warms it with `queryClient.query()` or `queryClient.infiniteQuery()`.**
Both arrived in `@tanstack/react-query` 5.102.
`fetchQuery`, `prefetchQuery`, `ensureQueryData` and their three infinite twins go in the next major; below 5.102 keep the name the project already uses.

## Load the package's own skills first

TanStack packages that ship skills version them with the package, and `@tanstack/intent` lists them.
They cover the API; this skill covers the team's conventions.
Load one for a substantial change, and skip it for a rename or a fix inside a pattern the project already repeats.

From the workspace root:

- Pick the runner from the lockfile: `bunx` for `bun.lock` or `bun.lockb`, `pnpm dlx` for `pnpm-lock.yaml`, `npx` for `package-lock.json` or `npm-shrinkwrap.json`. With any other lockfile, or none, `bunx` when it is installed and `npx` otherwise.
- Run `list`, then `load <package>#<skill>` for the closest match, and follow it. Run both through the project's `intent` script when `package.json` has one, and through `<runner> @tanstack/intent@latest` otherwise. A second package earns a second load. For Start work, the core skill of `@tanstack/start-client-core` routes to the rest.
- The script exists because another dependency can own `node_modules/.bin/intent`; it runs `node_modules/@tanstack/intent/dist/cli.mjs` directly. The `Load:` line under each skill in `list` calls that bare binary, so take only its `<package>#<skill>`.

`intent.skills` in `package.json` is the allowlist of packages that may contribute skills, and `intent.exclude` drops single skills after it resolves.
Only a package that ships a `skills/` directory is found, so add a package to the allowlist when its skills first appear upstream; added earlier, `list` reports it as undiscovered.

## Pick the task

### Router (`@tanstack/react-router`)

- **Creating or structuring a route**: [router-creating-a-route.md](router-creating-a-route.md).
- **Adding or changing a search param**: [router-query-params.md](router-query-params.md).

### Start (`@tanstack/react-start`)

- **A server function**: [start-server-functions.md](start-server-functions.md). The module that owns it follows the `deep-modules` skill.
- **A route's SSR mode or loader**: [start-routes-and-ssr.md](start-routes-and-ssr.md). The loader section applies without Start too.

### Query (`@tanstack/react-query`)

- **Transforming query data with `select`**: [query-select.md](query-select.md).
- **Writing or changing a mutation**: [query-mutations.md](query-mutations.md).

### Store (`@tanstack/react-store`)

- **Sharing a machine snapshot with React subscribers**: [store.md](store.md).

### Form (`@tanstack/react-form`)

- **Building or changing a form**: [form-validation.md](form-validation.md).

### Charts (`@tanstack/charts`)

- **Drawing or changing a chart, or choosing its colors**: [charts.md](charts.md).
