# Chapter 6: Tests from unit to end-to-end

Source: John A. De Goes, _Foundations of Quality Software_, Effect Days 2026, [Chapter 6](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=4431s) ([local transcript](foundations-of-quality-software-transcript.md#chapter-6-tests-from-unit-to-end-to-end)).

## Match the test boundary to the failure

De Goes opens with a function that passes type checking and linting despite a logic bug.
His maintenance argument is to encode business requirements as repeatable pass/fail checks that developers and agents can run after changes.
A passing check establishes only the behavior its assertions cover.
Review expected results against the requirement before trusting them as a signal. [1:13:51](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=4431s), [1:15:07](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=4507s)

| Level       | What to exercise                                                      | Workshop example                                            |
| ----------- | --------------------------------------------------------------------- | ----------------------------------------------------------- |
| Unit        | Business rules through inputs and outputs                             | A late fee is 20 cents per day instead of 25.               |
| Integration | A real dependency boundary, such as a database or API                 | A query reads a member's name from the wrong column.        |
| System      | The assembled application with real wiring, such as an HTTP request   | The handler returns HTTP 200 when the store refuses a loan. |
| End-to-end  | A user action through the whole system, such as a browser interaction | The results page never subscribes to push updates.          |

The examples illustrate why different failures require different boundaries.
Exercise each behavior at the narrowest boundary that exposes the failure.
Use a few representative end-to-end journeys to check that the pieces work together.
Choose when to run each suite based on its runtime, flakiness and the cost of late detection.
The chapter cites workshop timings and company experience, which do not establish an ideal test mix or schedule. [1:17:34](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=4654s), [1:19:57](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=4797s), [1:24:32](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5072s), [1:33:57](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5637s)

## Use test doubles deliberately

A stub supplies a chosen response.
A mock also checks expected interactions.
A fake implements relevant behavior, often in memory.
De Goes prefers fakes because per-test expectations can duplicate incorrect assumptions about a dependency.
His MongoDB example explains why one team adopted a fake.
It does not show that fakes are generally cheaper to maintain or that agents can reliably match real services at negligible cost.
Keep business rules independent of external services where practical.
Use a stub for a specific response, a mock when the interaction itself is required behavior, or a fake when multiple tests need shared behavior.
Check the fake and real implementation against the same relevant contract where feasible. [1:26:15](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5175s), [1:27:26](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5246s), [1:29:28](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5368s), [1:32:55](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5575s)

## Make failures meaningful

- **Regression:** Reproduce the defect with a test that fails for the expected reason, then verify it passes with the fix. [1:37:14](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5834s)
- **Characterization:** Capture observable legacy behavior as a baseline before a refactor or migration, even when it includes known defects. [1:38:25](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5905s)
- **Contract:** Assert the behavior that two systems agree on at their boundary. [1:39:32](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5972s)
- **Record and replay:** Replay a meaningful sequence and check the required outcome before accepting any change to the recording. [1:39:54](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5994s)

A participant raises a study suggesting agent-written tests can hurt agent performance.
The chapter gives no citation or methods, and the speaker's rebuttal relies on personal experience.
For an agent-written test, verify that it fails when the required behavior is absent. [1:21:56](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=4916s), [1:23:29](https://www.youtube.com/watch?v=gpTXAGX-CJ4&t=5009s)
