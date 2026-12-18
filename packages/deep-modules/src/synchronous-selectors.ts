import { defineRule, type ESTree } from "@oxlint/plugins";
// Consumer paths use Node APIs so the distributed plugin needs no Bun runtime.
import path from "node:path";
import { normalizeProjectConfig, type ProjectConfig } from "./configuration.ts";
import {
  contains,
  discoverOwners,
  excluded,
  memberName,
  ownerOf,
  productionFile,
} from "./project.ts";
import {
  selectorValues,
  walk,
  functionNode,
  type FunctionNode,
  type SelectorValue,
} from "./selector-values.ts";

const guidance = new URL("../docs/synchronous-selectors.md", import.meta.url).href;

function promiseName(name: ESTree.TSTypeReference["typeName"]): boolean {
  return (
    (name.type === "Identifier" && name.name === "Promise") ||
    (name.type === "TSQualifiedName" &&
      name.left.type === "Identifier" &&
      name.left.name === "globalThis" &&
      name.right.name === "Promise")
  );
}

function promiseReturn(node: ESTree.Node): boolean {
  if (node.type === "TSTypeReference") return promiseName(node.typeName);
  if (node.type === "TSTypeAnnotation") return promiseReturn(node.typeAnnotation);
  if (node.type === "TSParenthesizedType") return promiseReturn(node.typeAnnotation);
  if (node.type === "TSUnionType" || node.type === "TSIntersectionType")
    return node.types.some(promiseReturn);
  if (node.type === "TSFunctionType") return promiseReturn(node.returnType);
  if (node.type === "TSTypeLiteral") return node.members.some(promiseReturn);
  if (node.type === "TSPropertySignature")
    return node.typeAnnotation ? promiseReturn(node.typeAnnotation) : false;
  if (node.type === "TSMethodSignature")
    return node.returnType ? promiseReturn(node.returnType) : false;
  return false;
}

/**
 * `selectors.ts` inside a module, or any file below a `selectors/` folder there.
 * The caller has found the file's owner, so its folders reach a module root.
 */
function isSelectorFile(filename: string, config: ProjectConfig): boolean {
  const names = config.selectorSubmodules;
  const file = path.basename(filename);
  if (names.some((name) => [`${name}.ts`, `${name}.tsx`].includes(file))) return true;
  for (
    let folder = path.dirname(filename);
    !config.moduleRoots.includes(folder);
    folder = path.dirname(folder)
  )
    if (names.includes(path.basename(folder))) return true;
  return false;
}

export const synchronousSelectorsRule = defineRule({
  meta: {
    schema: [],
    docs: { url: guidance },
    messages: {
      asynchronous: `Selector implementations must be synchronous. Remove explicit async, await or Promise return contracts, including returned predicates and projections. See ${guidance}.`,
      wrapper: `A selector with no parameter that returns a function hides nothing. Take the data as the parameter, or a value that is not the data. See ${guidance}.`,
      configuration: `Invalid deep-modules configuration: {{detail}}. See ${guidance}.`,
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        try {
          const config = normalizeProjectConfig(context.settings, context.cwd);
          if (excluded(context.filename, config) || !productionFile(context.filename)) return;
          if (config.libraryRoots.some((root) => contains(root, context.filename))) return;
          const owner = ownerOf(context.filename, discoverOwners(config));
          if (!owner) return;
          const seen = new Set<ESTree.Node>();
          const wrapped = new Set<ESTree.Node>();
          // Whether inspecting a function, including what it returns, found asynchronous syntax.
          const asynchronous = new WeakMap<ESTree.Node, boolean>();
          let reports = 0;
          const values = selectorValues(context.sourceCode, context.filename, config);
          function report(location: ESTree.Node, messageId: "asynchronous" | "wrapper") {
            reports++;
            context.report({ node: location, messageId });
          }

          function currentNode(candidate: ESTree.Node): ESTree.Node | undefined {
            let root = candidate;
            while (root.parent) root = root.parent;
            return root === node ? candidate : undefined;
          }

          function reportAt(value: SelectorValue, fallback: ESTree.Node = node): ESTree.Node {
            return currentNode(value.node) ?? currentNode(fallback) ?? node;
          }

          function returned(target: FunctionNode): ESTree.Node[] {
            if (target.body.type !== "BlockStatement") return [target.body];
            // Stryker disable next-line ArrayDeclaration: equivalent: a placeholder string is never a function, an await or a Promise contract, so inspecting it reports nothing
            const found: ESTree.Node[] = [];
            walk(target.body, (child) => {
              if (functionNode(child)) return false;
              if (child.type === "ReturnStatement" && child.argument) found.push(child.argument);
              return true;
            });
            return found;
          }

          function inspectImplementation(value: SelectorValue, location: ESTree.Node) {
            const target = value.node;
            if (!functionNode(target)) return;
            const before = reports;
            // An await outside an async function does not parse, so the async check covers it.
            if (target.async || (target.returnType && promiseReturn(target.returnType)))
              report(location, "asynchronous");
            else
              for (const item of returned(target))
                inspectValue({ ...value, node: item }, location, false);
            asynchronous.set(target, reports > before);
          }

          /** A selector with no parameter that returns a function hides nothing. */
          function wrapper(value: SelectorValue): boolean {
            const target = value.node;
            if (!functionNode(target) || target.params.length > 0) return false;
            if (asynchronous.get(target) !== false) return false;
            return returned(target).some((item) =>
              values.resolve({ ...value, node: item }).some((found) => functionNode(found.node)),
            );
          }

          function inspectValue(input: SelectorValue, exposedAt?: ESTree.Node, exposed = true) {
            if (values.annotations(input).some(promiseReturn)) {
              report(reportAt(input, exposedAt), "asynchronous");
              return;
            }
            for (const value of values.resolve(input)) {
              const location = reportAt(value, exposedAt ?? input.node);
              if (!seen.has(value.node)) {
                seen.add(value.node);
                inspectResolved(value, location, exposed);
              }
              if (exposed && !wrapped.has(value.node) && wrapper(value)) {
                wrapped.add(value.node);
                report(location, "wrapper");
              }
            }
          }

          function inspectResolved(value: SelectorValue, location: ESTree.Node, exposed: boolean) {
            const target = value.node;
            // A namespace's exports. Any other value exports nothing.
            for (const item of values.exported(value)) inspectValue(item, location, exposed);
            if (target.type === "ObjectExpression") {
              for (const item of target.properties)
                if (item.type === "Property")
                  inspectValue({ ...value, node: item.value }, location, exposed);
            }
            const explicitContract = values.annotations(value).some(promiseReturn);
            if (target.type === "AwaitExpression" || explicitContract) {
              report(location, "asynchronous");
              asynchronous.set(target, true);
              return;
            }
            inspectImplementation(value, location);
          }

          const groups = new Set<ESTree.Node>();
          function inspectGroups(input: SelectorValue) {
            for (const value of values.resolve(input)) {
              if (groups.has(value.node)) continue;
              groups.add(value.node);
              if (value.node.type !== "ObjectExpression") continue;
              for (const property of value.node.properties) {
                if (property.type !== "Property") continue;
                const child = { ...value, node: property.value };
                if (memberName(property) === "selectors") inspectValue(child, input.node);
                else inspectGroups(child);
              }
            }
          }

          const selectorFile = isSelectorFile(context.filename, config);
          for (const item of values.exported({ node, filename: context.filename })) {
            if (selectorFile) inspectValue(item);
            inspectGroups(item);
          }
        } catch (error) {
          context.report({
            node,
            messageId: "configuration",
            data: { detail: error instanceof Error ? error.message : "Invalid settings" },
          });
        }
      },
    };
  },
});
