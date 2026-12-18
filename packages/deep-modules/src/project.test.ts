import { afterAll, expect, test } from "bun:test";
import { parseExpression } from "@babel/parser";
// Portable analysis uses real disposable consumer files.
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { normalizeProjectConfig } from "./configuration.ts";
import {
  applicationEntry,
  contains,
  discoverOwners,
  excluded,
  memberName,
  ownerOf,
  privateImport,
  productionFile,
  resolveProjectImport,
  unwrapExpression,
} from "./project.ts";
import { astNode } from "./selector-values.ts";

const root = await mkdtemp(path.join(tmpdir(), "deep-module-project-"));
afterAll(() => rm(root, { recursive: true }));
const config = normalizeProjectConfig(
  {
    "deep-modules": {
      moduleRoots: ["features"],
      libraryRoots: ["features/movie/utils"],
      aliases: { "@app": "." },
      exclusions: ["features/movie/resources", "features/movie/generated"],
    },
  },
  root,
);
const files = [
  "features/movie/main.ts",
  "features/movie/private.ts",
  "features/movie/player/implementation.tsx",
  "features/movie/player/child/work.ts",
  "features/movie/selectors/main.ts",
  "features/movie/selectors/cast.ts",
  "features/movie/schemas.ts",
  "features/movie/errors.ts",
  "features/movie/query-options.ts",
  "features/movie/form-options/main.tsx",
  "features/movie/form-options/edit.ts",
  "features/movie/ui/main.tsx",
  "features/movie/ui/forms/edit.tsx",
  "features/tv/query-options.tsx",
  "features/tv/ui/main.tsx",
  "features/movie/resources/asset.ts",
  "features/movie/generated/client.ts",
  "features/movie/tests/setup.test.ts",
  "features/movie/types/types.d.ts",
  "features/movie/utils/math.ts",
];
for (const file of files) await Bun.write(path.join(root, file), "export {};");
await Bun.write(path.join(root, "package.json"), '{"name":"@studio/cinema"}');

test("shared expression unwrapping handles chained TypeScript, parenthesized and optional-chain syntax", () => {
  for (const text of [
    "(((play as unknown)!) satisfies object)",
    "(<unknown>play)",
    "(operations?.play)",
  ]) {
    const parsed: unknown = parseExpression(text, {
      plugins: ["typescript", "estree"],
      createParenthesizedExpressions: true,
    });
    expect(astNode(parsed)).toBe(true);
    if (!astNode(parsed)) return;
    const value = unwrapExpression(parsed);
    expect(value.type).toBe(text.includes("operations") ? "MemberExpression" : "Identifier");
  }
});

test("static member names distinguish literal keys from computed provenance", () => {
  for (const [text, expected] of [
    ["operations.play", "play"],
    ['operations["play"]', "play"],
    ["operations[0]", "0"],
    ["operations[key]", undefined],
    ["({ play() {} })", "play"],
    ['({ ["play"]: 1 })', "play"],
    ["({ [key]: 1 })", undefined],
  ] as const) {
    const parsed: unknown = parseExpression(text, { plugins: ["typescript", "estree"] });
    expect(astNode(parsed)).toBe(true);
    if (!astNode(parsed)) return;
    const member = parsed.type === "ObjectExpression" ? parsed.properties[0] : parsed;
    expect(member?.type === "MemberExpression" || member?.type === "Property").toBe(true);
    if (member?.type !== "MemberExpression" && member?.type !== "Property") return;
    expect(memberName(member)).toBe(expected);
  }
});

test("application entry classification shares exclusions, library precedence and direct entry conventions", () => {
  const configured = normalizeProjectConfig(
    {
      "deep-modules": {
        moduleRoots: ["features"],
        libraryRoots: ["features/utils"],
        objectEntries: ["interface.ts", "main.tsx"],
        exclusions: ["features/generated"],
      },
    },
    root,
  );
  for (const [filename, expected] of [
    ["features/movie/interface.ts", true],
    ["features/movie/main.tsx", true],
    ["features/movie/main.ts", false],
    ["features/movie/child/interface.ts", false],
    ["features/utils/interface.ts", false],
    ["features/generated/interface.ts", false],
    ["features/generated-copy/interface.ts", true],
    ["features/interface.ts", false],
    ["outside/interface.ts", false],
  ] as const)
    expect(applicationEntry(path.join(root, filename), configured)).toBe(expected);
});

test("discovers production owners without entries, omitting declarations, tests and excluded assets", () => {
  const owners = discoverOwners(config);
  expect([...owners].map((owner) => path.relative(root, owner)).sort()).toEqual([
    "features/movie",
    "features/movie/form-options",
    "features/movie/player",
    "features/movie/player/child",
    "features/movie/selectors",
    "features/movie/ui",
    "features/movie/ui/forms",
    "features/tv",
    "features/tv/ui",
  ]);
  expect(ownerOf(path.join(root, "features/movie/player/new.test.ts"), owners)).toBe(
    path.join(root, "features/movie/player"),
  );
  expect(ownerOf(path.join(root, "probe.config.ts"), owners)).toBeUndefined();
  expect(productionFile("types.d.ts")).toBe(false);
  expect(productionFile("main.scenario.test.ts")).toBe(false);
  expect(productionFile("main.tsx")).toBe(true);
  expect(contains("/app", "/application/file.ts")).toBe(false);
  expect(contains("/app", "/app")).toBe(true);
  expect(excluded(path.join(root, "features/movie/resources/image.ts"), config)).toBe(true);
});

test("relative, alias and package-self paths resolve the same explicit or omitted TS/TSX file", () => {
  const importer = path.join(root, "features/tv/main.ts");
  for (const specifier of [
    "../movie/player/implementation",
    "../movie/player/implementation.tsx",
    "../movie/player/implementation.jsx",
    "@app/features/movie/player/implementation",
    "@studio/cinema/features/movie/player/implementation.tsx",
  ]) {
    expect(resolveProjectImport(importer, specifier, config)).toBe(
      path.join(root, "features/movie/player/implementation.tsx"),
    );
  }
  expect(resolveProjectImport(importer, "external-package", config)).toBeUndefined();
});

test("privacy distinguishes parents, siblings, ancestors, outsiders and missing-entry children", () => {
  const owners = discoverOwners(config);
  function rejected(from: string, to: string) {
    return privateImport(path.join(root, from), path.join(root, to), config, owners);
  }

  expect(rejected("features/movie/private.ts", "features/movie/player/implementation.tsx")).toBe(
    true,
  );
  expect(rejected("features/movie/player/use.ts", "features/movie/player/implementation.tsx")).toBe(
    false,
  );
  expect(rejected("features/movie/player/use.ts", "features/movie/schemas.ts")).toBe(false);
  expect(rejected("features/movie/player/use.ts", "features/movie/main.ts")).toBe(true);
  expect(rejected("features/movie/player/use.ts", "features/movie/private.ts")).toBe(true);
  expect(rejected("features/movie/player/use.ts", "features/movie/selectors/main.ts")).toBe(false);
  expect(rejected("features/movie/player/child/use.ts", "features/movie/selectors/main.ts")).toBe(
    false,
  );
  expect(rejected("features/movie/player/child/use.ts", "features/movie/player/main.ts")).toBe(
    true,
  );
  expect(rejected("probe.config.ts", "features/movie/selectors/main.ts")).toBe(true);
  expect(rejected("probe.config.ts", "features/movie/main.ts")).toBe(false);
  expect(rejected("probe.config.ts", "features/movie/$functions.ts")).toBe(false);
  expect(rejected("probe.config.ts", "features/movie/schemas.ts")).toBe(false);
  expect(rejected("features/movie/player/use.ts", "features/movie/$functions.ts")).toBe(true);
  expect(rejected("probe.config.ts", "features/movie/resources/asset.ts")).toBe(false);
  expect(rejected("probe.config.ts", "features/movie/utils/math.ts")).toBe(false);
});

test("a sub-module reads its ancestors' errors, and the feature's own files read its group files", () => {
  const owners = discoverOwners(config);
  function rejected(from: string, to: string) {
    return privateImport(path.join(root, from), path.join(root, to), config, owners);
  }

  expect(rejected("features/movie/player/use.ts", "features/movie/errors.ts")).toBe(false);
  expect(rejected("features/movie/player/child/use.ts", "features/movie/errors.ts")).toBe(false);
  expect(rejected("features/tv/main.ts", "features/movie/errors.ts")).toBe(true);
  for (const group of [
    "features/movie/query-options.ts",
    "features/movie/form-options/main.tsx",
    "features/movie/selectors/main.ts",
  ]) {
    expect(rejected("features/movie/ui/main.tsx", group)).toBe(false);
    expect(rejected("features/movie/ui/forms/edit.tsx", group)).toBe(false);
    expect(rejected("features/movie/player/child/work.ts", group)).toBe(false);
    expect(rejected("features/tv/main.ts", group)).toBe(true);
    expect(rejected("probe.config.ts", group)).toBe(true);
  }
  expect(rejected("features/tv/ui/main.tsx", "features/tv/query-options.tsx")).toBe(false);
  expect(rejected("features/movie/ui/main.tsx", "features/tv/query-options.tsx")).toBe(true);
  expect(rejected("features/movie/ui/main.tsx", "features/movie/form-options/edit.ts")).toBe(true);
  expect(rejected("features/movie/ui/main.tsx", "features/movie/selectors/cast.ts")).toBe(true);
  expect(rejected("features/movie/ui/main.tsx", "features/movie/private.ts")).toBe(true);
  expect(rejected("features/movie/ui/forms/edit.tsx", "features/movie/ui/main.tsx")).toBe(true);
  expect(rejected("features/movie/ui/main.tsx", "features/movie/player/implementation.tsx")).toBe(
    true,
  );
});

test("does not follow directory aliases or loop forever on cyclic file resolution", async () => {
  await symlink("cycle.ts", path.join(root, "features/movie/cycle.ts"));
  await symlink(".", path.join(root, "features/movie/loop"));
  expect(
    resolveProjectImport(path.join(root, "features/movie/main.ts"), "./cycle.ts", config),
  ).toBe(path.join(root, "features/movie/cycle.ts"));
  expect([...discoverOwners(config)]).not.toContain(path.join(root, "features/movie/loop"));
});
