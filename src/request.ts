import { flag, type ParsedArgs } from "./args.js";
import { UsageError } from "./errors.js";
import type { Method, Operation, Param } from "./operation.js";

/** One HTTP request of the CLI, before the headers. */
export interface ApiRequest {
  method: Method;
  /** The path with the query, for example `/v1/conversions?limit=3`. */
  path: string;
  /** The JSON body as text. */
  body?: string;
}

/** The flags of the CLI itself. They are never API parameters. */
export const GLOBAL_FLAGS: ReadonlySet<string> = new Set([
  "all",
  "csv",
  "help",
  "version",
  "data",
  "base-url",
  "api-version",
  "idempotency-key",
  "max-pages",
]);

/** The values of a parameter: the flag `--name`, or `--expand` for `expand[]`. */
function paramValues(args: ParsedArgs, param: Param): string[] {
  const values = args.flags.get(param.name) ?? [];
  const short = param.array ? (args.flags.get(param.name.slice(0, -2)) ?? []) : [];
  return [...values, ...short];
}

function knownFlags(operation: Operation): Set<string> {
  const names = new Set(GLOBAL_FLAGS);
  for (const param of operation.params) {
    names.add(param.name);
    if (param.array) names.add(param.name.slice(0, -2));
  }
  return names;
}

function checkFlags(operation: Operation, args: ParsedArgs): void {
  const known = knownFlags(operation);
  for (const name of args.flags.keys()) {
    if (!known.has(name)) {
      throw new UsageError(
        `Unknown flag --${name} for ${operation.command}. Run "afffast help ${operation.command}" to see the flags.`,
      );
    }
  }
}

/** Fill the path parameters from the flags, else from the words in order. */
function fillPath(operation: Operation, args: ParsedArgs, words: string[]): string {
  return operation.path.replace(/\{([^}]+)\}/g, (_whole, name: string) => {
    const value = flag(args, name) ?? words.shift();
    if (value === undefined || value === "") {
      throw new UsageError(
        `${operation.command} needs <${name}>. Usage: afffast ${usage(operation)}`,
      );
    }
    return encodeURIComponent(value);
  });
}

function buildQuery(operation: Operation, args: ParsedArgs): string {
  const query = new URLSearchParams();
  for (const param of operation.params) {
    if (param.in !== "query") continue;
    const values = paramValues(args, param);
    if (param.required && values.length === 0) {
      throw new UsageError(`${operation.command} needs --${param.name}. ${param.description}`);
    }
    const kept = param.array ? values : values.slice(-1);
    for (const value of kept) query.append(param.name, value);
  }
  const text = query.toString().replace(/%5B/g, "[").replace(/%5D/g, "]");
  return text === "" ? "" : `?${text}`;
}

function checkBody(operation: Operation, data: string | undefined): string | undefined {
  if (operation.body === "none") {
    if (data !== undefined) throw new UsageError(`${operation.command} takes no --data.`);
    return undefined;
  }
  if (data === undefined) {
    if (operation.body === "required") {
      throw new UsageError(
        `${operation.command} needs a JSON body: --data '{...}', --data @file.json or --data -.`,
      );
    }
    return undefined;
  }
  try {
    JSON.parse(data);
  } catch {
    throw new UsageError("--data is not valid JSON.");
  }
  return data;
}

/**
 * Make the request of an operation. `words` are the words after the command. `data` is the resolved value of `--data`
 * (the text of the file or of stdin).
 * @throws UsageError
 */
export function buildRequest(
  operation: Operation,
  args: ParsedArgs,
  words: readonly string[],
  data: string | undefined,
): ApiRequest {
  checkFlags(operation, args);
  const rest = [...words];
  const path = fillPath(operation, args, rest);
  if (rest.length > 0)
    throw new UsageError(`Unexpected argument "${rest[0] ?? ""}" for ${operation.command}.`);
  const body = checkBody(operation, data);
  const request: ApiRequest = {
    method: operation.method,
    path: path + buildQuery(operation, args),
  };
  if (body !== undefined) request.body = body;
  return request;
}

/** The usage line of an operation, for example `retrieve-conversion <id>`. */
export function usage(operation: Operation): string {
  const words = [...operation.path.matchAll(/\{([^}]+)\}/g)].map((match) => `<${match[1] ?? ""}>`);
  const required = operation.params
    .filter((param) => param.in === "query" && param.required)
    .map((param) => `--${param.name} <value>`);
  const body =
    operation.body === "none"
      ? []
      : [operation.body === "required" ? "--data <json>" : "[--data <json>]"];
  return [operation.command, ...words, ...required, ...body].join(" ");
}
