# Release setup

The one-time steps that live in GitHub settings rather than in this repo.
Everything else about releasing is in `.github/workflows/ci.yml`, [ADR-0005](adr/0005-changesets-not-semantic-release.md), and [ADR-0009](adr/0009-one-version-for-operator.md).

Nothing here is done by an agent: each step changes repository or organisation settings, and each one needs a human who can see the consequence.
Run them in order, after `v0.1` merges to `main`.

## 1. Make tags immutable

The skills lockfile in a consumer project stores the tag **name**, not the commit it points at.
A moved tag silently changes every consumer on their next update, with no error and no diff to review.
The ruleset is the only thing that upholds this; the ADR only states it.
See [ADR-0004](adr/0004-tags-are-immutable.md).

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
The pattern covers every tag, not only `v*`: a rule that names one namespace invites the next one to be forgotten.

Verify with `gh api repos/fveracoechea/operator/rulesets --jq '.[].name'`.

## 2. Require the pull request checks

Settings → Rules → the branch ruleset that protects `main` → **Require status checks to pass**.

Add exactly these, spelled as the job `name:` in `ci.yml`:

- `Lint`
- `Format`
- `Typecheck`
- `Test`
- `Skills`
- `Changeset`

Never add `Version Packages` or `Release`.
Neither runs on a pull request, so requiring either one hangs every pull request on "Expected — waiting for status to be reported".

Renaming a job in `ci.yml` breaks this list silently.
Change both in the same pull request.

## 3. Install the cron app, so the release pull request opens itself

The `Version Packages` job runs `changeset version`, pushes `changeset-release/main`, then opens the release pull request from it.

`GITHUB_TOKEN` cannot do the third step.
The `terzo-ai` organisation forbids GitHub Actions from creating a pull request, and this repository cannot opt out on its own: `PUT repos/fveracoechea/operator/actions/permissions/workflow` returns `409 Conflict`, because the policy belongs to the organisation and covers every repository in it.

```
pull request create failed: GraphQL: GitHub Actions is not permitted to create or approve pull requests (createPullRequest)
```

Waiting for an owner to turn that policy off is the wrong fix, and it would not be enough anyway.
A pull request opened by `GITHUB_TOKEN` triggers no `pull_request` workflow, so the release pull request would arrive with none of the required checks from §2 and could never be merged.

So the job mints its own token from the **terzo-frontend-automation** app, the same one cerebro uses for `operator-skills` and `architecture-bot`.
A pull request opened by an app is opened by that app's bot user, not by Actions, so neither problem applies.

Two things must both be true, and they are set in different places.

**The app is installed on the repository**, with `contents: write` and `pull requests: write`.
Its installation is scoped to selected repositories, so a repository is not covered until an organisation **owner** adds it.
Repository admin is not enough.

**The repository can read the credentials.**
`vars.CRON_APP_ID` and `secrets.CRON_APP_PRIVATE_KEY` are organisation-level, so there is nothing to create, but both are visibility `SELECTED`, not `ALL`, so a repository reads them only once it is on their access lists.
An empty `CRON_APP_ID` fails the token step with a confusing error about a missing app, not about access.

```sh
gh api /orgs/terzo-ai/actions/variables/CRON_APP_ID/repositories --jq '.repositories[].full_name'
gh api /orgs/terzo-ai/actions/secrets/CRON_APP_PRIVATE_KEY/repositories --jq '.repositories[].full_name'
```

Both lists must name the repository.
Confirm the installation and its permissions with:

```sh
gh api /orgs/terzo-ai/installations \
  --jq '.installations[] | select(.app_id==4807682) | {app_slug, permissions}'
```

Nothing in this repository changes once they do.
The job starts working on the next push to `main` that carries a changeset.

A red `Version Packages` on the token step means one of those two is missing.
A red one anywhere else is a real defect.

## 4. Publish once, then fix the package settings

The package does not exist until the first successful `Release` run, and its visibility cannot be set before it exists.

1. Merge the release pull request that the `Version Packages` job opens. That triggers the publish.
2. Open the package at `https://github.com/orgs/terzo-ai/packages/npm/operator/settings`.
3. Set **visibility** to `internal`, so the whole org can read it and nobody outside can.
4. Under **Manage Actions access**, link the `operator` repository. Without the link, `secrets.GITHUB_TOKEN` cannot publish the next version.

## 5. Verify a consumer

Two surfaces, two credentials.
They do not overlap, and one setup step does not serve both.

**The CLI**, which `bunx` fetches from the registry.
`bunx` reads no project configuration at all: not `bunfig.toml`, not `./.npmrc`.
So this is a per-machine step, in `~/.npmrc`, with a **classic** token carrying `read:packages`. GitHub Packages does not accept a fine-grained token.

```sh
printf '@terzo-ai:registry=https://npm.pkg.github.com\n//npm.pkg.github.com/:_authToken=%s\n' "$CLASSIC_PAT" >> ~/.npmrc
bunx @fveracoechea/operator
```

**Both lines are required, and the first one is the easy one to miss.**
`@terzo-ai:registry=https://npm.pkg.github.com` is what sends the scope to GitHub Packages.
Without it the token is read, `bunx` still asks npmjs.com, and the answer is a `404` that reads as though the package does not exist.

**The skills**, which the skills CLI reaches by `git clone`.
This needs git read on the repository and no registry access.
The CLI passes no token of its own; it inherits whatever git credentials the machine already has.

```sh
bunx skills add fveracoechea/operator#v0.1.1 --copy --agent claude-code
```

The ref uses `#`.
`owner/repo@ref` is a skill-name filter, not a pin: it silently falls back to the default branch, with no error and no warning.
