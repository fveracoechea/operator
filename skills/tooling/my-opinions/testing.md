# Testing

- A test lives beside its unit and carries its name. A test with no owner drifts.
- Test app logic. A test of the framework, a library option, or a constant checks a dependency, and nothing in the app can make it fail.
- For test seams, function-level injection and mocks of public collaborator entries, use [module-tests.md](../deep-modules/module-tests.md).
- Test a route through the real route tree. The route's behaviour is the composition.
- Assert what an operator or caller observes. Assert the locale and the fields, never the glue text.
- Mutation testing runs by default in the review workflow, sharded for speed. During a task, an agent may run it from the CLI on the tests it added or changed to confirm they can fail, never by a manual break. It is never a gate on every task, because old tests change during feature work and a gate stalls agents.
- Run the real consumer path in CI, down to the command line the consumer runs. A lookalike passes on the file the real path rejects, and a direct script call skips the consumer's config.
- An Effect test fakes services with Layers and runs through one helper that gives it a fresh Layer, test clock and scope. A test that calls `Effect.provide` or `Effect.runPromise` builds its world a second way.
- A behavioral test of an LLM agent is a smoke set: one flag case and one pass case per agent, a few attempts, and a pass bar. It proves the agent works. A full scenario suite costs more tokens than its findings are worth.
- Each test file gets its own global. A leaked fake is a failure the next file cannot see coming, and run time is the accepted price.
- Reproduce a bug end to end, the way an operator hits it, before fixing it.
