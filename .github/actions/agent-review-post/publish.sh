#!/usr/bin/env bash
# Decides whether the post job posts a round, and builds the input it posts
# with. Every value that decides what posts comes from the workflow_run event
# or the App: the plan's artifact gives only its input's CI settings and the
# operator release, which agent-review-operator checks is published.
#
# A pull request runs its own copy of the round workflow, so a round whose
# workflow the pull request, or the branch it merges into, changed since the
# default branch could have written its own records. Such a round is not
# posted: the job posts one comment review that says so, once per head, adds
# needs-human, and asks the review team.
#
# The input carries the round run's attempt, so the Workflow holds a Round
# whose Reviewers have no record until a re-run of the failed jobs retries
# them, and posts them as not completed only on the last attempt.
#
# Writes run=true, input= and version= to $GITHUB_OUTPUT for a round to post,
# and run=false otherwise.
set -euo pipefail

function out() { echo "$1" >>"$GITHUB_OUTPUT"; }
function summary() { printf '### Agent review\n\n%s\n' "$1" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"; }

if [ ! -f "$PLAN_DIR/input.json" ]; then
	summary 'No round ran, so nothing was posted.'
	out run=false
	exit 0
fi

if ! [[ "$ROUND_WORKFLOW" =~ ^\.github/workflows/[A-Za-z0-9_.-]+\.ya?ml$ ]]; then
	echo "::error title=Agent review::The round workflow, '$ROUND_WORKFLOW', is not a workflow file."
	exit 1
fi

# 0 when `to` keeps the round workflow as it was where it left `from`.
function keeps() {
	local fork code=0
	fork="$(git merge-base "$1" "$2")" || return 2
	git diff --quiet "$fork" "$2" -- "$ROUND_WORKFLOW" || code=$?
	if [ "$code" -gt 1 ]; then return 2; fi
	return "$code"
}

edited=false
for pair in "origin/$DEFAULT_BRANCH $BASE_SHA" "$BASE_SHA $HEAD_SHA"; do
	code=0
	# shellcheck disable=SC2086
	keeps $pair || code=$?
	if [ "$code" -eq 2 ]; then
		echo "::error title=Agent review::Could not compare the round workflow, $ROUND_WORKFLOW, at ${pair#* }."
		exit 1
	fi
	if [ "$code" -eq 1 ]; then edited=true; fi
done

if [ "$edited" = true ]; then
	message="This pull request, or the branch it merges into, changes its round workflow, \`$ROUND_WORKFLOW\`, so the round is not posted. A person reviews it."
	digest="$(printf '%s' "$message" | openssl dgst -sha256 | awk '{print $NF}' | cut -c1-16)"
	marker="<!-- agent-review:refusal {\"commit\":\"$HEAD_SHA\",\"digest\":\"$digest\"} -->"
	ask=''
	if [ -n "$REVIEW_TEAM" ]; then ask=" @$TEAM_OWNER/$REVIEW_TEAM, please review it."; fi
	echo "::error title=Agent review::$message"
	summary "$message"
	posted="$(gh api --paginate "repos/{owner}/{repo}/pulls/$PR_NUMBER/reviews" \
		--jq ".[] | select(.user.login == \"$BOT_LOGIN\") | .body")"
	if ! grep -qF "$marker" <<<"$posted"; then
		gh api --method POST "repos/{owner}/{repo}/pulls/$PR_NUMBER/reviews" \
			-f event=COMMENT -f commit_id="$HEAD_SHA" \
			-f body="$(printf '### 🙋 Agent review\n\n%s%s\n\n%s' "$message" "$ask" "$marker")" >/dev/null
	fi
	gh api --method POST "repos/{owner}/{repo}/issues/$PR_NUMBER/labels" \
		-f 'labels[]=needs-human' >/dev/null
	if [ -n "$REVIEW_TEAM" ]; then
		gh api --method POST "repos/{owner}/{repo}/pulls/$PR_NUMBER/requested_reviewers" \
			-f "team_reviewers[]=$REVIEW_TEAM" >/dev/null
	fi
	out run=false
	exit 0
fi

if ! [[ "$ROUND_ATTEMPT" =~ ^[1-9][0-9]*$ ]]; then
	echo "::error title=Agent review::The round's attempt, '$ROUND_ATTEMPT', is not a positive whole number."
	exit 1
fi

planned="$(jq -r '.round.bot // ""' "$PLAN_DIR/input.json")"
if [ "$planned" != "$BOT_LOGIN" ]; then
	echo "::error title=Agent review::The round planned as '$planned', but the App posts as $BOT_LOGIN. Set the round's bot-login input to $BOT_LOGIN."
	exit 1
fi

input="$(jq -c \
	--argjson number "$PR_NUMBER" \
	--argjson run "$ROUND_RUN_ID" \
	--argjson attempt "$ROUND_ATTEMPT" \
	--arg bot "$BOT_LOGIN" \
	--argjson approval "$APPROVAL" \
	--arg team "${REVIEW_TEAM:+$TEAM_OWNER/$REVIEW_TEAM}" \
	'{target: {_tag: "PullRequest", number: $number},
    round: ({run: $run, bot: $bot, approval: $approval, attempt: $attempt}
      + (if $team == "" then {} else {team: $team} end))}
   + (if .ci == null then {} else {ci: .ci} end)' \
	"$PLAN_DIR/input.json")"

out run=true
out "input=$input"
out "version=$(head -n 1 "$PLAN_DIR/operator-version")"
