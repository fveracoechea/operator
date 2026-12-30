# structure

Fails on the structure rules oxlint cannot check, because they are about where files sit, what tool configs say, CSS, and the module graph.

```sh
operator structure [--project <dir>] [--exempt <globs>] [--source-root <dir>] [--stylesheet <path>]
```

## The rules

Each finding is one line, `file[:line]: rule: message`, and the message says how to fix it.

- **`test-beside-unit`**: a test file has its unit beside it. `a.test.ts` needs `a.ts` or `a.tsx` in the same folder. `a.dev-server.test.ts` is a second suite of `a.ts`, and `main.server.test.ts` covers `main.server.ts`.
- **`test-outside-source-root`**: no test sits in the source root itself, such as `src/app.test.ts`.
- **`tool-excludes-claude`**: every oxlint, oxfmt and knip config excludes `.claude/`, which holds synced skills and worktree copies. TypeScript and `bun test` skip dot directories on their own, so they need nothing.
- **`stylesheet-class-reason`**: every bare class selector in the app's stylesheet has a comment right above it that says why it cannot be a utility.
- **`test-script-no-roots`**: the `test` script in `package.json` passes no path to `bun test`, as `bun test . --isolate` does. `bun test` runs a file that matches any one path, so a root matches every file and `bun run test <file>` cannot narrow to one. `bun test` finds every test file on its own. Only the root `package.json` is checked.

### The Layout rules

A project whose oxlint config sets `settings.operator` gets five rules over the same [Layout](https://github.com/fveracoechea/operator/blob/main/docs/setup.md#configure-the-project-layout) the module lint rules read.
`settings: {operator: {}}` takes every default, and a project that sets no `settings.operator` gets none of the five.
They see the whole project, so the Command runs them, and the Hook and the Plugin do not.
Each message ends with the `deep-modules` skill topic that explains the fix.

- **`missing-entry`**: a folder under a module root that holds code has an object or framework entry, such as `main.ts`, `main.server.ts` or `$functions.ts`. A folder that holds only Schema entries passes. A folder may hold both `main.ts` and `main.server.ts`.
- **`missing-entry-test`**: each entry has its own test beside it. `main.ts` needs `main.test.ts` or `main.<scenario>.test.ts`, and `main.server.test.ts` covers only `main.server.ts`. The test may be `.ts` or `.tsx` whichever the entry is, so `main.test.tsx` covers `main.ts`.
- **`misplaced-file`**: code in an application or module root sits in a module, or in a library, caller, Workflow, route or tooling root, or is one of the `allowedFiles` or `workflowCallers`. A file directly in a module root belongs to no module. Tests, declarations and `*.config.ts` files may sit anywhere. `allowedFiles` defaults to TanStack Start's own files, `src/router.tsx`, `src/routeTree.gen.ts`, `src/client.tsx`, `src/server.ts` and `src/start.ts`, and a project that sets the list replaces them.
- **`module-cycle`**: no two modules, and no two sibling sub-modules, import each other, directly or through others. A type import counts. The finding names one import on each edge of the cycle. A lazy `import()` counts too, since it is still a dependency, and so does an import between modules of two module roots. A folder import such as `'../show'` reaches `show/index.ts`. A file Bun cannot parse is a finding of its own, because its imports are missing from the graph.
- **`module-name`**: a top-level module's folder is a term from the nearest `GLOSSARY.md` above its module root, in kebab case, singular or plural, or one of the `capabilities` that `settings.operator` lists. `people` names Person and `analyses` names Analysis. The search for the glossary goes above the project root, up to the folder that holds `.git`, so a monorepo's one glossary names the modules of `--project apps/web`.

`settings.operator` is read from the oxlint config file itself, as `tool-excludes-claude` reads it, so a JSON `extends` is not followed.
oxlint 1.96 does not carry `settings` across an `extends` either, in a JSON or a TypeScript config, so the lint rules read the same Layout.
A config that does not parse is a `tool-excludes-claude` finding, and the Layout rules do not run.

A bare class is a selector with a compound that starts with a class, such as `.card` or `.dark .card`.
`html.dark` and `:where(.dark)` are not bare.
The comment must touch the rule: a blank line between them breaks the link.
Rules inside `@media`, `@supports`, `@layer` and `@container` are checked, and `@utility`, `@theme`, `@keyframes` and nested rules are not.

The tool configs checked are `.oxlintrc.json[c]`, `oxlint.config.ts`, `.oxfmtrc.json[c]`, `oxfmt.config.ts`, `knip.json[c]`, `.knip.json[c]`, `knip.ts`, `knip.config.ts`, and the `knip` field of `package.json`.
A TypeScript config is imported and its default export read, so the check sees a spread of the shared ignore list.
`.claude`, `.claude/`, `.claude/**`, `./.claude/` and `**/.claude/**` all count, and `.claude/skills/**` does not, because it leaves the worktree copies in.

The walk skips `node_modules` and every dot directory.

## Settings

A project sets its values once, under `operator.structure` in `package.json`, so the Command, the Hook and the OpenCode Plugin all read the same ones:

```json
"operator": {
  "structure": {
    "exempt": ["src/routes/**/-*/*.test.tsx"],
    "sourceRoot": "src",
    "stylesheet": "src/styles.css",
    "off": ["module-name"]
  }
}
```

| Setting      | Default          | What it is                                                       |
| ------------ | ---------------- | ---------------------------------------------------------------- |
| `exempt`     | `[]`             | Globs of tests with no single unit, such as a route-level suite. |
| `sourceRoot` | `src`            | The folder no test may sit in directly.                          |
| `stylesheet` | `src/styles.css` | The app's stylesheet. A project with none has nothing checked.   |
| `off`        | `[]`             | Rules that report nothing, by name. An unknown name exits 3.     |

Each flag overrides its setting for one run, and `--exempt` takes the globs comma separated.
`off` has no flag.

## Exit codes

| Code | Meaning                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------- |
| 0    | No findings.                                                                                                              |
| 1    | Usage error.                                                                                                              |
| 2    | Findings, listed on stdout. The job fails.                                                                                |
| 3    | `operator.structure` or `settings.operator` is not valid, or `--project` is not a folder. The field or path is on stderr. |

## Wire it into CI

Add a script, and run it in the job that runs lint:

```json
"scripts": {
  "check:structure": "operator structure"
}
```

```yaml
- run: bun run check:structure
```

## Inside an agent

The `structure` Hook (Claude Code) and the OpenCode Plugin run the same check after each successful edit, on the files that edit touched only, and add the findings to what the agent reads.
Neither blocks the edit: CI is the enforcement.
[`claude-hooks`](claude-hooks.md) lists the Hook's `settings.json` fragment.
