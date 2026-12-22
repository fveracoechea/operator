# Vendor

Skills that operator re-publishes to the Frontend team, unchanged: upstream ones, and Terzo ones another repo owns.

**This tree is generated. A hand edit is lost on the next sync.**
`bun run sync:skills` deletes each `<slug>/` directory and writes it again from a pinned ref, so the only durable change is a change to `tooling/vendor-sources.ts`.

Each source gets one **slug** directory, and each skill sits at `<slug>/<name>/`.
That path is at the depth ceiling the skills CLI walks, so a deeper one would be invisible.

To change a vendored skill for Terzo, drop its name from the source's allowlist and author a skill of that name under `tooling/` or `frontend/`.
Every skill has exactly one home, so the upstream copy goes away in the same commit.
That move changes the skill's published path, which a consumer project reads as a deletion, so it ships as a declared breaking change.

A **source marked internal** is a Terzo repo rather than an upstream, and its entry below carries no licence link where every other one does.
The requirement exists so operator cannot re-publish prose it has no right to or cannot attribute, and a Terzo repo vendored into a Terzo repo has no third party to attribute.
Change such a skill in the repo that owns it and bump the ref here; dropping it from the allowlist to author a copy would put the same prose in two Terzo repos.

`bun run lint:skills` checks vendored skills for a hard-coded package runner the same way it checks authored ones, because a consumer may be on Bun or on npm.
An upstream line that only illustrates a command is accepted in `runnerExemptions` on its source in `tooling/vendor-sources.ts`, with the reason, matched on the exact command so a ref bump that changes it reopens the question.
A line a consumer would really run is not accepted: drop the skill from the allowlist and author a replacement.

## Sources

<!-- sync:skills start -->

### `mattpocock/`

Source: [`mattpocock/skills`](https://github.com/mattpocock/skills) at `v1.3.1`.
Licence: [`mattpocock/LICENSE`](mattpocock/LICENSE).

26 skills:

- `ask-matt`
- `code-review`
- `codebase-design`
- `diagnosing-bugs`
- `domain-modeling`
- `grill-me`
- `grill-with-docs`
- `grilling`
- `handoff`
- `implement`
- `improve-codebase-architecture`
- `pr`
- `prototype`
- `research`
- `setup-matt-pocock-skills`
- `setup-ts-deep-modules`
- `tdd`
- `teach`
- `to-questionnaire`
- `to-spec`
- `to-tickets`
- `triage`
- `wait-what`
- `wayfinder`
- `wizard`
- `writing-for-agents`
### `mystique/`

Source: [`terzo-ai/mystique`](https://github.com/terzo-ai/mystique) at `v2.40.0`.
Licence: none shipped. A Terzo repo, so there is no third party to attribute.

1 skill:

- `mystique`
### `pstack/`

Source: [`cursor/plugins`](https://github.com/cursor/plugins) at `main`.
Licence: [`pstack/LICENSE`](pstack/LICENSE).

1 skill:

- `unslop`

<!-- sync:skills end -->
