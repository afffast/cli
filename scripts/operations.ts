// Make the operation list of the CLI from the OpenAPI file. scripts/generate.ts writes it to src/generated/.
import {
  commandName,
  type BodyMode,
  type Method,
  type Operation,
  type Param,
} from "../src/operation.js";

interface SpecParam {
  name: string;
  in: string;
  required?: boolean;
  description?: string;
}

interface SpecOperation {
  operationId?: string;
  summary?: string;
  tags?: string[];
  parameters?: SpecParam[];
  requestBody?: { required?: boolean };
  responses?: Record<string, { content?: Record<string, unknown> }>;
  "x-dashboard-only"?: boolean;
}

export interface Spec {
  info: { version: string };
  paths: Record<string, Partial<Record<string, SpecOperation>>>;
}

const METHODS: readonly Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/** The first sentence of a text, so the help stays short. */
export function firstSentence(text: string): string {
  const match = /^(.+?\.)(\s|$)/s.exec(text.trim());
  return (match?.[1] ?? text.trim()).replace(/\s+/g, " ");
}

function toParam(param: SpecParam): Param | undefined {
  if (param.in !== "path" && param.in !== "query") return undefined;
  return {
    name: param.name,
    in: param.in,
    required: param.required === true,
    array: param.name.endsWith("[]"),
    description: firstSentence(param.description ?? ""),
  };
}

function bodyMode(operation: SpecOperation): BodyMode {
  if (operation.requestBody === undefined) return "none";
  return operation.requestBody.required === true ? "required" : "optional";
}

function answersCsv(operation: SpecOperation): boolean {
  return Object.values(operation.responses ?? {}).some(
    (response) => response.content?.["text/csv"] !== undefined,
  );
}

function toOperation(
  method: Method,
  path: string,
  operation: SpecOperation,
): Operation | undefined {
  const id = operation.operationId;
  if (id === undefined || operation["x-dashboard-only"] === true) return undefined;
  const params = (operation.parameters ?? [])
    .map(toParam)
    .filter((p): p is Param => p !== undefined);
  return {
    id,
    command: commandName(id),
    method,
    path,
    summary: operation.summary ?? "",
    tag: operation.tags?.[0] ?? "",
    params,
    body: bodyMode(operation),
    list: method === "GET" && params.some((p) => p.name === "starting_after"),
    csv: answersCsv(operation),
  };
}

/** The public operations (not `x-dashboard-only`) in the order of the OpenAPI file. */
export function buildOperations(spec: Spec): Operation[] {
  const operations: Operation[] = [];
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const method of METHODS) {
      const operation = item[method.toLowerCase()];
      const built = operation === undefined ? undefined : toOperation(method, path, operation);
      if (built !== undefined) operations.push(built);
    }
  }
  return operations;
}
