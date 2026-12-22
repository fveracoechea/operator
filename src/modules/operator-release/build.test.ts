import { afterAll, beforeAll, expect, test } from "bun:test";
import { z } from "zod";
import { Environment } from "../environment/main.ts";
// Bun has no recursive directory removal or symlink API.
import { rm, symlink } from "node:fs/promises";
import { buildArtifact, documentEntryPoint, shipPluginImports } from "./build.ts";
import { jsrSchema, packageSchema, releaseSchema } from "./schemas-fixture.ts";

const root = `${Environment.read().TMPDIR ?? "/tmp"}/operator-build-${crypto.randomUUID()}`;
const sourceRoot = new URL("../../../", import.meta.url).pathname.replace(/\/$/, "");
let built: Awaited<ReturnType<typeof buildArtifact>>;

// One build serves every artifact test, because each build compiles the whole release.
beforeAll(async () => {
  built = await buildArtifact({
    sourceRoot,
    artifactRoot: root,
    commit: "a".repeat(40),
    now: "2026-10-24T00:00:00.000Z",
  });
}, 300_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

test("build follows runtime imports and excludes removed protocols and test fixtures", async () => {
  expect(built).toMatchObject({ status: "built" });
  const files = await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: root }));
  expect(files).toContain("modules/operator-release/manifest.js");
  expect(
    await Bun.file(`${root}/modules/device-state/migrations/0000_register_projects.sql`).text(),
  ).toBe(
    await Bun.file(
      `${sourceRoot}/src/modules/device-state/migrations/0000_register_projects.sql`,
    ).text(),
  );
  expect(files).toContain("modules/device-state/migrations/meta/_journal.json");
  for (const shipped of [
    "skills/worker-agent/SKILL.md",
    "modules/worker-dispatch/herdr-plugin.toml",
    "modules/opencode-plugin/plugin.ts",
  ])
    expect(await Bun.file(`${root}/${shipped}`).text()).toBe(
      await Bun.file(
        `${sourceRoot}/${shipped.startsWith("modules/") ? "src/" : ""}${shipped}`,
      ).text(),
    );
  expect(files).toContain("schemas/config.schema.json");
  expect(files).not.toContain("modules/release-publish/main.js");
  expect(
    files.some((file) => /crew-state|project-setup|release-install|\.test\.|fake-/.test(file)),
  ).toBe(false);
  expect(files.some((file) => file.startsWith("packages/"))).toBe(false);
  expect(releaseSchema.parse(await Bun.file(`${root}/release.json`).json()).builtAt).toBe(
    "2026-10-24T00:00:00.000Z",
  );
});

test("declares each shipped CLI module beside it, with no declaration of the plugin's source", async () => {
  const declarations = await Array.fromAsync(new Bun.Glob("**/*.d.ts").scan({ cwd: root }));
  for (const module of ["cli", "modules/operator-cli/main", "modules/operator-cli/lint"])
    expect(declarations).toContain(`${module}.d.ts`);
  expect(declarations.filter((file) => file.includes("deep-modules/"))).toEqual([]);
  expect(await Bun.file(`${root}/cli.d.ts`).text()).toContain("Run one CLI command");
  expect(await Bun.file(`${root}/modules/operator-cli/lint.d.ts`).text()).toContain(
    "export declare function runLint(",
  );
});

test("resolves every relative import of every shipped module to a shipped file", async () => {
  const transpiler = new Bun.Transpiler({ loader: "ts" });
  const unresolved: string[] = [];

  for await (const path of new Bun.Glob("**/*.{js,d.ts}").scan({ cwd: root })) {
    const text = await Bun.file(`${root}/${path}`).text();
    const body = text.startsWith("#!") ? text.slice(text.indexOf("\n") + 1) : text;
    const specifiers = path.endsWith(".d.ts")
      ? [...body.matchAll(/(?:from\s*|import\s*\(\s*)["'](\.[^"']*)["']/g)].map((m) => m[1] ?? "")
      : transpiler.scanImports(body).map((found) => found.path);
    for (const specifier of specifiers.filter((one) => one.startsWith("."))) {
      const target = new URL(specifier, `file://${root}/${path}`).pathname;
      // A type-only module ships as declarations alone, which its `.js` name resolves to.
      const shipped =
        (await Bun.file(target).exists()) ||
        (path.endsWith(".d.ts") && (await Bun.file(target.replace(/\.js$/, ".d.ts")).exists()));
      if (!target.startsWith(`${root}/`) || !shipped) unresolved.push(`${path}: ${specifier}`);
    }
  }

  expect(unresolved).toEqual([]);
  // The CLI's import of the plugin's source reaches the compiled plugin.
  expect(await Bun.file(`${root}/modules/operator-cli/lint.js`).text()).toContain(
    'import("../../oxlint/dist/structure.js")',
  );
  expect(await Bun.file(`${root}/oxlint/dist/structure.d.ts`).text()).toContain(
    'from "./configuration.js"',
  );
});

test("ships the deep-modules Oxlint plugin with its rule guidance and recommended configuration", async () => {
  const plugin = `${sourceRoot}/packages/deep-modules`;

  const manifest = packageSchema.parse(await Bun.file(`${root}/package.json`).json());
  expect(manifest.exports).toEqual({
    ".": { types: "./cli.d.ts", default: "./cli.js" },
    "./cli": { types: "./cli.d.ts", default: "./cli.js" },
    "./oxlint": { types: "./oxlint/dist/index.d.ts", default: "./oxlint/dist/index.js" },
    "./oxlint/configuration": {
      types: "./oxlint/dist/configuration.d.ts",
      default: "./oxlint/dist/configuration.js",
    },
    "./package.json": "./package.json",
  });
  expect(manifest.dependencies).toMatchObject({
    "@oxlint/plugins": "1.93.0",
    "@babel/parser": "8.1.2",
  });
  expect(jsrSchema.parse(await Bun.file(`${root}/jsr.json`).json()).exports).toEqual({
    "./cli": "./cli.js",
    "./oxlint": "./oxlint/dist/index.js",
    "./oxlint/configuration": "./oxlint/dist/configuration.js",
  });

  const recommended = z
    .object({
      jsPlugins: z.array(z.object({ name: z.string(), specifier: z.string() })),
      rules: z.record(z.string(), z.string()),
    })
    .parse(await Bun.file(`${root}/oxlint/recommended.json`).json());
  expect(recommended.jsPlugins).toEqual([
    { name: "deep-modules", specifier: "@fveracoechea/operator/oxlint" },
  ]);
  const guides = (await Array.fromAsync(new Bun.Glob("*.md").scan({ cwd: `${plugin}/docs` })))
    .map((file) => file.replace(/\.md$/, ""))
    .toSorted();
  expect(guides).toEqual(
    [
      ...Object.keys(recommended.rules).map((rule) => rule.replace("deep-modules/", "")),
      "structure",
    ].toSorted(),
  );
  for (const guide of guides)
    expect(await Bun.file(`${root}/oxlint/docs/${guide}.md`).text()).toBe(
      await Bun.file(`${plugin}/docs/${guide}.md`).text(),
    );
  expect(await Bun.file(`${root}/oxlint/README.md`).text()).toBe(
    await Bun.file(`${plugin}/README.md`).text(),
  );
  const compiled = await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: `${root}/oxlint/dist` }));
  const modules = compiled.filter((file) => file.endsWith(".js"));
  expect(modules).toContain("index.js");
  expect(modules).toContain("structure.js");
  expect(compiled.toSorted()).toEqual(
    modules.flatMap((file) => [file, file.replace(/\.js$/, ".d.ts")]).toSorted(),
  );
});

test("points an import of the plugin's source at the compiled plugin from where the importer ships", () => {
  const from = "src/modules/operator-cli/lint.ts";
  expect(
    shipPluginImports(
      [
        'import { a } from "../../../packages/deep-modules/src/structure.ts";',
        "export * from '../../../packages/deep-modules/src/nested/rule.js';",
        'const b = import("../../../packages/deep-modules/src/index.ts");',
        'import "../../../packages/deep-modules/src/setup.ts";',
        'import { c } from "./output.ts";',
        'import { d } from "../../../packages/deep-modules/docs/structure.md";',
        'import { e } from "../../../packages/other/src/x.ts";',
        'import { f } from "zod";',
        'import{g}from"../../../packages/deep-modules/src/g.ts";',
        'const h = import ( "../../../packages/deep-modules/src/h.ts");',
        'import"../../../packages/deep-modules/src/legacy.tsx/rule.ts";',
      ].join("\n"),
      from,
    ),
  ).toBe(
    [
      'import { a } from "../../oxlint/dist/structure.js";',
      "export * from '../../oxlint/dist/nested/rule.js';",
      'const b = import("../../oxlint/dist/index.js");',
      'import "../../oxlint/dist/setup.js";',
      'import { c } from "./output.ts";',
      'import { d } from "../../../packages/deep-modules/docs/structure.md";',
      'import { e } from "../../../packages/other/src/x.ts";',
      'import { f } from "zod";',
      'import{g}from"../../oxlint/dist/g.js";',
      'const h = import ( "../../oxlint/dist/h.js");',
      'import"../../oxlint/dist/legacy.tsx/rule.js";',
    ].join("\n"),
  );
  expect(
    shipPluginImports('import { a } from "../packages/deep-modules/src/a.ts";', "src/cli.ts"),
  ).toBe('import { a } from "./oxlint/dist/a.js";');
});

test("the shipped entry point keeps its module and main documentation", () => {
  const moduleDoc = "/**\n * The command.\n * @module\n */";
  const mainDoc = "/** Runs one command. */";
  const source = `${moduleDoc}\nimport { x } from "./x.ts";\n${mainDoc}\nexport async function main(args: string[]) {}\n`;
  const compiled = 'import { x } from "./x.js";\nexport async function main(args) {}\n';
  expect(documentEntryPoint(source, compiled)).toBe(
    `${moduleDoc}\nimport { x } from "./x.js";\n${mainDoc}\nexport async function main(args) {}\n`,
  );
  for (const [changedSource, changedCompiled] of [
    [source.replace("@module", "@other"), compiled],
    [source.replace(`${mainDoc}\n`, ""), compiled],
    [source, compiled.replace("export async function main(", "export function main(")],
  ])
    expect(() => documentEntryPoint(changedSource ?? "", changedCompiled ?? "")).toThrow(
      "The CLI entry point must document its module and main function.",
    );
});

/** A checkout with only an entry point and, optionally, a plugin, for builds that must fail. */
async function checkout(name: string, cli: string, plugin?: string) {
  const fake = `${root}.${name}`;
  await Bun.write(
    `${fake}/package.json`,
    JSON.stringify({
      name: "@fixture/operator",
      version: "1.0.0",
      license: "MIT",
      engines: { bun: ">=1" },
      dependencies: {},
    }),
  );
  await Bun.write(`${fake}/src/cli.ts`, `/**\n * Fixture.\n * @module\n */\n/** Runs. */\n${cli}`);
  if (plugin !== undefined) {
    await Bun.write(`${fake}/packages/deep-modules/src/index.ts`, plugin);
    await Bun.write(
      `${fake}/packages/deep-modules/tsconfig.build.json`,
      JSON.stringify({
        compilerOptions: { strict: true, declaration: true, rootDir: "src", types: [] },
        include: ["src/**/*.ts"],
      }),
    );
  }
  await symlink(`${sourceRoot}/node_modules`, `${fake}/node_modules`);
  return fake;
}

test.each([
  [
    "declaration",
    "export async function main(args: string[]) { const count: number = args; }\n",
    undefined,
  ],
  [
    "plugin",
    "export async function main(args: string[]) {}\n",
    "export const count: number = 'one';\n",
  ],
])(
  "a %s that does not compile fails the build with the compiler's report",
  async (part, cli, plugin) => {
    const fake = await checkout(part, cli, plugin);
    try {
      const failed = await buildArtifact({
        sourceRoot: fake,
        artifactRoot: `${fake}.artifact`,
        commit: "a".repeat(40),
      });
      expect(failed).toMatchObject({ status: `${part}-failed` });
      expect(failed.status !== "built" && failed.detail).toContain("error TS2322");
      // The compiler's report ends in a newline, and the result carries it without one.
      expect(failed.status !== "built" && failed.detail).not.toMatch(/\s$/);
    } finally {
      await rm(fake, { recursive: true, force: true });
      await rm(`${fake}.artifact`, { recursive: true, force: true });
    }
  },
  120_000,
);
