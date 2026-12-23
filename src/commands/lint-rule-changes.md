# lint-rule-changes

Lists the oxlint rule changes since the reviewed version, so the review of a bump is a read and not a hunt.

```sh
operator lint-rule-changes [--project <dir>] [--profile local|ci] [runner flags]
```

It runs the rule-changes Workflow, which `operator workflow rule-changes` also runs, on the project:

1. **Versions.** It reads the `reviewed-oxlint-version` field of the project's `package.json`, as [`lint-drift`](lint-drift.md) does, and the oxlint that `bun.lock` pins. Without either it exits 3.
2. **FetchReleaseNotes.** It reads the `oxlint_v` releases of `oxc-project/oxc` above the reviewed version and up to the installed one from GitHub's API. It sends `GH_TOKEN`, or else `GITHUB_TOKEN`, when one is set, and calls anonymously otherwise. Any answer but a 2xx exits 1. When no release lies in that range, it prints one line naming both versions and exits 0 with no model call. A range of more than 100 releases exits 1 with no model call, since each release is a model session.
3. **Judge.** One session of the `oxlint-release-reader` Domain-specific Agent per release, a few at once, sorts the release's notes into the rules added, updated, fixed and deprecated, each with the commit beside its line. A session that ends with no valid report exits 1 and names the release, after the other releases are read. Any other failure, such as a host with no model key, ends the run at once.
4. **Render.** It drops each entry whose commit is not in that release's notes, merges the releases into four lists with one line per rule and the versions it changed in, names each release whose reader listed no rule change, and closes with the versions.

stdout holds the Markdown report alone, since scripts and the `oxlint-drift` action read it as text.
Logs and the run folder go to stderr.
The run folder, under the project's `.operator/runs/`, holds `rule-changes.md` and `result.json`.

Each release is its own Step with its own Step Record, keyed on its tag and notes, so a run again after a failure only reads the releases that gave no report.
The runner flags work as for every Workflow: `--records`, `--steps`, `--run-id`, `--continue` and `--input`.

Under the default `local` Profile the sessions use the running OpenCode service's model and sign-in. With `--profile ci` or `--model-source api-key` they default to `ANTHROPIC_API_KEY` on an embedded host. Use `--model-source subscription` to run on that host with your Claude Code login instead.
Each session runs in an empty folder. On the service it still uses OpenCode's user configuration.
A release note is text somebody else wrote, so operator fetches the notes itself and the Workflow never asks the agent to fetch.
Under `--profile ci` the agent may only read and call its report tool, with no shell, web fetch or `gh`.
Under `--profile local`, the default, it gets the `local` Profile's tools, which include web fetch, read-only `gh` and reads outside its folder, so pass `--profile ci` wherever the run holds a token or the notes are not trusted.
