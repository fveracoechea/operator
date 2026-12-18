import { defineRule, type ESTree } from "@oxlint/plugins";
// Consumer paths use Node APIs so the distributed plugin needs no Bun runtime.
import path from "node:path";
import { normalizeProjectConfig, type ProjectConfig } from "./configuration.ts";
import { excluded, memberName, productionFile, resolveProjectImport } from "./project.ts";

const guidance = new URL("../docs/form-options-owner.md", import.meta.url).href;

const tanstackForm = /^@tanstack\/(?:[a-z]+-)?form(?:-core)?$/;

const formHooks = ["useForm", "useAppForm"];

/**
 * `form-options.ts` inside a module, or the folder's entry once the group has a second file.
 * A file directly in a module root belongs to no feature, so it opens no group.
 */
function groupEntry(filename: string, config: ProjectConfig): boolean {
  const file = path.basename(filename);
  const folder = path.basename(path.dirname(filename));
  return config.moduleRoots.some((root) => {
    const depth = path.relative(root, filename).split(path.sep).length;
    if (!filename.startsWith(`${root}${path.sep}`)) return false;
    if (/^form-options\.tsx?$/.test(file)) return depth >= 2;
    return config.objectEntries.includes(file) && folder === "form-options" && depth >= 3;
  });
}

/** Local names of TanStack Form's `formOptions`, its namespaces, and other packages' bindings. */
type FormImports = { locals: Set<string>; namespaces: Set<string>; foreign: Set<string> };

function formImports(program: ESTree.Program, filename: string, config: ProjectConfig) {
  const imports: FormImports = { locals: new Set(), namespaces: new Set(), foreign: new Set() };
  for (const statement of program.body) {
    if (statement.type !== "ImportDeclaration") continue;
    const source = String(statement.source.value);
    if (!tanstackForm.test(source)) {
      // A project file's useForm wraps TanStack Form. Another package's useForm does not.
      if (!resolveProjectImport(filename, source, config))
        for (const item of statement.specifiers) imports.foreign.add(item.local.name);
      continue;
    }
    for (const specifier of statement.specifiers) {
      if (specifier.type === "ImportNamespaceSpecifier")
        imports.namespaces.add(specifier.local.name);
      if (specifier.type === "ImportSpecifier" && importedName(specifier) === "formOptions")
        imports.locals.add(specifier.local.name);
    }
  }
  return imports;
}

function importedName(specifier: ESTree.ImportSpecifier): string {
  return specifier.imported.type === "Identifier"
    ? specifier.imported.name
    : String(specifier.imported.value);
}

function calleeName(callee: ESTree.Node): string | undefined {
  if (callee.type === "Identifier") return callee.name;
  return callee.type === "MemberExpression" ? memberName(callee) : undefined;
}

function formOptionsCall(callee: ESTree.Node, imports: FormImports): boolean {
  if (callee.type === "Identifier") return imports.locals.has(callee.name);
  return (
    callee.type === "MemberExpression" &&
    // Stryker disable next-line ConditionalExpression: equivalent: only an identifier has a name, so the namespace lookup alone refuses other objects; this check narrows the type
    callee.object.type === "Identifier" &&
    imports.namespaces.has(callee.object.name) &&
    memberName(callee) === "formOptions"
  );
}

function foreignHook(callee: ESTree.Node, imports: FormImports): boolean {
  const owner = callee.type === "MemberExpression" ? callee.object : callee;
  // Stryker disable next-line ConditionalExpression: equivalent: only an identifier has a name, so the foreign lookup alone refuses other owners; this check narrows the type
  if (owner.type !== "Identifier") return false;
  return imports.foreign.has(owner.name);
}

export const formOptionsOwnerRule = defineRule({
  meta: {
    schema: [],
    // Stryker disable next-line ObjectLiteral: no rule: Oxlint 1.93.0 prints the message, not docs.url, so the message carries the guidance link
    docs: { url: guidance },
    messages: {
      call: `Call TanStack Form's formOptions() only in the feature's form-options.ts, or form-options/main.ts once the group has a second file, and spread an entry such as Contact.formOptions.create() into the form. See ${guidance}.`,
      defaults: `Move these defaultValues into an entry of the feature's formOptions group, and spread that entry into {{hook}} beside onSubmit. See ${guidance}.`,
      configuration: `Invalid deep-modules configuration: {{detail}}. See ${guidance}.`,
    },
  },
  createOnce(context) {
    let imports: FormImports | undefined;
    return {
      Program(node) {
        imports = undefined;
        let config: ProjectConfig;
        try {
          config = normalizeProjectConfig(context.settings, context.cwd);
        } catch (error) {
          context.report({
            node,
            messageId: "configuration",
            // Stryker disable next-line StringLiteral: equivalent: configuration parsing throws only Error values
            data: { detail: error instanceof Error ? error.message : "Invalid settings" },
          });
          return;
        }
        if (excluded(context.filename, config) || !productionFile(context.filename)) return;
        if (!groupEntry(context.filename, config))
          imports = formImports(node, context.filename, config);
      },
      CallExpression(node) {
        if (!imports) return;
        if (formOptionsCall(node.callee, imports)) {
          context.report({ node, messageId: "call" });
          return;
        }
        const hook = calleeName(node.callee);
        const [options] = node.arguments;
        if (
          !hook ||
          !formHooks.includes(hook) ||
          foreignHook(node.callee, imports) ||
          options?.type !== "ObjectExpression"
        )
          return;
        for (const property of options.properties)
          if (property.type === "Property" && memberName(property) === "defaultValues")
            context.report({ node: property, messageId: "defaults", data: { hook } });
      },
    };
  },
});
