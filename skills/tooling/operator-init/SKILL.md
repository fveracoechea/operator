---
name: operator-init
description: Initialize a TypeScript project with Operator conventions.
disable-model-invocation: true
---

# Initialize a TypeScript project

Run only when the user explicitly invokes `@operator-init` or `/operator-init`.
Work in an already scaffolded project, from a new package to an existing monorepo.
Keep changes local to development tooling and agent instructions.
Leave application code, global installs, hooks, CI, remote services, domain docs and releases alone.

## Inspect the project

Find the workspace root, affected packages and their existing instructions.
Read manifests, lockfiles, runtime pins, configs and representative source and test files.
Check the working tree for edits to preserve.
Run `bun --version` and `operator --help`; report missing prerequisites instead of installing global tools.
If you cannot identify the TypeScript project, ask for its location before proceeding.

Compare what you find with these three topics, resolving links relative to this skill:

- [Tooling](tooling.md): strict TypeScript, `bunfig.toml` for lint and format, migrations and verification.
- [OpenCode](opencode.md): existing Operator registration and formatting on edit.
- [Agent instructions](agent-instructions.md): the `AGENTS.md` bullet format, project conventions and command discovery.

## Confirm one plan

List the proposed file changes, dependency pins, migrations and checks.
Recommend the defaults in these topics and explain what each conflicting setting would lose.
Ask for approval once, including any decisions the project cannot answer.
Wait before writing files or installing dependencies.
If everything is already configured, go straight to verification.

## Apply the approved changes

Apply the topics in order, merging settings by purpose and keeping approved exceptions.
Reuse working pins, scripts, instructions and registrations on reruns.
Treat the files themselves as the setup record.
If a migration cannot preserve a required check, keep the working tool and report the blocker.

## Verify the result

Run `bun run verify` and `operator code-style` at the root.
If verification stops early, run the remaining checks individually.
Confirm the checks cover every intended package and that OpenCode uses the chosen formatter.
Fix setup errors within the approved scope and rerun affected checks.
Review the diff for unrelated changes and duplicate settings.

In chat, summarize changed paths, commands and outcomes, skipped steps and reasons.
Distinguish broken configuration from violations in existing code.
Leave remediation for a separate task.
