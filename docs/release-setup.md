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

## 2. Require the pull request checks

Settings → Rules → the branch ruleset that protects `main` → **Require status checks to pass**.
Add the job names of `quality.yml` and `release-smoke.yml`, exactly as their `name:` spells them:

- `Lint`, `Format`, `Typecheck`, `Test`, `Skills`, `Changeset`
- `Nix flake on Linux`, `JSR artifact`

Never add a job of `release.yml`.
None runs on a pull request, so requiring one hangs every pull request on "Expected, waiting for status to be reported".
Renaming a job breaks this list silently, so change both in the same pull request.

## 3. Link the JSR package to this repository

The publish job authenticates to JSR with the short-lived GitHub OIDC token of its run, so no JSR token is stored anywhere.
JSR accepts that token only from the repository the package names.

1. Create the `@fveracoechea` scope and the `operator` package at https://jsr.io/new, if they do not exist.
2. In the package's **Settings**, link the GitHub repository `fveracoechea/operator`.

A publish job that fails with an authorization error means the link is missing.

## 4. Release a version

1. A pull request that changes what ships carries a changeset, which `bun run check:changeset` checks.
2. Every push to `main` runs `release.yml`. Its `Prepare the version pull request` job opens or updates the pull request titled `chore: version the Operator release`, which bumps `package.json` and writes `CHANGELOG.md`.
3. Merge that pull request.
4. Run the `Release` workflow on `main` by hand, with **publish** checked:

   ```sh
   gh workflow run release.yml --ref main -f publish=true
   ```

   The publish job runs only when the checks pass on that commit and no changeset is pending.
   It publishes the version to JSR, then cuts the `v<version>` tag and its GitHub Release, and installs the version from JSR to run its bin.
   A retry sends only what JSR and the remote do not hold yet.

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
