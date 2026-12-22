# Tools and toolchain

## Tools should make good choices easy

- Ergonomics matter. A good architecture that is hard to use correctly still produces slow, brittle code.
- Prefer opinionated defaults, optimized in one place, with an escape hatch for advanced users.
- Prefer terminal-centered workflows, such as grep, fzf, and Neovim-style editing, with low visual clutter.
- Reproducible environments turn fragile manual memory into repeatable systems.
- Clear ownership boundaries between tools beat forcing everything through one layer.
- A framework or abstraction earns its complexity by matching the problem's shape.
- Developer tools deserve visual craft when it improves comprehension.
- The platform's own mechanism beats a bespoke loader. Someone maintains the platform, and nobody maintains the wrapper.

## Toolchain

- Bun is runtime, package manager, and test runner. The manifest refuses npm, and a hook denies npm, npx, pnpm, and yarn.
- Node APIs are a legacy layer. Reach for Bun natives first. Each remaining `node:` import states why Bun has no equivalent.
- One runtime everywhere, so CI runs what production runs. A hosted test runner puts its own transform between the code and the engine it ships on.
- Publish TypeScript sources with no build step when nobody bundles the output. A build buys stale-output bugs.
- No nightly dependencies in production. Pin exactly, upgrade on a schedule. A break is cheaper on a schedule than at random.
- Everything is TypeScript under Bun, lint config included. A `.mjs` file or a JSDoc-typed config is a workaround for Node, and Bun runs TypeScript as is. Shell is fine only in short run blocks.
- Add a workspace, a generator, or a utility library when the second case arrives.
- A dependency leaves in the pull request that removes its last use.

## Effect

- Effect coordinates, and Bun does the low-level work. Effect owns concurrency, timeouts, typed errors, Schema, services and the CLI. Bun's native APIs do files, processes and hashing inside plain functions, and one Effect operation wraps each. Two APIs for one job is a choice every author makes again.
- Once a project adopts Effect, it goes all the way: `effect/cli` over a second CLI library, Effect Schema over zod, and Effect modules over single-purpose dependencies. A half-adopted framework is two ways to write each thing.
- Take names and patterns from Effect's own docs, such as `layer`, `layerTest` and `make`. Another project's house style, however good, is one more convention to learn.
- Effect hides a lot behind generators and classes, so structure it for readers. A service names its shape as an interface and builds its methods in one `make` closure. A service that outgrows the closure splits by concept into sub-modules, never one file per method. A sub-module that holds no state and needs no fake exports plain operations, and the parent provides their dependencies once, so callers never see them.
- Every Layer is a one-line static over a constructor in its own file, and the constructor imports only the shape's type. A file that imports the class at load forms an import cycle.
- Pin Effect and every package that must match it to one version together.

## CLIs

- Defaults suit a person at a terminal. CI passes its settings as explicit flags, and a test checks that it does.
- A command prints a short summary to stdout and writes the full result to files. An agent reads the files with `jq` or code as far as it needs, so a `--json` flag is a second format to maintain.
- Local runs use a capped pool of cores, so they are fast and the machine stays usable.
