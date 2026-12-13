// Write src/generated/operations.ts from the OpenAPI file. The build, the typecheck and the tests run it first.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { buildOperations, type Spec } from "./operations.js";
import { specPath } from "./spec-path.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outPath = resolve(root, "src/generated/operations.ts");

const spec = parse(readFileSync(specPath(root), "utf8")) as Spec;
const operations = buildOperations(spec);
const text = [
  "// Made by scripts/generate.ts from the OpenAPI file. Do not edit.",
  'import type { Operation } from "../operation.js";',
  "",
  "/** The dated API version of the OpenAPI file. The CLI sends it in the `Api-Version` header. */",
  `export const API_VERSION = ${JSON.stringify(spec.info.version)};`,
  "",
  "/** The public operations of the API. */",
  `export const OPERATIONS: readonly Operation[] = ${JSON.stringify(operations, null, 2)};`,
  "",
].join("\n");
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, text);
console.log(`Wrote ${operations.length} operations to src/generated/operations.ts.`);
