# Francisco's agent instructions

- Never use em dashes
- Use Herdr to manage Git worktrees and hand off work to an agent in another pane
- Reproduce issues end to end as a user would. Be sure reproduction fails before fixing it
- Lint errors and failing or flaky tests are blockers. Fix them before reporting the task done
- Prioritize long-term software quality over development time and effort
- Load the `my-opinions` skill before a design decision, a code review, or a tool choice
- For a pull request review by number or URL, run `operator workflow code-review --pr <number>` from the pull request's repository. For a URL, use the number after `/pull/`. Show the draft and wait for the developer's approval before posting.
