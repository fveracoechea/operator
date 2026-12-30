# Document the project for people and agents

## Interview the owner before proposing edits

Use the project files to resolve facts first. In a few sentences, summarize the purpose, intended users and direction you infer. Label any inference the owner could reasonably correct.
Ask one round of at most three project-specific questions about material gaps or conflicts. Prioritize goals, deliberate non-goals and trade-offs that affect decisions. Number questions, use a concrete proposal when helpful, and state why you recommend it. Invite corrections or a skip and wait for the reply before drafting the setup plan. This procedure needs no other Skill.

On reruns, treat existing docs and earlier answers as evidence of settled decisions. Skip the round unless a new material gap or conflict warrants a question. Carry the owner's corrections into both docs where relevant. If the owner skips or leaves an answer open, omit unsupported claims and note the uncertainty in the single setup plan.

## Show people what the project does and where to start

In the root `README.md`, explain who the project helps, what problem it solves and where it is headed. Keep the first action and essential human instructions visible. Move deeper material behind links, including a link to `LLMS.md`. Repair links to moved headings and keep deliberate wording and package-specific docs.

Put the smallest useful visual beside the idea it explains. Use actual project names and behavior: a short call tree may explain a checkout, a GitHub-renderable Mermaid diagram may explain component interactions, and a screenshot may help someone find the right control. Follow the [show-me guidance](https://github.com/humanlayer/skills/blob/main/plugins/show-me/skills/show-me/SKILL.md) without requiring it as an installed Skill. Check that links resolve and that the selected visual renders legibly on the README's target viewer.

## Explain how the project makes decisions

In the root `LLMS.md`, describe the project vision, users, scope, explicit non-goals, technical constraints, integration boundaries and non-style rules that affect decisions. Explain when a principle applies and why it matters. Distinguish requirements from preferences and current limitations from deliberate exclusions. A missing feature by itself is no evidence of a non-goal.

Use repository evidence and confirmed decisions. Link to existing glossary entries, ADRs, package docs and technical references rather than restating them. Route agents from `AGENTS.md` to `LLMS.md` for scope, design and trade-offs; keep coding and testing conventions in Code Style. On reruns, merge only supported changes and preserve existing editorial choices. Verify the guide by using it to judge one realistic proposal.
