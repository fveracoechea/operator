# Contract fixtures

Pull-request state that today's review code wrote, so the code that replaces it can prove it still reads open pull requests.

- `review-markers.json`: two rounds of the agent review poster on one pull request, the threads of its three findings with the author's answers and the poster's replies, and a refused pull request. It holds every marker kind and every answer kind. Today's poster wrote it, and its test went with it in #391. `src/workflows/code-review.round.test.ts` reads it as a Round, and `tooling/review-ledger/main.markers.test.ts` counts it through the Review Ledger.
- `adr-review-failure.json`: the comment today's ADR review poster created on a failure, as GitHub lists it. `src/workflows/adr-review.passes.test.ts` checks that the adr-review Workflow's Publish edits it to `Passes as of <sha7>`, and edits it in place on a new failure.

Commits and bundle hashes are fixed stand-ins, because the test repository gets new ones on every run.
To write a fixture again, run its test with `WRITE_FIXTURES=1`, then `bun run fmt`.
When today's poster is deleted, its test goes with it, and the fixture stays.
