# Testing

Judge a test by what it can catch, and by whether it can fail.
The `unit-testing` skill holds the test mechanics that these opinions assume.

## Put a test beside its unit, with its name

A test lives beside the unit it tests and carries the unit's name. A test with no owner drifts.
Evidence: the diff adds a test in a folder away from its unit, or with a name that matches no unit.
Not a finding: an end-to-end test in the project's e2e folder.
Strength: opinion

## Test app logic, not the framework

A test of the framework, a library option or a constant checks a dependency, and nothing in the app can make it fail.
Evidence: the diff adds a test whose assertions only restate a constant, a config value or a library's documented behaviour.
Not a finding: a test of how the app uses a library option, where the app's code decides the result.
Strength: opinion

## Fake only at a boundary

Fake only at a boundary: the module interface, the RPC, or the wire.
Mocking a module by path is banned, because it couples the test to the file layout and hides the real collaborator.
Evidence: the diff mocks a path to a module's internal file with `mock.module`, `vi.mock` or `jest.mock`, or fakes a private file of a module in another way.
Not a finding: a `mock.module` at a module's entry specifier, a fake passed in at a module's interface, or a fake server for the wire.
Strength: principle

## Test a route through the real route tree

A route's behaviour is the composition of its loader, its search params and its components.
A test that renders the page component alone misses that composition.
Evidence: the diff tests a route by rendering its component outside the router.
Not a finding: a test of a module's component that no route composes.
Strength: opinion

## Assert what a caller observes

Assert what a user or a caller observes, never the implementation.
For a formatted value, assert the locale and the fields, never the glue text between them.
Evidence: the diff asserts a private call, an internal state, or a whole formatted string such as a date with its separators.
Not a finding: a snapshot of a public output that the caller reads as a whole, such as generated code.
Strength: opinion

## Run the consumer's real path in CI

CI runs the real consumer path, down to the command line the consumer runs.
A lookalike passes on the file that the real path rejects, and a direct script call skips the consumer's config.
Evidence: the diff tests a CLI, a hook or a plugin by calling its internal function instead of the command or the entry point that a consumer uses.
Not a finding: a unit test beside the function, next to an end-to-end test of the command.
Strength: opinion

## Give each test file its own global

Each test file runs with its own global, so a leaked fake fails nothing in the next file.
The run time is the accepted price.
Evidence: the diff removes test isolation, such as `--isolate`, or stubs a global with no restore in a runner that shares globals.
Not a finding: a global stub restored in `afterEach` under an isolated runner.
Strength: opinion

## Reproduce a bug end to end before you fix it

Reproduce a bug the way a user hits it, and see the reproduction fail, before you change the code.
Confirm that a test can fail with mutation testing from the CLI, not by a manual break. Run it only on the tests you added or changed, never as a gate on every task, because old tests change during feature work and a gate stalls agents.
Evidence: the diff fixes a bug with no test that drives the path a user takes and fails before the fix.
Not a finding: a fix whose reproduction needs a system that no test can run, with the manual steps in the pull request.
Strength: opinion
