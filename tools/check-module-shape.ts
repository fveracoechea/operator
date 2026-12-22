import { checkProjectStructure } from "../packages/deep-modules/src/structure.ts";

const result = checkProjectStructure({ cwd: process.cwd() });
if (result.status === "invalid") {
  console.error(`deep-modules/structure: ${result.detail}`);
  process.exitCode = 2;
} else {
  for (const finding of result.findings) console.error(finding);
  process.exitCode = result.findings.length === 0 ? 0 : 1;
}
