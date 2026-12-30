# `@operator-init` pilot for #507

This was a manual walkthrough of the Skill using Bun 1.5.0 in Operator and a disposable Consumer Project fixture. The owner answers were simulated.

## Library Desk

Library Desk was a Bun workspace with one package, `@library/desk`. The existing root `test:desk` script forwarded arguments to the package's `bun test --env-file=.env.test`; `verify` type-checked the package and ran its suite. The two tests exercised the loan limit and a checkout against real in-memory SQLite. An existing GitHub workflow invoked `verify`.

The walkthrough started with these public checks: can volunteers and agents reach the project decision guide, does it reflect the owner-approved scope, and does setup preserve the application, scripts and CI? The baseline failed at the first check: there was no root decision guide or agent pointer.

### Before proposing changes

The existing README identified volunteers and checkout at the desk. The implementation used a member's active loan count to accept or decline a checkout. Neither source settled whether desks should share records beyond one library.

- **Question:** Should a future change let members borrow from any location using one shared directory? I would start with a standalone lending desk and leave broader sharing open until a volunteer needs it.
- **Simulated owner correction:** Several desks in the same library should share records. Serving multiple branches is deliberately out of scope.
- **Approved plan:** Update the README, add the decision guide and route agents there from `AGENTS.md`. Document the existing commands in Code Style and retain the project's scripts and CI.

The revised README identified the intended volunteer and put `bun run test:desk` near the top, with a small `borrow` call tree beside the checkout explanation. `LLMS.md` made the boundary actionable: sharing records with a second desk in the same library fits, provided the loan count stays accurate; a central directory for different branches conflicts with the explicit scope. The fixture's existing instruction about the shared computer stayed in the README.

The audit then passed. Bun's Markdown renderer produced the code block for the visual, and every relative link in `README.md`, `LLMS.md`, `AGENTS.md` and `CODE_STYLE.md` resolved. On a second walkthrough the scope question was settled, no further changes were proposed, and the audit passed with a clean tracked diff. Neither setup changed application files, manifests, package scripts or `.github/workflows`.

### Test selection

A temporary unrelated failing test made the unfiltered run fail. The following ran from the workspace root through the existing package and environment setup:

| Command                                                         | Observed result                                             |
| --------------------------------------------------------------- | ----------------------------------------------------------- |
| `bun run test:desk` with the probe                              | 2 passed, 1 failed; exit 1                                  |
| `bun run test:desk ./loans.test.ts`                             | 1 passed; exit 0                                            |
| `bun run test:desk -t 'a checkout records the member and book'` | 1 passed, 2 filtered out; exit 0                            |
| `bun run test:desk -t no-such-scenario`                         | 0 matched; exit 1                                           |
| `bun run test:desk -t 'disabled selection probe'`               | 0 passed, 1 skipped; exit 0, rejected as an empty execution |
| `bun run test:desk` after removing the probe                    | 2 passed; exit 0                                            |
| `bun run verify` after removing the probe                       | Type check and 2 tests passed                               |

The fixture uses unit and integration tests. It has no system or browser suite. `operator code-style` reported no findings with a project-local copy of `testing`.

## Operator

The existing README and LLMS already serve their respective audiences, and the testing strategy is installed under the project's skill paths. The local plan retained the Bun script, verification steps, four file workers and existing CI, and added the focused command to Code Style. `bun run test ./src/modules/mutation-testing/workers.test.ts` passed 3 tests; `bun run test ./tooling/contract/code-style.test.ts` passed 7. A bad scenario filter in the workers file matched zero tests. The full handoff command is `bun run test`; `bun run verify` and `bun run check:code-style` remain separate.

## Optional Library Desk CI pilot for #508

A disposable Bun workspace used the same Library Desk setup: the root `test:desk` forwarded arguments to the package runner and kept the package-local `.env.test`. Two fast files covered the loan limit and SQLite checkout. The extended fixture added terminal journeys that launched the desk as a separate process: a critical checkout and a loan-limit check across launches with a real SQLite file. `test:e2e` selected both; `test:e2e:critical` selected checkout only.

The pilot extracted the YAML, report checker and baseline command from [the CI examples](../skills/tooling/operator-init/ci-testing.md). `actionlint` 1.7.12 accepted the starting, scheduled/dispatch and sharded workflow variants. The jobs' exact `run` blocks ran in Bash with `CI=true`, `GITHUB_ACTIONS=true` and separate runner temp directories using Bun 1.5.0; the pilot copied artifacts locally. No hosted workflow ran, so check delivery, hosted scheduling and artifact transfer were not exercised.

| Check                                                                               | Observed result                                                                                                                                |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Fast pull request job                                                               | 3 tests executed; exit 0                                                                                                                       |
| Full journeys on pull requests or dispatch                                          | 2 tests executed; exit 0                                                                                                                       |
| Critical journeys on pull requests after the split                                  | 1 test executed; exit 0                                                                                                                        |
| Known scenario and unmatched filter through `test:desk`                             | 1 test executed, exit 0; no match, exit 1                                                                                                      |
| All-skipped required run                                                            | Bun exited 0; the report checker exited 1                                                                                                      |
| Three Bun partitions with a two-worker cap per job                                  | 1 + 2 + 0 tests; file, line, test name and status matched the unsharded three-test report                                                      |
| One-file, two-partition control                                                     | The empty partition produced no JUnit file; the guarded fallback supplied a valid empty report and the aggregate passed with one executed test |
| Empty aggregate, missing report, and undiscovered suite with `--pass-with-no-tests` | Each exited 1                                                                                                                                  |
| Equal total with a duplicated partition replacing other test cases                  | Baseline comparison exited 1, showing missing and extra identities                                                                             |
| Deliberately failing checkout assertion                                             | Both the unsharded command and the affected shard exited 1; the aggregate rejected failed, cancelled and skipped shard results                 |

Across five warm local runs, the median single-job elapsed time was 88 ms. The two-job matrix finished in 78 ms wall time with 118 ms of summed job time, including local dependency installation and aggregation. Summed job time is a cost proxy; these are not billed runner minutes. This fixture stays on one job: the small time saving did not justify the extra work even before hosted job startup and artifact transfer.
