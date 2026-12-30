# mutate

Mutates the units an agent names, or the lines changed since a ref, with [StrykerJS](https://stryker-mutator.io), and lists each mutant that the tests beside the unit let through.
The code-review Workflow's mutation testing Verification Step runs the same mutation testing in-process, when a project turns on `mutation-testing` in `.github/agent-review.json`.
Run it by hand on one unit to check that a new test kills a survivor.
The agent review round also runs it in CI, in 4 shards, when a consumer turns on its `mutation-testing` input (see [Run the review bots on your pull requests](../../README.md#run-the-review-bots-on-your-pull-requests)).

```sh
operator mutate [files...] [--since <ref> [--base <ref>] [--changed-only]] [--project <dir>] [--shard <i>/<n> [--timings <file>]] [--time-limit <minutes>] [--write-timings <file>] [--cores <n>]
```

- A file is a source file, or a test file that stands for the unit beside it. `a.test.ts` stands for `a.ts`, and `a.dev-server.test.ts` for `a.dev-server.ts` or `a.ts`, through the same mapping that `operator structure` uses for `test-beside-unit`.
- `--since <ref>` mutates the lines that changed between the merge base with `<ref>` and the working tree, so commits, staged and unstaged edits all count. An untracked file counts as a whole. A changed test file adds its whole unit, so an agent that changed a test sees whether that test can fail.
- `--changed-only`, with `--since`, mutates only the changed lines: a changed test file adds nothing. Review checks changed source lines and also checks the whole unit when only its test changes, including a removed assertion.
- `--base <ref>`, with `--since`, names the branch's base branch. Only the files the branch changes since its merge base with `<ref>` count, and the lines a merge of `<ref>` brought in after `--since` are left out, as the review bots read them. The agent review round runs with it, so merging the base branch into a reviewed pull request adds nothing to the next round.
- Files and `--since` add up, and a unit named whole is mutated whole.
- With no file and no `--since`, the Command exits 1. It never mutates the whole project.
- `--shard <i>/<n>` mutates only shard `i` of `n`. Each unit goes, heaviest first by the lines it mutates, to the shard with the fewest lines so far, so every shard computes the same split. Run time also grows with the unit's beside tests, which the split cannot see. A shard with no unit reports nothing to mutate and exits 0.
- `--timings <file>`, with `--shard`, splits the units by the run time each took before, from a file that `--write-timings` wrote. A unit the file does not name weighs its lines at the named units' time per line. With no such file, the split is by lines. The code-review Workflow's mutation Step deals its shards the same way, from its cached timings.
- `--write-timings <file>` writes `{"version": 1, "units": {"<unit>": <milliseconds>}}`, with the run time of each unit this run mutated.
- `--time-limit <minutes>` stops the units still running at the limit, and starts no unit after it. Each unit that did not finish is an error on stderr, and the run exits 4. The survivors of the units that finished still print.
- It never mutates a test, a `*.generated.*` file, a file in a `generated` folder, a file that `ignore` names, or a file that is not JavaScript or TypeScript. `--since` skips such a file, and a named one is a usage error that says why.

## Choose the mutations

`operator mutate` reads `operator.mutate.selection` from the project's `package.json`.
The default is `"focused"`, including after an upgrade. Set `"selection": "broad"` to keep the previous Stryker selection and its effect on the exit status.
[Code review](../../docs/agent-review.md#mutation-testing) reads `mutation-selection` from `.github/agent-review.json` at the base, with the same default and options.
Selection controls which changes Stryker tries, independently of which findings block a run.

- **Focused** checks conditions, equality and comparisons, logical operators, negation and boolean literals (`ConditionalExpression`, `EqualityOperator`, `LogicalOperator`, `BooleanLiteral`). It also checks arithmetic, assignments, unary operations, updates and block removal (`ArithmeticOperator`, `AssignmentOperator`, `UnaryOperator`, `UpdateOperator`, `BlockStatement`).
- **Broad** also checks strings including class names, arrays, methods such as `sort()` and `reverse()`, objects, regular expressions, arrow functions, calls and optional chaining. Choose it when callers rely on an exact payment status, error tag or sort order. For example, supply `['Zoe', 'Ann']` and assert `['Ann', 'Zoe']` so removing `sort()` fails even though both names are still present.

Both selections exclude Effect metadata: the first string argument of `Effect.fn` and the keys of `Context.Service` and `Context.Reference`.
Operator matches those namespace forms by name, so broad selection can still mutate a renamed import.
Both also keep the project's `mutator.excludedMutations` from its Stryker configuration.

After editing only `src/adult.test.ts`, run `operator mutate src/adult.ts` (or name the test itself).
If `age >= 18` survives as `age > 18`, assert that a verified 18-year-old qualifies and rerun the same command.
Use `operator mutate --since main --changed-only` to check changed source lines across a branch.

## How a unit is tested

Each unit gets its own Stryker run, and several units run at once.
The Stryker test workers of all running units add up to at most 4, or to `--cores <n>` or the `cores` setting, and never to more than the machine's cores.
One unit alone gets every worker, and more units than workers share one worker each and wait their turn.
A local run and a CI shard pick the same units and mutants, so only the scheduling differs.
For each mutant, Stryker runs the project's own test script on the tests beside the unit: `bun run test --bail <tests>`, or `bun test --bail <tests>` when `package.json` has no `test` script.
The script's flags and environment apply, such as `--isolate` or `TZ=UTC`.
`--bail` ends the run at the first failing test, so a mutant that breaks a component render is killed at once, instead of every test waiting out its timeout.
`operator structure` reports a `test` script with a path root as `test-script-no-roots`, because such a script cannot narrow to the beside tests.

Only the tests beside the unit run.
A test in another folder, such as a route-level suite, cannot kill a mutant of the unit.
A unit with no test beside it is an `untested` finding, and runs no mutant.

Before any mutant, the beside tests run once.
When they pass no test and fail none, as when every suite is `describe.skipIf` on a build that is not there, the unit is a `not tested` finding with the counts Bun printed, and runs no mutant.
Bun exits 0 for such a run, so without this check Stryker would score every mutant a survivor that no test ran against.
A unit whose tests run at least one test is mutated as usual, also when some of its tests skip.
The check reads Bun's test summary, so with a runner that prints another summary it cannot tell, and the unit is mutated as usual.

The tests run in a new process for each mutant, so a `mock.module` call works as it does under `bun run test`.
Operator uses Stryker's built-in `command` test runner for this (ADR-0012).
The Bun runner plugin, `@hughescr/stryker-bun-runner`, loads each mutated file before the tests, and then a suite's `mock.module` of a module that the unit imports has no effect (#183).

## Output

Each survivor is one line, `file:line: survived: <Mutator>: <original> to <replacement>`, in plain ASCII with no colour:

```text
src/lib/age.ts:2: survived: ConditionalExpression: `age >= 18` to `true`

mutate: 1 survivor in 1 unit, score 80.0 (break 100).
To kill a survivor, read the `testing` skill, topic `mutation-testing.md`.
```

A unit whose tests ran no test is one line, `file: not tested: <why>`, beside the `untested` lines:

```text
src/server.ts: not tested: The tests beside this unit ran no test (26 skipped), so no mutant ran. Run `bun run test --bail 'src/server.test.ts'` to see why.
```

A mutant that no beside test reaches counts as a survivor, because a line that no test runs is a test gap too.
The score is the killed and timed-out mutants over all the scored ones.
A mutant that does not compile or that Stryker ignores does not count.

## Settings

A project sets its values once, under `operator.mutate` in `package.json`:

```json
"operator": {
  "mutate": {
    "ignore": ["src/legacy/**"],
    "break": 100
  }
}
```

| Setting  | Default | What it is                                                                                                                        |
| -------- | ------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `ignore` | `[]`    | Globs of files never to mutate, on top of tests and generated files.                                                              |
| `break`  | `100`   | The score, from 0 to 100, at or above which survivors still exit 0. The survivors still print. The agent review round ignores it. |
| `cores`  | `4`     | The Stryker test workers a run shares across its units, never more than the machine's cores. `--cores` overrides it.              |

## Choose enforcement

For advisory survivors in a new setup, set `operator.mutate.break` to `0` in `package.json`. The Command prints every survivor even when the score meets the threshold.
Keep an existing threshold to preserve its exit behavior. The default `100` fails on any survivor. Missing or skipped tests still exit 2 and an incomplete run exits 4 at every threshold.
Review is opt-in and has its own [enforcement setting](../../docs/agent-review.md#mutation-testing). A CLI threshold never changes a review verdict.

For each survivor, identify an allowed input where the replacement changes a required result or side effect. For `age >= 18` replaced by `true`, check 17 and the boundary at 18, then rerun `operator mutate src/lib/age.ts`.
Check nearby cases that rely on the same rule. If no valid input can change an observable outcome, explain why the mutant is equivalent in review. Leave the finding visible; an unexplained survivor is still an open question.

## Exit codes

| Code | Meaning                                                                                                                                                                                                                                                                                                          |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Complete run with no missing or skipped suites and a score at or above `break`, or nothing to mutate.                                                                                                                                                                                                            |
| 1    | Usage error: no file and no `--since`, `--changed-only` or `--base` with no `--since`, a `--base` with no merge base, a named file that does not exist or that it never mutates, a named test with no unit beside it, a ref with no merge base, or a `--shard` that is not `<i>/<n>` or is past the shard count. |
| 2    | Score below `break`, `untested` units or `not tested` units, listed on stdout.                                                                                                                                                                                                                                   |
| 3    | `operator.mutate` is not valid. The reason is on stderr.                                                                                                                                                                                                                                                         |
| 4    | Stryker could not finish a unit, for example because its beside tests fail before any mutant runs, because Stryker cannot match its path as a glob, or because the time limit stopped it or ran out before it. The reason is on stderr. The other units still run, and their findings print on stdout.           |

## What it writes

Stryker copies the project into a sandbox under `node_modules/.cache/operator-mutate/` and deletes it after the run.
It copies every regular file, `.env` files too, since Bun loads them in a test run.
It skips `node_modules`, `.git`, a pipe, socket or device file and a link to a folder or to nothing, which it cannot copy, and a linked git worktree nested in the project, such as an agent's under `.claude/worktrees`, which no beside test reads.
A submodule is copied.
Nothing else is written, so `git status` is the same after a run and the project needs no `.gitignore` entry.
A unit that the time limit stops can leave its sandbox there.
Incremental mode is off: with the `command` runner, Stryker cannot tell which tests changed, and a reused result can keep a survivor that a new test kills.

## Wire it into a project

Add a script that agents run:

```json
"scripts": {
  "mutate": "operator mutate"
}
```

Run time grows with the mutants on a unit times the run time of its beside tests.
A unit with a fast suite takes a few seconds.
On one app's pull request, `--since` its base mutated 15 units in 7.5 minutes on a laptop, and the 4 shards took 82, 68, 122 and 233 seconds.
