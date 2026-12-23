# Upgrading to Operator 6

## Replace `setup-ts-deep-modules`

Use `deep-modules` for TypeScript module design and testing. Replace `setup-ts-deep-modules` in prompts, agent instructions and explicit skill selections. If you link skills from a package, remove the old link from the configuration that creates it.

Update your Operator pin and resync skills. If you use Operator's `sync-skills` action, it prunes old copies it owns. Otherwise, remove the stale `setup-ts-deep-modules` install from your agent directories and install the replacement if you do not already have it:

```sh
bunx skills add fveracoechea/operator#v6.0.0 \
  --skill deep-modules --agent claude-code --agent opencode --copy -y
```

Omit the `--agent` option for any agent you do not use.
