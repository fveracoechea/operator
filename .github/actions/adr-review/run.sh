#!/usr/bin/env bash
# Runs one ADR review job's Steps of the adr-review Workflow, from the operator
# tree this action came from, in the pull request checkout, with the ci
# Profile.
#
# JOB=review runs Diff, Numbering and Judge, and hands Publish on. JOB=post
# replays them from the review job's Step Records and publishes. Both build
# the input from the same event values, since the Steps they share are keyed
# on it. A fork or a Dependabot pull request is skipped by design. With no
# model key anywhere else, the review job runs no Judge, so the post job says
# the review did not complete.
#
# The run gets an empty HOME and no bunfig or .env from the checkout. Its run
# folder is named for the workflow run and attempt, so a pull request cannot
# commit that folder ahead of the run and stop it.
#
# Each job resolves operator on its own, and the release is part of every Step
# Record's key. The review job leaves its release beside its records, so the
# post job can say that a release landed between the two, not only that the
# review did not complete.
set -euo pipefail

home="$RUNNER_TEMP/adr-review-home"
rm -rf "$home"
mkdir -p "$home"
bunfig="$RUNNER_TEMP/adr-review-bunfig.toml"
: >"$bunfig"

skip=''
if [ "$SKIP_BY_DESIGN" = true ]; then
	skip='The pull request comes from a fork or Dependabot, which gets no model key.'
fi

flags=()
if [ "$JOB" = review ]; then
	steps='diff,numbering,judge'
	flags+=(--hand-off)
	if [ -z "$skip" ] && [ -z "${ANTHROPIC_API_KEY:-}" ]; then
		echo "::error title=ADR review did not run::ANTHROPIC_API_KEY is empty on a PR that gets secrets. Check that the caller passes it."
		steps='diff,numbering'
	fi
else
	steps='publish'
fi

input="$(jq -cn \
	--arg base "$BASE_SHA" \
	--argjson number "$PR_NUMBER" \
	--arg head "$HEAD_SHA" \
	--arg run "$RUN_URL" \
	--arg skip "$skip" \
	'{target: {_tag: "WorkingTree", base: $base},
		publish: ({number: $number, head: $head} + (if $run == "" then {} else {runUrl: $run} end))}
		+ (if $skip == "" then {} else {skip: $skip} end)')"

run_id="adr-review-$JOB${GITHUB_RUN_ID:+-$GITHUB_RUN_ID-${GITHUB_RUN_ATTEMPT:-1}}"

code=0
HOME="$home" bun --no-env-file --config="$bunfig" "$OPERATOR_ROOT/src/cli.ts" \
	workflow adr-review --profile ci --input "$input" --run-id "$run_id" \
	--steps "$steps" ${flags[@]+"${flags[@]}"} || code=$?

release="$(jq -r '.version // ""' "$OPERATOR_ROOT/package.json" 2>/dev/null || true)"
release_file='.operator/step-records/operator-version'

folder=".operator/runs/$run_id"
if [ "$JOB" = review ]; then
	mkdir -p "$(dirname "$release_file")"
	printf '%s\n' "$release" >"$release_file"
	if [ -f "$folder/adr-review.md" ]; then
		cat "$folder/adr-review.md" >>"$GITHUB_STEP_SUMMARY"
	fi
	exit "$code"
fi

outcome=''
published=''
reason=''
if [ -f "$folder/result.json" ]; then
	outcome="$(jq -r '.outcome._tag' "$folder/result.json")"
	published="$(jq -r '.published // "none"' "$folder/result.json")"
	reason="$(jq -r '.outcome.reason // "" | gsub("%"; "%25") | gsub("\r"; "%0D") | gsub("\n"; "%0A")' "$folder/result.json")"
fi
echo "ADR review: ${outcome:-no result}. PR comment: ${published:-not posted}." >>"$GITHUB_STEP_SUMMARY"
reviewed=''
if [ -f "$release_file" ]; then
	reviewed="$(head -n 1 "$release_file" | tr -cd '0-9A-Za-z.+-')"
fi
if [ "$outcome" = NotRun ] && [ -n "$reviewed" ] && [ -n "$release" ] && [ "$reviewed" != "$release" ]; then
	echo "::error title=ADR review did not run::The review job ran operator $reviewed and this job runs operator $release, so it cannot replay that job's Step Records. An operator release landed between the two jobs. Re-run the workflow."
fi
case "$outcome" in
Fail) echo "::error title=ADR review::Blocking findings. See the PR comment." ;;
NotRun) echo "::error title=ADR review did not run::$reason" ;;
esac
exit "$code"
