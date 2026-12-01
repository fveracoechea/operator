# Francisco's agent instructions

- Never use em dashes
- When `HERDR_ENV=1`, load the `herdr` skill before you:
  - Read another pane's output or its agent.
  - Handoff to another agent in a pane without taking focus.
  - Run a long process in a new tab, or wait for a server or agent.
  - Manage git worktrees
- Reproduce issues end to end as a user would. Be sure reproduction fails before fixing it.
- Lint errors and failing or flaky tests are blockers. Fix them before reporting the task done.
- Prioritize long-term software quality over development time and effort.
- Load the `my-opinions` skill before a design decision, a code review, or a tool choice.
