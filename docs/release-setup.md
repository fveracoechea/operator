# Release setup

Operator ships one artifact two ways: JSR publishes it, and the Nix flake installs it.
`bun run release` stages it from the publish rules in `jsr.json`, and `tooling/README.md`, section `release/`, says why each step works the way it does.
This page holds the one-time steps that live in GitHub and JSR settings, and the steps of one release.

Nothing here is done by an agent: each step changes repository or registry settings, or publishes, and each one needs a human who can see the consequence.

## 1. Make tags immutable

A tag names one release for good.
A moved tag silently changes what every consumer of that tag gets, with no error and no diff to review.
The ruleset is the only thing that upholds this.

```sh
gh api --method POST repos/fveracoechea/operator/rulesets \
  --input - <<'JSON'
{
  "name": "Tags are immutable",
  "target": "tag",
  "enforcement": "active",
  "conditions": {"ref_name": {"include": ["~ALL"], "exclude": []}},
  "rules": [{"type": "update"}, {"type": "deletion"}]
}
JSON
```

Creation stays open, so the release job keeps working.
Verify with `gh api repos/fveracoechea/operator/rulesets --jq '.[].name'`.

## 2. Allow the release workflow to push to `main`

The `Release` workflow uses its `GITHUB_TOKEN` to push the version commit directly to `main`.
The `main` ruleset allows fast-forward pushes without requiring a pull request or status checks.

## 3. Link the JSR package to this repository

The publish job authenticates to JSR with the short-lived GitHub OIDC token of its run, so no JSR token is stored anywhere.
JSR accepts that token only from the repository the package names.

1. Create the `@fveracoechea` scope and the `operator` package at https://jsr.io/new, if they do not exist.
2. In the package's **Settings**, link the GitHub repository `fveracoechea/operator`.

A publish job that fails with an authorization error means the link is missing.

## 4. Release a version

Run verification and quality reviews locally. Add a changeset with `bun run changeset` when a change ships to consumers.

Every push to `main` starts the `Release` workflow and cancels the previous run. The replacement checks out the latest `main`, runs `bun run verify`, applies all pending changesets, and builds and runs the JSR and Nix packages. A push with no pending changesets still runs verification and the smoke checks.

Once the checks pass, the workflow pushes the version commit to `main`, publishes to JSR, creates the `v<version>` tag and GitHub Release at that commit, and installs the published version to run its bin.

If a run stops after pushing its version commit, the next run finishes that publication before applying any newer changesets. To retry without pushing another commit, run `gh workflow run release.yml --ref main`.

## 5. Verify a consumer

**Nix.** The flake's default package holds `bin/operator`, `share/skills/operator/<name>` for each skill, `share/opencode/agents/<name>.md` for each agent, and `share/opencode/plugins/operator.ts`, the OpenCode Plugin.
Link those into the agent and OpenCode folders from the consumer's own Nix configuration.

```sh
nix run github:fveracoechea/operator/v<version> -- --help
```

**JSR.** Bun installs JSR packages from JSR's npm registry, under the `@jsr` scope.
That package has no `bin`, so run the bin by its path.

```toml
# bunfig.toml
[install.scopes]
"@jsr" = "https://npm.jsr.io"
```

```sh
bun add --exact @fveracoechea/operator@npm:@jsr/fveracoechea__operator@<version>
bun node_modules/@fveracoechea/operator/src/bin.ts --help
```

## 6. Give vendor sync its App

The `Vendor sync` workflow opens a pull request when an upstream skill changes, and a pull request that `GITHUB_TOKEN` opens runs no checks.
So it mints a token from a GitHub App you own, installed on this repository with the repository permissions Contents read and write and Pull requests read and write.

1. Set the repository variable `SYNC_APP_ID` to the App ID.
2. Set the repository secret `SYNC_APP_PRIVATE_KEY` to a private key of the App.

A run that fails at `Mint the repo token` means one of the two is missing.
