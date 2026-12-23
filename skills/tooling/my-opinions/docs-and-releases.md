# ADRs, documentation, and releases

# ADRs

## Record an ADR only for a hard, surprising trade-off

Record a decision only when it is hard to reverse, surprising without context, and a real trade-off.
Evidence: the diff adds an ADR for a choice that is easy to reverse or that has no alternative, or adds a hard-to-reverse choice with no ADR.
Not a finding: an ADR that records a decision made before this pull request.
Strength: opinion

## Write the decision in an ADR, not the implementation

Write the decision, not the implementation. Every sentence passes the rename test.
Evidence: the diff adds an ADR that names files, functions or line-level steps.
Not a finding: an ADR that names a public command or a package, which are part of the decision.
Strength: opinion

## Name the rejected alternative and the accepted cost

Name the rejected alternative and the accepted cost. A record of only what was chosen is worthless to the reader deciding whether to revisit it.
Evidence: the diff adds an ADR with no rejected alternative or no cost that the decision accepts.
Not a finding: an ADR that supersedes another and points at the alternatives it already lists.
Strength: opinion

## Record the follow-up a decision creates

Record the follow-up a decision creates without pretending to resolve it.
Evidence: the diff adds an ADR whose decision needs later work, such as a migration, and the ADR does not name it.
Not a finding: a decision that is complete on its own.
Strength: opinion

## Delete and renumber ADRs only in a restart from scratch

A restart from scratch deletes and renumbers old ADRs, because it carries no old decisions forward. A rewrite in place supersedes or amends each ADR it changes and keeps the rest.
Evidence: the diff deletes or renumbers ADRs in a rewrite in place, or carries old ADRs into a restart from scratch.
Not a finding: a rewrite in place that marks the ADRs it changes superseded or amended.
Strength: opinion

## Write the spec and the ADRs before the build

Spec and ADRs come before the build, so every implementation change lands under them.
Evidence: the pull request builds a hard-to-reverse decision that no merged spec or ADR records, or adds its ADR after the build.
Not a finding: a change that lands under a spec or an ADR that is already merged.
Strength: opinion

# Documentation

## Put a rule where the next author meets it

A rule lives where the next author meets it. Convention in the style guide, gotcha in a code comment citing the ADR, operator fact in the README.
Evidence: the diff documents a rule in a place that the next author of that code does not read, such as a convention in the README.
Not a finding: a rule linked from the place where the next author meets it.
Strength: opinion

## Use the glossary's words

A glossary fixes the words and lists the words to avoid. The rest of the stack uses its words exactly.
Evidence: the diff names a type, a function, a route or a UI label with a word that the glossary lists to avoid, or with a synonym of a glossary term.
Not a finding: a word from an external API, kept at the boundary where the app maps it.
Strength: opinion

# Releases

## Say what a change does to a consumer in a changeset

The author decides what a change does to a consumer, through changesets, not the commit history.
Evidence: the diff changes code or a config that a consumer receives, with no changeset.
Not a finding: a change to tests, CI or internal tooling that ships to no consumer.
Strength: opinion

## Ship one version and one immutable tag

One product, one version, one immutable tag. A bad release is replaced, never corrected in place.
Evidence: the diff gives a part of the product its own version, or moves or deletes a published tag.
Not a finding: a new release that replaces a bad one.
Strength: opinion

## Treat a path that a consumer names as a public contract

A path a consumer names is a public contract. Moving it is a major, adding one is a patch.
Evidence: the diff moves or renames a path that a consumer reads, with a changeset that is not major.
Not a finding: a moved path that keeps the old one working.
Strength: principle

## Release prose that reaches other repositories

Prose that reaches other repos is a release artifact. An edit that ships no tag reaches nobody.
Evidence: the diff edits a shipped skill or shared doc with no changeset.
Not a finding: an edit to a doc that lives only in this repository.
Strength: opinion

## Ship a deliberate break with its upgrade path

A deliberate break ships with its upgrade path. The changeset gives the exact block to paste, and one upgrade doc covers the release.
Evidence: the diff adds a major changeset with no block to paste, or a release with breaks and no upgrade doc.
Not a finding: a major changeset that holds the exact block and links the release's one upgrade doc.
Strength: opinion

## Give a breaking rename a reason beyond a better name

A rename that breaks consumers needs a reason beyond a better name.
Evidence: the diff renames a path, an export or a command that consumers use, and the pull request gives only a better name as the reason.
Not a finding: a rename that keeps the old name working.
Strength: opinion

## Use a prerelease for a while before a major ships

A consumer uses a prerelease for a while before a major ships.
Evidence: the diff releases a major that no consumer used as a prerelease first.
Not a finding: a patch or a minor release.
Strength: opinion

## Land a rewrite on one integration branch, behind a gate

A rewrite lands on one integration branch as stacked pull requests and merges once, behind a gate. Contract tests come first on that branch, and `main` takes only bug fixes meanwhile.
Evidence: the diff merges part of a rewrite into `main` before its gate, adds rewrite code to the integration branch before its contract tests, or lands a feature on `main` during the rewrite.
Not a finding: a bug fix on `main` during the rewrite.
Strength: opinion
