import { failure, respond } from "./output.ts";
import { invalidArguments } from "./usage.ts";

/** `lint structure [--config path]`, with each flag at most once, or null for any other input. */
function structureArgs(args: string[]): { configPath?: string } | null {
  if (args[1] !== "structure") return null;
  const rest = args.slice(2).filter((flag) => flag !== "--json");
  if (rest.length === 0) return {};
  const [flag, configPath, ...extra] = rest;
  if (flag !== "--config" || configPath === undefined || extra.length > 0) return null;
  return configPath.startsWith("--") ? null : { configPath };
}

/**
 * Checks the module structure of the project in the working directory.
 * It reads only the project, so it runs on a device with no Operator state.
 * Returns false for arguments outside the `lint` group.
 */
export async function runLint(args: string[], json: boolean) {
  if (args[0] !== "lint") return false;
  const parsed = structureArgs(args);
  if (parsed === null || args.filter((flag) => flag === "--json").length > 1) {
    invalidArguments(json, args);
    return true;
  }
  // Only lint loads the plugin's checker. The release ships it under oxlint/, and its build points
  // this import there (ADR-0035).
  const { checkProjectStructure } = await import("../../../packages/deep-modules/src/structure.ts");
  const result = checkProjectStructure({ cwd: process.cwd(), ...parsed });
  if (result.status === "invalid")
    failure("lint_structure", "structure_config_invalid", result.detail, 2, json, {
      next: {
        command: "operator lint structure --config <path>",
        why: "Name an Oxlint configuration whose deep-modules settings parse.",
      },
    });
  else if (result.findings.length > 0)
    failure(
      "lint_structure",
      "structure_findings",
      `${result.findings.length} structure findings: ${result.findings.join("; ")}`,
      1,
      json,
      {
        next: {
          command: "operator lint structure",
          why: "Fix each finding as its linked guidance describes, then check again.",
        },
        state: { findings: result.findings },
      },
    );
  else
    respond({
      operation: "lint_structure",
      result: {
        tag: "Ok",
        value: {
          reason: "structure_clean",
          data: { findings: [] },
          next: { why: "The project structure has no findings." },
        },
      },
      exitCodes: {},
      // Stryker disable next-line StringLiteral: equivalent: a completed result never reports its defect reason
      defect: "lint_defect",
      json,
    });
  return true;
}
