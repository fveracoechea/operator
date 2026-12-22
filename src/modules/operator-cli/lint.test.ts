import { afterAll, expect, test } from "bun:test";
// Bun has no temporary-directory, directory-metadata, or recursive removal API.
import { lstat, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Environment } from "../environment/main.ts";
import { runLint } from "./lint.ts";

const cli = Bun.fileURLToPath(new URL("../../cli.ts", import.meta.url));
const roots: string[] = [];
afterAll(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

/** A consumer project on a device that never registered with Operator. */
async function consumer(files: Record<string, string>) {
  const root = await mkdtemp(path.join(tmpdir(), "operator-lint-cli-"));
  roots.push(root);
  for (const [name, content] of Object.entries(files))
    await Bun.write(path.join(root, "project", name), content, { createPath: true });
  async function run(args: string[]) {
    const child = Bun.spawn([process.execPath, cli, "lint", ...args], {
      cwd: path.join(root, "project"),
      env: Environment.child({
        HOME: `${root}/home`,
        XDG_CONFIG_HOME: `${root}/config`,
        XDG_STATE_HOME: `${root}/state`,
        BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
        HERDR_SOCKET_PATH: undefined,
        HERDR_PANE_ID: undefined,
      }),
      stdout: "pipe",
      stderr: "pipe",
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return { code, stdout, stderr };
  }

  return {
    root,
    run,
    write: (name: string, content: string) => Bun.write(path.join(root, "project", name), content),
  };
}

const movie = {
  "src/modules/movie/main.ts": "export const Movie = {};",
  "src/modules/movie/main.test.ts": "export {};",
};

test("lint structure checks a project with no device state and creates none", async () => {
  const project = await consumer(movie);

  const clean = await project.run(["structure", "--json"]);

  expect({ code: clean.code, stderr: clean.stderr }).toEqual({ code: 0, stderr: "" });
  expect(JSON.parse(clean.stdout)).toEqual({
    schemaVersion: 1,
    operation: "lint_structure",
    outcome: "completed",
    reason: "structure_clean",
    blockers: [],
    data: { findings: [] },
    next: { why: "The project structure has no findings." },
  });
  await expect(lstat(`${project.root}/state`)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(lstat(`${project.root}/config`)).rejects.toMatchObject({ code: "ENOENT" });
});

test("lint structure reports each finding with guidance that resolves, and exits 1", async () => {
  const project = await consumer({
    "src/modules/movie/main.ts": "export const Movie = {};",
    "stray.ts": "export {};",
  });

  const json = await project.run(["structure", "--json"]);

  expect(json.code).toBe(1);
  const output = JSON.parse(json.stdout) as {
    reason: string;
    next: unknown;
    state: { findings: string[] };
  };
  expect(output).toMatchObject({
    operation: "lint_structure",
    outcome: "refused",
    reason: "structure_findings",
    next: {
      command: "operator lint structure",
      why: "Fix each finding as its linked guidance describes, then check again.",
    },
  });
  const refusal = JSON.parse(json.stdout) as { blockers: { detail: string }[] };
  expect(refusal.blockers[0]?.detail).toBe(
    `2 structure findings: ${output.state.findings[0]}; ${output.state.findings[1]}`,
  );
  expect(output.state.findings.map((finding) => finding.split(" [")[0])).toEqual([
    "src/modules/movie/main.test.ts: entry main.ts requires a corresponding behavior beside-test",
    "stray.ts: production TypeScript must live in a configured module, library or tooling location",
  ]);
  const url = output.state.findings[0]?.match(/file:\/\/\S+\.md/)?.[0];
  expect(url).toEndWith("/docs/structure.md");
  if (url) expect(await Bun.file(new URL(url)).text()).toContain("deep-modules/structure");

  const text = await project.run(["structure"]);
  expect(text.code).toBe(1);
  expect(text.stdout).toBe("");
  const lines = text.stderr.trim().split("\n");
  expect(lines.length).toBeLessThanOrEqual(3);
  expect(lines[0]).toStartWith("operator: structure_findings: 2 structure findings: ");
  expect(lines[0]).toContain("stray.ts: production TypeScript must live");
  expect(lines[1]).toBe("next: operator lint structure");
});

test("lint structure reads an explicit configuration and refuses one it cannot read with exit 2", async () => {
  const project = await consumer({ ...movie, "launch.ts": "export {};" });
  await project.write(
    "custom.json",
    JSON.stringify({ settings: { "deep-modules": { allowedFiles: ["launch.ts"] } } }),
  );

  expect(await project.run(["structure", "--config", "custom.json", "--json"])).toMatchObject({
    code: 0,
    stderr: "",
  });

  const missing = await project.run(["structure", "--config", "missing.json", "--json"]);
  expect(missing.code).toBe(2);
  expect(JSON.parse(missing.stdout)).toMatchObject({
    operation: "lint_structure",
    outcome: "invalid",
    reason: "structure_config_invalid",
    next: {
      command: "operator lint structure --config <path>",
      why: "Name an Oxlint configuration whose deep-modules settings parse.",
    },
  });
  const refusal = JSON.parse(missing.stdout) as { blockers: { detail: string }[] };
  expect(refusal.blockers[0]?.detail).toContain("missing.json");
});

test.each([
  [["structure", "--config"]],
  [["structure", "--unknown"]],
  [["structure", "--config", "a.json", "--config", "b.json"]],
  [["structure", "--other", "a.json"]],
  [["structure", "--config", "--other"]],
  [["structure", "--json"]],
  [["imports"]],
  [[]],
])("lint %p is not a supported command and exits 2", async (args) => {
  const project = await consumer(movie);

  const result = await project.run([...args, "--json"]);

  expect(result.code).toBe(2);
  expect(JSON.parse(result.stdout)).toMatchObject({
    reason: "invalid_arguments",
    next: { command: "operator --help" },
  });
});

test("arguments outside the lint group are left to the other commands", async () => {
  expect(await runLint(["ready", "--json"], true)).toBe(false);
  expect(await runLint(["structure"], false)).toBe(false);
});
