#!/usr/bin/env bash
# The copy half of the operator `sync-skills` composite action.
#
# Pure bash on purpose. A subscriber's toolchain is its own business, so this
# action installs nothing and runs no operator TypeScript (#23). `find`,
# `rm -rf` and `cp` are enough.
#
# It lives in its own file, rather than inline in action.yml, so a test can run
# the same code against a throwaway destination.
#
# The per-skill work uses bash builtins, and forks only the `cp`, `diff` and
# `mv` that touch files. A fork per skill per helper adds up to hundreds of
# processes a run, which is what a busy machine slows down first.
#
# Usage: sync.sh <operator-skills-dir> <destination-repo-root> <agents> [skip]
#
# Logs to stderr. Writes `key=value` lines to stdout, ready to append to
# $GITHUB_OUTPUT: changed, added, updated, removed, dirs.

set -euo pipefail

USAGE='usage: sync.sh <operator-skills-dir> <destination-repo-root> <agents> [skip]'

SOURCE_DIR="${1:?$USAGE}"
DEST_ROOT="${2:?$USAGE}"
AGENTS="${3:?$USAGE}"
SKIP="${4:-}"

SENTINEL='.operator-managed'

# Ownership marker, written into every copied directory. A run deletes each
# destination child that carries one, then copies the published set fresh, so a
# retired operator skill disappears and a subscriber's own skills survive.
#
# The content is fixed prose, with no ref, no commit SHA and no date. Any of
# those would change on every run, so a weekly cron would open a pull request
# with no real change in it, every week (#23).
SENTINEL_BODY='This directory is a copy, written by the operator sync-skills action.
Every file in it is replaced on the next run, so change the skill in fveracoechea/operator instead of changing it here.
The action reads this file to know which directories it owns, and leaves a directory that has no such file alone.'

# The names this run leaves alone, one per line, ready for the same `in_lines`
# membership test the sweep uses. `[:blank:]` and not `[:space:]`, because the
# list is newline separated by this point and `[:space:]` would collapse it to
# a single name.
skipped="$(printf '%s' "$SKIP" | tr ',' '\n' | tr -d '[:blank:]' | sed '/^$/d')"

# Whether the name is one whole line of the list, the builtin form of
# `grep -qxF`. The quoted name matches literally, glob characters and all.
in_lines() {
  case $'\n'"$2"$'\n' in
    *$'\n'"$1"$'\n'*) return 0 ;;
    *) return 1 ;;
  esac
}

# A skipped name belongs to the destination repo, not to this action. The
# contract is unconditional: the run neither writes over it nor deletes it,
# whatever operator publishes and whatever is already on disk under that name.
is_skipped() {
  in_lines "$1" "$skipped"
}

agent_dir() {
  case "$1" in
    claude-code) printf '.claude/skills' ;;
    opencode) printf '.agents/skills' ;;
    *)
      echo "sync-skills: unknown agent '$1'. Known agents: claude-code, opencode." >&2
      exit 1
      ;;
  esac
}

added=''
updated=''
removed=''
dirs=''

# `find` rather than a glob, because the categories under `skills/` are the
# publisher's business and an agent directory is flat: a skill is any directory
# that holds a SKILL.md, whatever its depth.
skill_dirs="$(find "$SOURCE_DIR" -type f -name SKILL.md | sed 's|/SKILL\.md$||' | sort)"
if [ -z "$skill_dirs" ]; then
  echo "sync-skills: no SKILL.md found under $SOURCE_DIR." >&2
  exit 1
fi

skill_dirs="$(
  while IFS= read -r dir; do
    name="${dir##*/}"
    if is_skipped "$name"; then
      echo "skipped $name" >&2
      continue
    fi
    printf '%s\n' "$dir"
  done <<<"$skill_dirs"
)"

published_names="$(echo "$skill_dirs" | sed 's|.*/||' | sort)"

staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT

IFS=',' read -r -a agent_list <<<"$AGENTS"
for agent in "${agent_list[@]}"; do
  agent="$(echo "$agent" | tr -d '[:space:]')"
  [ -n "$agent" ] || continue

  rel_dir="$(agent_dir "$agent")"
  dest_dir="$DEST_ROOT/$rel_dir"
  mkdir -p "$dest_dir"
  dirs="$dirs $rel_dir"

  # The sentinel sweep. A managed directory that the publisher no longer holds
  # is a retired skill, so it goes.
  for child in "$dest_dir"/*; do
    [ -f "$child/$SENTINEL" ] || continue
    name="${child##*/}"
    # A skipped name is not in `published_names`, so the membership test below
    # reads it as retired and deletes the directory the subscriber asked this
    # run to leave alone. This test comes first for that reason.
    if is_skipped "$name"; then
      continue
    fi
    if ! in_lines "$name" "$published_names"; then
      removed="$removed $name"
      rm -rf "$child"
      echo "removed $rel_dir/$name" >&2
    fi
  done

  # Every published skill can be skipped, which leaves nothing to copy. The
  # here-string below feeds a loop one empty line in that case, so the guard is
  # not decorative.
  [ -n "$skill_dirs" ] || continue

  while IFS= read -r src; do
    name="${src##*/}"
    dest="$dest_dir/$name"

    # Build the copy first, sentinel and all, so the comparison is against the
    # exact bytes that land. Nothing else can tell an update from a no-op: the
    # sentinel is in the destination and never in the source.
    fresh="$staging/$name"
    if [ -e "$fresh" ]; then rm -rf "$fresh"; fi
    cp -R "$src" "$fresh"
    printf '%s\n' "$SENTINEL_BODY" >"$fresh/$SENTINEL"

    if [ ! -d "$dest" ]; then
      added="$added $name"
      echo "added $rel_dir/$name" >&2
    elif diff -r -q "$fresh" "$dest" >/dev/null 2>&1; then
      rm -rf "$fresh"
      continue
    else
      # Overwrite always, with no divergence check. The copy is never a source
      # of truth, so the fix for a local edit is to change the skill in operator
      # (#23). The edit is visible in the pull request diff.
      updated="$updated $name"
      echo "updated $rel_dir/$name" >&2
    fi

    if [ -e "$dest" ] || [ -L "$dest" ]; then rm -rf "$dest"; fi
    mv "$fresh" "$dest"
  done <<<"$skill_dirs"
done

# One line per name list, deduplicated across the agent trees: a skill written
# to two destinations is one added or updated skill, not two.
as_list() {
  printf '%s' "$1" | tr ' ' '\n' | sed '/^$/d' | sort -u | paste -sd"$2" -
}

added="$(as_list "$added" ,)"
updated="$(as_list "$updated" ,)"
removed="$(as_list "$removed" ,)"

changed=false
if [ -n "$added$updated$removed" ]; then changed=true; fi

echo "changed=$changed"
echo "added=$added"
echo "updated=$updated"
echo "removed=$removed"
echo "dirs=$(as_list "$dirs" ' ')"
