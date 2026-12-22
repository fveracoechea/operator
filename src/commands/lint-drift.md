# lint-drift

Fails on an oxlint bump nobody reviewed, and warns when oxlint is falling behind the registry.
oxlint ships new rules most weeks, and a bump that nobody reads turns the linter into a stranger.

```sh
operator lint-drift [--project <dir>] [--minor-threshold <n>] [--latest <version>]
```

## The reviewed version

`lint-drift` and [`lint-rule-changes`](lint-rule-changes.md) read the oxlint version whose rule changes the project last reviewed, from the `reviewed-oxlint-version` field of its `package.json`:

```json
"reviewed-oxlint-version": "1.85.0"
```

Without it, or without a `bun.lock` that pins oxlint, each Command names what is missing on stderr and exits 3.
That is a setup error, not drift, so the action fails the job without posting a comment.
`lint-drift` exits 2 when the registry cannot be asked, and the action treats that the same way: drift is unknown, not present.

Each outcome has its own exit code, carried by the `Oxlint` errors in `src/modules/oxlint/errors.ts`, so the action reads the code and never the report:

| Code | Meaning                                    |
| ---- | ------------------------------------------ |
| 0    | In sync.                                   |
| 1    | Usage error.                               |
| 2    | The registry could not be asked.           |
| 3    | Not configured: no field or no `bun.lock`. |
| 4    | Drift: an unreviewed bump. The job fails.  |
| 5    | Behind: the registry has moved on. Warns.  |

The version is bumped by hand, after reading the rule changes.
That is the whole point: the bump is the record that someone looked.

## The report

`lint-drift` reads the installed oxlint out of `bun.lock`, asks the registry for the latest with `bun info`, and prints a plain ASCII Markdown report on stdout with up to two sections:

- **Fails**, exit 4: the installed oxlint is not the reviewed version. Somebody bumped it without reading the rule changes.
- **Warns**, exit 5: the installed oxlint is a major behind the registry, or `--minor-threshold` minors behind. Default 5. The fix is a bump on its own pull request, so this never blocks the one at hand.

In sync, it prints one line and exits 0.
`--latest` skips the registry, for a run offline or in a test.
Nothing is installed: the lockfile is the record.

## Wire a consumer project

```json
"lint:drift": "bun run operator lint-drift",
"lint:rule-changes": "bun run operator lint-rule-changes"
```

Add the field, then run `lint:rule-changes` after each oxlint bump and set the reviewed version to match.

The `oxlint-drift` composite action runs `lint-drift` on every pull request and posts the report as a comment.
On a failure it appends the rule changes from `lint-rule-changes` and fails the job; on a warning it adds a job annotation and stays green.
The comment is one per pull request, edited in place on each push.
The root README has the caller workflow.
