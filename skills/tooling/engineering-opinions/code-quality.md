# Code quality

Judge what a change costs to maintain, not only whether it works.

## Get the same result with less code

Before you build, look for an implementation that gets the same result with less code, because every line is a line someone maintains.
Code is not cheap: a codebase that is hard to change locks the team out of everything AI can offer.
A pull request that removes code and keeps the behaviour is a good pull request.
Evidence: the diff adds code that an existing function, a library option or a platform API in the codebase already does.
Not a finding: code that the pull request adds for a behaviour that nothing in the codebase or its dependencies has.
Strength: opinion

## Prefer simple, modular code to a clever abstraction

Simple, modular code that is easy to read and change beats a pretty, complex abstraction.
Codebases drift toward entropy unless senior engineers hold the bar.
Solo ownership burns people out, and shared context with contributor growth produces better code.
Authors explain how they tested, so reviewers do not rediscover every bug.
Evidence: the diff adds a generic abstraction, such as a type parameter, a strategy map or a configurable base, that serves one caller.
Not a finding: an abstraction with two or more callers that differ only in what it takes as arguments.
Strength: opinion

## Keep each function under a cyclomatic complexity of 15

Every function, a React component included, stays at a cyclomatic complexity of 15 or less.
The cap is stricter than the `complexity` limit of 30 that the operator upgrade block gives a project's own lint config, on purpose, so a reviewer flags a function that lint passes.
A component over the cap needs composition, in its own stacked pull request.
Evidence: the diff adds or grows a function or component to more than 15 branches, loops and boolean operators.
Not a finding: a function over the cap that the diff does not change.
Strength: opinion

## Make a layer, wrapper or factory justify itself

A layer, wrapper or factory must do something that the platform or the library it wraps does not already do.
Evidence: the diff adds a wrapper whose functions pass their arguments to a library or platform call, with no rule of its own.
Not a finding: a wrapper that adds a real rule, such as an auth header or a retry policy that every caller needs.
Strength: opinion
