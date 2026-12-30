# Reproduce a defect

## Follow the reported path before fixing the rule

1. Recreate the user's inputs and environment. Suppose a CLI accepts eight workers on a machine with two available, despite a hard cap. Run the command with those limits and assert the observable worker count is two.
2. Run that case alone on the broken version. Confirm it reports eight instead of two. A setup error or a rejected flag never reached the decision.
3. Apply the cap to the requested count. Rerun the same case unchanged and keep it as a regression test.
4. Check nearby cases at the smallest useful level. With two available, requests for one and two should yield one and two. Check the default too: an implicit four must still yield two. Run the other callers of the rule.

When automation is infeasible, record prerequisites, exact actions, expected and actual results before and after the fix in the pull request. Automate the underlying rule wherever possible.

## Separate observed behavior from requirements before a migration

Run characterization cases against the old public interface and label their results as observations, including known bugs. Run the same inputs against the replacement. For each difference, identify the requirement or get a decision before changing the baseline. If the old CLI allowed eight, preserve that fact in the migration record and assert two in the regression test. An old result alone cannot settle what the replacement should do.
