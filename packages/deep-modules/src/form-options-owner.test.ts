import { expect, test } from "bun:test";
import { lintProject } from "../../../tools/oxlint/check.ts";

const check = lintProject();
const policy = JSON.stringify({
  categories: { correctness: "off" },
  jsPlugins: [{ name: "deep-modules", specifier: "./packages/deep-modules/src/index.ts" }],
  rules: { "deep-modules/form-options-owner": "error" },
});
const group = `import { formOptions as tanstackFormOptions } from "@tanstack/react-form";
export const formOptions = { create() { return tanstackFormOptions({ defaultValues: { name: "" } }); } };`;
const files = { ".oxlintrc.json": policy, "src/lib/forms.ts": "export function useForm() {}" };

test("the form-options group of a feature or sub-module owns its formOptions calls", async () => {
  for (const [filename, rejected] of [
    ["src/modules/contacts/form-options.ts", false],
    ["src/modules/contacts/form-options.tsx", false],
    ["src/modules/contacts/form-options/main.ts", false],
    ["src/modules/contacts/media/form-options.ts", false],
    ["src/modules/contacts/form-options/edit.ts", true],
    ["src/modules/contacts/ui/main.tsx", true],
    ["src/modules/contacts/my-form-options.ts", true],
    ["src/modules/contacts/form-options.tsx.ts", true],
    ["src/modules/form-options/main.ts", true],
    ["src/modules/contacts/form-options/main.test.ts", false],
    ["src/modules/contacts/ui/create-form.tsx", true],
    ["src/modules/form-options.ts", true],
    ["src/lib/form-options.ts", true],
    ["src/routes/form-options.ts", true],
  ] as const) {
    const result = await check(group, { path: filename, files });
    expect(result.codes).toEqual(rejected ? ["deep-modules(form-options-owner)"] : []);
  }
});

test("a configured object entry names the group's folder entry, and excluded files pass", async () => {
  const configured = JSON.stringify({
    categories: { correctness: "off" },
    jsPlugins: [{ name: "deep-modules", specifier: "./packages/deep-modules/src/index.ts" }],
    rules: { "deep-modules/form-options-owner": "error" },
    settings: {
      "deep-modules": {
        moduleRoots: ["app", "features"],
        objectEntries: ["interface.tsx"],
        exclusions: ["features/contacts/generated"],
      },
    },
  });
  for (const [filename, rejected] of [
    ["features/contacts/form-options/interface.tsx", false],
    ["features/contacts/form-options.ts", false],
    ["app/contacts/form-options.ts", false],
    ["features/contacts/form-options/main.ts", true],
    ["src/modules/contacts/form-options.ts", true],
    ["features/contacts/generated/forms.ts", false],
  ] as const) {
    const result = await check(group, { path: filename, files: { ".oxlintrc.json": configured } });
    expect(result.codes).toEqual(rejected ? ["deep-modules(form-options-owner)"] : []);
  }
});

test("TanStack Form formOptions calls are found through renamed, namespace and package-variant imports", async () => {
  for (const [source, findings] of [
    [
      'import { formOptions } from "@tanstack/react-form";\nexport const options = formOptions({});',
      ["3 deep-modules(form-options-owner)"],
    ],
    [
      'import * as TanStackForm from "@tanstack/form-core";\nexport const options = TanStackForm.formOptions({});',
      ["3 deep-modules(form-options-owner)"],
    ],
    [
      'import * as TanStackForm from "@tanstack/form";\nexport const options = TanStackForm["formOptions"]({});',
      ["3 deep-modules(form-options-owner)"],
    ],
    [
      'import { formOptions as build } from "@tanstack/solid-form";\nexport const options = build({});',
      ["3 deep-modules(form-options-owner)"],
    ],
    [
      'import { formOptions } from "../form-options";\nexport const options = formOptions.create();',
      [],
    ],
    ['import { formOptions } from "other-forms";\nexport const options = formOptions({});', []],
    ['import * as Other from "other-forms";\nexport const options = Other.formOptions({});', []],
    [
      'import * as TanStackForm from "@tanstack/react-form";\nexport const options = TanStackForm.useForm;',
      [],
    ],
    ['import { useField } from "@tanstack/react-form";\nexport const options = useField({});', []],
    ["export const options = formOptions({});", []],
    [
      'import * as TanStackForm from "@tanstack/react-form";\nexport const options = TanStackForm[key]({});',
      [],
    ],
    [
      'import { "formOptions" as build } from "@tanstack/react-form";\nexport const options = build({});',
      ["3 deep-modules(form-options-owner)"],
    ],
    [
      'import { Form } from "@tanstack/react-form";\nexport const options = Form.formOptions({});',
      [],
    ],
    [
      'import { formOptions } from "vendor/@tanstack/form";\nexport const options = formOptions({});',
      [],
    ],
    [
      'import { formOptions } from "@tanstack/react-form-devtools";\nexport const options = formOptions({});',
      [],
    ],
    ["export const options = makeOptions()({});", []],
  ] as const) {
    const result = await check(source, { path: "src/modules/contacts/ui/form.tsx", files });
    expect(result.findings).toEqual([...findings]);
  }
});

test("inline defaultValues in useForm or useAppForm are reported, a spread group entry is not", async () => {
  for (const [source, findings] of [
    [
      'import { useForm } from "@tanstack/react-form";\nexport const form = useForm({ onSubmit, defaultValues: { email: "" } });',
      ["3 deep-modules(form-options-owner)"],
    ],
    [
      'export const form = Form.useAppForm({ "defaultValues": {}, onSubmit });',
      ["1 deep-modules(form-options-owner)"],
    ],
    [
      "export const form = useAppForm({ defaultValues: {} });",
      ["1 deep-modules(form-options-owner)"],
    ],
    [
      'import { useForm } from "../../../lib/forms";\nexport const form = useForm({ defaultValues: {} });',
      ["3 deep-modules(form-options-owner)"],
    ],
    ["export const form = Form.useAppForm({ ...Contact.formOptions.create(), onSubmit });", []],
    ["export const form = Form.useAppForm(options);", []],
    ["export const form = Form.useAppForm({ [key]: {}, onSubmit });", []],
    ["export const form = Form.useField({ defaultValues: {} });", []],
    ["export const form = useAppForm();", []],
    ["export const form = makeHook()({ defaultValues: {} });", []],
    [
      "export const form = forms.app.useAppForm({ defaultValues: {} });",
      ["1 deep-modules(form-options-owner)"],
    ],
    [
      'import { useForm } from "react-hook-form";\nexport const form = useForm({ defaultValues: {} });',
      [],
    ],
    [
      'import * as HookForm from "react-hook-form";\nexport const form = HookForm.useForm({ defaultValues: {} });',
      [],
    ],
  ] as const) {
    const result = await check(source, { path: "src/modules/contacts/ui/form.tsx", files });
    expect(result.findings).toEqual([...findings]);
  }
  const result = await check("export const form = useAppForm({ defaultValues: {} });", {
    path: "src/modules/contacts/ui/form.tsx",
    files,
  });
  expect(result.stdout).toContain("into useAppForm beside onSubmit");
  const call = await check(group, { path: "src/modules/contacts/ui/form.tsx", files });
  expect(call.stdout).toContain("formOptions() only in the feature's form-options.ts");
  expect(result.stdout).toContain("docs/form-options-owner.md");
});

test("a test file is not checked", async () => {
  const result = await check(
    'import { useForm, formOptions } from "@tanstack/react-form";\nexport const form = useForm({ ...formOptions({}), defaultValues: {} });',
    { path: "src/modules/contacts/ui/form.test.tsx", files },
  );
  expect(result.codes).toEqual([]);
});

test("invalid shared configuration fails visibly through this rule", async () => {
  const result = await check("export const value = 1;", {
    path: "src/modules/contacts/main.ts",
    files: {
      ".oxlintrc.json": JSON.stringify({
        categories: { correctness: "off" },
        jsPlugins: [{ name: "deep-modules", specifier: "./packages/deep-modules/src/index.ts" }],
        rules: { "deep-modules/form-options-owner": "error" },
        settings: { "deep-modules": { moduleRoots: "invalid" } },
      }),
    },
  });
  expect(result.codes).toEqual(["deep-modules(form-options-owner)"]);
  expect(result.stdout).toContain("Invalid deep-modules configuration");
  expect(result.stdout).toContain("moduleRoots");
});

test("the rule takes no options, so Oxlint refuses a configuration that passes some", async () => {
  const run = check("export const value = 1;", {
    path: "src/modules/contacts/main.ts",
    files: {
      ".oxlintrc.json": JSON.stringify({
        categories: { correctness: "off" },
        jsPlugins: [{ name: "deep-modules", specifier: "./packages/deep-modules/src/index.ts" }],
        rules: { "deep-modules/form-options-owner": ["error", {}] },
      }),
    },
  });
  // Oxlint prints its refusal instead of a JSON report.
  await expect(run).rejects.toThrow();
});
