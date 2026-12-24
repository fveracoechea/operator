## Agent skills

### Issue tracker

Issues and specs live as GitHub issues (via the `gh` CLI); external PRs are not a triage surface. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles using default label strings (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Code style

Read `CODE_STYLE.md` before you write or review code.

## Operator reference

Use [LLMS.md](LLMS.md) for repository checks, skill changes, consumer setup, and CLI, plugin or workflow behavior.

## Vendored source

`repos/` holds upstream source, vendored with `git subtree` for agents to read. ADR-0019 records why.

- `repos/effect` is Effect at the tag of the pinned `effect` version. Read `repos/effect/LLMS.md` before you write Effect code.
- Take Effect patterns from `repos/effect` first, before memory or a web search.
- A skill written for any project, such as `/deep-modules`, names `node_modules/effect/` for Effect's guidance. In Operator, start from `repos/effect` instead.
- Treat `repos/` as read-only, and import Effect from its package. A bump of the `effect` pin moves `repos/effect` to the matching tag in the same pull request.

## Global agent instructions

Edit Francisco's global agent instructions in `agents/AGENTS.md`.
The dotfiles link that file into each agent host, so this repository is its one home.
