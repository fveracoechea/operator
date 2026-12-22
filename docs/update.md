# Update Operator

Follow these steps to move a device to a new Operator release.
An agent or a person can run them.
The device is updated when `operator ready --json` returns `"reason": "ready"` on the new version.

One installed release serves every project on the device, so one update covers all projects.
The first command of the new release migrates device state when the release ships a migration.
[ADR-0007](adr/0007-one-running-release-serves-the-device-and-migrates-state.md) records this decision.

## 1. Make the device idle

A migration runs only on an idle device.
The device is idle when these conditions are true in every registered project:

- No worker launch is `running`, and no review request is `reviewing`.
- No live owner holds a lease for a worker start, worktree preparation, cleanup, reviewer start, move, cleanup, or review post.
- No live owner holds a lease for an internal review handoff, kind handoff, stack effect, or parked PR batch read.
- No project removal is pending.
- No direct delivery request is unfinished.

Assignment states such as `running`, `pr-open`, and `reported` do not block migration by themselves.
A missing owner or a stale lease does not hold an effect.
[ADR-0030](adr/0030-lifecycle-probes-of-herdr-panes-end-an-assignment.md) records the live-process protection rule.

Finish or reset that work with the release that started it.
Read the [changelog](../CHANGELOG.md) for each version between the current and the new release.
A `Major Changes` section names each breaking change.

The step is done when the device is idle and you know the target version.

## 2. Install the new release

Use the same install method as before.
Record the current version from `operator --version --json`, so you can install it again if you must.
The step is done when the install command or the rebuild exits with code 0.

### JSR with Bun

Install the latest release:

```sh
bun add -g --exact "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@latest"
```

To pin a specific release, replace `latest` with the version, for example `1.2.0`:

```sh
bun add -g "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@1.2.0"
```

Keep the exact version.
`operator ready` reports `installation_unpinned`, and `operator install launcher` refuses with `launcher_version_unpinned`, when the global manifest names a range.

### Repository source

Install the new full 40-character commit:

```sh
bun add -g "git+https://github.com/fveracoechea/operator.git#<full-commit>"
```

Bun links the `operator` command again, so this method needs no launcher.

### Nix flake

Operator never edits your Nix configuration.
Change these items yourself:

1. Set the new tag in the flake input, for example `github:fveracoechea/operator/v1.2.0`.
2. Run `nix flake update operator` to lock the new tag.
3. Rebuild your configuration.

When your skill links come from `operator.skills`, as in the README example, the rebuild links the skills of the new release.
A link to `share/opencode/plugins/operator.ts` in the package also follows the new release on rebuild.
When you list skill names yourself, add each new skill and remove each renamed or removed skill.
Operator does not change or repair these links.

Release smoke builds and checks the Nix package on x86-64 Linux before publication.
The arm64 macOS package is supported, but CI does not build it.
If the build of a release tag fails, open an issue in `fveracoechea/operator` with your system and the build log.

## 3. Confirm the version

Run:

```sh
operator --version --json
```

The step is done when `data.operatorVersion` is the target version.
This first command also applies pending state migrations, after it writes a verified backup.
If it refuses, go to [Refusals](#refusals).

## 4. Update the skills and the Herdr plugin

Run these commands in this order.
Give `install` the flag of each host that your settings select, as `operator config show --json` reports.

1. On a JSR install, run `operator install launcher --json`.
   It returns `launcher_current` when the launcher already runs the global package.
2. Run `operator install --opencode --claude --json`.
   On JSR and source installs, it writes each owned skill that is missing or unchanged since the last install.
   It returns `skills_installed`, or `skills_already_installed` when the contents already match.
   On Nix, it only checks your links and returns `skills_checked`.
   Then, on every install method, it installs the upstream skills globally and reports them in `data.upstream`.
   The upstream installer can replace your edits to those skills.
   With `--claude`, it also adds the `PreToolUse` and `Stop` hook groups that run `operator claude hook` to `~/.claude/settings.json`.
   With `--opencode`, it writes the release's plugin to `~/.config/opencode/plugins/operator.ts` when that file is missing or has an older version marker.
   It reports `data.opencodePlugin.reason` as `installed` or `already_installed`. On Nix, it only checks the file.
3. Run `operator herdr install --json`.
   It returns `herdr_plugin_updated` when the release changed the plugin manifest, and `herdr_plugin_unchanged` otherwise.
   A dispatch or a reviewer start refuses with `herdr_plugin_outdated` until you run this command.

The step is done when each command returns one of the reasons above.

## 5. Check readiness

Run:

```sh
operator ready --json
```

The step is done when the result has `"reason": "ready"` and an empty `blockers` list.

`ready` checks that the owned skills match the new release.
It checks only that the required upstream skills exist, not their revision.

A running host session keeps the skills that it loaded at its start.
Start a new SuperAgent session after the update.

## Refusals

Every refusal names a `reason` and a `detail`.
Read the `detail` first, because it names the path or the command to fix.

| Reason                                                                                                                    | Cause                                                                                                                                      | Action                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `state_migration_blocked`                                                                                                 | Active work holds the migration. Every command refuses, also `--version`.                                                                  | Install the recorded previous release again. Finish that work, then update again.                                |
| `state_incompatible`                                                                                                      | The device state is newer than the running release, or its history is unknown.                                                             | Install the release that last migrated the state, or a later one.                                                |
| `state_backup_failed`                                                                                                     | The backup before the migration failed. Nothing was migrated.                                                                              | Fix the cause in `detail`, then run the command again.                                                           |
| `state_corrupt`                                                                                                           | The device database failed its integrity check.                                                                                            | Stop. Give the person the backup path in `detail`. Operator does not repair state.                               |
| `unsupported_bun`                                                                                                         | Bun is older than the release requires.                                                                                                    | Update Bun to the `required` version, then run the command again.                                                |
| `installation_unpinned`, `launcher_version_unpinned`                                                                      | The global manifest names a range, not an exact version or commit.                                                                         | Install again with an exact version or a full commit.                                                            |
| `executable_missing` for `operator`                                                                                       | The `operator` command is not on `PATH`.                                                                                                   | JSR: run `install launcher`. Source and Nix: put the bin folder on `PATH`.                                       |
| `executable_mismatch`                                                                                                     | The `operator` command on `PATH` runs another release.                                                                                     | Remove or replace that command, then install the launcher or the source package again.                           |
| `launcher_conflict`                                                                                                       | Another file is at the launcher path.                                                                                                      | Give the path to the person. Operator does not replace it.                                                       |
| `skill_copy_conflict`                                                                                                     | A skill copy has local edits, or a Nix link points to other contents.                                                                      | JSR and source: keep the edits elsewhere, then remove the copy and install again. Nix: fix the link and rebuild. |
| `skills_missing`                                                                                                          | A skill of the new release has no link or copy.                                                                                            | JSR and source: run `install` without `--check`. Nix: add the link and rebuild.                                  |
| `upstream_skills_missing`                                                                                                 | A required upstream skill is missing.                                                                                                      | Run `operator install` with the host flags.                                                                      |
| `upstream_resolution_failed`, `upstream_installer_unavailable`, `upstream_install_failed`, `upstream_install_unconfirmed` | The upstream install failed after the owned skills were done.                                                                              | Fix the cause in `detail`, then run `operator install` again.                                                    |
| `claude_settings_external`                                                                                                | `~/.claude/settings.json` or its folder is a link or read-only, for example a dotfiles link, so `install` did not change it.               | Add the hook groups in `detail` to that file.                                                                    |
| `claude_settings_invalid`                                                                                                 | `~/.claude/settings.json` is not valid JSON settings.                                                                                      | Fix the file, then run `operator install --claude` again.                                                        |
| `claude_hook_missing`                                                                                                     | `install --check` or `ready` found that Claude Code settings do not run `operator claude hook` on both the `PreToolUse` and `Stop` events. | Run `operator install --claude`, or add the missing groups to a linked settings file.                            |
| `opencode_plugin_missing`, `opencode_plugin_outdated`                                                                     | `install --check` or `ready` found no OpenCode plugin file, or one with an older version marker.                                           | Run `operator install --opencode`. On Nix, link the package's `share/opencode/plugins/operator.ts` and rebuild.  |
| `opencode_plugin_external`                                                                                                | The plugin file or its folder is a link or read-only, or the file has no Operator version marker, so `install` did not change it.          | Link or copy the file that `detail` names to `~/.config/opencode/plugins/operator.ts`.                           |
| `herdr_plugin_conflict`                                                                                                   | Herdr links another directory under the Operator plugin id.                                                                                | Give the linked directory to the person. Operator does not replace it.                                           |
| `herdr_plugin_outdated`, `herdr_plugin_missing`                                                                           | A dispatch found a plugin manifest from another release, or none.                                                                          | Run `operator herdr install`.                                                                                    |

A `state_migration_blocked` refusal changes no state.
The previous release still reads the device state, so you can install it again with its exact version or commit.
Use that compatible release to reset work only on the person's instruction.
When that release supports missing-worker recovery, run reset in the launch's recorded Herdr session.
It requires confirmation that both the recorded pane and named agent are absent, and preserves unlanded work.
An older release without recovery can still refuse with `source_worker_running` after the pane disappears.
Do not bypass startup compatibility, fabricate a pane event, or edit the database to clear that refusal.
That case needs a recovery fix backported to the compatible release before the device can migrate.
After a migration completes, an older release refuses with `state_incompatible`.
