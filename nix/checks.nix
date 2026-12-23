# Flake checks for the Nix package. Each check runs the installed package the way a consumer
# does, with an isolated home, and fails on the first broken promise.
{
  lib,
  runCommand,
  git,
  operator,
  bun2nixCli,
  src,
}:
let
  bun = "${operator.passthru.bun}/bin/bun";
  release = "${operator}/${operator.passthru.release}";
  isolated = ''
    set -euo pipefail
    export HOME=$TMPDIR/home XDG_CONFIG_HOME=$TMPDIR/config XDG_STATE_HOME=$TMPDIR/state
    export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
    mkdir -p $HOME
  '';
in
{
  # The installed command runs on the pinned Bun: it prints the package version, and its help and
  # the workflow help exit 0.
  smoke = runCommand "operator-smoke-check" { } ''
    ${isolated}
    export PATH=${operator}/bin:${git}/bin:$PATH
    cd $TMPDIR
    test "$(operator --version)" = "${operator.version}"
    operator --help > help.txt
    operator workflow --help > workflow.txt
    grep -q code-review workflow.txt
    cat help.txt workflow.txt > $out
  '';

  # The links consumers take: one per skill folder, each holding its SKILL.md, one per agent
  # file, and the OpenCode plugin file, which loads the Plugin from the package.
  links = runCommand "operator-links-check" { } ''
    ${isolated}
    linked=$(cd ${operator}/share/skills/operator && find * -maxdepth 0 | sort)
    test "$linked" = "$(printf '%s\n' ${lib.escapeShellArgs operator.passthru.skills} | sort)"
    for name in $linked; do
      test -f ${operator}/share/skills/operator/$name/SKILL.md
      case "$(realpath ${operator}/share/skills/operator/$name)" in
        ${release}/skills/*) ;;
        *) echo "skill $name links outside the release" >&2; exit 1 ;;
      esac
    done
    agents=$(cd ${operator}/share/opencode/agents && find * -maxdepth 0 | sort)
    test -n "$agents"
    test "$agents" = "$(printf '%s\n' ${lib.escapeShellArgs operator.passthru.agents} | sort)"
    for name in $agents; do
      test -f ${operator}/share/opencode/agents/$name
    done
    cd $TMPDIR
    ${bun} -e '
      const plugin = await import("${operator}/share/opencode/plugins/operator.ts");
      if (plugin.default?.id !== "@fveracoechea/operator") {
        console.error("the plugin file does not default-export the operator Plugin");
        process.exit(1);
      }
    '
    printf '%s\n' "$linked" "$agents" > $out
  '';

  # nix/bun.nix is what the pinned bun2nix writes from the committed bun.lock. The flake's
  # bun2nix ends the file without a newline and the npm build of the same version ends it with
  # one, so both sides end in exactly one newline before the diff: either refresh passes.
  dependencies = runCommand "operator-dependencies-check" { } ''
    set -euo pipefail
    cp ${src}/bun.lock bun.lock
    ${bun2nixCli}/bin/bun2nix -l bun.lock -o bun.nix
    printf '%s\n' "$(cat ${src}/nix/bun.nix)" > committed.nix
    printf '%s\n' "$(cat bun.nix)" > generated.nix
    if ! diff -u committed.nix generated.nix; then
      echo "nix/bun.nix is stale. Run nix run .#bun2nix -- -l bun.lock -o nix/bun.nix" >&2
      echo "Without Nix: bunx bun2nix@${lib.getVersion bun2nixCli} -l bun.lock -o nix/bun.nix" >&2
      exit 1
    fi
    touch $out
  '';
}
