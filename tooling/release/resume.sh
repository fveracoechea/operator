#!/usr/bin/env bash
set -euo pipefail

commit=$(git log -1 --format=%H --grep="^$RELEASE_COMMIT_SUBJECT$")
if [[ -z "$commit" ]]; then
	exit 0
fi

version=$(git show "$commit:package.json" | jq -er .version)
if git show-ref --verify --quiet "refs/tags/v$version"; then
	exit 0
fi

checkout=$(mktemp -d)
git worktree add --detach "$checkout" "$commit"
trap 'git worktree remove --force "$checkout"' EXIT
(
	cd "$checkout"
	bun install --frozen-lockfile
	bun run release publish --out dist
	bun run release verify
)
