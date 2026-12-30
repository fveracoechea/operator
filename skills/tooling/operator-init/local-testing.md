# Verify the local test loop

## Start with the scripts the project already runs

For each test level in use, find the owning workspace, runner and required environment, setup, framework or build steps. Work out how to run just that package, file or named scenario where the runner supports it. Check that the script forwards the arguments, or use the verified workspace command that preserves its setup. Document the actual commands and a wider run for changes that reach other callers. Add a script only if the project is missing a usable command. If there are no tests, report that gap and keep verification intact.

Identify the fast handoff suite and retain every existing verification requirement. Keep this local setup independent of CI. Include any proposed CI changes in a separate, opt-in plan; leave scheduling and enforcement to the project owner.
For an owner-requested CI plan, use [optional CI patterns](ci-testing.md) after verifying the local commands.

## Prove that the selector runs the intended test

Demonstrate each supported selector with a known scenario and an unrelated failing test. Use a disposable copy or reversible scratch fixture for the failure: show the unfiltered run sees it and each focused run executes the intended test without it. Remove the probe before running the fast suite.

Try an unmatched filter and check executed-test counts, not just exit status. An unmatched or all-skipped required run cannot pass. For an existing partitioned suite, an empty partition is acceptable only if the aggregate ran tests. Report the observed counts and any selectors the runner lacks.

## Keep parallelism within the suite's isolation and resource budget

Preserve working project settings. For a new parallel-safe Bun command, suggest up to four file workers, bounded by available resources and the project's budget. Keep files sharing resources such as a database, fixed ports or fixtures serial until they are isolated. Count package and job concurrency against the same budget. Keep Mutation Testing on its existing project script and beside-test scope; verify the selector still runs just the intended unit's tests.
