# ADRs, documentation and releases

Judge whether a change tells its next reader and its consumers what they need to know.
The `adr` skill holds the ADR format.

## Record an ADR only for a hard, surprising trade-off

Record a decision only when it is hard to reverse, surprising without context, and a real trade-off.
Spec and ADRs come before the build, so the implementation lands under decisions that are already made.
Evidence: the diff adds an ADR for a choice that is easy to reverse or that has no alternative, or adds a hard-to-reverse choice with no ADR.
Not a finding: an ADR that records a decision made before this pull request.
Strength: opinion

## Write the decision in an ADR, not the implementation

Every sentence of an ADR passes the rename test: it stays true when a file or a function is renamed.
A project that restarts from scratch starts a new ADR log, because a restart carries no old decisions forward. Within one log, a number is never reused, as ADR-0001 says.
Evidence: the diff adds an ADR that names files, functions or line-level steps.
Not a finding: an ADR that names a public command or a package, which are part of the decision.
Strength: opinion

## Name the rejected alternative and the accepted cost

A record of only what was chosen is worthless to the reader who decides whether to revisit it.
Evidence: the diff adds an ADR with no rejected alternative or no cost that the decision accepts.
Not a finding: an ADR that supersedes another and points at the alternatives it already lists.
Strength: opinion

## Record the follow-up a decision creates

An ADR names the follow-up work that the decision creates, without pretending to resolve it.
Evidence: the diff adds an ADR whose decision needs later work, such as a migration, and the ADR does not name it.
Not a finding: a decision that is complete on its own.
Strength: opinion

## Put a rule where the next author meets it

A convention goes in the code style guide, a trap goes in the JSDoc sentence of the code it guards with a `@see` tag for its ADR, and an operator fact goes in the README.
Evidence: the diff documents a rule in a place that the next author of that code does not read, such as a convention in the README.
Not a finding: a rule linked from the place where the next author meets it.
Strength: opinion

## Use the glossary's words

A glossary fixes the words and lists the words to avoid. Code, docs and UI use its words exactly.
Evidence: the diff names a type, a function, a route or a UI label with a word that the glossary lists to avoid, or with a synonym of a glossary term.
Not a finding: a word from an external API, kept at the boundary where the app maps it.
Strength: opinion

## Say what a change does to a consumer in a changeset

The author decides what a change does to a consumer through a changeset, not through the commit history.
Evidence: the diff changes code or a config that a consumer receives, with no changeset.
Not a finding: a change to tests, CI or internal tooling that ships to no consumer.
Strength: opinion

## Ship one version and one immutable tag

One product has one version and one immutable tag. A bad release is replaced, never corrected in place.
Evidence: the diff gives a part of the product its own version, or moves or deletes a published tag.
Not a finding: a new release that replaces a bad one.
Strength: opinion

## Treat a path that a consumer names as a public contract

A path that a consumer names, such as a config file or an import path, is a public contract.
Moving it is a major change, and adding one is a patch.
Evidence: the diff moves or renames a path that a consumer reads, with a changeset that is not major.
Not a finding: a moved path that keeps the old one working.
Strength: principle

## Release prose that reaches other repositories

Prose that reaches other repositories, such as a skill or a shared doc, is a release artifact.
An edit that ships no tag reaches nobody.
Evidence: the diff edits a shipped skill or shared doc with no changeset.
Not a finding: an edit to a doc that lives only in this repository.
Strength: opinion
