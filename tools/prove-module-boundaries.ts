// Bun has no recursive copy, directory removal, or temporary directory API, and no path
// manipulation API.
import { cp, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// Bun has no invariant assertion API outside its test runner.
import assert from "node:assert/strict";
import { z } from "zod";

const { join, resolve } = path;

type Violation = {
  name: string;
  files: Record<string, string>;
  cleanupPath: string;
  expectedDiagnostic: string;
  expectedLine?: number;
  check?: "lint" | "typecheck" | "format:check";
};

/** Everything `lint:modules` reads. The copy holds this and nothing else. */
const COPIED = [
  "src",
  ".oxlintrc.json",
  ".oxfmtrc.json",
  "tools",
  "packages",
  "package.json",
  "tsconfig.json",
  ...(await Array.fromAsync(new Bun.Glob("*.ts").scan({ onlyFiles: true }))),
];

/**
 * Builds the checkout this proof writes its deliberate violations into.
 * A violation left in the real checkout, even for a moment, is read by every other check that
 * runs beside this one, so the proof owns a copy outside the repository instead.
 */
async function makeCopy(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "operator-module-boundaries-"));
  await Promise.all(
    COPIED.map((entry) => cp(resolve(entry), join(root, entry), { recursive: true })),
  );
  // The checks resolve pinned tools through node_modules, so a link is enough
  // and 90 MB is not copied. Removing the copy unlinks it and leaves the real one alone.
  await symlink(resolve("node_modules"), join(root, "node_modules"));
  return root;
}

async function runBoundaryCheck(
  copyRoot: string,
  check = "lint:modules",
): Promise<{
  exitCode: number;
  stderr: string;
  stdout: string;
}> {
  const child = Bun.spawn(
    ["bun", "run", check, ...(check === "lint" ? ["--format", "json"] : [])],
    {
      cwd: copyRoot,
      stderr: "pipe",
      stdout: "pipe",
    },
  );
  const [exitCode, stderr, stdout] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
    new Response(child.stdout).text(),
  ]);
  return { exitCode, stderr, stdout };
}

function report(result: { stderr: string; stdout: string }): void {
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
}

async function requireCleanGraph(copyRoot: string, message: string): Promise<void> {
  const result = await runBoundaryCheck(copyRoot);
  if (result.exitCode !== 0) {
    report(result);
    assert.fail(message);
  }
}

const lintReport = z.object({
  diagnostics: z.array(
    z.object({
      code: z.string(),
      filename: z.string(),
      labels: z.array(z.object({ span: z.object({ line: z.number() }) })),
    }),
  ),
});

function parseLintReport(stdout: string) {
  try {
    return lintReport.parse(JSON.parse(stdout));
  } catch {
    return undefined;
  }
}

async function proveViolations(copyRoot: string, violations: Violation[]): Promise<void> {
  try {
    for (const violation of violations) {
      for (const [path, content] of Object.entries(violation.files)) {
        await Bun.write(join(copyRoot, path), content, { createPath: true });
      }
    }
    const check = violations[0]?.check;
    const result = await runBoundaryCheck(copyRoot, check);
    const diagnostics = `${result.stdout}\n${result.stderr}`;
    // One real lint command can qualify independent probes only when each finding
    // matches its own rule, file and line. Unrelated nonzero exits never qualify.
    const parsed = check === "lint" ? parseLintReport(result.stdout) : undefined;
    for (const violation of violations) {
      const rejected =
        check === "lint"
          ? parsed?.diagnostics.some(
              (diagnostic) =>
                diagnostic.code === violation.expectedDiagnostic &&
                Object.hasOwn(violation.files, diagnostic.filename) &&
                diagnostic.labels.some(
                  (label) => label.span.line === (violation.expectedLine ?? 1),
                ),
            )
          : diagnostics.includes(violation.expectedDiagnostic);
      if (result.exitCode === 0 || !rejected) {
        report(result);
        assert.fail(`${violation.name} was not rejected`);
      }
    }
  } finally {
    for (const violation of violations)
      await rm(join(copyRoot, violation.cleanupPath), { force: true, recursive: true });
  }
}

const probeIdentity = crypto.randomUUID();
const violations: Violation[] = [
  {
    name: "private module import",
    files: {
      [`module-boundary-probe-${probeIdentity}.test.ts`]:
        'require("./src/modules/operator-cli/run.ts");\n',
    },
    cleanupPath: `module-boundary-probe-${probeIdentity}.test.ts`,
    expectedDiagnostic: "deep-modules(module-imports)",
    check: "lint",
  },
  {
    name: "root configuration private type import",
    files: {
      [`module-boundary-probe-${probeIdentity}.config.ts`]:
        'export type Private = typeof import("./src/modules/operator-cli/run.ts");\n',
    },
    cleanupPath: `module-boundary-probe-${probeIdentity}.config.ts`,
    expectedDiagnostic: "deep-modules(module-imports)",
    check: "lint",
  },
  {
    name: "outside access to a nested entry",
    files: {
      [`src/modules/module-boundary-probe-nested-${probeIdentity}/child/grandchild/main.ts`]:
        "export function run() {}\n",
      [`src/modules/module-boundary-probe-nested-${probeIdentity}/main.ts`]:
        'import "./child/grandchild/main.ts";\nexport const NestedProbe = { run() {} };\n',
    },
    cleanupPath: `src/modules/module-boundary-probe-nested-${probeIdentity}`,
    expectedDiagnostic: "deep-modules(module-imports)",
    check: "lint",
  },
  {
    name: "missing module interface",
    files: {
      [`src/modules/module-boundary-probe-missing-${probeIdentity}/private.ts`]: "export {};\n",
    },
    cleanupPath: `src/modules/module-boundary-probe-missing-${probeIdentity}`,
    expectedDiagnostic: "every module requires one public interface",
  },
  {
    name: "missing module entry test",
    files: {
      [`src/modules/module-boundary-probe-entry-test-${probeIdentity}/main.ts`]:
        "export const EntryTest = { run() {} };\n",
    },
    cleanupPath: `src/modules/module-boundary-probe-entry-test-${probeIdentity}`,
    expectedDiagnostic: "requires a corresponding behavior beside-test",
  },
  {
    name: "missing nested interface",
    files: {
      [`src/modules/module-boundary-probe-child-${probeIdentity}/main.ts`]:
        "export const ChildProbe = { run() {} };\n",
      [`src/modules/module-boundary-probe-child-${probeIdentity}/main.test.ts`]: "export {};\n",
      [`src/modules/module-boundary-probe-child-${probeIdentity}/child/private.tsx`]:
        "export {};\n",
    },
    cleanupPath: `src/modules/module-boundary-probe-child-${probeIdentity}`,
    expectedDiagnostic: "child/main.ts: every module requires one public interface",
  },
  {
    name: "standalone application operation",
    files: {
      [`src/modules/module-boundary-probe-data-${probeIdentity}/main.ts`]:
        "export const DataInterface = () => true;\n",
    },
    cleanupPath: `src/modules/module-boundary-probe-data-${probeIdentity}`,
    expectedDiagnostic: "deep-modules(module-interface)",
    check: "lint",
  },
  {
    name: "multiple application interfaces",
    files: {
      [`src/modules/module-boundary-probe-barrel-${probeIdentity}/main.ts`]:
        "export const BarrelInterface = { run() {} };\nexport const Other = { stop() {} };\n",
      [`src/modules/module-boundary-probe-barrel-${probeIdentity}/helper.ts`]:
        "export function helper() {}\n",
    },
    cleanupPath: `src/modules/module-boundary-probe-barrel-${probeIdentity}`,
    expectedDiagnostic: "deep-modules(module-interface)",
    check: "lint",
  },
  {
    name: "flat production module file",
    files: {
      [`src/modules/module-boundary-probe-${probeIdentity}.ts`]: "export {};\n",
    },
    cleanupPath: `src/modules/module-boundary-probe-${probeIdentity}.ts`,
    expectedDiagnostic: "production files must be inside a feature module",
  },
  {
    name: "production code outside modules",
    files: {
      [`module-boundary-probe-${probeIdentity}.ts`]: "export {};\n",
    },
    cleanupPath: `module-boundary-probe-${probeIdentity}.ts`,
    expectedDiagnostic: "production TypeScript must live",
  },
  {
    name: "lib importing a module interface",
    files: {
      [`src/lib/module-boundary-probe-interface-${probeIdentity}.ts`]:
        'export { OperatorCli } from "../modules/operator-cli/main.ts";\n',
    },
    cleanupPath: `src/lib/module-boundary-probe-interface-${probeIdentity}.ts`,
    expectedDiagnostic: "deep-modules(lib-imports)",
    check: "lint",
  },
  {
    name: "lib importing private module code",
    files: {
      [`src/lib/module-boundary-probe-private-${probeIdentity}.ts`]:
        'const run = import("../modules/operator-cli/run.ts");\n',
    },
    cleanupPath: `src/lib/module-boundary-probe-private-${probeIdentity}.ts`,
    expectedDiagnostic: "deep-modules(lib-imports)",
    check: "lint",
  },
  {
    name: "lib requiring application code",
    files: {
      [`src/lib/module-boundary-probe-require-${probeIdentity}.ts`]: 'require("../cli.ts");\n',
    },
    cleanupPath: `src/lib/module-boundary-probe-require-${probeIdentity}.ts`,
    expectedDiagnostic: "deep-modules(lib-imports)",
    check: "lint",
  },
  {
    name: "module dependency cycle",
    files: {
      [`src/modules/module-boundary-probe-cycle-${probeIdentity}/main.ts`]:
        'import "./worker.ts";\nexport const CycleProbe = { run() {} };\n',
      [`src/modules/module-boundary-probe-cycle-${probeIdentity}/worker.ts`]:
        'import "./main.ts";\n',
    },
    cleanupPath: `src/modules/module-boundary-probe-cycle-${probeIdentity}`,
    expectedDiagnostic: "import(no-cycle)",
    check: "lint",
  },
  {
    name: "module importing another module's private code",
    files: {
      [`src/modules/module-boundary-probe-private-${probeIdentity}/main.ts`]:
        'import "../operator-cli/run.ts";\nexport const PrivateProbe = { run() {} };\n',
    },
    cleanupPath: `src/modules/module-boundary-probe-private-${probeIdentity}`,
    expectedDiagnostic: "deep-modules(module-imports)",
    check: "lint",
  },
  {
    name: "lib dependency cycle",
    files: {
      [`src/lib/module-boundary-probe-cycle-${probeIdentity}/a.ts`]: 'import "./b.ts";\n',
      [`src/lib/module-boundary-probe-cycle-${probeIdentity}/b.ts`]: 'import "./a.ts";\n',
    },
    cleanupPath: `src/lib/module-boundary-probe-cycle-${probeIdentity}`,
    expectedDiagnostic: "import(no-cycle)",
    check: "lint",
  },
  {
    name: "lib importing an application type",
    files: {
      [`src/lib/module-boundary-probe-type-${probeIdentity}.ts`]:
        'export type App = typeof import("../modules/operator-cli/main.ts");\n',
    },
    cleanupPath: `src/lib/module-boundary-probe-type-${probeIdentity}.ts`,
    expectedDiagnostic: "deep-modules(lib-imports)",
    check: "lint",
  },
  {
    name: "lib using an import-equals application reference",
    files: {
      [`src/lib/module-boundary-probe-equals-${probeIdentity}.ts`]:
        'import App = require("../modules/operator-cli/main.ts");\n',
    },
    cleanupPath: `src/lib/module-boundary-probe-equals-${probeIdentity}.ts`,
    expectedDiagnostic: "deep-modules(lib-imports)",
    check: "lint",
  },
  {
    name: "parent test mocking a private implementation",
    files: {
      [`src/modules/module-boundary-probe-mock-${probeIdentity}/main.test.ts`]:
        'import { mock } from "bun:test";\nawait mock.module("../operator-cli/run.ts", () => ({}));\n',
    },
    cleanupPath: `src/modules/module-boundary-probe-mock-${probeIdentity}`,
    expectedDiagnostic: "deep-modules(public-collaborator-mocks)",
    expectedLine: 2,
    check: "lint",
  },
  {
    name: "parent-local query and mutation groups",
    files: {
      [`src/modules/module-boundary-probe-query-${probeIdentity}/main.ts`]:
        "export const QueryProbe = { queryOptions: { find() {} }, mutationOptions: { save() {} } };\n",
    },
    cleanupPath: `src/modules/module-boundary-probe-query-${probeIdentity}`,
    expectedDiagnostic: "deep-modules(query-options-owner)",
    check: "lint",
  },
  {
    name: "explicit async selector",
    files: {
      [`src/modules/module-boundary-probe-selector-${probeIdentity}/main.ts`]:
        "export const SelectorProbe = { selectors: { async isReleased() { return true; } } };\n",
    },
    cleanupPath: `src/modules/module-boundary-probe-selector-${probeIdentity}`,
    expectedDiagnostic: "deep-modules(synchronous-selectors)",
    check: "lint",
  },
  {
    name: "lib type error",
    files: {
      [`src/lib/type-probe-${probeIdentity}.ts`]: 'export const count: number = "wrong";\n',
    },
    cleanupPath: `src/lib/type-probe-${probeIdentity}.ts`,
    expectedDiagnostic: "is not assignable to type 'number'",
    check: "typecheck",
  },
  {
    name: "lib formatting error",
    files: { [`src/lib/format-probe-${probeIdentity}.ts`]: "export const count=1;\n" },
    cleanupPath: `src/lib/format-probe-${probeIdentity}.ts`,
    expectedDiagnostic: `src/lib/format-probe-${probeIdentity}.ts`,
    check: "format:check",
  },
  {
    name: "lib lint error",
    files: {
      [`src/lib/lint-probe-${probeIdentity}.ts`]: 'export const item = Reflect.get({}, "value");\n',
    },
    cleanupPath: `src/lib/lint-probe-${probeIdentity}.ts`,
    expectedDiagnostic: "anti-slop(no-reflect-get)",
    check: "lint",
  },
];

const copyRoot = await makeCopy();
try {
  await requireCleanGraph(copyRoot, "The clean module graph did not pass");
  const valid = `src/lib/module-boundary-probe-valid-${probeIdentity}`;
  // Bun.write creates the missing parent directories.
  await Bun.write(join(copyRoot, `${valid}/value.ts`), "export function value() { return 1; }\n");
  await Bun.write(
    join(copyRoot, `${valid}/consumer.ts`),
    'import { value } from "./value.ts";\n\nexport function twice() { return value() * 2; }\n',
  );
  const validModule = `src/modules/module-boundary-probe-valid-${probeIdentity}`;
  await Bun.write(
    join(copyRoot, `${validModule}/main.ts`),
    `import { value } from "../../${valid.slice(4)}/value.ts";\n\nexport const ValidProbe = { run() { return value(); } };\n`,
  );
  await Bun.write(
    join(copyRoot, `${validModule}/main.test.ts`),
    `import { expect, test } from "bun:test";\nimport { ValidProbe } from "./main.ts";\n\ntest("returns the library value", () => { expect(ValidProbe.run()).toBe(1); });\n`,
  );
  const formatted = await runBoundaryCheck(copyRoot, "format");
  assert.equal(formatted.exitCode, 0, "Could not format valid module and lib examples");
  await requireCleanGraph(copyRoot, "Focused lib imports and named exports did not pass");
  for (const check of ["lint", "typecheck", "format:check"]) {
    const result = await runBoundaryCheck(copyRoot, check);
    if (result.exitCode !== 0) report(result);
    assert.equal(result.exitCode, 0, `Valid module-to-lib import failed ${check}`);
  }
  await rm(join(copyRoot, validModule), { recursive: true });
  await rm(join(copyRoot, valid), { recursive: true });
  await proveViolations(
    copyRoot,
    violations.filter((violation) => violation.check === "lint"),
  );
  for (const violation of violations.filter((violation) => violation.check !== "lint"))
    await proveViolations(copyRoot, [violation]);
  await requireCleanGraph(copyRoot, "The restored module graph did not pass");
  for (const check of ["lint", "typecheck", "format:check"]) {
    const result = await runBoundaryCheck(copyRoot, check);
    if (result.exitCode !== 0) report(result);
    assert.equal(result.exitCode, 0, `The restored project did not pass ${check}`);
  }
} finally {
  await rm(copyRoot, { force: true, recursive: true });
}

console.log(
  `module boundaries: clean -> rejected ${violations.length} deliberate violations -> clean`,
);
