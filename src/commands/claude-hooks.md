# claude-hooks

Runs one Claude Code Hook per process.
Claude Code pipes the hook event as JSON on stdin, and the Hook answers on stdout.

```sh
operator claude-hooks <hook>
operator claude-hooks list
```

`list` prints each Hook with the `settings.json` fragment that wires it.
The fragment runs `operator claude-hooks <hook>` through the `operator` on PATH, which the Nix package and the JSR launcher provide, since JSR's package has no `bin` for `bunx` to run.

## Hooks

**`block-prettier`**: denies a Bash command whose program position is Prettier.
Prose that only mentions Prettier, for example a commit message or a grep pattern, passes.
Matcher: `Bash` on `PreToolUse`.

**`bun-only`**: denies a Bash command whose program position is npm, npx, pnpm, pnpx, yarn or corepack, and names the bun equivalent.
`bunx` and `bun x` pass, and so does prose that mentions a package manager.
Matcher: `Bash` on `PreToolUse`.

The three Bash Hooks read the program position of each pipeline segment, through quotes, heredocs and `sh -c <string>`.
They are a nudge, not a boundary: a program reached through `$(...)`, `eval`, `xargs` or a script file is not seen.

**`bun-run-test`**: denies a bare `bun test`, and names the `test` script in the project's `package.json` that it skips.
`bun run test` passes: the two differ only by the `run` word, so this Hook reads the word rather than collapsing it the way `block-prettier` does.
A project whose `package.json` publishes no `test` script has nothing to bypass, and passes.
When the `test` script passes `bun test` a path root, such as `bun test .`, the reason says so: `bun test` runs a file that matches any path, so `bun run test <file>` still runs every file under the root and cannot narrow to one.
The reason then names `bun run test:file <file>` when `package.json` publishes a `test:file` script with no root, and otherwise says to drop the root, which `operator structure` reports as `test-script-no-roots`.
Matcher: `Bash` on `PreToolUse`.

**`no-co-authored-by`**: denies a `git commit` whose message carries a Co-authored-by trailer, and tells the agent to remove the trailer and commit again.
It reads the whole command text, so a `-m` value, a heredoc, a `--trailer` value, or a message file or variable written earlier in the command counts, and each `-F` or `--file` after the commit, resolved against the project root.
A commit that only mentions Co-authored-by, without a colon, passes, and so do `--no-edit`, an editor message and `git commit-tree`.
A message the command text does not show, such as a file an earlier Bash call wrote, can still slip through.
Matcher: `Bash` on `PreToolUse`.

**`adr-gate`**: denies a `Write`, `Edit`, `MultiEdit` or `NotebookEdit` under `docs/adr/` until the `domain-modeling` Skill succeeds in the same session.
The Hook records the successful skill call as a marker file named by the session id under `$XDG_STATE_HOME/operator/adr-gate/`, by default `~/.local/state/operator/adr-gate/`, and removes it on `SessionEnd`.
The directory is owner-only, never the shared OS temp directory, so no other local user can plant or read a marker.
Install `domain-modeling` and put the [ADR guide](../../docs/adr-guide.md) at `docs/adr-guide.md` in your project for authors. Link it from your project instructions.
Bash is not gated on purpose. Enforcement is the ADR review workflow, and this Hook is the nudge.
Matchers: `Write|Edit|MultiEdit|NotebookEdit` on `PreToolUse`, `Skill` on `PostToolUse`, and `SessionEnd` with no matcher.

**`format-on-save`**: runs the project's oxfmt on the file a `Write`, `Edit`, `MultiEdit` or `NotebookEdit` touched, so the agent spends no turn on formatting.
The Hook runs `node_modules/.bin/oxfmt` under Bun from the project root, never through its `node` shebang, so a TypeScript config in `node_modules` loads. oxfmt finds the project's `oxfmt.config.ts` or `.oxfmtrc.jsonc` from there, so a file the config ignores is left alone.
A project with no oxfmt installed gets one line on stderr and no change.
When oxfmt fails, for example on a syntax error, its diagnostic reaches the agent as `additionalContext`.
OpenCode has no counterpart in the Plugin: it formats through its own `formatter` config, which only logs a failure, as [docs/opencode-setup.md](../../docs/opencode-setup.md) sets out.
Matcher: `Write|Edit|MultiEdit|NotebookEdit` on `PostToolUse`.

**`structure`**: runs the [`structure`](structure.md) check on the file a `Write`, `Edit`, `MultiEdit` or `NotebookEdit` touched, and gives its findings to the agent as `additionalContext`.
It checks that one file, never the whole project, and reads the same `operator.structure` settings as the Command, so both give the same findings for the same file.
A check that cannot run, for example on invalid settings, gets one line on stderr and allows.
Matcher: `Write|Edit|MultiEdit|NotebookEdit` on `PostToolUse`.

**`code-style`**: runs the [`code-style`](code-style.md) check when a `Write`, `Edit`, `MultiEdit` or `NotebookEdit` touched the code style router or a topic file, and gives its findings to the agent as `additionalContext`.
It checks that one file, and runs the router checks only when the file is the router. It reads the same `operator.codeStyle` settings as the Command, so both give the same findings for the same file.
An edit of any other file costs one settings read and nothing more.
A check that cannot run, for example on invalid settings, gets one line on stderr and allows.
Matcher: `Write|Edit|MultiEdit|NotebookEdit` on `PostToolUse`.

## Protocol

- A `PreToolUse` deny prints the deny JSON on stdout and exits 0.
- A `PostToolUse` Hook cannot deny; it prints `additionalContext` JSON when it has something to tell the agent.
- An allow prints nothing and exits 0.
- Stdin that is not a hook event allows, with one line on stderr.
- A usage error exits 1, never 2, because Claude Code reads exit 2 as a block.

## Wire a consumer project

Run `operator claude-hooks list` and paste the fragment for each Hook into `.claude/settings.json`.

When upgrading an existing `adr-gate` setup, remove `Skill|` from its `PreToolUse` matcher so it reads `Write|Edit|MultiEdit|NotebookEdit`.
Add a separate `PostToolUse` group with matcher `Skill` that calls `operator claude-hooks adr-gate`.
Keep the `SessionEnd` registration with no matcher. Invoke `domain-modeling` successfully and read the house guide before editing an ADR.

Operator itself runs every Hook from source through its committed `.claude/settings.json`.
