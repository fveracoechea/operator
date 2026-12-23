# Code quality

## Get the same result with less code

Less is more. Before you build, look for an implementation that gets the same result with less code, because every line is a line someone maintains. A PR that removes code and keeps the behaviour untouched is a good PR.
Evidence: the diff adds code that an existing function, a library option or a platform API in the codebase already does.
Not a finding: code that the pull request adds for a behaviour that nothing in the codebase or its dependencies has.
Strength: opinion

## Prefer simple, modular code to a clever abstraction

Simple, modular code that is easy to read and change beats pretty and complex abstractions.
Evidence: the diff adds a generic abstraction, such as a type parameter, a strategy map or a configurable base, that serves one caller.
Not a finding: an abstraction with two or more callers that differ only in what it takes as arguments.
Strength: opinion

## Keep each function under a cyclomatic complexity of 15

Cyclomatic complexity is capped at 15 for every function, React components included. A component over the cap needs composition, in its own stacked PR.
Evidence: the diff adds or grows a function or component to more than 15 branches, loops and boolean operators.
Not a finding: a function over the cap that the diff does not change.
Strength: opinion

## Keep the code easy to change

Code is not cheap. A codebase that is hard to change locks you out of everything AI can offer.
Evidence: the diff adds code that a later change must edit in several places, such as a copied block or a rule spread across files.
Not a finding: code that one later change edits in one place.
Strength: opinion

## Hold the bar against entropy

Codebases drift toward entropy unless senior engineers hold the bar.
Evidence: the diff adds a second way to do something that the codebase already does one way, with no reason in the pull request.
Not a finding: a pull request that moves the codebase to a new way and removes the old one.
Strength: opinion

## Make a layer, wrapper or factory justify itself

A layer, wrapper, or factory must justify itself against what the platform or library already does.
Evidence: the diff adds a wrapper whose functions pass their arguments to a library or platform call, with no rule of its own.
Not a finding: a wrapper that adds a real rule, such as an auth header or a retry policy that every caller needs.
Strength: opinion

## Explain how you tested

Authors explain how they tested. Reviewers do not rediscover every bug.
Evidence: the pull request changes behaviour, and its description does not say how the author tested it.
Not a finding: a change with no behaviour change, such as a typo fix or a rename.
Strength: opinion

## Share ownership of the code

Solo ownership burns people out. Shared context and contributor growth produce better code.
Evidence: the diff makes one person the only reviewer or owner of an area, such as a code owners entry with one name.
Not a finding: a pull request that one author writes and another person reviews.
Strength: opinion
