# Document the project for people and agents

## Interview the owner before proposing edits

Use the project files to resolve facts first.
On every run, check for a settled long-term vision and deliberate non-goals in project docs or earlier owner answers.
Treat a clear decision as settled unless new evidence conflicts with it.
If both are settled and there is no other material gap or conflict, skip the interview.

Summarize the purpose and intended users from the project files.
For an unresolved vision, ask what the project should help those users do over time.
For unresolved non-goals, ask which plausible requests the project would deliberately decline and where that boundary stops.
Use the repository's evidence to propose wording and explain your recommendation.
Label inferences as proposals, not decisions.

Ask numbered questions in rounds and wait for the owner's reply.
Ask follow-up questions when an answer leaves an ambiguity that could change a decision about the project.
Before drafting the setup plan, confirm the proposed statements with the owner unless the project docs or earlier answers already settle them.
If the owner skips a topic or leaves it open, omit unsupported claims and list the unresolved topic in the setup plan.
This interview needs no other Skill.

## Show people what the project does and where to start

In the root `README.md`, explain who the project helps, what problem it solves and where it is headed. Keep the first action and essential human instructions visible. Move deeper material behind links, including a link to `LLMS.md`. Repair links to moved headings and keep deliberate wording and package-specific docs.

Put the smallest useful visual beside the idea it explains. Use actual project names and behavior: a short call tree may explain a checkout, a GitHub-renderable Mermaid diagram may explain component interactions, and a screenshot may help someone find the right control. Follow the [show-me guidance](https://github.com/humanlayer/skills/blob/main/plugins/show-me/skills/show-me/SKILL.md) without requiring it as an installed Skill. Check that links resolve and that the selected visual renders legibly on the README's target viewer.

## Explain how the project makes decisions

In the root `LLMS.md`, make the confirmed long-term vision and deliberate non-goals easy to find under clear headings.
Describe the users, scope, technical constraints, integration boundaries and non-style rules that affect decisions.
Explain when a principle applies and why it matters.
Distinguish requirements from preferences and current limitations from deliberate exclusions.
A missing feature by itself is no evidence of a non-goal.

Use repository evidence and confirmed decisions. Link to existing glossary entries, ADRs, package docs and technical references rather than restating them. Route agents from `AGENTS.md` to `LLMS.md` for scope, design and trade-offs; keep coding and testing conventions in Code Style. On reruns, merge only supported changes and preserve existing editorial choices. Verify the guide by using it to judge one realistic proposal.
