# herdr

Prepares each worktree that Herdr creates, through Operator's Herdr Plugin.

```sh
operator herdr link [--replace]
operator herdr event
```

## link

Links the plugin manifest that ships with the running release, `src/modules/herdr-plugin/herdr-plugin.toml`, with `herdr plugin link`.
The manifest has one event hook: on `worktree.created`, Herdr runs `operator herdr event`, the `operator` on its `PATH`, so a new release needs no new link unless the manifest changes.

`herdr plugin link` replaces a plugin of the same id.
When Herdr already links the `operator` id from another folder, such as an older release or another install, `link` leaves it in place and exits 1, and `--replace` links this release's manifest in its place.
Linking again from the same folder is safe, and makes Herdr read a changed manifest.

## event

The command Herdr runs for the hook.
Herdr names the event in `HERDR_PLUGIN_EVENT` and gives its payload in `HERDR_PLUGIN_EVENT_JSON`, not on stdin.
Only `worktree.created` does anything, and only `data.worktree.path` is read.

Worktree Preparation then:

1. Finds the checkout that controls the worktree: the folder that holds the worktree's git common dir as its `.git`. A bare repo, a git dir kept apart from its checkout, or the main checkout itself, is left alone.
2. Copies each env file git ignores in that checkout (`.env*`, outside `node_modules`) that the worktree lacks. A file the worktree already has is never replaced, and an env path that is not a regular file is refused.
3. Runs `bun install --frozen-lockfile` in the worktree when it has a `bun.lock`, with the Bun that runs Operator.

It fails open: whatever goes wrong, from a malformed event to a failed install, is one line on stderr, and the command exits 0, so Herdr never sees a failed hook.
What it did goes on stdout, and `herdr plugin log list --plugin operator` shows both.
