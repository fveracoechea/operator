# Testing

## Put a test beside its unit, with its name

A test lives beside its unit and carries its name. A test with no owner drifts.
Evidence: the diff adds a test in a folder away from its unit, or with a name that matches no unit.
Not a finding: an end-to-end test in the project's e2e folder.
Strength: opinion

## Test app logic, not the framework

Test app logic. A test of the framework, a library option, or a constant checks a dependency, and nothing in the app can make it fail.
Evidence: the diff adds a test whose assertions only restate a constant, a config value or a library's documented behaviour.
Not a finding: a test of how the app uses a library option, where the app's code decides the result.
Strength: opinion

## Fake only at a boundary

For test seams, function-level injection and mocks of public collaborator entries, use [module-tests.md](../deep-modules/module-tests.md).
Evidence: the diff fakes a collaborator in a way that `module-tests.md` does not give, such as a mock of a path to a module's internal file.
Not a finding: a mock of a public collaborator entry, or a fake passed in through function-level injection.
Strength: principle

## Test a route through the real route tree

Test a route through the real route tree. The route's behaviour is the composition.
Evidence: the diff tests a route by rendering its component outside the router.
Not a finding: a test of a module's component that no route composes.
Strength: opinion

## Assert what a caller observes

Assert what an operator or caller observes. Assert the locale and the fields, never the glue text.
Evidence: the diff asserts a private call, an internal state, or a whole formatted string such as a date with its separators.
Not a finding: a snapshot of a public output that the caller reads as a whole, such as generated code.
Strength: opinion

## Run mutation testing in the review, and from the CLI during a task

Mutation testing runs by default in the review workflow, sharded for speed. During a task, an agent may run it from the CLI on the tests it added or changed to confirm they can fail, never by a manual break. It is never a gate on every task, because old tests change during feature work and a gate stalls agents.
Evidence: the diff turns mutation testing off in the review workflow, makes it a gate on every task, or shows that a test can fail by a manual break in the code.
Not a finding: an agent run of mutation testing from the CLI on the tests it added or changed.
Strength: opinion

## Run the consumer's real path in CI

Run the real consumer path in CI, down to the command line the consumer runs. A lookalike passes on the file the real path rejects, and a direct script call skips the consumer's config.
Evidence: the diff tests a CLI, a hook or a plugin by calling its internal function instead of the command or the entry point that a consumer uses.
Not a finding: a unit test beside the function, next to an end-to-end test of the command.
Strength: opinion

## Fake Effect services with Layers through one test helper

An Effect test fakes services with Layers and runs through one helper that gives it a fresh Layer, test clock and scope. A test that calls `Effect.provide` or `Effect.runPromise` builds its world a second way.
Evidence: the diff adds an Effect test that calls `Effect.provide` or `Effect.runPromise` itself, or fakes a service without a Layer.
Not a finding: a test that runs through the one helper with a fresh Layer.
Strength: opinion

## Test an LLM agent with a smoke set

A behavioral test of an LLM agent is a smoke set: one flag case and one pass case per agent, a few attempts, and a pass bar. It proves the agent works. A full scenario suite costs more tokens than its findings are worth.
Evidence: the diff adds a full scenario suite for an LLM agent, or an agent with no flag case or no pass case in the smoke set.
Not a finding: a smoke set entry with one flag case and one pass case for an agent.
Strength: opinion

## Give each test file its own global

Each test file gets its own global. A leaked fake is a failure the next file cannot see coming, and run time is the accepted price.
Evidence: the diff removes test isolation, such as `--isolate`, or stubs a global with no restore in a runner that shares globals.
Not a finding: a global stub restored in `afterEach` under an isolated runner.
Strength: opinion

## Reproduce a bug end to end before you fix it

Reproduce a bug end to end, the way an operator hits it, before fixing it.
Evidence: the diff fixes a bug with no test that drives the path a user takes and fails before the fix.
Not a finding: a fix whose reproduction needs a system that no test can run, with the manual steps in the pull request.
Strength: opinion
