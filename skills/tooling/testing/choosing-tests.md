# Choose and run a test

## Start with a failure a caller could observe

Name the requirement, an input that could violate it and the result or side effect the caller should see. Take the expectation from the requirement, a worked example or an agreed contract. Copying the production calculation into the assertion repeats its mistakes.

## Select the narrowest level that reaches the failure

Check the lockfile and scripts in the owning workspace. Keep the project's environment and setup. These example selectors go after the project's test script when it forwards Bun test arguments. Use the equivalent file or scenario filter in a framework runner.

| Level       | What could fail?                                                    | Focused selection                                                                                                 |
| ----------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Unit        | A rule charges 20 cents instead of 25 for one late day.             | `./fees.test.ts -t 'one late day'`                                                                                |
| Integration | The real database adapter reads the due date from the wrong column. | `./loans.integration.test.ts -t 'reads due date'` against a disposable database                                   |
| System      | The assembled server maps a refused loan to HTTP 200.               | `./loans.system.test.ts -t 'refuses loan'` through the real request handler                                       |
| End-to-end  | A borrower returns a book but the account page never updates.       | Select `returns a book` in the browser runner, for example `playwright test account.spec.ts -g 'returns a book'`. |

## Choose the technique independently of the level

- **Regression** guards a fixed defect. **Characterization** records what exists before a change. See [regressions.md](regressions.md).
- **Contract** checks an agreement across a boundary. Run the same cases against multiple implementations when they must agree. See [collaborators.md](collaborators.md).
- **Property** checks an invariant across generated inputs, such as a fee never decreasing as days late increase. Keep the smallest failing example and the seed.
- **Replay** feeds a recorded sequence back through the public interface. Check the required outcome before accepting a new recording.

A replay of a duplicate return request can be a system regression test. A property of the fee formula can run entirely at unit level.

## Confirm the selection and widen for affected callers

Check that the intended scenario actually ran. Try an unmatched filter when validating a selector: even exit zero can mean no tests ran. An empty or all-skipped required suite gives no pass. For a partitioned run, check the aggregate.

During edits run the scenario, then its file. For a shared fee rule run the consuming packages and the invoice and return paths. For changed wiring run the assembled system and relevant critical journeys. Before handoff run the project's fast suite and required checks. Use the project's wider schedule for expensive journeys unless the change puts them at risk now.
