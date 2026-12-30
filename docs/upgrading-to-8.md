# Upgrade to Operator 8

See the [8.0.0 changelog](../CHANGELOG.md#800) for changes to Mutation Testing selection and enforcement.

## Migrate `unit-testing` to `testing`

Before syncing, check both agents for a local `testing` Skill.
The sync action replaces matching directories even if they lack `.operator-managed`.
To keep a local Skill in place, add `testing` to the action's `skip` list.
To install both, first rename the local directory and its frontmatter `name` together and update its callers.

- **Managed project:** Update the sync action to a ref that includes the rename and rerun it.
  Review the pull request for the new `testing` copies and removal of old managed copies.
  Remove `unit-testing` from `skip` if you want sync to prune it.
- **Manual project:** Remove the old Operator copies from `.agents/skills/` and `.claude/skills/`.
  Run the [pinned install command](../README.md#get-started) with the new tag and `--skill testing`, then commit the copies and updated `skills-lock.json` without the old entry.
- **Device:** [Update the Operator install](setup.md#install-on-a-device) and reapply the Skill links.
  Replace manual links in each directory you use: `~/.claude/skills/`, `~/.config/opencode/skills/` or `~/.agents/skills/`.

Replace `/unit-testing` with `/testing` in Code Style and update explicit paths, Reviewer instructions, install filters and ignore lists.
Check that each agent resolves `testing` from the intended source, then run `operator code-style` with the upgraded CLI.
