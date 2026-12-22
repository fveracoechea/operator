#!/usr/bin/env bash
# Installs one published operator release into $DEST, and writes root= and
# version= to $GITHUB_OUTPUT.
#
# FROM=registry downloads @fveracoechea/operator from GitHub Packages with a token
# that reads packages, and checks the tarball against its integrity. FROM=tag
# takes the tree of the release's tag, v<version>, with a token that reads
# fveracoechea/operator. The release publishes the package before it cuts the tag,
# and a tag is never moved (ADR-0004), so a tag names a published release.
#
# VERSION empty installs the release of the operator tree this action runs from.
# The release installs with its own package.json as the root, so its
# overrides hold.
set -euo pipefail

registry="${OPERATOR_REGISTRY:-https://npm.pkg.github.com}"
remote="${OPERATOR_GIT:-https://github.com/fveracoechea/operator.git}"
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
mkdir -p "$work/tree"

case "$FROM" in
registry)
	if ! curl -fsSL -H "Authorization: Bearer $TOKEN" \
		-o "$work/meta.json" "$registry/@fveracoechea%2foperator"; then
		echo "::error::Could not read @fveracoechea/operator from $registry. The job reads packages with its token."
		exit 1
	fi
	tarball="$(jq -r --arg v "$version" '.versions[$v].dist.tarball // ""' "$work/meta.json")"
	integrity="$(jq -r --arg v "$version" '.versions[$v].dist.integrity // ""' "$work/meta.json")"
	if [ -z "$tarball" ] || [ -z "$integrity" ]; then
		echo "::error::@fveracoechea/operator@$version is not published."
		exit 1
	fi
	curl -fsSL -H "Authorization: Bearer $TOKEN" -o "$work/operator.tgz" "$tarball"
	actual="sha512-$(openssl dgst -sha512 -binary "$work/operator.tgz" | base64 | tr -d '\n')"
	if [ "$actual" != "$integrity" ]; then
		echo "::error::The tarball of @fveracoechea/operator@$version does not match its integrity."
		exit 1
	fi
	tar -xzf "$work/operator.tgz" -C "$work/tree" --strip-components=1
	;;
tag)
	git init -q "$work/git"
	auth="$(printf 'x-access-token:%s' "$TOKEN" | base64 | tr -d '\n')"
	if ! git -C "$work/git" -c "http.extraheader=AUTHORIZATION: basic $auth" \
		fetch -q --depth 1 "$remote" "refs/tags/v$version" 2>/dev/null; then
		echo "::error::operator $version is not a published release: fveracoechea/operator has no tag v$version."
		exit 1
	fi
	git -C "$work/git" archive FETCH_HEAD | tar -x -C "$work/tree"
	;;
*)
	echo "::error::FROM is '$FROM', not registry or tag."
	exit 1
	;;
esac

held="$(jq -r '.version // ""' "$work/tree/package.json")"
if [ "$held" != "$version" ]; then
	echo "::error::The operator release $version holds version $held."
	exit 1
fi

# `bun publish` leaves a root bun.lock out of the package, so the package
# ships its copy as release.lock.
if [ ! -f "$work/tree/bun.lock" ] && [ -f "$work/tree/release.lock" ]; then
	mv "$work/tree/release.lock" "$work/tree/bun.lock"
fi

lock=()
if [ -f "$work/tree/bun.lock" ]; then lock=(--frozen-lockfile); fi
(cd "$work/tree" && bun install --production --ignore-scripts "${lock[@]}")

rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
mv "$work/tree" "$DEST"
echo "root=$DEST" >>"$GITHUB_OUTPUT"
echo "version=$version" >>"$GITHUB_OUTPUT"
