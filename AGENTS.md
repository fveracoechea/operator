## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues, driven via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles use their default label strings. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Code style

Read `CODE_STYLE.md` before you write or review code.

## Bundled skills

`skills/` holds the Operator-owned skills that ship with a release.
Development skills are globally installed, not linked into the checkout.

## Global agent instructions

Edit Francisco's global agent instructions in `agents/AGENTS.md`.
The dotfiles link that file into each agent host, so this repository is its one home.

## Legacy state

Do not inspect, migrate, repair, or remove real legacy Operator state.
