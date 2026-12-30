# Adopt CI testing by choice

Use the Consumer Project's verified scripts, runner versions, workspace routing and environment setup. Keep existing verification jobs. The Library Desk example uses `test:desk` for fast tests, `test:e2e` for the full journeys and `test:e2e:critical` for the critical subset. Substitute the project's verified equivalents. For another runner, use its own execution report and fail the required check when no tests executed.

## Require the fast suite and start with full journeys on pull requests

With the project owner's approval, add a job to existing CI or copy this GitHub Actions example to `.github/workflows/tests.yml`. It uses the project's Bun pin (`.bun-version`) and lockfile. The scripts forward the report flags to Bun. Absolute report paths keep reports in the same place even when a script changes workspace.

```yaml
name: Tests
on: pull_request
permissions:
  contents: read
defaults:
  run:
    shell: bash

jobs:
  fast:
    name: Fast tests
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6
        with:
          bun-version-file: .bun-version
      - run: bun install --frozen-lockfile
      - run: |
          bun run test:desk --reporter=junit --reporter-junit-suites=flat --reporter-outfile="$RUNNER_TEMP/fast.xml"
          python3 scripts/check-test-results.py "$RUNNER_TEMP/fast.xml"

  journeys:
    name: End-to-end journeys
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6
        with:
          bun-version-file: .bun-version
      - run: bun install --frozen-lockfile
      - run: |
          bun run test:e2e --reporter=junit --reporter-junit-suites=flat --reporter-outfile="$RUNNER_TEMP/journeys.xml"
          python3 scripts/check-test-results.py "$RUNNER_TEMP/journeys.xml"
```

Copy this Bun JUnit checker to `scripts/check-test-results.py`. It uses the Python standard library available on the example runner. If the project already consumes test reports, use its equivalent check. A missing report, a test failure or an all-skipped required suite fails the job. The shell stops on a runner error, even if the report looks green.

```python
import argparse
from collections import Counter
from xml.etree import ElementTree


def read_report(path):
    try:
        root = ElementTree.parse(path).getroot()
    except (OSError, ElementTree.ParseError) as error:
        raise SystemExit(f"{path}: {error}") from error
    if root.tag != "testsuites":
        raise SystemExit(f"{path}: expected a Bun JUnit report")

    cases = Counter()
    for case in root.iter("testcase"):
        if case.find("failure") is not None or case.find("error") is not None:
            raise SystemExit(f"{path}: failed test {case.get('name')}")
        status = "skipped" if case.find("skipped") is not None else "executed"
        cases[case.attrib["file"], case.attrib["line"], case.attrib["name"], status] += 1
    return cases


parser = argparse.ArgumentParser()
parser.add_argument("reports", nargs="+")
parser.add_argument("--baseline")
args = parser.parse_args()
cases = Counter()
for path in args.reports:
    cases.update(read_report(path))
executed = sum(count for (*_, status), count in cases.items() if status == "executed")
if not executed:
    raise SystemExit("Required suite ran no tests")
if args.baseline and (baseline := read_report(args.baseline)) != cases:
    raise SystemExit(f"Test results differ: missing {baseline - cases}; extra {cases - baseline}")
print(f"{executed} tests executed across {len(args.reports)} report(s)")
```

Make **Fast tests** a required check in the project's branch rules. Require **End-to-end journeys** for pull requests if those journeys are part of the merge criteria.

## Keep the critical journeys on pull requests when the full suite gets too expensive

Use observed CI times and the project's budget to choose when to split the journeys. Keep **End-to-end journeys** on pull requests, running the verified critical subset there. For scheduled or manual events, run the full command in that job. For example, replace `on` and the journeys job's test step with:

```yaml
on:
  pull_request:
  workflow_dispatch:
  schedule:
    - cron: '17 3 * * 1-5'
```

```yaml
- if: github.event_name == 'pull_request'
  run: |
    bun run test:e2e:critical --reporter=junit --reporter-junit-suites=flat --reporter-outfile="$RUNNER_TEMP/journeys.xml"
    python3 scripts/check-test-results.py "$RUNNER_TEMP/journeys.xml"
- if: github.event_name != 'pull_request'
  run: |
    bun run test:e2e --reporter=junit --reporter-junit-suites=flat --reporter-outfile="$RUNNER_TEMP/journeys.xml"
    python3 scripts/check-test-results.py "$RUNNER_TEMP/journeys.xml"
```

Agree which changes need a full run before merge. Once the dispatch-enabled workflow is on the default branch, use `gh workflow run tests.yml --ref <candidate-branch>` for a candidate branch in the project repository. Wait for the full job to pass and check its commit SHA against the candidate that will merge; rerun if it changes. For a fork or other candidate that cannot be dispatched by ref, use an approved project branch for the exact candidate or run the same full project command on that commit and record the result before merging. A scheduled run on the default branch is not evidence for a pending change.

## Split isolated Bun test files only after measuring

Bun `--shard=i/n` partitions test files across jobs; `--parallel=N` caps file workers within one job. Mutation Testing Shards partition mutation units and use separate configuration. Keep tests with shared resources together and serial until those resources are isolated. Start with the project's existing worker budget; factor in both jobs per runner and in-file concurrency.

With Bun 1.5.0, replace the `fast` job in the first example with these two jobs. Keep the name **Fast tests** for the required aggregate. The matrix and explicit report paths must agree. A failed, skipped or cancelled shard cannot satisfy the aggregate. A successful shard that discovers files but receives none can supply an empty report; missing reports for other reasons fail.

```yaml
shard:
  name: Fast partition ${{ matrix.index }}
  runs-on: ubuntu-latest
  strategy:
    fail-fast: false
    max-parallel: 2
    matrix:
      index: [1, 2]
  steps:
    - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
    - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6
      with:
        bun-version-file: .bun-version
    - run: bun install --frozen-lockfile
    - env:
        INDEX: ${{ matrix.index }}
        TOTAL: '2'
        NO_COLOR: '1'
      run: |
        report="$RUNNER_TEMP/desk-$INDEX.xml"
        log="$RUNNER_TEMP/desk-$INDEX.log"
        bun run test:desk --parallel=2 --shard="$INDEX/$TOTAL" \
          --reporter=junit --reporter-junit-suites=flat --reporter-outfile="$report" 2>&1 | tee "$log"
        if [[ ! -f "$report" ]]; then
          grep -Eq "^--shard=$INDEX/$TOTAL: running 0/[1-9][0-9]* test files?$" "$log"
          printf '<testsuites/>\n' > "$report"
        fi
    - uses: actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a
      with:
        name: desk-shard-${{ matrix.index }}
        path: ${{ runner.temp }}/desk-${{ matrix.index }}.xml
        if-no-files-found: error
        overwrite: true

fast:
  name: Fast tests
  runs-on: ubuntu-latest
  needs: shard
  if: ${{ always() }}
  steps:
    - env:
        PARTITIONS: ${{ needs.shard.result }}
      run: test "$PARTITIONS" = success
    - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
    - uses: actions/download-artifact@3e5f45b2cfb9172054b4087a40e8e0b5a5461e7c
      with:
        pattern: desk-shard-*
        path: ${{ runner.temp }}/desk-reports
        merge-multiple: true
    - run: python3 scripts/check-test-results.py "$RUNNER_TEMP/desk-reports/desk-1.xml" "$RUNNER_TEMP/desk-reports/desk-2.xml"
```

Before switching, compare reports at the same commit, with the same environment, selection and worker settings. Save an unsharded report and use `--baseline` with every shard report, including any verified empty ones:

```bash
bun run test:desk --parallel=2 --reporter=junit --reporter-junit-suites=flat \
  --reporter-outfile="$PWD/unsharded.xml"
python3 scripts/check-test-results.py --baseline unsharded.xml reports/desk-1.xml reports/desk-2.xml
```

The comparison includes test identities, skip status and multiplicity, so equal totals cannot hide a duplicate or omission. Repeat it after changing the partition count, runner or selection. The per-PR aggregate checks every shard's result and that the suite ran tests without rerunning the baseline.

Trial both configurations on the same runner class. Record elapsed time to the required check and total billed runner minutes across setup, shard and aggregate jobs, including retries. Compare representative runs with similar caches and load. Increase parallelism only when the saved waiting time justifies the cost; keep the single job when startup and report transfer dominate.
