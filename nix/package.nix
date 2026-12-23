# The Operator release as a Nix package.
# It installs the artifact that `bun run release stage` writes, the same tree JSR publishes, with
# its runtime packages from the locked cache, and runs it on the pinned Bun. See ADR-0022.
{
  lib,
  stdenv,
  stdenvNoCC,
  fetchurl,
  autoPatchelfHook,
  runtimeShell,
  bun2nix,
  src,
}:
let
  packageJson = lib.importJSON ../package.json;
  bunVersion = lib.removeSuffix "\n" (builtins.readFile ../.bun-version);
  bin = lib.removePrefix "./" packageJson.bin.operator;
  release = "lib/operator/node_modules/${packageJson.name}";

  # The official Bun archives at the version `.bun-version` pins. A consumer's nixpkgs can carry
  # an older Bun, so the package never takes Bun from nixpkgs.
  # Each Bun update needs both hashes from the npm registry, and the build refuses a mismatch.
  bunArchives = {
    aarch64-darwin = {
      name = "bun-darwin-aarch64";
      hash = "sha512-zW/hxwc8sJAILGwB5eTC4i48ouGXf0V4lrxmEOk3JIE6JkYVW1TZh1E2pIempqsezgW1sckTIIDudFON8bJ2Mw==";
    };
    x86_64-linux = {
      name = "bun-linux-x64";
      hash = "sha512-CHbbkmHVM28T1GFq+6GL4Ao4ujwwYwj1CxFFwEFzLanPfNsId9AhbIP0Q4reWuWBkGimUkoQygrK7Rgjtj3vog==";
    };
  };
  archive = bunArchives.${stdenv.hostPlatform.system};

  # Every folder under skills/ that holds a SKILL.md, by its path there, since skills nest by
  # category (`tooling/adr`, `vendor/mattpocock/tdd`). Consumers link each one by its name.
  skillFolders =
    folder:
    lib.concatLists (
      lib.mapAttrsToList (
        name: type:
        let
          child = if folder == "" then name else "${folder}/${name}";
        in
        if type != "directory" then
          [ ]
        else if builtins.pathExists (../skills + "/${child}/SKILL.md") then
          [ child ]
        else
          skillFolders child
      ) (builtins.readDir (if folder == "" then ../skills else ../skills + "/${folder}"))
    );
  skillPaths = skillFolders "";
  skills = map baseNameOf skillPaths;

  # The Domain-specific Agents, one OpenCode agent file each.
  agents = lib.attrNames (
    lib.filterAttrs (name: type: type == "regular" && lib.hasSuffix ".md" name) (
      builtins.readDir ../opencode/agents
    )
  );

  bun = stdenvNoCC.mkDerivation {
    pname = "bun";
    version = bunVersion;
    src = fetchurl {
      url = "https://registry.npmjs.org/@oven/${archive.name}/-/${archive.name}-${bunVersion}.tgz";
      inherit (archive) hash;
    };
    sourceRoot = "package";
    dontBuild = true;
    dontStrip = true;
    nativeBuildInputs = lib.optionals stdenv.hostPlatform.isLinux [ autoPatchelfHook ];
    installPhase = ''
      runHook preInstall
      install -Dm755 bin/bun $out/bin/bun
      ln -s bun $out/bin/bunx
      runHook postInstall
    '';
  };
in
stdenv.mkDerivation {
  pname = "operator";
  version = packageJson.version;
  inherit src;

  # The pinned Bun comes before the hook, so the locked install runs on it too.
  nativeBuildInputs = [
    bun
    bun2nix.hook
  ];
  bunDeps = bun2nix.fetchBunDeps { bunNix = ./bun.nix; };

  # The artifact is the bytes JSR publishes, so nothing may rewrite its shebangs or strip files.
  dontUseBunPatch = true;
  dontFixup = true;
  dontRunLifecycleScripts = true;
  dontUseBunBuild = true;
  dontUseBunCheck = true;

  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR
    if [ "$(bun --version)" != "${bunVersion}" ]; then
      echo "The build runs Bun $(bun --version), not the pinned ${bunVersion}." >&2
      exit 1
    fi
    bun tooling/release/main.ts stage --out dist
    # The runtime packages come from the same locked cache, without development packages.
    mkdir runtime
    cp package.json bun.lock runtime/
    (cd runtime && bun install --frozen-lockfile --production --ignore-scripts \
      --linker=hoisted --backend=copyfile)
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    root=$out/lib/operator
    mkdir -p $root/node_modules/$(dirname ${packageJson.name}) $out/bin \
      $out/share/skills/operator $out/share/opencode/agents $out/share/opencode/plugins
    cp -R runtime/node_modules/. $root/node_modules/
    cp -R dist $out/${release}

    # One link per skill folder, in the nixpkgs agent-skills layout that consumers link from.
    ${lib.concatMapStrings (path: ''
      ln -s ../../../${release}/skills/${path} $out/share/skills/operator/${baseNameOf path}
    '') skillPaths}

    # One link per agent file, for the OpenCode agents folder.
    ${lib.concatMapStrings (name: ''
      ln -s ../../../${release}/opencode/agents/${name} $out/share/opencode/agents/${name}
    '') agents}

    # OpenCode loads every file in its global plugins folder, so consumers link this one there.
    cat > $out/share/opencode/plugins/operator.ts <<EOF
    // The operator OpenCode Plugin of this Nix package.
    export {default} from '$out/${release}/src/opencode-server.ts'
    EOF

    cat > $out/bin/operator <<EOF
    #!${runtimeShell}
    exec ${bun}/bin/bun $out/${release}/${bin} "\$@"
    EOF
    chmod 755 $out/bin/operator
    runHook postInstall
  '';

  passthru = {
    inherit
      bun
      bunVersion
      skills
      agents
      release
      ;
  };

  meta = {
    description = "Francisco's agent tooling: Workflows on OpenCode, Domain-specific Agents, Policies, skills and the deep-module Oxlint rules";
    license = lib.licenses.mit;
    mainProgram = "operator";
    platforms = builtins.attrNames bunArchives;
  };
}
