# ADR-0012: Mutation testing runs the project's test script on the tests beside the unit

## Status

Accepted - 2026-10-14, in the work tooling before the fork (ADR-0021).

## Context

Operator gives agents mutation testing, so that "make every test able to fail" is a check and not prose.
Stryker has no official Bun runner, and the community runner loads every file it will mutate before the tests run.
In a Consumer Project whose suites call `mock.module` on a module that the unit imports, the mock then has no effect, and the tests fail before any mutant runs.
The community runner also read a package preload as a file path, and it needs an older TypeScript than the Consumer Projects use.
The choice was to work inside these limits, with no fix in the runner and no patched copy of it.

## Decision

Mutation testing runs Stryker under Bun with Stryker's own command runner in every project, Operator's own included, so each mutant runs the project's own test script in a new process.
It runs only the tests that sit beside the unit, through the same test-to-unit mapping that the structure check uses.
The tests then run as the developer runs them, with the project's flags, environment and mocks.
"Beside" is already Operator policy, so a survivor means that the unit's own tests let the change through.
The test script stops at its first failing test, so a mutant that breaks a render does not wait out every test's timeout.
Incremental mode is off, because the command runner cannot tell Stryker which test changed, and a reused result can keep a survivor that a new test kills.
The beside tests run once before any mutant, and a unit whose run passes no test and fails none, as when every suite skips, is `not tested`, with no mutant run, because Bun exits 0 for such a run and every mutant would otherwise score as a survivor.
The mutate Command and the code-review Workflow's mutation testing Verification Step run the same mutation testing, the Workflow inside its own process.

## Consequences

- A test in another folder, such as a route-level suite, cannot kill a mutant of the unit. A unit with no beside test is a finding of its own.
- There is no per-test coverage: each mutant runs every beside test of its unit, so the run time grows with the mutants times the suite's run time.
- A line that no beside test reaches counts as a survivor, the same as one that a test reaches and does not check.
- A unit whose beside tests run no test at all is `not tested`, not a list of survivors. It costs one more run of its beside tests before the mutants.
- A unit whose beside tests fail before any mutant runs has no score. The Command exits with a code apart from the check codes, so that a red suite never reads as a pass or as a finding. The other units still run and report.

## Alternatives considered

The community Bun runner plugin, with per-test coverage.
Rejected because it breaks the suites that mock a module the unit imports, which is a common pattern in the Consumer Projects.
Revisit it when the runner runs the tests before it loads the mutated files, and installs beside TypeScript 7 with no older TypeScript peer.

The community Bun runner for Operator's own code only, which fakes with Effect Layers and no longer mocks modules.
Rejected because two runners give one Command two behaviours: the `not tested` check reads Bun's summary of the beside-test run, and only one runner produces results with no coverage.
The gain is small, since a beside suite that fakes with Layers runs in about 50 ms.

A fix in the runner, or a patched copy of it in Operator.
Rejected: it puts mutation testing on a third party's timeline, or makes Operator own a test runner.

The whole suite for each mutant.
Rejected because one mutant then costs a full suite run, about 100 seconds in the largest Consumer Project at the time.

Related: ADR-0002 (Stryker runs under Bun, as every Operator tool does). ADR-0011 (no tool that Operator runs runs under Node). ADR-0018 (the code-review Workflow's mutation testing Verification Step).
