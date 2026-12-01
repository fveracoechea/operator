import { afterEach, beforeEach, expect, test } from "bun:test";
// Bun has no temporary-directory or recursive removal API.
import {
  writeClaudeHookSettings,
  writeOpenCodePlugin,
  writeGuideSkills,
} from "./command-fixture.ts";
import { chmod, cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Environment } from "../environment/main.ts";
import { registerTestDevice } from "../../../tools/device-fixture.ts";

let root = "";
let databaseBefore: ArrayBuffer;
const cli = Bun.fileURLToPath(new URL("../../cli.ts", import.meta.url));
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "operator-readiness-"));
  databaseBefore = await registerTestDevice(root);
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function run(json = true) {
  const child = Bun.spawn([process.execPath, cli, "ready", ...(json ? ["--json"] : [])], {
    cwd: root,
    env: Environment.child({
      HOME: `${root}/home`,
      XDG_CONFIG_HOME: `${root}/config`,
      XDG_STATE_HOME: `${root}/state`,
      PATH: `${root}/tools`,
      BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
    }),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code, output: json ? (JSON.parse(stdout) as unknown) : null, stdout, stderr };
}

test("reports missing tools and configured host without creating state or launching a probe", async () => {
  expect(await run()).toMatchObject({
    code: 3,
    output: {
      operation: "ready",
      reason: "not_ready",
      next: {
        decider: "super-agent",
        question:
          "Which readiness blockers should be resolved next, and which named person decisions must be requested?",
      },
      blockers: [
        { reason: "executable_missing", tool: "gh" },
        { reason: "executable_missing", tool: "herdr" },
        {
          reason: "executable_missing",
          tool: "operator",
          detail:
            "Put the global operator command on PATH. A JSR install needs operator install launcher, a source install needs Bun's global bin folder on PATH, and a Nix install needs the package's bin folder on PATH.",
        },
        { reason: "host_unconfigured" },
      ],
    },
  });
  expect(await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: root, dot: true }))).toEqual([
    "state/operator/operator.sqlite",
  ]);
});

async function configure(host: string) {
  await Bun.write(`${root}/config/operator/config.json`, JSON.stringify({ superAgent: { host } }), {
    createPath: true,
  });
  await cp(Bun.fileURLToPath(new URL("../../../skills", import.meta.url)), `${root}/release`, {
    recursive: true,
  });
  const folder =
    host === "opencode" ? `${root}/config/opencode/skills` : `${root}/home/.claude/skills`;
  // A linked skill directory must pass without a managed ledger.
  await Bun.write(`${folder}/placeholder`, "", { createPath: true });
  await rm(folder, { recursive: true });
  await symlink(`${root}/release`, folder);
  await writeClaudeHookSettings(`${root}/home`);
  await writeOpenCodePlugin(`${root}/config`);
  const upstream = host === "opencode" ? `${root}/home/.agents/skills` : folder;
  await Bun.write(
    `${root}/independent-code-review/SKILL.md`,
    "an independently revised upstream skill\n",
    { createPath: true },
  );
  await Bun.write(`${upstream}/placeholder`, "", { createPath: true });
  await symlink(`${root}/independent-code-review`, `${upstream}/code-review`);
  await writeGuideSkills(upstream);
  // The global command of a source install is Bun's link to the running release's entry point.
  await mkdir(`${root}/tools`, { recursive: true });
  await symlink(cli, `${root}/tools/operator`);
  for (const tool of ["gh", "herdr", host === "opencode" ? "opencode" : "claude"]) {
    await Bun.write(
      `${root}/tools/${tool}`,
      `#!${process.execPath}\nconst args=process.argv.slice(2); await Bun.write(${JSON.stringify(`${root}/calls`)},JSON.stringify(args)); if(${JSON.stringify(tool)}!=="gh" || JSON.stringify(args)!==JSON.stringify(["auth","status","--hostname","github.com"])) process.exit(99);`,
      { createPath: true },
    );
    await chmod(`${root}/tools/${tool}`, 0o755);
  }
  return { folder, upstream };
}

test.each(["opencode", "claude-code"])(
  "static readiness for %s follows links without host launches or Slack",
  async (host) => {
    await configure(host);
    const result = await run();
    expect(result.code, result.stderr).toBe(0);
    expect(result.output).toMatchObject({
      reason: "ready",
      blockers: [],
      data: { staticOnly: true },
    });
    expect(await Bun.file(`${root}/calls`).json()).toEqual([
      "auth",
      "status",
      "--hostname",
      "github.com",
    ]);
    expect(await Bun.file(`${root}/state/operator/owned-skills.json`).exists()).toBe(false);
    expect(await Bun.file(`${root}/state/operator/operator.sqlite`).arrayBuffer()).toEqual(
      databaseBefore,
    );
    expect(await Bun.file(`${root}/.operator/probe.json`).exists()).toBe(false);
  },
);

test.each(["opencode", "claude-code"] as const)(
  "ready on %s accepts handoff where the upstream installer puts it and blocks when it is missing",
  async (host) => {
    const { folder, upstream } = await configure(host);
    // The upstream installer provides handoff only in the upstream folder, never in OpenCode's
    // owned folder, and provides no conflict skill.
    expect(await Bun.file(`${folder}/handoff/SKILL.md`).exists()).toBe(host === "claude-code");
    expect(await Bun.file(`${upstream}/resolving-merge-conflicts/SKILL.md`).exists()).toBe(false);
    const ready = await run();
    expect(ready.code, ready.stderr).toBe(0);
    expect(ready.output).toMatchObject({ reason: "ready", blockers: [] });

    await rm(`${upstream}/handoff`, { recursive: true });
    const flag = host === "opencode" ? "--opencode" : "--claude";
    expect(await run()).toMatchObject({
      code: 3,
      output: {
        reason: "not_ready",
        blockers: ["research", "prototype", "review", "pr-feedback"].map((kind) => ({
          reason: "guide_skill_unresolved",
          skill: "handoff",
          guide: `worker-agent/kinds/${kind}.md`,
          next: {
            command: `operator install ${flag}`,
            why: "Restore the required guide skill, or update its consumer-owned link.",
          },
          state: {
            host,
            guide: `worker-agent/kinds/${kind}.md`,
            skill: "handoff",
            file: `${upstream}/handoff/SKILL.md`,
          },
        })),
      },
    });
    expect(await Bun.file(`${root}/state/operator/operator.sqlite`).arrayBuffer()).toEqual(
      databaseBefore,
    );
  },
);

test("ready warns on the show-me link while its brief fallback is installed", async () => {
  const { upstream } = await configure("opencode");
  await Bun.write(`${upstream}/show-me/SKILL.md`, "# Show me\n", { createPath: true });
  expect(await run()).toMatchObject({
    code: 0,
    output: {
      blockers: [],
      warnings: [expect.objectContaining({ reason: "skill_link_unresolved", skill: "show-me" })],
    },
  });
});
test.each(["gh", "herdr"])(
  "text readiness names the missing %s and its owning decision without writes",
  async (tool) => {
    await configure("opencode");
    await rm(`${root}/tools/${tool}`);
    const before = await Bun.file(`${root}/state/operator/operator.sqlite`).arrayBuffer();
    const result = await run(false);
    expect(result.code).toBe(3);
    expect(result.stdout).toBe("");
    expect(result.stderr.trim().split("\n")).toEqual([
      `operator: not_ready: [1] executable_missing (${tool}): Install ${tool} on PATH.`,
      `next: [1] person decides: Which installation should provide ${tool} on PATH?`,
      `state: [1]={"tool":"${tool}","executable":null}`,
    ]);
    expect(await Bun.file(`${root}/state/operator/operator.sqlite`).arrayBuffer()).toEqual(before);
    expect(await Bun.file(`${root}/state/operator/owned-skills.json`).exists()).toBe(false);
    if (tool === "gh") expect(await Bun.file(`${root}/calls`).exists()).toBe(false);
    else
      expect(await Bun.file(`${root}/calls`).json()).toEqual([
        "auth",
        "status",
        "--hostname",
        "github.com",
      ]);
  },
);

test("reports failed authentication, a missing host, changed owned assets, and a missing upstream skill together", async () => {
  const { folder, upstream } = await configure("opencode");
  await Bun.write(`${folder}/deep-modules/module-shape.md`, "personal edit\n");
  await rm(`${upstream}/code-review`);
  await rm(`${root}/tools/opencode`);
  await Bun.write(`${root}/tools/gh`, `#!${process.execPath}\nprocess.exit(1);`);
  const result = await run();
  expect(result.code).toBe(3);
  expect(result.output).toMatchObject({
    reason: "not_ready",
    next: { decider: "super-agent" },
    blockers: [
      { reason: "github_auth_failed", next: { command: "gh auth login --hostname github.com" } },
      { reason: "executable_missing", tool: "opencode", next: { decider: "person" } },
      { reason: "skill_copy_conflict", next: { decider: "person" } },
      {
        reason: "guide_skill_unresolved",
        skill: "code-review",
        next: { command: "operator install --opencode" },
      },
    ],
  });
  expect(await Bun.file(`${folder}/deep-modules/module-shape.md`).text()).toBe("personal edit\n");
  expect(await Bun.file(`${root}/state/operator/operator.sqlite`).arrayBuffer()).toEqual(
    databaseBefore,
  );
});

// Root bypasses file modes, so it cannot exercise a denied skill read.
test.skipIf(process.getuid?.() === 0)(
  "an unreadable optional show-me link warns while required skill access still blocks",
  async () => {
    const { folder, upstream } = await configure("opencode");
    const visual = `${folder}/show-me/SKILL.md`;
    await Bun.write(visual, "# Linked visual skill\n", { createPath: true });
    await Bun.write(`${upstream}/show-me/SKILL.md`, "# Usable absolute fallback\n", {
      createPath: true,
    });
    await chmod(visual, 0);
    expect(await run()).toMatchObject({
      code: 0,
      output: {
        reason: "ready",
        blockers: [],
        warnings: [expect.objectContaining({ skill: "show-me", file: visual })],
      },
    });
    await chmod(`${root}/independent-code-review/SKILL.md`, 0);
    expect(await run()).toMatchObject({
      code: 3,
      output: { blockers: [expect.objectContaining({ reason: "upstream_io_failed" })] },
    });
    expect(await Bun.file(`${upstream}/show-me/SKILL.md`).text()).toBe(
      "# Usable absolute fallback\n",
    );
    expect(await Bun.file(`${root}/state/operator/operator.sqlite`).arrayBuffer()).toEqual(
      databaseBefore,
    );
  },
);
test("text readiness retains each blocker decision and checked state in three indexed lines", async () => {
  await configure("opencode");
  await rm(`${root}/tools/herdr`);
  await Bun.write(`${root}/tools/gh`, `#!${process.execPath}\nprocess.exit(1);`);
  const before = await Bun.file(`${root}/state/operator/operator.sqlite`).arrayBuffer();
  const result = await run(false);
  expect(result.code).toBe(3);
  expect(result.stdout).toBe("");
  expect(result.stderr.trim().split("\n")).toEqual([
    "operator: not_ready: [1] executable_missing (herdr): Install herdr on PATH.; [2] github_auth_failed: Run gh auth login for github.com.",
    "next: [1] person decides: Which installation should provide herdr on PATH?; [2] gh auth login --hostname github.com",
    'state: [1]={"tool":"herdr","executable":null} [2]={"authenticationConfirmed":false}',
  ]);
  expect(await Bun.file(`${root}/state/operator/operator.sqlite`).arrayBuffer()).toEqual(before);
  expect(await Bun.file(`${root}/state/operator/owned-skills.json`).exists()).toBe(false);
  expect(await Bun.file(`${root}/calls`).exists()).toBe(false);
});

test.each([
  {
    name: "a foreign command",
    write: (path: string) => Bun.write(path, `#!${process.execPath}\nprocess.exit(99);\n`),
  },
  {
    name: "a launcher for another global package",
    write: (path: string) =>
      Bun.write(
        path,
        `#!/bin/sh\n# Operator launcher written by operator install launcher.\n# It runs the global JSR package in place, so it names no release and survives updates.\nexec bun '${root}/other/node_modules/@fveracoechea/operator/cli.js' "$@"\n`,
      ),
  },
])("$name on PATH is a mismatch that readiness reports without running it", async (change) => {
  await configure("opencode");
  await rm(`${root}/tools/operator`);
  await Bun.write(`${root}/other/node_modules/@fveracoechea/operator/cli.js`, "", {
    createPath: true,
  });
  await change.write(`${root}/tools/operator`);
  await chmod(`${root}/tools/operator`, 0o755);
  const before = await Bun.file(`${root}/tools/operator`).text();
  const result = await run();
  expect(result.code).toBe(3);
  expect(result.output).toMatchObject({
    reason: "not_ready",
    blockers: [{ reason: "executable_mismatch", tool: "operator" }],
  });
  expect(await Bun.file(`${root}/tools/operator`).text()).toBe(before);
  expect(await Bun.file(`${root}/calls`).json()).toEqual([
    "auth",
    "status",
    "--hostname",
    "github.com",
  ]);
});

test("readiness checks every host that settings select, not only the SuperAgent host", async () => {
  await configure("opencode");
  // A profile starts workers on Claude Code, which has no executable and no skills here.
  await Bun.write(
    `${root}/config/operator/config.json`,
    JSON.stringify({
      superAgent: { host: "opencode" },
      profiles: { study: { host: "claude-code" } },
    }),
  );
  const result = await run();
  expect(result.code).toBe(3);
  expect(result.output).toMatchObject({
    reason: "not_ready",
    blockers: expect.arrayContaining([
      expect.objectContaining({ reason: "executable_missing", tool: "claude" }) as unknown,
      expect.objectContaining({ reason: "skills_missing" }) as unknown,
      expect.objectContaining({ reason: "guide_skill_unresolved", host: "claude-code" }) as unknown,
    ]) as unknown,
  });
});
