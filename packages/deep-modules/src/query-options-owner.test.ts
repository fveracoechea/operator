import { expect, test } from "bun:test";
import { lintProject } from "../../../tools/oxlint/check.ts";

const check = lintProject();
const policy = JSON.stringify({
  categories: { correctness: "off" },
  jsPlugins: [{ name: "deep-modules", specifier: "./packages/deep-modules/src/index.ts" }],
  rules: { "deep-modules/query-options-owner": "error" },
});
const group =
  "export const queryOptions = { findOne() {} }; export const mutationOptions = { publish() {} };";
const files = {
  ".oxlintrc.json": policy,
  "src/modules/movie/query-options.ts": group,
  "src/modules/movie/query-options.tsx": group,
  "src/modules/movie/query-options/main.ts": group,
  "src/modules/movie/query-options/keys.ts": group,
  "src/modules/movie/mutation-options.ts": group,
  "src/modules/movie/reads/options.ts": group,
  "src/modules/movie/media/main.ts": `${group} export const Media = { queryOptions, mutationOptions };`,
  "src/modules/catalog/main.ts": group,
};

test("the interface object takes its groups from the file or folder form of its own query-options group", async () => {
  for (const source of [
    `import { queryOptions, mutationOptions } from "./query-options";
export const Movie = { queryOptions, mutationOptions };`,
    `import { queryOptions, mutationOptions } from "./query-options.ts";
export const Movie = { queryOptions, mutationOptions };`,
    `import { queryOptions, mutationOptions } from "./query-options/main.ts";
export const Movie = { queryOptions, mutationOptions };`,
    `import * as options from "./query-options";
export const Movie = { queryOptions: options.queryOptions, mutationOptions: options.mutationOptions };`,
    `import { queryOptions as reads, mutationOptions as writes } from "./query-options";
const q = (reads as object)!; const m = writes satisfies object;
const publicInterface = ({ queryOptions: q, mutationOptions: m } as const);
export { publicInterface as Movie };`,
    `import { queryOptions } from "./query-options";
export const Movie = { queryOptions };`,
    `import { queryOptions, mutationOptions } from "./query-options";
const groups = { queryOptions, mutationOptions };
export const Movie = { queryOptions: groups.queryOptions, mutationOptions: groups.mutationOptions };`,
    `import * as options from "./query-options";
const alias = options;
export const Movie = { queryOptions: alias.queryOptions, mutationOptions: options["mutationOptions"] };`,
  ]) {
    const result = await check(source, { path: "src/modules/movie/main.ts", files });
    expect(result.codes).toEqual([]);
    expect(result.exitCode).toBe(0);
  }
});

test("a TSX group file and a configured object entry name the group too", async () => {
  const configured = JSON.stringify({
    categories: { correctness: "off" },
    jsPlugins: [{ name: "deep-modules", specifier: "./packages/deep-modules/src/index.ts" }],
    rules: { "deep-modules/query-options-owner": "error" },
    settings: {
      "deep-modules": {
        projectRoot: "web",
        moduleRoots: ["features"],
        aliases: { "@app": "." },
        objectEntries: ["interface.tsx"],
      },
    },
  });
  for (const [specifier, rejected] of [
    ["./query-options/interface", false],
    ["@app/features/movie/query-options/interface.tsx", false],
    ["@cinema/app/features/movie/query-options/interface", false],
    ["./query-options", false],
    ["./query-options/main", true],
    ["./options/interface", true],
  ] as const) {
    const result = await check(
      `import { queryOptions } from "${specifier}";
export const Movie = { queryOptions };`,
      {
        path: "web/features/movie/interface.tsx",
        files: {
          ".oxlintrc.json": configured,
          "web/package.json": '{"name":"@cinema/app"}',
          "web/features/movie/query-options.tsx": group,
          "web/features/movie/query-options/interface.tsx": group,
          "web/features/movie/query-options/main.ts": group,
          "web/features/movie/options/interface.tsx": group,
        },
      },
    );
    expect(result.codes).toEqual(rejected ? ["deep-modules(query-options-owner)"] : []);
  }
});

test("an inline object, a local alias of one, or any other file is reported for each group", async () => {
  for (const [source, findings] of [
    [
      "export const Movie = { queryOptions: { findOne() {} }, mutationOptions: { publish() {} } };",
      ["1 deep-modules(query-options-owner)", "1 deep-modules(query-options-owner)"],
    ],
    [
      `import { mutationOptions } from "./query-options";
const queryOptions = { findOne() {} };
export const Movie = { queryOptions, mutationOptions };`,
      ["4 deep-modules(query-options-owner)"],
    ],
    [
      `import { queryOptions } from "./query-options";
import { mutationOptions } from "./mutation-options";
export const Movie = { queryOptions, mutationOptions };`,
      ["5 deep-modules(query-options-owner)"],
    ],
    [
      `import { Media } from "./media/main";
export const Movie = { queryOptions: Media.queryOptions, mutationOptions: Media.mutationOptions };`,
      ["3 deep-modules(query-options-owner)", "3 deep-modules(query-options-owner)"],
    ],
    [
      `import { queryOptions } from "./reads/options";
export const Movie = { queryOptions };`,
      ["3 deep-modules(query-options-owner)"],
    ],
    [
      `import { queryOptions } from "./query-options/keys";
export const Movie = { queryOptions };`,
      ["3 deep-modules(query-options-owner)"],
    ],
    [
      `import { queryOptions } from "../catalog/main";
export const Movie = { queryOptions };`,
      ["3 deep-modules(query-options-owner)"],
    ],
    [
      `import { queryOptions } from "external-queries";
export const Movie = { queryOptions };`,
      ["3 deep-modules(query-options-owner)"],
    ],
    [
      `import * as options from "./query-options";
import * as commands from "./mutation-options";
const q = (options.queryOptions as object)!;
const m = (commands.mutationOptions satisfies object);
export const Movie = { queryOptions: q, mutationOptions: m };`,
      ["7 deep-modules(query-options-owner)"],
    ],
    ["export const Movie = { mutationOptions: {} };", ["1 deep-modules(query-options-owner)"]],
  ] as const) {
    const result = await check(source, { path: "src/modules/movie/main.ts", files });
    expect(result.findings.toSorted()).toEqual([...findings]);
    expect(result.exitCode).toBe(1);
  }
  const result = await check("export const Movie = { queryOptions: {} };", {
    path: "src/modules/movie/main.ts",
    files,
  });
  expect(result.stdout).toContain("Import queryOptions from the module's own query-options.ts");
  expect(result.stdout).toContain("docs/query-options-owner.md");
});

test("opaque values, overriding spreads, cycles and other property names are not guessed", async () => {
  for (const source of [
    "export const Movie = { queryOptions: buildReads(), mutationOptions: buildWrites() };",
    "const a = b; const b = a; export const Movie = { queryOptions: a, mutationOptions: b };",
    "const a = b.queryOptions; const b = a; export const Movie = { queryOptions: a, mutationOptions: b };",
    "export const Movie = { queryOptions: {}, mutationOptions: {}, ...opaque };",
    "export const Movie = { queryOptions: {}, [key]: {} };",
    "function build(queryOptions: object) { return { queryOptions }; } export const Movie = { queryOptions: build };",
    "export const Movie = { reads: {}, writes: {} };",
    `import * as options from "./query-options";
export const Movie = { queryOptions: options[key] };`,
    `import { queryOptions } from "./query-options";
const groups = { queryOptions: {}, ...opaque, queryOptions };
export const Movie = { queryOptions: groups.queryOptions };`,
  ]) {
    const result = await check(source, { path: "src/modules/movie/main.ts", files });
    expect(result.codes).toEqual([]);
  }
});

test("only top-level application entries are checked", async () => {
  for (const entry of [
    "src/modules/movie/media/main.ts",
    "src/modules/movie/query-options/main.ts",
    "src/modules/movie/main.test.ts",
    "src/lib/probe.ts",
  ]) {
    const result = await check("export const Movie = { queryOptions: {}, mutationOptions: {} };", {
      path: entry,
      files: { ".oxlintrc.json": policy },
    });
    expect(result.codes).toEqual([]);
  }
});

test("Movie composes selected capabilities through legal child entries", async () => {
  const result = await check(
    `import { Media } from "./media/main.ts";
import * as selectors from "./selectors.ts";
import { queryOptions, mutationOptions } from "./query-options.ts";
import * as UI from "./ui/main.ts";
export const MOVIE_TIMEOUT = 500;
export const Movie = {
  async play(id: string) { const video = await Media.find(id); return Media.play(video); },
  selectors, queryOptions, mutationOptions, UI,
};`,
    {
      path: "src/modules/movie/main.ts",
      files: {
        ".oxlintrc.json": JSON.stringify({
          categories: { correctness: "off" },
          jsPlugins: [{ name: "deep-modules", specifier: "./packages/deep-modules/src/index.ts" }],
          rules: {
            "deep-modules/module-interface": "error",
            "deep-modules/module-imports": "error",
            "deep-modules/query-options-owner": "error",
          },
        }),
        "src/modules/movie/query-options.ts": group,
        "src/modules/movie/media/main.ts":
          "export const Media = { async find(id: string) { return id; }, play(video: string) { return video; } };",
        "src/modules/movie/selectors.ts": "export function isReleased() { return true; }",
        "src/modules/movie/ui/main.ts": "export function Carousel() {}",
      },
    },
  );
  expect(result.codes).toEqual([]);
  expect(result.exitCode).toBe(0);
});

test("invalid shared configuration fails visibly through this rule", async () => {
  const result = await check("export const Movie = {};", {
    path: "src/modules/movie/main.ts",
    files: {
      ".oxlintrc.json": JSON.stringify({
        categories: { correctness: "off" },
        jsPlugins: [{ name: "deep-modules", specifier: "./packages/deep-modules/src/index.ts" }],
        rules: { "deep-modules/query-options-owner": "error" },
        settings: { "deep-modules": { moduleRoots: "invalid" } },
      }),
    },
  });
  expect(result.exitCode).toBe(1);
  expect(result.codes).toEqual(["deep-modules(query-options-owner)"]);
  expect(result.stdout).toContain("Invalid deep-modules configuration");
});
