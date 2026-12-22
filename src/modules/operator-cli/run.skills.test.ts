import { afterEach, beforeEach, expect, test } from "bun:test";
// Bun has no temporary-directory or recursive removal API.
import { chmod, cp, lstat, mkdir, mkdtemp, readlink, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Environment } from "../environment/main.ts";
import { sha256 } from "../../lib/sha256.ts";
import { Database } from "bun:sqlite";
import { registerTestDevice } from "../../../tools/device-fixture.ts";
import { writeClaudeHookSettings, writeOpenCodePlugin } from "./command-fixture.ts";
import {
  upstreamCalls,
  upstreamCommit,
  writeUpstreamTools,
} from "../../../tools/upstream-tools-fixture.ts";

let root = "";
// Fake upstream tools live outside the device root, so the effect checks below do not see them.
let tools = "";
let databaseBefore: ArrayBuffer;
const cli = Bun.fileURLToPath(new URL("../../cli.ts", import.meta.url));
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "operator-owned-skills-"));
  tools = await mkdtemp(path.join(tmpdir(), "operator-owned-skills-tools-"));
  await writeUpstreamTools(tools);
  databaseBefore = await registerTestDevice(root);
});
afterEach(async () => {
  try {
    expect(await Bun.file(`${root}/state/operator/operator.sqlite`).arrayBuffer()).toEqual(
      databaseBefore,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(tools, { recursive: true, force: true });
  }
});

async function run(args: string[]) {
  const child = Bun.spawn([process.execPath, cli, "install", ...args, "--json"], {
    cwd: root,
    env: Environment.child({
      HOME: `${root}/home`,
      XDG_CONFIG_HOME: `${root}/config`,
      XDG_STATE_HOME: `${root}/state`,
      PATH: `${tools}/tools`,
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
  return { code, output: JSON.parse(stdout) as unknown, stderr };
}

test("copies complete owned skills personally for both hosts without project writes", async () => {
  const result = await run(["--opencode", "--claude"]);
  expect(result.code, result.stderr).toBe(0);
  expect(result.output).toMatchObject({ reason: "skills_installed" });
  expect(result.stderr).toContain("replacement");
  for (const host of [`${root}/config/opencode/skills`, `${root}/home/.claude/skills`]) {
    expect(await Bun.file(`${host}/deep-modules/module-shape.md`).text()).toBe(
      await Bun.file(
        new URL("../../../skills/deep-modules/module-shape.md", import.meta.url),
      ).text(),
    );
    expect(await Bun.file(`${host}/super-agent/SKILL.md`).exists()).toBe(true);
    expect(await Bun.file(`${host}/worker-agent/SKILL.md`).exists()).toBe(true);
  }
  expect(await Bun.file(`${root}/state/operator/operator.sqlite`).arrayBuffer()).toEqual(
    databaseBefore,
  );
  expect(await Bun.file(`${root}/.agents/skills/adr/SKILL.md`).exists()).toBe(false);
});

function installer(source: string, skills: string[]) {
  return [
    "x",
    "--bun",
    "skills@1.8.1",
    "add",
    source,
    "--global",
    "--agent",
    "opencode",
    "claude-code",
    "--skill",
    ...skills,
    "--yes",
    "--json",
  ];
}

test("installs every upstream source after the owned skills with explicit global hosts", async () => {
  const result = await run(["--opencode", "--claude"]);
  expect(result.code, result.stderr).toBe(0);
  expect(result.output).toMatchObject({
    reason: "skills_installed",
    data: {
      hosts: ["opencode", "claude-code"],
      upstream: {
        installerVersion: "1.8.1",
        hosts: ["opencode", "claude-code"],
        sources: [
          {
            repository: "mattpocock/skills",
            commit: upstreamCommit,
            skills: ["code-review", "tdd"],
          },
          { repository: "cursor/plugins", commit: upstreamCommit, skills: ["unslop"] },
          { repository: "humanlayer/skills", commit: upstreamCommit, skills: ["show-me"] },
          { repository: "anthropics/skills", commit: upstreamCommit, skills: ["frontend-design"] },
        ],
      },
    },
  });
  expect(await upstreamCalls(tools)).toEqual([
    installer(`mattpocock/skills#${upstreamCommit}`, ["code-review", "tdd"]),
    installer(`https://github.com/cursor/plugins/tree/${upstreamCommit}/pstack/skills/unslop`, [
      "unslop",
    ]),
    installer(
      `https://github.com/humanlayer/skills/tree/${upstreamCommit}/plugins/show-me/skills/show-me`,
      ["show-me"],
    ),
    installer(
      `https://github.com/anthropics/skills/tree/${upstreamCommit}/skills/frontend-design`,
      ["frontend-design"],
    ),
  ]);
  expect(await Bun.file(`${root}/skills-lock.json`).exists()).toBe(false);
});

test("a check and an owned refusal start no upstream installer", async () => {
  expect((await run(["--opencode", "--check"])).code).toBe(3);
  await mkdir(`${root}/home/.claude/skills`, { recursive: true });
  await chmod(`${root}/home/.claude/skills`, 0o555);
  try {
    expect((await run(["--claude"])).code).toBe(4);
  } finally {
    await chmod(`${root}/home/.claude/skills`, 0o755);
  }
  expect(await upstreamCalls(tools)).toEqual([]);
});

test("check mode on a new device reports missing skills, and passes after an install", async () => {
  const missing = await run(["--opencode", "--check"]);
  expect(missing).toMatchObject({ code: 3, output: { reason: "skills_missing" } });
  expect(missing.stderr).toContain(`${root}/config/opencode/skills/super-agent`);
  expect(await Bun.file(`${root}/config/opencode`).exists()).toBe(false);
  expect((await run(["--opencode"])).code).toBe(0);
  expect(await run(["--opencode", "--check"])).toMatchObject({
    code: 0,
    output: { reason: "skills_checked" },
  });
  // A full install and two checks outlast the default timeout on a loaded machine.
}, 15000);

test("matching copies and their ledger stay unwritten on a repeated install", async () => {
  expect((await run(["--opencode", "--claude"])).code).toBe(0);
  const file = `${root}/home/.claude/skills/adr/SKILL.md`;
  const ledger = `${root}/state/operator/owned-skills.json`;
  const before = await lstat(file);
  const recorded = await lstat(ledger);
  expect(await run(["--opencode", "--claude"])).toMatchObject({
    code: 0,
    output: { reason: "skills_already_installed" },
  });
  expect((await lstat(file)).mtimeMs).toBe(before.mtimeMs);
  expect((await lstat(ledger)).mtimeMs).toBe(recorded.mtimeMs);
});

test.each(["modified", "extra", "missing", "linked"])(
  "refuses %s managed content without changing either host or the ledger",
  async (kind) => {
    expect((await run(["--claude"])).code).toBe(0);
    const skill = `${root}/home/.claude/skills/adr`;
    if (kind === "modified") await Bun.write(`${skill}/SKILL.md`, "my edit\n");
    if (kind === "extra") await Bun.write(`${skill}/.private`, "my extra file\n");
    if (kind === "missing") await rm(`${skill}/SKILL.md`);
    if (kind === "linked") {
      await rm(`${skill}/SKILL.md`);
      await Bun.write(`${root}/outside`, "external\n");
      await symlink(`${root}/outside`, `${skill}/SKILL.md`);
    }
    const ledger = await Bun.file(`${root}/state/operator/owned-skills.json`).text();
    expect(await run(["--opencode", "--claude"])).toMatchObject({
      code: 4,
      output: { reason: "skill_copy_conflict" },
    });
    expect(await Bun.file(`${root}/config/opencode/skills/adr/SKILL.md`).exists()).toBe(false);
    expect(await Bun.file(`${root}/state/operator/owned-skills.json`).text()).toBe(ledger);
    if (kind === "modified") expect(await Bun.file(`${skill}/SKILL.md`).text()).toBe("my edit\n");
    if (kind === "extra")
      expect(await Bun.file(`${skill}/.private`).text()).toBe("my extra file\n");
    if (kind === "linked") expect(await Bun.file(`${root}/outside`).text()).toBe("external\n");
  },
);

test("an unrelated retired role skill blocks installation without adoption or removal", async () => {
  await Bun.write(`${root}/home/.claude/skills/operator/SKILL.md`, "unrelated\n", {
    createPath: true,
  });
  expect((await run(["--claude"])).code).toBe(4);
  expect(await Bun.file(`${root}/home/.claude/skills/operator/SKILL.md`).text()).toBe(
    "unrelated\n",
  );
  expect(await Bun.file(`${root}/state/operator/owned-skills.json`).exists()).toBe(false);
  expect(await Bun.file(`${root}/home/.claude/skills/super-agent/SKILL.md`).exists()).toBe(false);
});

test.each(["slack-pr-review-workflow", "bun"])(
  "an upgrade retires the unchanged managed %s skill on both hosts once",
  async (name) => {
    const entries: Record<string, Record<string, string>> = {};
    const text = "retired transport instructions\n";
    const hosts = [`${root}/config/opencode/skills`, `${root}/home/.claude/skills`];
    for (const host of hosts) {
      const destination = `${host}/${name}`;
      await Bun.write(`${destination}/SKILL.md`, text, { createPath: true });
      entries[destination] = { "/": "directory", "SKILL.md": sha256(text) };
    }
    const ledger = `${root}/state/operator/owned-skills.json`;
    await Bun.write(ledger, JSON.stringify({ version: 1, entries }), { createPath: true });
    expect(await run(["--opencode", "--claude"])).toMatchObject({
      code: 0,
      output: { reason: "skills_installed" },
    });
    for (const host of hosts)
      expect(await Bun.file(`${host}/${name}/SKILL.md`).exists()).toBe(false);
    expect(await Bun.file(ledger).text()).not.toContain(`/${name}"`);
    expect(await run(["--opencode", "--claude"])).toMatchObject({
      code: 0,
      output: { reason: "skills_already_installed" },
    });
  },
);

test.each(["modified", "unowned", "linked"])(
  "an upgrade preserves a %s retired Slack workflow without changing either host",
  async (kind) => {
    const destination = `${root}/home/.claude/skills/slack-pr-review-workflow`;
    const text = "retired transport instructions\n";
    await Bun.write(`${destination}/SKILL.md`, text, { createPath: true });
    const ledger = `${root}/state/operator/owned-skills.json`;
    if (kind !== "unowned")
      await Bun.write(
        ledger,
        JSON.stringify({
          version: 1,
          entries: { [destination]: { "/": "directory", "SKILL.md": sha256(text) } },
        }),
        { createPath: true },
      );
    if (kind === "modified") await Bun.write(`${destination}/SKILL.md`, "personal edit\n");
    if (kind === "linked") {
      await rm(`${destination}/SKILL.md`);
      await Bun.write(`${root}/outside`, text);
      await symlink(`${root}/outside`, `${destination}/SKILL.md`);
    }
    const before = (await Bun.file(ledger).exists()) ? await Bun.file(ledger).text() : null;
    expect(await run(["--opencode", "--claude"])).toMatchObject({
      code: 4,
      output: { reason: "skill_copy_conflict" },
    });
    expect(await Bun.file(`${destination}/SKILL.md`).text()).toBe(
      kind === "modified" ? "personal edit\n" : text,
    );
    expect((await lstat(`${destination}/SKILL.md`)).isSymbolicLink()).toBe(kind === "linked");
    expect(await Bun.file(`${root}/config/opencode/skills/super-agent/SKILL.md`).exists()).toBe(
      false,
    );
    expect((await Bun.file(ledger).exists()) ? await Bun.file(ledger).text() : null).toBe(before);
    expect(await upstreamCalls(tools)).toEqual([]);
  },
);

test("a prototype-named file conflicts in copy and check modes without changing either host", async () => {
  expect((await run(["--claude"])).code).toBe(0);
  const extra = `${root}/home/.claude/skills/adr/__proto__`;
  await Bun.write(extra, "personal extra content\n");
  const ledger = await Bun.file(`${root}/state/operator/owned-skills.json`).text();
  for (const flags of [
    ["--opencode", "--claude"],
    ["--claude", "--check"],
  ])
    expect(await run(flags)).toMatchObject({ code: 4, output: { reason: "skill_copy_conflict" } });
  expect(await Bun.file(extra).text()).toBe("personal extra content\n");
  expect(await Bun.file(`${root}/config/opencode/skills/adr/SKILL.md`).exists()).toBe(false);
  expect(await Bun.file(`${root}/state/operator/owned-skills.json`).text()).toBe(ledger);
});

test("a prototype-named addition preserves a changed old-name skill intact", async () => {
  const destination = `${root}/home/.claude/skills/operator`;
  await Bun.write(`${destination}/SKILL.md`, "previous role\n", { createPath: true });
  const ledger = JSON.stringify({
    version: 1,
    entries: { [destination]: { "/": "directory", "SKILL.md": sha256("previous role\n") } },
  });
  await Bun.write(`${root}/state/operator/owned-skills.json`, ledger, { createPath: true });
  await Bun.write(`${destination}/__proto__`, "personal extra content\n");
  expect(await run(["--claude"])).toMatchObject({
    code: 4,
    output: { reason: "skill_copy_conflict" },
  });
  expect(await Bun.file(`${destination}/SKILL.md`).text()).toBe("previous role\n");
  expect(await Bun.file(`${destination}/__proto__`).text()).toBe("personal extra content\n");
  expect(await Bun.file(`${root}/state/operator/owned-skills.json`).text()).toBe(ledger);
  expect(await Bun.file(`${root}/home/.claude/skills/super-agent/SKILL.md`).exists()).toBe(false);
});

test("removes unchanged old-name managed roles through the public CLI only with device proof", async () => {
  const entries: Record<string, Record<string, string>> = {};
  for (const host of [`${root}/config/opencode/skills`, `${root}/home/.claude/skills`]) {
    for (const name of ["operator", "operative"]) {
      const destination = `${host}/${name}`;
      await Bun.write(`${destination}/SKILL.md`, "previous role\n", { createPath: true });
      entries[destination] = { "/": "directory", "SKILL.md": sha256("previous role\n") };
    }
  }
  await Bun.write(
    `${root}/state/operator/owned-skills.json`,
    JSON.stringify({ version: 1, entries }),
    { createPath: true },
  );
  expect((await run(["--opencode", "--claude"])).code).toBe(0);
  for (const file of Object.keys(entries))
    expect(await Bun.file(`${file}/SKILL.md`).exists()).toBe(false);
  expect(await Bun.file(`${root}/home/.claude/skills/super-agent/SKILL.md`).exists()).toBe(true);
});

test.each(["{bad", '{"version":2,"entries":{}}'])(
  "an invalid ledger %s blocks writes and stays unchanged",
  async (text) => {
    await Bun.write(`${root}/state/operator/owned-skills.json`, text, { createPath: true });
    expect(await run(["--claude"])).toMatchObject({
      code: 1,
      output: { reason: "skills_ledger_invalid" },
    });
    expect(await Bun.file(`${root}/state/operator/owned-skills.json`).text()).toBe(text);
    expect(await Bun.file(`${root}/home/.claude/skills/adr/SKILL.md`).exists()).toBe(false);
  },
);

test("check mode follows complete skill links and leaves host folders and state unchanged", async () => {
  const source = Bun.fileURLToPath(new URL("../../../skills", import.meta.url));
  await cp(source, `${root}/package skills`, { recursive: true });
  await mkdir(`${root}/home/.claude`, { recursive: true });
  await symlink(`${root}/package skills`, `${root}/home/.claude/skills`);
  await writeClaudeHookSettings(`${root}/home`);
  await writeOpenCodePlugin(`${root}/config`);
  const link = await readlink(`${root}/home/.claude/skills`);
  expect(await run(["--claude", "--check"])).toMatchObject({
    code: 0,
    output: {
      reason: "skills_checked",
      data: { checkOnly: true, claudeHook: "already_installed" },
    },
  });
  expect(await readlink(`${root}/home/.claude/skills`)).toBe(link);
  expect(await Bun.file(`${root}/state/operator/owned-skills.json`).exists()).toBe(false);
  await Bun.write(`${root}/package skills/deep-modules/module-shape.md`, "changed asset\n");
  expect((await run(["--claude", "--check"])).code).toBe(4);
  expect(await Bun.file(`${root}/package skills/deep-modules/module-shape.md`).text()).toBe(
    "changed asset\n",
  );
  expect((await run(["--claude"])).code).toBe(4);
});

test("missing check-only contents create no host or state folders", async () => {
  expect(await run(["--opencode", "--claude", "--check"])).toMatchObject({
    code: 3,
    output: { reason: "skills_missing" },
  });
  expect(await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: root, dot: true }))).toEqual([
    "state/operator/operator.sqlite",
  ]);
});

test("a read-only skill folder is preserved and blocks the other host", async () => {
  await mkdir(`${root}/home/.claude/skills`, { recursive: true });
  await chmod(`${root}/home/.claude/skills`, 0o555);
  try {
    expect((await run(["--opencode", "--claude"])).code).toBe(4);
    expect(await Bun.file(`${root}/config/opencode/skills/adr/SKILL.md`).exists()).toBe(false);
  } finally {
    await chmod(`${root}/home/.claude/skills`, 0o755);
  }
});

test("simultaneous installs serialize and preserve complete contents", async () => {
  const results = await Promise.all([
    run(["--claude", "--opencode"]),
    run(["--claude", "--opencode"]),
  ]);
  expect(
    results.map((result) => result.code),
    JSON.stringify(results),
  ).toEqual([0, 0]);
  expect((await run(["--claude", "--opencode", "--check"])).code).toBe(0);
});

test("an install waits for the owned writer before judging its partial contents", async () => {
  expect((await run(["--claude"])).code).toBe(0);
  const file = `${root}/home/.claude/skills/super-agent/SKILL.md`;
  const complete = await Bun.file(file).text();
  const ledger = await Bun.file(`${root}/state/operator/owned-skills.json`).text();
  using writer = new Database(`${root}/state/operator/owned-skills-lock.sqlite`);
  writer.exec("BEGIN IMMEDIATE");
  await Bun.write(file, "A participating writer has not finished its copy.\n");
  try {
    const result = await run(["--claude"]);
    expect(result, JSON.stringify(result)).toMatchObject({
      code: 1,
      output: { reason: "skills_io_failed" },
    });
    expect(result.stderr).toContain("locked");
    expect(await Bun.file(file).text()).toBe("A participating writer has not finished its copy.\n");
    expect(await Bun.file(`${root}/state/operator/owned-skills.json`).text()).toBe(ledger);
  } finally {
    await Bun.write(file, complete);
    writer.exec("ROLLBACK");
  }
  expect((await run(["--claude"])).code).toBe(0);
}, 15000);

test.each(
  [["--claude", "--claude"], ["--unknown"], ["matt", "--claude"], ["--check"]].map((args) => ({
    args,
  })),
)("invalid flags %j have no effects", async ({ args }) => {
  expect((await run(args)).code).toBe(2);
  expect(await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: root, dot: true }))).toEqual([
    "state/operator/operator.sqlite",
  ]);
});
