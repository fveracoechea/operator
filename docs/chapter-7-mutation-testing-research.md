# Chapter 7: Mutation testing with StrykerJS

John A. De Goes covers mutation testing in [Chapter 7 of _Foundations of Quality Software_](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=6047s) at Effect Days 2026 ([local transcript](foundations-of-quality-software-transcript.md#chapter-7-mutants-mutation-testing-with-strykerjs)).

## Coverage and mutation score

Code coverage measures which lines or branches the tests execute.
Mutation testing changes the code one small step at a time and checks whether the tests fail.
De Goes compares two suites with 100% coverage that detect different mutations ([1:42:04](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=6124s), [1:46:23](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=6383s)).

Stryker's [mutation score](https://stryker-mutator.io/docs/mutation-testing-elements/mutant-states-and-metrics/#metrics) is the percentage of valid mutants it detects.
Stryker counts a mutant as detected if a test fails or the run times out.
Survivors and mutants with no coverage count toward the total of valid mutants.
Compile errors, runtime errors and ignored mutants do not count.

The user's preference is around 90% code coverage in most cases, without a universal gate.
De Goes discusses 80% as an example and suggests choosing a target for the project ([1:48:49](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=6529s)).
StrykerJS can [fail a build below a configured mutation score](https://stryker-mutator.io/docs/stryker-js/configuration/#thresholds-object), but that setting is optional ([1:47:56](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=6476s)).

## What the report can tell you

A 100% mutation score describes the mutations Stryker generated for that run and cannot establish that the program meets its requirements.
No test can distinguish an [equivalent mutant](https://stryker-mutator.io/docs/mutation-testing-elements/equivalent-mutants/) from the original because it preserves observable behavior.
The chapter says StrykerJS leaves string literals alone, but its current docs show [nonempty strings replaced with empty strings](https://stryker-mutator.io/docs/mutation-testing-elements/supported-mutators/#string-literal) ([1:44:48](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=6288s)).
The chapter also suggests that sort order might escape mutation testing, although StrykerJS can [remove `sort()` calls](https://stryker-mutator.io/docs/mutation-testing-elements/supported-mutators/#strykerjs) ([1:52:09](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=6729s)).
De Goes reports reaching 91% after one agent-assisted revision, a result for one suite ([1:50:32](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=6632s)).
The transcript mentions older studies without identifying them or giving a rate at which mutation testing misses real faults ([1:51:28](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=6688s)).

If a survivor changes required behavior, write a test with an input that exposes the difference, such as equality at a `>` versus `>=` boundary ([1:43:30](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=6210s)).
For a known defect, follow the [Chapter 6 regression test advice at 1:37:23](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5843s): reproduce the exact failure in a test, verify that the fix makes it pass, and keep the test.
