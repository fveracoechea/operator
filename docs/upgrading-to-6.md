# Upgrading to Operator 6

## Replace `adr` with `domain-modeling`

Use `domain-modeling` for glossary work and ADRs. Replace `adr` in agent instructions, prompts and explicit Skill selections. Resync Operator's Skills or remove the old `adr` installation or link from both `.claude/skills/` and `.agents/skills/`, including any configuration that recreates a link. Install `domain-modeling` if you do not already have it:

```sh
bunx skills add fveracoechea/operator#v6.0.0 \
  --skill domain-modeling --agent claude-code --agent opencode --copy -y
```

Copy the [ADR guide](adr-guide.md) from the same pinned Operator release to `docs/adr-guide.md` in the Consumer Project. In your `AGENTS.md` or `CLAUDE.md`, direct authors to invoke `domain-modeling` and then read that guide before writing. It overrides the upstream minimal template and deletion advice. Both direct and isolated ADR review read the Skill and guide from the installed Operator package, outside the project's proposed changes. Keep the review installation on a trusted pin; no separate review copy is required.

In Claude Code, wire `adr-gate` as shown by `operator claude-hooks list`: `PreToolUse` for `Write|Edit|MultiEdit|NotebookEdit`, `PostToolUse` for `Skill`, and `SessionEnd` with no matcher. Remove `Skill` from the `PreToolUse` matcher if upgrading from the older wiring. OpenCode uses the updated Operator Plugin. On either agent, invoke `domain-modeling` successfully in the session to obtain a Grant.

## Replace `setup-ts-deep-modules`

Use `deep-modules` for TypeScript module design and testing. Replace `setup-ts-deep-modules` in prompts, agent instructions and explicit skill selections. If you link skills from a package, remove the old link from the configuration that creates it.

Update your Operator pin and resync skills. If you use Operator's `sync-skills` action, it prunes old copies it owns. Otherwise, remove the stale `setup-ts-deep-modules` install from your agent directories and install the replacement if you do not already have it:

```sh
bunx skills add fveracoechea/operator#v6.0.0 \
  --skill deep-modules --agent claude-code --agent opencode --copy -y
```

Omit the `--agent` option for any agent you do not use.
