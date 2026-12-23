#!/usr/bin/env bash
# Runs one agent review job's Steps of the code-review Workflow, from the
# installed operator release, in the pull request checkout, with the ci Profile.
#
# The run gets an empty HOME and no bunfig or .env from the checkout. Git
# fetches through gh with GH_TOKEN, so no token lands in .git/config, where a
# Reviewer could read it. Each line of the run's warnings.txt becomes a
# warning annotation. A round that stopped before its Reviewers, on failed
# checks or after its last Round, passes the job with stopped=true.
#
# The checkout is the pull request's, and it must not supply what the job
# trusts. A linked .operator, step-records or runs folder would put the Step
# Records where a mutation shard's artifact is downloaded, and a run folder
# already there would pass its result.json for this run's. Either fails the
# job.
#
# With OPERATOR_RECORDS_KEY the run signs each Step Record it writes and replays
# only a signed one. operator reads the key from the environment, never from a
# flag. A release from before signed records would ignore the key and replay
# any record, so it fails the job, as does a key short enough to guess.
set -euo pipefail

for path in .operator .operator/step-records .operator/runs; do
	if [ -L "$path" ]; then
		echo "::error title=Agent review::The checkout holds $path as a link. A round keeps its Step Records and runs in the checkout's own .operator folder, so remove the link from the pull request."
		exit 1
	fi
done
folder=".operator/runs/$RUN_ID"
if [ -e "$folder" ] || [ -L "$folder" ]; then
	echo "::error title=Agent review::The checkout already holds $folder, which only the job's own run writes. Remove .operator/runs from the pull request."
	exit 1
fi

if [ -n "${OPERATOR_RECORDS_KEY:-}" ]; then
	if [ "${#OPERATOR_RECORDS_KEY}" -lt 32 ]; then
		echo "::error title=Agent review::AGENT_REVIEW_RECORDS_KEY is shorter than 32 characters. Set it to the output of: openssl rand -hex 32"
		exit 1
	fi
	if ! grep -qsF OPERATOR_RECORDS_KEY "$OPERATOR_ROOT/src/modules/workflow/signature.ts"; then
		echo "::error title=Agent review::AGENT_REVIEW_RECORDS_KEY is set, and this round's operator release is from before signed Step Records, so it would replay an unsigned record. Remove the secret from both callers until the round runs a release that signs."
		exit 1
	fi
fi

home="$RUNNER_TEMP/agent-review-home"
rm -rf "$home"
mkdir -p "$home"
bunfig="$RUNNER_TEMP/agent-review-bunfig.toml"
: >"$bunfig"
# JSR's package.json has no bin, so the run names operator's bin by its path.
OPERATOR="$OPERATOR_ROOT/src/bin.ts"

flags=()
if [ "$HAND_OFF" = true ]; then flags+=(--hand-off); fi
if [ -n "$SHARD" ]; then flags+=(--shard "$SHARD"); fi
if [ -n "${ADMIT:-}" ]; then flags+=(--admit "$ADMIT"); fi

code=0
HOME="$home" \
	GIT_CONFIG_COUNT=1 \
	GIT_CONFIG_KEY_0=credential.helper \
	GIT_CONFIG_VALUE_0='!gh auth git-credential' \
	bun --no-env-file --config="$bunfig" "$OPERATOR" workflow code-review --profile ci \
	--input "$INPUT" --run-id "$RUN_ID" --steps "$STEPS" ${flags[@]+"${flags[@]}"} ||
	code=$?

if [ -f "$folder/warnings.txt" ]; then
	while IFS= read -r line; do
		if [ -n "$line" ]; then echo "::warning title=Agent review::$line"; fi
	done <"$folder/warnings.txt"
fi

result=''
if [ -f "$folder/result.json" ]; then
	result="$(jq -r '._tag // ""' "$folder/result.json")"
fi
if [ "$result" = Stopped ]; then
	echo "stopped=true" >>"$GITHUB_OUTPUT"
	echo "::notice title=Agent review::The round stopped before its Reviewers: $(jq -c '.reason' "$folder/result.json")"
	exit 0
fi
echo "stopped=false" >>"$GITHUB_OUTPUT"
exit "$code"
