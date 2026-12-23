# Upgrading to Operator 6

## Replace `setup-ts-deep-modules`

Use `deep-modules` for TypeScript module design and testing. Replace `setup-ts-deep-modules` in prompts, agent instructions and explicit skill selections. If you link skills from a package, remove the old link from the configuration that creates it.

Update your Operator pin and resync skills. If you use Operator's `sync-skills` action, it prunes old copies it owns. Otherwise, remove the stale `setup-ts-deep-modules` install from your agent directories and install the replacement if you do not already have it:

```sh
bunx skills add fveracoechea/operator#v6.0.0 \
  --skill deep-modules --agent claude-code --agent opencode --copy -y
```

Omit the `--agent` option for any agent you do not use.

## Replace `pr-review` and remove `chief-of-staff`

Update PR-review prompts and agent instructions to run `operator workflow code-review --pr <number>` from a checkout whose `origin` is the pull request's repository. For a GitHub URL, use the number after `/pull/`.

Read `review.md` in the reported run folder. The Workflow stops with the draft awaiting approval. Once the developer approves, use `operator workflow code-review --continue <run>` in the terminal or `publish_review` in OpenCode. See [Run it locally](agent-review.md#run-it-locally) for the Workflow's local gate and model requirements.

Remove `pr-review` and `chief-of-staff` from explicit skill selections, link configurations and any agent instructions that still invoke them. Operator's `sync-skills` action prunes copies it owns on resync. For other installs, remove both stale skill directories or links from `.claude/skills/` and `.agents/skills/` wherever you installed them. `chief-of-staff` has no replacement skill.
