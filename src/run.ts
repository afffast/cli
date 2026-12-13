import { flag, isOn, parseArgs, type ParsedArgs } from "./args.js";
import { checkBaseUrl, send, sendAll, type ApiResponse, type ClientOptions } from "./client.js";
import { readApiKey, removeApiKey, saveApiKey, type Env } from "./config.js";
import { UsageError } from "./errors.js";
import { API_VERSION, OPERATIONS } from "./generated/operations.js";
import type { Method, Operation } from "./operation.js";
import { buildRequest, usage, type ApiRequest } from "./request.js";

/** Everything the CLI reads or writes outside of itself. The tests use fakes. */
export interface Io {
  env: Env;
  version: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  stdinIsTty: boolean;
  readStdin: () => Promise<string>;
  readFile: (path: string) => string;
  promptSecret: (question: string) => Promise<string>;
}

export const DEFAULT_BASE_URL = "https://api.afffast.com";
export const MCP_URL = "https://api.afffast.com/mcp";
export const DOCS_URL = "https://docs.afffast.com/docs/cli";
const DEFAULT_MAX_PAGES = 1000;
const METHODS: readonly Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

function mainHelp(): string {
  return `afffast: the command-line tool for the AffFast API.

Usage:
  afffast <command> [arguments] [flags]

Start:
  afffast login                  Save your API key (make one in the dashboard, page "API keys").
  afffast whoami                 Show the workspace and the scopes of the key.
  afffast operations [--tag <t>] List all API commands (one for each API operation).
  afffast help <command>         Show the arguments and the flags of a command.

Examples:
  afffast list-conversions --limit 3
  afffast list-conversions --status approved --all
  afffast list-conversions --csv > conversions.csv
  afffast retrieve-conversion conv_123
  afffast get-stats --date[gte] 2026-11-01 --date[lte] 2026-11-30 --group_by network
  afffast create-link --data '{"destination": "https://example.com/product"}'
  afffast api GET /v1/me

Other commands:
  afffast logout                 Delete the saved key.
  afffast mcp                    Show how to add the AffFast MCP server to an AI app.
  afffast api <METHOD> <path>    Send any request, for example a new endpoint.

Flags:
  --data <json|@file|->     The JSON body: text, a file, or stdin.
  --all                     Read all pages of a list.
  --csv                     Get a CSV file (the list commands that support it).
  --base-url <url>          Default: $AFFFAST_API_URL, else ${DEFAULT_BASE_URL}.
  --api-version <date>      Default: ${API_VERSION}.
  --idempotency-key <key>   For a POST. Default: a new random key.
  --max-pages <n>           The page limit of --all. Default: ${DEFAULT_MAX_PAGES}.

The key: $AFFFAST_API_KEY, else the key of "afffast login".
The answer is JSON on stdout. An API error is JSON on stderr, with exit code 1. A usage error has exit code 2.
Docs: ${DOCS_URL}
`;
}

function operationHelp(operation: Operation): string {
  const lines = [`${operation.summary}.`, "", `Usage: afffast ${usage(operation)}`, ""];
  lines.push(`Request: ${operation.method} ${operation.path}`);
  const params = operation.params.filter((param) => param.in === "query");
  if (params.length > 0) {
    lines.push("", "Flags:");
    for (const param of params) {
      const mark = param.required ? " (required)" : "";
      const repeat = param.array ? " (repeat it for more values)" : "";
      lines.push(`  --${param.name}${mark}${repeat}`, `      ${param.description}`);
    }
  }
  if (operation.list) lines.push("", "Use --all to read all pages.");
  if (operation.csv) lines.push("Use --csv to get a CSV file of all matching objects.");
  lines.push(
    "",
    `Reference: https://docs.afffast.com/reference#tag/${encodeURIComponent(operation.tag.toLowerCase().replace(/\s+/g, "-"))}`,
  );
  return `${lines.join("\n")}\n`;
}

function operationsList(args: ParsedArgs): string {
  const tag = flag(args, "tag")?.toLowerCase();
  const rows = OPERATIONS.filter((op) => tag === undefined || op.tag.toLowerCase() === tag);
  if (rows.length === 0) throw new UsageError(`No commands have the tag "${tag ?? ""}".`);
  const width = Math.max(...rows.map((op) => op.command.length));
  return `${rows.map((op) => `${op.command.padEnd(width)}  ${op.method.padEnd(6)} ${op.path}  ${op.summary}`).join("\n")}\n`;
}

function mcpHelp(): string {
  return `The AffFast MCP server: ${MCP_URL}
It uses OAuth: your AI app opens a sign-in page. You need no API key.

Claude Code:
  claude mcp add --transport http afffast ${MCP_URL}

Other apps (JSON config):
  ${JSON.stringify({ mcpServers: { afffast: { type: "http", url: MCP_URL } } })}

Docs: https://docs.afffast.com/docs/mcp
`;
}

function findOperation(command: string): Operation | undefined {
  return OPERATIONS.find((op) => op.command === command || op.id === command);
}

function closest(command: string): string {
  const words = command.split("-");
  const match = OPERATIONS.find((op) => words.every((word) => op.command.includes(word)));
  return match === undefined ? "" : ` Did you mean "${match.command}"?`;
}

async function resolveData(args: ParsedArgs, io: Io): Promise<string | undefined> {
  const data = flag(args, "data");
  if (data === undefined) return undefined;
  if (data === "-") return io.readStdin();
  if (data.startsWith("@")) return io.readFile(data.slice(1));
  return data;
}

function clientOptions(args: ParsedArgs, io: Io, apiKey: string | undefined): ClientOptions {
  const envUrl = io.env["AFFFAST_API_URL"];
  const base =
    flag(args, "base-url") ?? (envUrl !== undefined && envUrl !== "" ? envUrl : DEFAULT_BASE_URL);
  const options: ClientOptions = {
    baseUrl: checkBaseUrl(base),
    apiKey,
    apiVersion: flag(args, "api-version") ?? API_VERSION,
    userAgent: `afffast-cli/${io.version}`,
    fetch: io.fetch,
    sleep: io.sleep,
    csv: isOn(args, "csv"),
  };
  const key = flag(args, "idempotency-key");
  if (key !== undefined) options.idempotencyKey = key;
  return options;
}

function requireKey(io: Io): string {
  const key = readApiKey(io.env);
  if (key === undefined) {
    throw new UsageError('No API key. Run "afffast login", or set AFFFAST_API_KEY.');
  }
  return key;
}

/** Print the answer. JSON is printed with indents. Return the exit code. */
function print(response: ApiResponse, io: Io): number {
  let text = response.text;
  if (response.contentType.includes("json") && text !== "") {
    try {
      text = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      // Not JSON after all: print the text as it is.
    }
  }
  const out = text.endsWith("\n") || text === "" ? text : `${text}\n`;
  if (response.status >= 200 && response.status < 300) {
    io.stdout(out);
    return 0;
  }
  io.stderr(out === "" ? `HTTP ${response.status}\n` : out);
  return 1;
}

/** The public routes need no key. */
function isPublic(path: string): boolean {
  return path === "/health" || path.startsWith("/v1/public/");
}

async function runRequest(
  request: ApiRequest,
  args: ParsedArgs,
  io: Io,
  all: boolean,
): Promise<number> {
  const key = isPublic(request.path) ? readApiKey(io.env) : requireKey(io);
  const options = clientOptions(args, io, key);
  if (!all) return print(await send(request, options), io);
  const maxPages = Number(flag(args, "max-pages") ?? DEFAULT_MAX_PAGES);
  if (!Number.isInteger(maxPages) || maxPages < 1)
    throw new UsageError("--max-pages must be a whole number above 0.");
  return print(await sendAll(request, options, maxPages), io);
}

async function runOperation(
  operation: Operation,
  args: ParsedArgs,
  words: string[],
  io: Io,
): Promise<number> {
  if (isOn(args, "help")) {
    io.stdout(operationHelp(operation));
    return 0;
  }
  const all = isOn(args, "all");
  if (all && !operation.list)
    throw new UsageError(`${operation.command} is not a list. --all works only with a list.`);
  if (isOn(args, "csv") && !operation.csv)
    throw new UsageError(`${operation.command} has no CSV file.`);
  if (all && isOn(args, "csv"))
    throw new UsageError("Use --csv or --all, not both. A CSV file has all objects.");
  const request = buildRequest(operation, args, words, await resolveData(args, io));
  return runRequest(request, args, io, all);
}

async function runApi(args: ParsedArgs, words: string[], io: Io): Promise<number> {
  const [methodWord = "", path = ""] = words;
  const method = METHODS.find((m) => m === methodWord.toUpperCase());
  if (method === undefined || !path.startsWith("/") || words.length !== 2) {
    throw new UsageError(
      "Usage: afffast api <GET|POST|PUT|PATCH|DELETE> </v1/path?query> [--data <json>]",
    );
  }
  const data = await resolveData(args, io);
  const request: ApiRequest = { method, path };
  if (data !== undefined) request.body = data;
  return runRequest(request, args, io, false);
}

async function readNewKey(io: Io): Promise<string> {
  const text = io.stdinIsTty
    ? await io.promptSecret("Paste your API key (the input is hidden): ")
    : await io.readStdin();
  const key = text.trim();
  if (!key.startsWith("sk_"))
    throw new UsageError(
      'An AffFast API key starts with sk_. Make one in the dashboard, page "API keys".',
    );
  return key;
}

async function runLogin(args: ParsedArgs, io: Io): Promise<number> {
  const key = await readNewKey(io);
  const response = await send({ method: "GET", path: "/v1/me" }, clientOptions(args, io, key));
  if (response.status !== 200) {
    io.stderr("The API did not accept the key. Nothing was saved.\n");
    return print(response, io);
  }
  const me = JSON.parse(response.text) as { workspace?: { name?: string } | string };
  const name = typeof me.workspace === "object" ? me.workspace.name : undefined;
  const path = saveApiKey(io.env, key);
  io.stdout(
    `Saved the key${name === undefined ? "" : ` of the workspace "${name}"`} in ${path}.\n`,
  );
  return 0;
}

function runLogout(io: Io): number {
  io.stdout(removeApiKey(io.env) ? "Deleted the saved key.\n" : "No key was saved.\n");
  return 0;
}

async function dispatch(
  command: string,
  args: ParsedArgs,
  words: string[],
  io: Io,
): Promise<number> {
  switch (command) {
    case "help": {
      const operation = words[0] === undefined ? undefined : findOperation(words[0]);
      io.stdout(operation === undefined ? mainHelp() : operationHelp(operation));
      return 0;
    }
    case "operations":
      io.stdout(operationsList(args));
      return 0;
    case "mcp":
      io.stdout(mcpHelp());
      return 0;
    case "login":
      return runLogin(args, io);
    case "logout":
      return runLogout(io);
    case "whoami":
      return runRequest({ method: "GET", path: "/v1/me" }, args, io, false);
    case "api":
      return runApi(args, words, io);
    default: {
      const operation = findOperation(command);
      if (operation === undefined) {
        throw new UsageError(
          `Unknown command "${command}".${closest(command)} Run "afffast operations" to see all commands.`,
        );
      }
      return runOperation(operation, args, words, io);
    }
  }
}

/** Run the CLI. Return the exit code: 0 for success, 1 for an API error, 2 for a usage error. */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  const args = parseArgs(argv);
  if (args.flags.has("api-key")) {
    io.stderr(
      'Do not put the key in a flag: the shell history keeps it. Use AFFFAST_API_KEY or "afffast login".\n',
    );
    return 2;
  }
  const [command, ...words] = args.positionals;
  if (isOn(args, "version") && command === undefined) {
    io.stdout(`${io.version}\n`);
    return 0;
  }
  if (command === undefined) {
    io.stdout(mainHelp());
    return 0;
  }
  try {
    return await dispatch(command, args, words, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`${error.message}\n`);
      return 2;
    }
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}
