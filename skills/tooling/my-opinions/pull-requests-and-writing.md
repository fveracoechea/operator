# Pull requests and writing

# Pull requests

## Keep a pull request small, with one concern

Small PRs, one concern each. A large change becomes a reviewable stack.
Evidence: the pull request mixes two or more concerns, such as a refactor and a feature, or is too large to review in one sitting.
Not a finding: a large change split into a stack of pull requests, one concern each.
Strength: opinion

## Group small tickets of one kind, up to 30 files

Group small tickets of the same kind in one PR, up to 30 files, so reviewers are not flooded with PRs. Above 30 files, split into a stack.
Evidence: several small tickets of one kind arrive as separate pull requests, or one pull request groups them past 30 files.
Not a finding: one pull request for small tickets of one kind, at 30 files or fewer.
Strength: opinion

## Make a stack reviewable commit by commit

Make a stack reviewable commit by commit. Each commit closes one issue, and the handoff links each commit.
Evidence: a stack has a commit that closes no issue or several, or a handoff that does not link each commit.
Not a finding: a commit that fixes a review finding inside the issue it closes.
Strength: opinion

## Write a pull request body that guides the review

The PR body says where to start reading, what looks wrong and is not, what was verified with exact commands, where it departs from the spec, and what is not done here.
Evidence: the pull request body leaves out where to start reading, the exact commands that verified it, a departure from the spec, or what it does not do.
Not a finding: a part that does not apply, such as no departure from the spec, stated as such.
Strength: opinion

## Name out-of-scope items and their tickets

Name out-of-scope items and their tickets instead of fixing them in passing.
Evidence: the diff fixes something outside the pull request's concern with no ticket, or the body names an out-of-scope item with no ticket.
Not a finding: a fix that the pull request's own change needs.
Strength: opinion

## Fix review findings in the same pull request

Review findings are in scope. Fix them in the same PR and reply on each thread, with no follow-up tickets.
Evidence: the author answers a review finding with a follow-up ticket, or fixes it with no reply on its thread.
Not a finding: a finding that the author disputes with a reason on its thread.
Strength: opinion

## Verify claims against reality

Verify claims against reality. Run the command against a real ref, read the upstream source, and say plainly what is still unproven.
Evidence: the pull request claims a result with no command run against a real ref, or states a fact about upstream with no source.
Not a finding: a claim that the pull request marks as unproven.
Strength: opinion

## Write the why in a commit message, and name no agent as co-author

A commit message carries the why and names no agent as co-author.
Evidence: a commit message says only what changed, or carries a co-author trailer that names an agent.
Not a finding: a commit whose why is plain from a one-line message, such as a typo fix.
Strength: opinion

# Reviews

## Judge where the change landed before the lines

A review judges where the change landed before it judges the lines. Correct code in the wrong module is a finding, and the diff is the cheapest moment to move it.
Evidence: a review comments on lines of code that sits in the wrong module, and does not report the placement.
Not a finding: a review that reports the placement first, then the lines.
Strength: opinion

## Write short, friendly review comments, with blockers apart

Review comments are short and friendly, with blockers separated from nice-to-haves, and read like a person wrote them.
Evidence: a review comment is long or harsh, or mixes blockers and nice-to-haves with no label.
Not a finding: a long comment that a hard finding needs, with its tier stated.
Strength: opinion

# Specs and proposals

## Start a proposal as a request for comments

A proposal is a request for comments that starts a conversation, not a full spec.
Evidence: a proposal arrives as a full spec with every detail decided, and asks for no comments.
Not a finding: a spec written after the proposal's conversation.
Strength: opinion

## Put no time estimate in a spec

A spec or RFC carries no time estimates. An estimate in a proposal turns into a commitment and pulls focus from the decision.
Evidence: a spec, an RFC or a proposal gives a time estimate.
Not a finding: a size or an order of work that gives no time.
Strength: opinion

## Keep research and prototypes off the shipped branch

Research and prototypes do not ship. Findings and sketches go on the ticket as comments, where they outlive the branch.
Evidence: the diff ships prototype or research code, or keeps findings only in a branch.
Not a finding: findings and sketches posted as comments on the ticket.
Strength: opinion

# Writing

## Start a document with what it is and the friction

A document for readers starts with an overview of what it is and the friction. No internal codes, such as S1, in headings or text.
Evidence: a document for readers starts with detail before its overview, or uses an internal code, such as S1, in a heading or the text.
Not a finding: a document for agents that starts with its rules.
Strength: opinion

## Write in Simplified Technical English, one sentence per line

Write in ASD-STE100 Simplified Technical English, with one sentence per line in Markdown and no em dash.
Evidence: the diff adds Markdown with two sentences on one line, an em dash, or a long sentence with words that Simplified Technical English avoids.
Not a finding: a quote or upstream text kept as written.
Strength: opinion
