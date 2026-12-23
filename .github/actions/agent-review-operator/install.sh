#!/usr/bin/env bash
# Installs one published operator release into $DEST, and writes root= and
# version= to $GITHUB_OUTPUT.
#
# The release comes from JSR's npm registry, as a Bun consumer of JSR installs
# it: @fveracoechea/operator aliased to @jsr/fveracoechea__operator at the exact
# version. JSR is public, so the install needs no token. Bun checks the tarball
# against the integrity the registry lists. JSR's package.json has no bin, so
# a job runs src/bin.ts of the root this writes.
#
# VERSION empty installs the release of the operator tree this action runs from.
set -euo pipefail

registry="${OPERATOR_JSR_REGISTRY:-https://npm.jsr.io}"
version="${VERSION:-}"
if [ -z "$version" ]; then
	version="$(jq -r '.version // ""' "$ACTION_ROOT/package.json")"
fi

if ! [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]]; then
	echo "::error::'$version' is not an operator release version."
	exit 1
fi

work="$(mktemp -d "${RUNNER_TEMP:-/tmp}/operator-release.XXXXXX")"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/consumer"

jq -n --arg v "$version" \
	'{private: true, dependencies: {"@fveracoechea/operator": "npm:@jsr/fveracoechea__operator@\($v)"}}' \
	>"$work/consumer/package.json"
printf '[install.scopes]\n"@jsr" = "%s"\n' "$registry" >"$work/consumer/bunfig.toml"

if ! (cd "$work/consumer" &&
	BUN_INSTALL_CACHE_DIR="$work/cache" bun install --production --ignore-scripts); then
	echo "::error::Could not install @fveracoechea/operator@$version from JSR. Only a published release installs."
	exit 1
fi

package="node_modules/@fveracoechea/operator"
held="$(jq -r '.version // ""' "$work/consumer/$package/package.json")"
if [ "$held" != "$version" ]; then
	echo "::error::The operator release $version holds version $held."
	exit 1
fi

rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
mv "$work/consumer" "$DEST"
echo "root=$DEST/$package" >>"$GITHUB_OUTPUT"
echo "version=$version" >>"$GITHUB_OUTPUT"
