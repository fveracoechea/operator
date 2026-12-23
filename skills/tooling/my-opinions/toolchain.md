# Tools and toolchain

# Tools should make good choices easy

## Make the good architecture easy to use correctly

Ergonomics matter. A good architecture that is hard to use correctly still produces slow, brittle code.
Evidence: the diff adds an API or a tool whose correct use needs steps that each caller must remember, where the API or a default could do them.
Not a finding: an option that only an advanced caller sets.
Strength: opinion

## Prefer opinionated defaults with an escape hatch

Prefer opinionated defaults, optimized in one place, with an escape hatch for advanced users.
Evidence: the diff adds a shared tool or config that every consumer must configure before it works.
Not a finding: an option that only an advanced consumer sets, beside a working default.
Strength: opinion

## Prefer terminal-centered workflows

Prefer terminal-centered workflows, such as grep, fzf, and Neovim-style editing, with low visual clutter.
Evidence: the diff adds a step that needs a graphical tool where a terminal command does the same job, or adds clutter to a terminal tool's output.
Not a finding: a graphical tool for a task that has no terminal form.
Strength: opinion

## Make an environment reproducible

Reproducible environments turn fragile manual memory into repeatable systems.
Evidence: the diff adds a setup step that exists only as prose, or a dependency on a tool version that nothing pins.
Not a finding: a manual step that needs a person, such as a login, written as one command.
Strength: opinion

## Give each tool a clear ownership boundary

Clear ownership boundaries between tools beat forcing everything through one layer.
Evidence: the diff makes one tool do the job of another that the repository already has, such as a formatter rule in the linter.
Not a finding: a tool that replaces another one in the same pull request.
Strength: opinion

## Choose a framework that matches the shape of the problem

A framework or abstraction earns its complexity by matching the problem's shape.
Evidence: the diff adds a framework or a library whose model the problem does not have, such as a state machine library for one boolean.
Not a finding: a framework that the app already uses for the same kind of problem.
Strength: opinion

## Give a developer tool visual craft where it helps comprehension

Developer tools deserve visual craft when it improves comprehension.
Evidence: the diff adds developer tool output, such as a report or a terminal UI, that a reader cannot scan, or decoration that does not help comprehension.
Not a finding: plain output that only a machine reads.
Strength: opinion

## Use the platform's own mechanism, not a bespoke loader

The platform's own mechanism beats a bespoke loader. Someone maintains the platform, and nobody maintains the wrapper.
Evidence: the diff adds a loader, a resolver or a plugin system that the runtime or the framework already provides.
Not a finding: a mechanism that the platform does not offer.
Strength: opinion

# Toolchain

## Use Bun as the runtime, package manager and test runner

Bun is runtime, package manager, and test runner. The manifest refuses npm, and a hook denies npm, npx, pnpm, and yarn.
Evidence: the diff adds an npm, npx, pnpm or yarn command, a lockfile of another package manager, or another test runner.
Not a finding: a doc that tells a consumer of a published package how to install it with their own package manager.
Strength: opinion

## Reach for a Bun native before a Node API

Node APIs are a legacy layer. Reach for Bun natives first. Each remaining `node:` import states why Bun has no equivalent.
Evidence: the diff adds a `node:` import for something Bun does natively, such as `fs.readFile` in place of `Bun.file` or `child_process` in place of `Bun.spawn`.
Not a finding: a `node:` import with no Bun equivalent, such as `node:path`, that states why.
Strength: opinion

## Run one runtime everywhere

One runtime everywhere, so CI runs what production runs. A hosted test runner puts its own transform between the code and the engine it ships on.
Evidence: the diff runs tests or scripts under a different runtime or transform than production uses.
Not a finding: a browser test that runs in a real browser engine.
Strength: opinion

## Publish TypeScript sources when nobody bundles the output

Publish TypeScript sources with no build step when nobody bundles the output. A build buys stale-output bugs.
Evidence: the diff adds a build step for a package that only Bun runs.
Not a finding: a package that a browser bundle or a Node consumer loads.
Strength: opinion

## Pin dependencies exactly, and upgrade on a schedule

No nightly dependencies in production. Pin exactly, upgrade on a schedule. A break is cheaper on a schedule than at random.
Evidence: the diff adds a dependency with a range, a tag such as `latest`, or a nightly or canary version.
Not a finding: a dev-only tool pinned exactly to a prerelease that was chosen on purpose.
Strength: opinion

## Write everything in TypeScript under Bun

Everything is TypeScript under Bun, lint config included. A `.mjs` file or a JSDoc-typed config is a workaround for Node, and Bun runs TypeScript as is. Shell is fine only in short run blocks.
Evidence: the diff adds a `.js` or `.mjs` file, a JSDoc-typed config, or a shell script longer than a few lines.
Not a finding: a short `run:` block in a workflow.
Strength: opinion

## Add a workspace, a generator or a utility library at the second case

Add a workspace, a generator, or a utility library when the second case arrives.
Evidence: the diff adds a workspace package, a code generator or a utility library that one caller uses.
Not a finding: the second caller arriving in the same diff.
Strength: opinion

## Remove a dependency with its last use

A dependency leaves in the pull request that removes its last use.
Evidence: the diff removes the last use of a dependency and keeps it in the manifest.
Not a finding: a dependency that a config or a script still uses.
Strength: opinion

# Effect

## Let Effect coordinate, and let Bun do the low-level work

Effect coordinates, and Bun does the low-level work. Effect owns concurrency, timeouts, typed errors, Schema, services and the CLI. Bun's native APIs do files, processes and hashing inside plain functions, and one Effect operation wraps each. Two APIs for one job is a choice every author makes again.
Evidence: the diff does file, process or hashing work through a second API where a Bun native inside one Effect operation fits, or does concurrency, timeouts or typed errors by hand beside Effect.
Not a finding: a Bun native call inside a plain function that one Effect operation wraps.
Strength: opinion

## Adopt Effect all the way

Once a project adopts Effect, it goes all the way: `effect/cli` over a second CLI library, Effect Schema over zod, and Effect modules over single-purpose dependencies. A half-adopted framework is two ways to write each thing.
Evidence: the diff adds a second CLI library, zod, or a single-purpose dependency for a job that an Effect module does, in a project that uses Effect.
Not a finding: a dependency for a job that no Effect module does.
Strength: opinion

## Take names and patterns from Effect's own docs

Take names and patterns from Effect's own docs, such as `layer`, `layerTest` and `make`. Another project's house style, however good, is one more convention to learn.
Evidence: the diff names a Layer, a test Layer or a constructor with a name that Effect's docs do not use for it.
Not a finding: a name that Effect's docs use for the same thing.
Strength: opinion

## Structure an Effect service for readers

Effect hides a lot behind generators and classes, so structure it for readers. A service names its shape as an interface and builds its methods in one `make` closure. A service that outgrows the closure splits by concept into sub-modules, never one file per method. A sub-module that holds no state and needs no fake exports plain operations, and the parent provides their dependencies once, so callers never see them.
Evidence: the diff adds a service with no named shape interface, builds its methods outside one `make` closure, splits it one file per method, or makes callers provide the dependencies of a stateless sub-module.
Not a finding: a service that splits by concept into sub-modules whose plain operations the parent provides once.
Strength: opinion

## Make every Layer a one-line static over a constructor in its own file

Every Layer is a one-line static over a constructor in its own file, and the constructor imports only the shape's type. A file that imports the class at load forms an import cycle.
Evidence: the diff builds a Layer inline in a service class, or adds a constructor file that imports the service class at load.
Not a finding: a constructor file that imports only the shape's type.
Strength: opinion

## Pin Effect and the packages that must match it together

Pin Effect and every package that must match it to one version together.
Evidence: the diff bumps `effect` or a package that must match it without the others, or gives one of them a range.
Not a finding: a bump of every matching package to the same version.
Strength: opinion

# CLIs

## Make defaults suit a person, and pass CI settings as flags

Defaults suit a person at a terminal. CI passes its settings as explicit flags, and a test checks that it does.
Evidence: the diff gives a command a default that suits CI over a person at a terminal, or a CI call that relies on a default with no test that checks its flags.
Not a finding: a CI call that passes its settings as explicit flags, with a test that checks them.
Strength: opinion

## Print a short summary, and write the full result to files

A command prints a short summary to stdout and writes the full result to files. An agent reads the files with `jq` or code as far as it needs, so a `--json` flag is a second format to maintain.
Evidence: the diff adds a `--json` flag, or prints a full result to stdout.
Not a finding: a summary on stdout with the paths of the result files.
Strength: opinion

## Run local work on a capped pool of cores

Local runs use a capped pool of cores, so they are fast and the machine stays usable.
Evidence: the diff runs local work on every core, or with no limit on parallel processes.
Not a finding: a CI run that uses the whole runner.
Strength: opinion
