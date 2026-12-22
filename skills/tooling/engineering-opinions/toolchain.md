# Tools and toolchain

Judge a tool by what it makes easy, and by who maintains it.
No reviewer reads this topic yet. It is here for the team and for the agents that choose tools.

## Prefer opinionated defaults with an escape hatch

A tool ships opinionated defaults, optimized in one place, with an escape hatch for advanced users.
Evidence: the diff adds a shared tool or config that every consumer must configure before it works.
Not a finding: an option that only an advanced consumer sets, beside a working default.
Strength: opinion

## Make an environment reproducible

A reproducible environment turns fragile manual memory into a repeatable system.
Evidence: the diff adds a setup step that exists only as prose, or a dependency on a tool version that nothing pins.
Not a finding: a manual step that needs a person, such as a login, written as one command.
Strength: opinion

## Give each tool a clear ownership boundary

Clear ownership boundaries between tools beat forcing everything through one layer.
Evidence: the diff makes one tool do the job of another that the repository already has, such as a formatter rule in the linter.
Not a finding: a tool that replaces another one in the same pull request.
Strength: opinion

## Choose a framework that matches the shape of the problem

A framework or an abstraction earns its complexity by matching the problem's shape.
Evidence: the diff adds a framework or a library whose model the problem does not have, such as a state machine library for one boolean.
Not a finding: a framework that the app already uses for the same kind of problem.
Strength: opinion

## Use the platform's own mechanism, not a bespoke loader

The platform's own mechanism beats a bespoke loader. Someone maintains the platform, and nobody maintains the wrapper.
Evidence: the diff adds a loader, a resolver or a plugin system that the runtime or the framework already provides.
Not a finding: a mechanism that the platform does not offer.
Strength: opinion

## Use Bun as the runtime, package manager and test runner

Bun is the runtime, the package manager and the test runner. The manifest refuses npm, and a hook denies npm, npx, pnpm and yarn.
Evidence: the diff adds an npm, npx, pnpm or yarn command, a lockfile of another package manager, or another test runner.
Not a finding: a doc that tells a consumer of a published package how to install it with their own package manager.
Strength: opinion

## Reach for a Bun native before a Node API

Node APIs are a legacy layer. Each remaining `node:` import states why Bun has no equivalent.
Evidence: the diff adds a `node:` import for something Bun does natively, such as `fs.readFile` in place of `Bun.file` or `child_process` in place of `Bun.spawn`.
Not a finding: a `node:` import with no Bun equivalent, such as `node:path`, with the reason in the JSDoc sentence of the code that uses it.
Strength: opinion

## Run one runtime everywhere

One runtime everywhere, so CI runs what production runs.
A hosted test runner puts its own transform between the code and the engine it ships on.
Evidence: the diff runs tests or scripts under a different runtime or transform than production uses.
Not a finding: a browser test that runs in a real browser engine.
Strength: opinion

## Publish TypeScript sources when nobody bundles the output

Publish TypeScript sources with no build step when nobody bundles the output. A build buys stale-output bugs.
Evidence: the diff adds a build step for a package that only Bun runs.
Not a finding: a package that a browser bundle or a Node consumer loads.
Strength: opinion

## Pin dependencies exactly, and upgrade on a schedule

No nightly dependencies in production. Pin exactly, and upgrade on a schedule, because a break is cheaper on a schedule than at random.
Evidence: the diff adds a dependency with a range, a tag such as `latest`, or a nightly or canary version.
Not a finding: a dev-only tool pinned exactly to a prerelease that the team chose.
Strength: opinion

## Write everything in TypeScript under Bun

Everything is TypeScript under Bun, the lint config included.
A `.mjs` file or a JSDoc-typed config is a workaround for Node, and Bun runs TypeScript as it is. Shell is fine only in short run blocks.
Evidence: the diff adds a `.js` or `.mjs` file, a JSDoc-typed config, or a shell script longer than a few lines.
Not a finding: a short `run:` block in a workflow.
Strength: opinion

## Add a workspace, a generator or a utility library at the second case

Add a workspace, a generator or a utility library when the second case arrives, not for the first.
Evidence: the diff adds a workspace package, a code generator or a utility library that one caller uses.
Not a finding: the second caller arriving in the same diff.
Strength: opinion
