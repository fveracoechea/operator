// The compiled checker runs under Node as well as Bun, wherever the plugin loads.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { z } from "zod";
import { normalizeProjectConfig, type ProjectConfig } from "./configuration.ts";
import { contains, discoverOwners, excluded, ownerOf, productionFile } from "./project.ts";

const guidance = new URL("../docs/structure.md", import.meta.url).href;

function besideTest(entry: string, files: Set<string>): boolean {
  const extension = path.extname(entry);
  const stem = entry.slice(0, -extension.length);
  return [...files].some((file) => {
    if (!file.startsWith(`${stem}.`) || !file.endsWith(`.test${extension}`)) return false;
    const testStem = file.slice(0, -`.test${extension}`.length);
    return ![...files].some((other) => {
      if (!productionFile(other) || !other.endsWith(extension)) return false;
      const otherStem = other.slice(0, -extension.length);
      return (
        otherStem.length > stem.length &&
        (testStem === otherStem || testStem.startsWith(`${otherStem}.`))
      );
    });
  });
}

export function checkStructure(config: ProjectConfig): string[] {
  const errors: string[] = [];
  const owners = discoverOwners(config);
  function report(filename: string, message: string) {
    errors.push(
      `${path.relative(config.projectRoot, filename)}: ${message} [deep-modules/structure] ${guidance}`,
    );
  }

  function visit(directory: string) {
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      const filename = path.join(directory, item.name);
      if (item.name.startsWith(".") || item.name === "node_modules" || excluded(filename, config))
        continue;
      if (config.toolingRoots.some((root) => contains(root, filename))) continue;
      if (item.isDirectory()) visit(filename);
      if (
        !item.isFile() ||
        !productionFile(filename) ||
        item.name.endsWith(".config.ts") ||
        config.allowedFiles.includes(filename)
      )
        continue;
      if (config.libraryRoots.some((root) => contains(root, filename))) continue;
      if (ownerOf(filename, owners)) continue;
      report(
        filename,
        config.moduleRoots.some((root) => contains(root, filename))
          ? "production files must be inside a feature module"
          : "production TypeScript must live in a configured module, library or tooling location",
      );
    }
  }

  visit(config.projectRoot);
  for (const owner of owners) {
    const files = new Set(
      readdirSync(owner, { withFileTypes: true })
        .filter((file) => file.isFile() && !excluded(path.join(owner, file.name), config))
        .map((file) => file.name),
    );
    const entries = [...config.objectEntries, ...config.frameworkEntries].filter((entry) =>
      files.has(entry),
    );
    const behavior = [...files].filter(productionFile);
    const schemaOnly =
      behavior.length > 0 && behavior.every((file) => config.schemaEntries.includes(file));
    if (entries.length === 0 && !schemaOnly)
      errors.push(
        `${path.relative(config.projectRoot, path.join(owner, config.objectEntries[0] ?? "main.ts"))}: every module requires one public interface [deep-modules/structure] ${guidance}`,
      );
    for (const entry of entries) {
      if (!besideTest(entry, files))
        errors.push(
          `${path.relative(config.projectRoot, path.join(owner, entry.replace(/(\.tsx?)$/, ".test$1")))}: entry ${entry} requires a corresponding behavior beside-test [deep-modules/structure] ${guidance}`,
        );
    }
  }
  return errors.toSorted();
}

const consumerConfiguration = z.object({
  settings: z.record(z.string(), z.json()).default({}),
  extends: z.array(z.string()).default([]),
});

function readSettings(
  filename: string,
  seen = new Set<string>(),
): ReturnType<typeof consumerConfiguration.parse>["settings"] {
  if (seen.has(filename)) return z.never({ error: "configuration cycle" }).parse(null);
  const next = new Set([...seen, filename]);
  const input = consumerConfiguration.parse(JSON.parse(readFileSync(filename, "utf8")));
  const settings: ReturnType<typeof consumerConfiguration.parse>["settings"] = {};
  for (const extension of input.extends) {
    const inherited = extension.startsWith(".")
      ? path.resolve(path.dirname(filename), extension)
      : createRequire(filename).resolve(extension);
    Object.assign(settings, readSettings(inherited, next));
  }
  return { ...settings, ...input.settings };
}

export type StructureCheckInput = {
  /** The project root the configured locations are relative to. */
  cwd: string;
  /** An Oxlint configuration that must exist. Without one, `.oxlintrc.json` is read when present. */
  configPath?: string;
};

export type StructureCheckResult =
  | { status: "checked"; findings: string[] }
  | { status: "invalid"; detail: string };

/** Checks one project's module structure with the `deep-modules` settings its Oxlint configuration names. */
export function checkProjectStructure(input: StructureCheckInput): StructureCheckResult {
  try {
    const configPath = path.resolve(input.cwd, input.configPath ?? ".oxlintrc.json");
    const settings =
      input.configPath === undefined && !statSync(configPath, { throwIfNoEntry: false })
        ? {}
        : readSettings(configPath);
    return {
      status: "checked",
      findings: checkStructure(normalizeProjectConfig(settings, input.cwd)),
    };
  } catch (error) {
    // Reading and parsing the configuration throw only errors, so anything else is a defect.
    // Stryker disable next-line ConditionalExpression, BooleanLiteral: equivalent: no reachable throw is a non-Error value
    if (!(error instanceof Error))
      // oxlint-disable-next-line unthrown/no-throw -- Only configuration failures are modeled here. Preserve unexpected defects.
      throw error;
    return { status: "invalid", detail: `${error.message} ${guidance}` };
  }
}
