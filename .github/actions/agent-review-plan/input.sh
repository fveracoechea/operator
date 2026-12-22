#!/usr/bin/env bash
# Builds the code-review input that every job of a round passes, from the
# caller's inputs and the event, and writes it and the operator release to $OUT
# for the post job.
#
# A caller input reaches the Workflow as a CI setting only when it differs
# from its default, since a default cannot be told from an input the caller
# left out, and a CI setting wins over .github/agent-review.json with a
# warning. The approval and the review team are the post job's, so the plan
# leaves them out. Writes input=, mutation= and mutation-install= to
# $GITHUB_OUTPUT, the last two from the CI settings over the file at the base.
set -euo pipefail

if [ -z "$BOT_LOGIN" ]; then
	echo "::error::bot-login is empty. A Round reads the Rounds its bot posted, so set bot-login to the login the post job's App posts as, such as my-app[bot]."
	exit 1
fi
for number in "$PR_NUMBER" "$RUN_ID" "$MUTATION_TIME_LIMIT"; do
	if ! [[ "$number" =~ ^[1-9][0-9]*$ ]]; then
		echo "::error::'$number' is not a positive whole number."
		exit 1
	fi
done

# Bun runs outside the checkout, so no bunfig or .env of the pull request
# loads.
a11y_default="$(cd "$RUNNER_TEMP" && bun --no-env-file "$ACTION_ROOT/.github/actions/agent-review-plan/default.ts" \
	"$ACTION_ROOT/.github/workflows/agent-review.yml" accessibility-project-context)"

ci='{}'
function set_ci() {
	ci="$(jq -c --arg key "$1" --argjson value "$2" '. + {($key): $value}' <<<"$ci")"
}
if [ -n "$PROJECT_CONTEXT" ]; then
	set_ci project-context "$(jq -n --arg v "$PROJECT_CONTEXT" '$v')"
fi
if [ "$ACCESSIBILITY_PROJECT_CONTEXT" != "$a11y_default" ]; then
	set_ci accessibility-project-context "$(jq -n --arg v "$ACCESSIBILITY_PROJECT_CONTEXT" '$v')"
fi
if [ "$WAIT_FOR_CHECKS" = false ]; then set_ci wait-for-checks false; fi
checks="$(jq -c -R 'split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(length > 0))' <<<"$QUALITY_CHECKS")"
if [ "$checks" != '[]' ]; then set_ci quality-checks "$checks"; fi
if [ "$MUTATION_TESTING" = true ]; then set_ci mutation-testing true; fi
if [ -n "$MUTATION_INSTALL" ] && [ "$MUTATION_INSTALL" != 'bun install --frozen-lockfile' ]; then
	set_ci mutation-install "$(jq -n --arg v "$MUTATION_INSTALL" '$v')"
fi
if [ "$MUTATION_TIME_LIMIT" != 20 ]; then set_ci mutation-time-limit "$MUTATION_TIME_LIMIT"; fi

input="$(jq -n -c \
	--argjson number "$PR_NUMBER" \
	--argjson run "$RUN_ID" \
	--arg bot "$BOT_LOGIN" \
	--argjson ci "$ci" \
	'{target: {_tag: "PullRequest", number: $number}, round: {run: $run, bot: $bot, approval: false}}
   + (if $ci == {} then {} else {ci: $ci} end)')"

mkdir -p "$OUT"
printf '%s\n' "$input" >"$OUT/input.json"
printf '%s\n' "$OPERATOR_VERSION" >"$OUT/operator-version"

base="$(git merge-base "$HEAD_SHA" "$BASE_SHA" 2>/dev/null || printf '%s' "$BASE_SHA")"
settings="$(git show "$base:.github/agent-review.json" 2>/dev/null || printf '{}')"
if ! jq -e 'type == "object"' >/dev/null 2>&1 <<<"$settings"; then settings='{}'; fi
mutation="$(jq -r --argjson ci "$ci" '$ci["mutation-testing"] // .["mutation-testing"] // false' <<<"$settings")"
install="$(jq -r --argjson ci "$ci" '$ci["mutation-install"] // .["mutation-install"] // "bun install --frozen-lockfile"' <<<"$settings")"

{
	echo "input=$input"
	echo "mutation=$mutation"
	echo "mutation-install=$install"
} >>"$GITHUB_OUTPUT"
