// Bun has no directory creation, removal, or path manipulation API.
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
// Bun has no invariant assertion API outside its test runner.
import assert from "node:assert/strict";
import { z } from "zod";
import {
  identifyArtifact,
  RELEASE_MANIFEST_PATH,
  scanFiles,
  SETTINGS_SCHEMA_PATH,
  HERDR_PLUGIN_PATH,
  OPENCODE_PLUGIN_PATH,
} from "./inventory.ts";
import { rewriteSpecifiers } from "./specifiers.ts";
import { DeviceSettings } from "../device-settings/main.ts";

const ENTRY_POINT = "src/cli.ts";
const { dirname, relative, resolve } = path;
const README_SOURCE = "docs/jsr/README.md";

/** The transpiler refuses a shebang, so the executable line travels beside the source it leads. */
function splitShebang(text: string): { shebang: string; body: string } {
  const end = text.startsWith("#!") ? text.indexOf("\n") + 1 : 0;
  return { shebang: text.slice(0, end), body: text.slice(end) };
}

/** The transpiler drops JSDoc, so restore the public entry point's comments in shipped JS. */
export function documentEntryPoint(source: string, compiled: string): string {
  const docs = [...source.matchAll(/\/\*\*[\s\S]*?\*\//g)];
  const moduleDoc = docs.find((match) => match[0].includes("@module"))?.[0];
  const mainDoc = docs.find((match) =>
    source.slice(match.index + match[0].length).startsWith("\nexport async function main("),
  )?.[0];
  assert(
    moduleDoc && mainDoc && compiled.includes("export async function main("),
    "The CLI entry point must document its module and main function.",
  );
  return `${moduleDoc}\n${compiled.replace("export async function main(", `${mainDoc}\nexport async function main(`)}`;
}

const SKILLS_DIRECTORY = "skills";

/**
 * The deep-modules Oxlint plugin ships whole under `oxlint/`, compiled by its own build config, so
 * a consumer loads the same output the repository lints with. The CLI imports the plugin's source,
 * and the build points that import at the shipped plugin instead of copying it (ADR-0035).
 */
const PLUGIN_SOURCE = "packages/deep-modules";
const PLUGIN_ARTIFACT = "oxlint";
const PLUGIN_FILES = ["recommended.json", "README.md"];

/** The source module a relative specifier names from one source file. */
function resolveSpecifier(from: string, specifier: string): string {
  return path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
}

/** The artifact path a source file under `src/` ships as, keeping its extension. */
function shippedPath(source: string): string {
  // Stryker disable next-line Regex: equivalent: every source path starts with its only src/ segment
  return source.replace(/^src\//, "");
}

/**
 * Points each relative specifier that names the plugin's source at the compiled plugin, relative
 * to where the importing file ships. Every other specifier stays as written.
 */
export function shipPluginImports(text: string, from: string): string {
  return text.replaceAll(
    /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(["'])(\.[^"']*)\2/g,
    (match, lead: string, quote: string, specifier: string) => {
      const target = resolveSpecifier(from, specifier);
      if (!target.startsWith(`${PLUGIN_SOURCE}/src/`)) return match;
      const compiled = `${PLUGIN_ARTIFACT}/dist/${target.slice(`${PLUGIN_SOURCE}/src/`.length)}`;
      const shipped = path.posix.relative(
        path.posix.dirname(shippedPath(from)),
        compiled.replace(/\.ts$/, ".js"),
      );
      return `${lead}${quote}${shipped.startsWith(".") ? shipped : `./${shipped}`}${quote}`;
    },
  );
}

/** The fields of the source manifest a release carries forward into what it publishes. */
const sourceManifestSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  license: z.string().min(1),
  engines: z.object({ bun: z.string().min(1) }),
  dependencies: z.record(z.string(), z.string()),
});

type SourceManifest = z.infer<typeof sourceManifestSchema>;

async function readSourceManifest(sourceRoot: string): Promise<SourceManifest> {
  return sourceManifestSchema.parse(await Bun.file(`${sourceRoot}/package.json`).json());
}

/**
 * The files the command entry point actually reaches.
 * Following the imports ships exactly what the release runs, so a test double or a fixture that
 * only a test imports never becomes part of a published version.
 */
async function reachableSources(sourceRoot: string): Promise<string[]> {
  const transpiler = new Bun.Transpiler({ loader: "ts" });
  const reached = new Set<string>();
  const pending = [ENTRY_POINT];

  while (pending.length > 0) {
    const path = pending.pop();
    if (path === undefined || reached.has(path)) {
      continue;
    }
    reached.add(path);

    const source = splitShebang(await Bun.file(`${sourceRoot}/${path}`).text()).body;
    for (const found of transpiler.scanImports(source)) {
      if (!found.path.startsWith(".") || !found.path.endsWith(".ts")) {
        continue;
      }
      const reachedPath = relative(
        sourceRoot,
        resolve(dirname(`${sourceRoot}/${path}`), found.path),
      );
      // The plugin ships from its own build, so its sources are never transpiled as the CLI's.
      if (!reachedPath.startsWith(`${PLUGIN_SOURCE}/`)) pending.push(reachedPath);
    }
  }

  return [...reached].toSorted();
}

async function runTypeScript(
  sourceRoot: string,
  args: string[],
): Promise<{ status: "emitted" } | { status: "failed"; detail: string }> {
  // Stryker disable next-line ObjectLiteral: equivalent: the tests run from the source root they build, and stdout pipes by default
  const child = Bun.spawn(["bunx", "--bun", "--no-install", "tsc", ...args], {
    cwd: sourceRoot,
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stderr, stdout] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
    new Response(child.stdout).text(),
  ]);
  if (exitCode === 0) return { status: "emitted" };
  // Stryker disable next-line StringLiteral: equivalent: callers branch on "emitted", and buildArtifact names the failed part
  return { status: "failed", detail: `${stdout}${stderr}`.trim() };
}

async function writeDeclarations(request: {
  sourceRoot: string;
  artifactRoot: string;
  sources: string[];
}): Promise<{ status: "emitted" } | { status: "failed"; detail: string }> {
  const configPath = `${request.artifactRoot}.tsconfig.json`;
  // The CLI's sources reach the plugin's, so the whole checkout is the root, and only the
  // declarations of the CLI's own files move into the artifact.
  const outDir = `${request.artifactRoot}.declarations`;
  await Bun.write(
    configPath,
    `${JSON.stringify({
      compilerOptions: {
        allowImportingTsExtensions: true,
        declaration: true,
        emitDeclarationOnly: true,
        module: "ESNext",
        moduleResolution: "Bundler",
        target: "ESNext",
        strict: true,
        skipLibCheck: true,
        types: ["bun"],
        typeRoots: [`${request.sourceRoot}/node_modules/@types`],
        rootDir: request.sourceRoot,
        outDir,
      },
      files: request.sources.map((path) => `${request.sourceRoot}/${path}`),
    })}\n`,
  );

  try {
    const emitted = await runTypeScript(request.sourceRoot, ["-p", configPath]);
    if (emitted.status !== "emitted") return emitted;

    // The declarations name their neighbours by the source extension, so they are rewritten too.
    // No shipped declaration names the plugin's types, which the release tests check.
    for (const path of await scanFiles(`${outDir}/src`)) {
      const text = await Bun.file(`${outDir}/src/${path}`).text();
      await Bun.write(`${request.artifactRoot}/${path}`, rewriteSpecifiers(text));
    }
    return { status: "emitted" };
  } finally {
    await rm(configPath, { force: true });
    // Stryker disable next-line BooleanLiteral: equivalent: the compiler writes its output folder even when it reports errors
    await rm(outDir, { force: true, recursive: true });
  }
}

/** Compiles the plugin with its own build config and ships it with its guidance and config. */
async function writePlugin(sourceRoot: string, artifactRoot: string) {
  const plugin = `${sourceRoot}/${PLUGIN_SOURCE}`;
  const compiled = await runTypeScript(sourceRoot, [
    "-p",
    `${plugin}/tsconfig.build.json`,
    "--outDir",
    `${artifactRoot}/${PLUGIN_ARTIFACT}/dist`,
  ]);
  if (compiled.status !== "emitted") return compiled;
  // The compiler rewrites the plugin's JavaScript specifiers but leaves its declarations' alone,
  // and the same rewrite leaves the JavaScript unchanged.
  for (const path of await scanFiles(`${artifactRoot}/${PLUGIN_ARTIFACT}/dist`)) {
    const file = `${artifactRoot}/${PLUGIN_ARTIFACT}/dist/${path}`;
    await Bun.write(file, rewriteSpecifiers(await Bun.file(file).text()));
  }
  // Each diagnostic links its rule's guide beside the compiled rules, so the guides ship too.
  const target = `${artifactRoot}/${PLUGIN_ARTIFACT}`;
  for (const path of await scanFiles(`${plugin}/docs`))
    await Bun.write(`${target}/docs/${path}`, Bun.file(`${plugin}/docs/${path}`));
  for (const file of PLUGIN_FILES)
    await Bun.write(`${target}/${file}`, Bun.file(`${plugin}/${file}`));
  return compiled;
}

function packageManifest(source: SourceManifest): string {
  return `${JSON.stringify(
    {
      name: source.name,
      version: source.version,
      license: source.license,
      type: "module",
      bin: { operator: "./cli.js" },
      exports: {
        ".": { types: "./cli.d.ts", default: "./cli.js" },
        "./cli": { types: "./cli.d.ts", default: "./cli.js" },
        "./oxlint": {
          types: `./${PLUGIN_ARTIFACT}/dist/index.d.ts`,
          default: `./${PLUGIN_ARTIFACT}/dist/index.js`,
        },
        "./oxlint/configuration": {
          types: `./${PLUGIN_ARTIFACT}/dist/configuration.d.ts`,
          default: `./${PLUGIN_ARTIFACT}/dist/configuration.js`,
        },
        "./package.json": "./package.json",
      },
      engines: source.engines,
      dependencies: source.dependencies,
    },
    null,
    2,
  )}\n`;
}

/**
 * The configuration the registry reads.
 * The registry generates the published package manifest from this file, so every package the
 * shipped code reaches is named here at its exact version. A dependency named only in the
 * package manifest beside it would be absent from a published copy.
 */
function jsrManifest(source: SourceManifest): string {
  const imports = Object.fromEntries(
    Object.entries(source.dependencies).map(([name, version]) => [name, `npm:${name}@${version}`]),
  );

  return `${JSON.stringify(
    {
      name: source.name,
      version: source.version,
      license: source.license,
      // The registry accepts only modules as exports. The plugin's config and guides ship as files.
      exports: {
        "./cli": "./cli.js",
        "./oxlint": `./${PLUGIN_ARTIFACT}/dist/index.js`,
        "./oxlint/configuration": `./${PLUGIN_ARTIFACT}/dist/configuration.js`,
      },
      imports,
    },
    null,
    2,
  )}\n`;
}

/**
 * Writes one release artifact from one checkout.
 * It holds runnable ESM, declarations, complete owned skills, the settings schema, the Herdr
 * plugin manifest, the OpenCode plugin, the deep-modules Oxlint plugin, and the fixed database
 * migrations.
 */
export async function buildArtifact(request: {
  sourceRoot: string;
  artifactRoot: string;
  commit: string;
  now?: string;
}) {
  const sourceRoot = request.sourceRoot.replace(/\/$/, "");
  const artifactRoot = request.artifactRoot.replace(/\/$/, "");
  await rm(artifactRoot, { force: true, recursive: true });
  await mkdir(artifactRoot, { recursive: true });

  const source = await readSourceManifest(sourceRoot);
  const sources = await reachableSources(sourceRoot);
  const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });

  for (const path of sources) {
    const { shebang, body } = splitShebang(await Bun.file(`${sourceRoot}/${path}`).text());
    const compiled = rewriteSpecifiers(shipPluginImports(transpiler.transformSync(body), path));
    await Bun.write(
      // Stryker disable next-line Regex: equivalent: a reachable source path holds .ts only as its extension
      `${artifactRoot}/${shippedPath(path).replace(/\.ts$/, ".js")}`,
      `${shebang}${path === ENTRY_POINT ? documentEntryPoint(body, compiled) : compiled}`,
      { createPath: true },
    );
  }

  const declarations = await writeDeclarations({ sourceRoot, artifactRoot, sources });
  if (declarations.status !== "emitted") {
    return { status: "declaration-failed" as const, detail: declarations.detail };
  }
  const plugin = await writePlugin(sourceRoot, artifactRoot);
  if (plugin.status !== "emitted") {
    return { status: "plugin-failed" as const, detail: plugin.detail };
  }

  for (const path of await scanFiles(`${sourceRoot}/${SKILLS_DIRECTORY}`)) {
    if (path.endsWith(".test.ts")) continue;
    await Bun.write(
      `${artifactRoot}/${SKILLS_DIRECTORY}/${path}`,
      Bun.file(`${sourceRoot}/${SKILLS_DIRECTORY}/${path}`),
      { createPath: true },
    );
  }

  for (const file of await scanFiles(`${sourceRoot}/src/modules/device-state/migrations`)) {
    await Bun.write(
      `${artifactRoot}/modules/device-state/migrations/${file}`,
      Bun.file(`${sourceRoot}/src/modules/device-state/migrations/${file}`),
    );
  }

  // Nix and other read-only settings owners can name the schema the running release accepts.
  await Bun.write(`${artifactRoot}/${SETTINGS_SCHEMA_PATH}`, DeviceSettings.editorSchema());
  // Herdr links this manifest from device state, and its hooks call the global command.
  await Bun.write(
    `${artifactRoot}/${HERDR_PLUGIN_PATH}`,
    Bun.file(`${sourceRoot}/src/${HERDR_PLUGIN_PATH}`),
  );
  // OpenCode loads this file as written, so it ships untranspiled beside its module.
  await Bun.write(
    `${artifactRoot}/${OPENCODE_PLUGIN_PATH}`,
    Bun.file(`${sourceRoot}/src/${OPENCODE_PLUGIN_PATH}`),
  );
  await Bun.write(`${artifactRoot}/README.md`, Bun.file(`${sourceRoot}/${README_SOURCE}`));
  await Bun.write(`${artifactRoot}/package.json`, packageManifest(source));
  await Bun.write(`${artifactRoot}/jsr.json`, jsrManifest(source));

  // The identity covers every published byte. The record of it is written afterwards, so the
  // artifact it names is exactly what a consumer receives.
  const artifactIdentity = await identifyArtifact(artifactRoot);
  await Bun.write(
    `${artifactRoot}/${RELEASE_MANIFEST_PATH}`,
    `${JSON.stringify(
      {
        version: source.version,
        commit: request.commit,
        supportedBun: source.engines.bun,
        builtAt: request.now ?? new Date().toISOString(),
        artifactIdentity,
      },
      null,
      2,
    )}\n`,
  );

  return { status: "built" as const, artifactRoot, artifactIdentity, files: sources.length };
}
