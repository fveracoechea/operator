import { defineRule, type ESTree, type SourceCode } from "@oxlint/plugins";
// Consumer paths use Node APIs so the distributed plugin needs no Bun runtime.
import path from "node:path";
import { normalizeProjectConfig, type ProjectConfig } from "./configuration.ts";
import {
  applicationEntry,
  bindingOf,
  memberName,
  resolveLocalValue,
  resolveProjectImport,
} from "./project.ts";

const guidance = new URL("../docs/query-options-owner.md", import.meta.url).href;

const groupNames = ["queryOptions", "mutationOptions"];

/** The groups an object exposes by name. A spread or computed key hides every earlier one. */
function exposedGroups(object: ESTree.ObjectExpression): Map<string, ESTree.Node> {
  const groups = new Map<string, ESTree.Node>();
  for (const item of object.properties) {
    const name = item.type === "Property" ? memberName(item) : undefined;
    // Stryker disable next-line ConditionalExpression: equivalent: a spread has no name, so the name check alone clears the groups; this check narrows the type
    if (item.type !== "Property" || name === undefined) groups.clear();
    else groups.set(name, item.value);
  }
  return groups;
}

function importedFrom(
  source: SourceCode,
  node: ESTree.Node,
  filename: string,
  config: ProjectConfig,
): string | undefined {
  for (const definition of bindingOf(source, node)?.defs ?? []) {
    const specifier = definition.node;
    if (
      (specifier.type === "ImportSpecifier" ||
        specifier.type === "ImportNamespaceSpecifier" ||
        specifier.type === "ImportDefaultSpecifier") &&
      specifier.parent.type === "ImportDeclaration"
    ) {
      const from = String(specifier.parent.source.value);
      // A package import is another file too, so it names itself rather than resolving.
      return resolveProjectImport(filename, from, config) ?? from;
    }
  }
  return undefined;
}

/**
 * The file an exposed group's value comes from, the entry itself for an inline object,
 * or undefined when static analysis cannot tell.
 */
function provenance(
  source: SourceCode,
  input: ESTree.Node,
  filename: string,
  config: ProjectConfig,
  seen = new Set<ESTree.Node>(),
): string | undefined {
  const node = resolveLocalValue(source, input);
  if (seen.has(node)) return undefined;
  seen.add(node);
  if (node.type === "ObjectExpression") return filename;
  if (node.type === "Identifier") return importedFrom(source, node, filename, config);
  if (node.type !== "MemberExpression") return undefined;
  const name = memberName(node);
  if (name === undefined) return undefined;
  const object = resolveLocalValue(source, node.object);
  if (object.type !== "ObjectExpression") return provenance(source, object, filename, config, seen);
  const value = exposedGroups(object).get(name);
  return value ? provenance(source, value, filename, config, seen) : undefined;
}

/** `query-options.ts` beside the entry, or the folder's entry once the group has a second file. */
function ownGroup(target: string, entry: string, config: ProjectConfig): boolean {
  const folder = path.join(path.dirname(entry), "query-options");
  return [
    `${folder}.ts`,
    `${folder}.tsx`,
    ...config.objectEntries.map((name) => path.join(folder, name)),
  ].includes(target);
}

function interfaceValues(program: ESTree.Program): ESTree.Node[] {
  const values: ESTree.Node[] = [];
  for (const statement of program.body) {
    if (statement.type !== "ExportNamedDeclaration" || statement.exportKind === "type") continue;
    if (statement.declaration?.type === "VariableDeclaration")
      for (const declaration of statement.declaration.declarations)
        if (declaration.init) values.push(declaration.init);
    if (!statement.source)
      for (const specifier of statement.specifiers)
        if (specifier.exportKind !== "type") values.push(specifier.local);
  }
  return values;
}

export const queryOptionsOwnerRule = defineRule({
  meta: {
    schema: [],
    docs: { url: guidance },
    messages: {
      ownership: `Import {{group}} from the module's own query-options.ts, or query-options/main.ts once the group has a second file, so one group owns the keys, the cache policy and the invalidation. See ${guidance}.`,
      configuration: `Invalid deep-modules configuration: {{detail}}. See ${guidance}.`,
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        let config: ProjectConfig;
        try {
          config = normalizeProjectConfig(context.settings, context.cwd);
        } catch (error) {
          context.report({
            node,
            messageId: "configuration",
            data: { detail: error instanceof Error ? error.message : "Invalid settings" },
          });
          return;
        }
        if (!applicationEntry(context.filename, config)) return;
        for (const value of interfaceValues(node)) {
          const object = resolveLocalValue(context.sourceCode, value);
          if (object.type !== "ObjectExpression") continue;
          for (const [group, exposed] of exposedGroups(object)) {
            if (!groupNames.includes(group)) continue;
            const origin = provenance(context.sourceCode, exposed, context.filename, config);
            if (origin !== undefined && !ownGroup(origin, context.filename, config))
              context.report({ node: exposed, messageId: "ownership", data: { group } });
          }
        }
      },
    };
  },
});
