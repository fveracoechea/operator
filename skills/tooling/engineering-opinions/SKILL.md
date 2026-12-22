---
name: engineering-opinions
description: Use when you write or review code against the team's engineering opinions, or cite a team opinion in a review finding.
---

# Engineering opinions

These are the Frontend team's engineering opinions, in a form that a reviewer can apply.
Each topic file holds the opinions that fire together.

Each opinion is a heading in the imperative, with these lines under it:

- The reason, so you can argue with the rule.
- `Evidence:` the sign in a diff that triggers the opinion.
- `Not a finding:` the case where the opinion stops.
- `Strength: principle` or `Strength: opinion`. Only a breach of a principle can send a pull request to a person. A breach of an opinion is a nice to have, unless it is also a defect or crosses a boundary. Then it is a blocker that the author fixes.

The heading is the opinion's anchor. A review finding cites it, and the weekly review ledger counts outcomes under it.
An opinion that a lint rule enforces names the rule with `Enforced by:` in its heading. No reviewer reads it, because the lint message already steers the author.
A project's documented code style overrides an opinion here where the two disagree.

## Pick the topic

- Where code goes, a new file or folder, a helper, an export, a module boundary, an import, or two code paths that do one job: [architecture.md](architecture.md).
- Size, complexity, an abstraction, a layer or a wrapper: [code-quality.md](code-quality.md).
- Server functions, schemas, contracts, configuration, or a backend defect: [data-and-server.md](data-and-server.md).
- Client state, the query cache, the URL, a selector, a function's parameters, or loading states: [client-state.md](client-state.md).
- React components, effects, compound components, or TypeScript style and comments: [react-and-typescript.md](react-and-typescript.md).
- Tokens, design system components, color, accessibility, screens or charts: [design-systems.md](design-systems.md).
- Links, navigation, server-side rendering, dates, or web platform APIs: [web-platform.md](web-platform.md).
- A test or a bug fix: [testing.md](testing.md).
- ADRs, docs, a glossary, a changeset, versions or releases: [docs-and-releases.md](docs-and-releases.md).
- A lint rule, a check, a hook, or a CI workflow: [enforcement.md](enforcement.md).
- A tool, a runtime, a dependency, a framework, a build step or a workspace: [toolchain.md](toolchain.md).

## Change an opinion

Add, change or remove an opinion only in an operator pull request that the team reviews, with a changeset, so the release notes list the change.
The agent review asks a person for every pull request that changes this skill.
Run the operator `lint:skills` script, and fix what it reports.
Add the `opinion-fixtures` label to the pull request, and fix each opinion that its run reports.
