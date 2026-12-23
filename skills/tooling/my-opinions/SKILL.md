---
name: my-opinions
description: Use when making a design or architecture decision, reviewing code or a PR, choosing a tool, or writing a spec, PR body, or review comment.
---

# Francisco's opinions

Each rule carries its reason, so you can argue with it.

## Read an opinion

Each topic file holds one `##` heading per opinion, and a `#` heading groups the opinions below it.
The first line under the heading is the opinion, and these lines follow it:

- `Evidence:` the sign in a change that triggers the opinion.
- `Not a finding:` the case where the opinion stops.
- `Strength: principle` or `Strength: opinion`. Only a breach of a principle can send a pull request to a person. A breach of an opinion is a nice to have, unless it is also a defect or crosses a boundary.

The heading is the opinion's anchor, and a review finding cites it.
An opinion that a lint rule enforces names the rule with `Enforced by:` in its heading. No Reviewer reads it, because the lint message already steers the author.
A Reviewer agent file names the opinions it reads on its `my-opinions` line. After you change a topic, run the operator `lint:skills` script and fix what it reports.

## Judgment matters more than building

These apply to every task.

- AI makes building cheap, so knowing what to build is the scarce skill.
- Good ideas start with named people who care about a real problem. Talk to them before validating your own idea.
- Learn with narrow prototypes and existing building blocks.
- Judge a technical decision on quality, simplicity, robustness, and long-term maintenance. Effort today is not a factor.

## Pick the topics

Read every topic that matches the task.
A code review reads [architecture.md](architecture.md), [code-quality.md](code-quality.md), and [pull-requests-and-writing.md](pull-requests-and-writing.md), plus the topic for the code under review.

- A tool, a runtime, a dependency, a framework, Effect, a CLI, a build step, or a workspace: [toolchain.md](toolchain.md).
- A lint rule, a lint config, a lint disable comment, a check, a hook, or a CI workflow: [enforcement.md](enforcement.md).
- Where code goes, a module name, a helper, an export, a factory, a module boundary, dependency injection, a state machine, or local development: [architecture.md](architecture.md).
- Server functions, schemas, contracts, configuration, or work with a backend team: [data-and-server.md](data-and-server.md).
- Client state, the query cache, a selector, the URL, or loading states: [client-state.md](client-state.md).
- Links, navigation, dates, server-side rendering, or web platform APIs: [web-platform.md](web-platform.md).
- React components, effects, function signatures, TypeScript style, or comments: [react-and-typescript.md](react-and-typescript.md).
- Tokens, design-system components, color, accessibility, charts, or a UI review: [design-systems.md](design-systems.md).
- A test or a bug fix: [testing.md](testing.md).
- Size, complexity, layers, or wrappers in a change: [code-quality.md](code-quality.md).
- ADRs, docs, a glossary, a changeset, versions, releases, or a rewrite: [docs-and-releases.md](docs-and-releases.md).
- A PR, a review, a commit, a spec, a proposal, or a document for readers: [pull-requests-and-writing.md](pull-requests-and-writing.md).
- Skills, agent instructions, briefs, delegation, or an agent workflow: [working-with-agents.md](working-with-agents.md).

> "Invest in the design of the system _every day_."
> Kent Beck, Extreme Programming Explained

> "The best modules are deep. They allow a lot of functionality to be accessed through a simple interface."
> John Ousterhout, A Philosophy Of Software Design
