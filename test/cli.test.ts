import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { buildOperations, type Spec } from "../scripts/operations.js";
import { specPath } from "../scripts/spec-path.js";
import { parseArgs } from "../src/args.js";
import { OPERATIONS } from "../src/generated/operations.js";
import { commandName, type Operation } from "../src/operation.js";
import { buildRequest } from "../src/request.js";
import { run, type Io } from "../src/run.js";

const spec = parse(readFileSync(specPath(resolve(import.meta.dirname, "..")), "utf8")) as Spec;

function op(command: string): Operation {
  const found = OPERATIONS.find((item) => item.command === command);
  if (found === undefined) throw new Error(`no ${command}`);
  return found;
}

interface Call {
  url: string;
  method: string;
  headers: Headers;
  body: string | undefined;
}

interface FakeIo extends Io {
  out: string[];
  err: string[];
  calls: Call[];
  sleeps: number[];
}

function fakeIo(
  responses: Response[],
  env: Record<string, string> = { AFFFAST_API_KEY: "sk_test_123" },
): FakeIo {
  const io: FakeIo = {
    out: [],
    err: [],
    calls: [],
    sleeps: [],
    env: {
      AFFFAST_CONFIG: join(mkdtempSync(join(tmpdir(), "afffast-cli-")), "config.json"),
      ...env,
    },
    version: "9.9.9",
    stdout: (text) => io.out.push(text),
    stderr: (text) => io.err.push(text),
    fetch: (input, init) => {
      io.calls.push({
        url: input instanceof Request ? input.url : input.toString(),
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      const next = responses.shift();
      if (next === undefined) throw new Error("no more fake responses");
      return Promise.resolve(next);
    },
    sleep: (ms) => {
      io.sleeps.push(ms);
      return Promise.resolve();
    },
    stdinIsTty: false,
    readStdin: () => Promise.resolve(""),
    readFile: (path) => `{"from": "${path}"}`,
    promptSecret: () => Promise.resolve(""),
  };
  return io;
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("the operations from the OpenAPI file", () => {
  it("has one command for each public operation, and none for a dashboard-only operation", () => {
    const built = buildOperations(spec);
    expect(OPERATIONS).toEqual(built);
    expect(new Set(built.map((item) => item.command)).size).toBe(built.length);
    expect(built.some((item) => item.id === "listApiKeys")).toBe(false);
    expect(built.some((item) => item.id === "listConversions")).toBe(true);
  });

  it("marks lists, CSV files and bodies", () => {
    expect(op("list-conversions")).toMatchObject({
      method: "GET",
      path: "/v1/conversions",
      list: true,
      csv: true,
      body: "none",
    });
    expect(op("retrieve-conversion")).toMatchObject({ list: false, csv: false });
    expect(op("create-link")).toMatchObject({ method: "POST", body: "required" });
    expect(op("list-conversions").params.find((p) => p.name === "expand[]")).toMatchObject({
      in: "query",
      array: true,
    });
  });

  it("names a command in kebab case", () => {
    expect(commandName("listConversions")).toBe("list-conversions");
    expect(commandName("getStats")).toBe("get-stats");
  });
});

describe("parseArgs", () => {
  it("reads values, repeats, equals signs, boolean flags and --", () => {
    const args = parseArgs([
      "list",
      "--limit",
      "3",
      "--expand",
      "a",
      "--expand=b",
      "--date[gte]=2026-11-01",
      "--all",
      "x",
      "-h",
      "--",
      "--y",
    ]);
    expect(args.positionals).toEqual(["list", "x", "--y"]);
    expect(args.flags.get("limit")).toEqual(["3"]);
    expect(args.flags.get("expand")).toEqual(["a", "b"]);
    expect(args.flags.get("date[gte]")).toEqual(["2026-11-01"]);
    expect(args.flags.get("all")).toEqual(["true"]);
    expect(args.flags.get("help")).toEqual(["true"]);
  });

  it("gives a flag with no value the value true", () => {
    expect(parseArgs(["--status", "--limit", "2"]).flags.get("status")).toEqual(["true"]);
  });
});

describe("buildRequest", () => {
  it("fills the path from a word and the query from the flags, with repeated array values", () => {
    const args = parseArgs(["--expand", "program", "--expand[]", "merchant"]);
    expect(buildRequest(op("retrieve-conversion"), args, ["conv_1/x"], undefined)).toEqual({
      method: "GET",
      path: "/v1/conversions/conv_1%2Fx?expand[]=merchant&expand[]=program",
    });
  });

  it("keeps bracket names of the API in the query", () => {
    const args = parseArgs([
      "--date[gte]",
      "2026-11-01",
      "--date[lte]",
      "2026-11-30",
      "--group_by",
      "network",
    ]);
    const [path = "", query = ""] = buildRequest(op("get-stats"), args, [], undefined).path.split(
      "?",
    );
    expect(path).toBe("/v1/stats");
    expect(query.split("&").sort()).toEqual([
      "date[gte]=2026-11-01",
      "date[lte]=2026-11-30",
      "group_by=network",
    ]);
  });

  it("refuses an unknown flag, a missing path value, a missing body and a body that is not JSON", () => {
    expect(() =>
      buildRequest(op("list-conversions"), parseArgs(["--colour", "x"]), [], undefined),
    ).toThrow(/Unknown flag --colour/);
    expect(() => buildRequest(op("retrieve-conversion"), parseArgs([]), [], undefined)).toThrow(
      /needs <id>/,
    );
    expect(() => buildRequest(op("create-link"), parseArgs([]), [], undefined)).toThrow(
      /needs a JSON body/,
    );
    expect(() => buildRequest(op("create-link"), parseArgs([]), [], "{bad")).toThrow(
      /not valid JSON/,
    );
    expect(() => buildRequest(op("list-conversions"), parseArgs([]), ["extra"], undefined)).toThrow(
      /Unexpected argument/,
    );
  });
});

describe("run", () => {
  it("sends the key, the API version and the user agent, and prints the JSON", async () => {
    const io = fakeIo([json({ object: "list", data: [{ id: "conv_1" }], has_more: false })]);
    expect(await run(["list-conversions", "--limit", "1"], io)).toBe(0);
    const call = io.calls[0];
    expect(call?.url).toBe("https://api.afffast.com/v1/conversions?limit=1");
    expect(call?.headers.get("authorization")).toBe("Bearer sk_test_123");
    expect(call?.headers.get("api-version")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(call?.headers.get("user-agent")).toBe("afffast-cli/9.9.9");
    expect(call?.headers.get("idempotency-key")).toBeNull();
    expect(JSON.parse(io.out.join(""))).toMatchObject({ data: [{ id: "conv_1" }] });
  });

  it("sends a POST with the body from a file and an idempotency key", async () => {
    const io = fakeIo([json({ id: "link_1" })]);
    expect(await run(["create-link", "--data", "@body.json"], io)).toBe(0);
    expect(io.calls[0]?.method).toBe("POST");
    expect(io.calls[0]?.body).toBe('{"from": "body.json"}');
    expect(io.calls[0]?.headers.get("content-type")).toBe("application/json");
    expect(io.calls[0]?.headers.get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("reads all pages with --all", async () => {
    const io = fakeIo([
      json({
        object: "list",
        url: "/v1/conversions",
        data: [{ id: "a" }, { id: "b" }],
        has_more: true,
      }),
      json({ object: "list", url: "/v1/conversions", data: [{ id: "c" }], has_more: false }),
    ]);
    expect(await run(["list-conversions", "--all", "--limit", "2"], io)).toBe(0);
    expect(io.calls.map((call) => call.url)).toEqual([
      "https://api.afffast.com/v1/conversions?limit=2",
      "https://api.afffast.com/v1/conversions?limit=2&starting_after=b",
    ]);
    expect(JSON.parse(io.out.join(""))).toEqual({
      object: "list",
      url: "/v1/conversions",
      data: [{ id: "a" }, { id: "b" }, { id: "c" }],
      has_more: false,
    });
  });

  it("asks for a CSV file with --csv and prints it as it is", async () => {
    const io = fakeIo([
      new Response("id,status\r\nconv_1,paid\r\n", { headers: { "content-type": "text/csv" } }),
    ]);
    expect(await run(["list-conversions", "--csv"], io)).toBe(0);
    expect(io.calls[0]?.headers.get("accept")).toBe("text/csv");
    expect(io.out.join("")).toBe("id,status\r\nconv_1,paid\r\n");
  });

  it("waits for Retry-After after a 429 and tries again with the same idempotency key", async () => {
    const io = fakeIo([
      json({ error: { code: "rate_limited" } }, 429, { "retry-after": "2" }),
      json({ id: "link_1" }),
    ]);
    expect(await run(["create-link", "--data", "{}"], io)).toBe(0);
    expect(io.sleeps).toEqual([2000]);
    expect(io.calls[1]?.headers.get("idempotency-key")).toBe(
      io.calls[0]?.headers.get("idempotency-key"),
    );
  });

  it("prints an API error on stderr with exit code 1", async () => {
    const io = fakeIo([
      json({ error: { type: "invalid_request_error", code: "resource_missing" } }, 404),
    ]);
    expect(await run(["retrieve-conversion", "conv_x"], io)).toBe(1);
    expect(io.out).toEqual([]);
    expect(io.err.join("")).toContain("resource_missing");
  });

  it("refuses usage errors with exit code 2 and sends nothing", async () => {
    for (const argv of [
      ["no-such-command"],
      ["list-conversions", "--api-key", "sk_x"],
      ["retrieve-conversion", "x", "--all"],
      ["list-conversions", "--base-url", "http://example.com"],
    ]) {
      const io = fakeIo([]);
      expect(await run(argv, io), argv.join(" ")).toBe(2);
      expect(io.calls).toEqual([]);
    }
  });

  it("needs a key, except for the public routes", async () => {
    const io = fakeIo([], {});
    expect(await run(["whoami"], io)).toBe(2);
    expect(io.err.join("")).toContain("afffast login");
    const open = fakeIo([json({ object: "list", data: [], has_more: false })], {});
    expect(await run(["list-public-programs"], open)).toBe(0);
    expect(open.calls[0]?.headers.get("authorization")).toBeNull();
  });

  it("saves a checked key with mode 0600, uses it, and deletes it on logout", async () => {
    const io = fakeIo(
      [json({ object: "me", workspace: { id: "ws_1", name: "Test" } }), json({ object: "me" })],
      {},
    );
    io.readStdin = () => Promise.resolve("sk_test_saved\n");
    expect(await run(["login"], io)).toBe(0);
    expect(io.calls[0]?.headers.get("authorization")).toBe("Bearer sk_test_saved");
    expect(io.out.join("")).toContain('workspace "Test"');
    const path = io.env["AFFFAST_CONFIG"] ?? "";
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(await run(["whoami"], io)).toBe(0);
    expect(io.calls[1]?.headers.get("authorization")).toBe("Bearer sk_test_saved");
    expect(await run(["logout"], io)).toBe(0);
    expect(await run(["whoami"], io)).toBe(2);
  });

  it("does not save a key that the API refuses", async () => {
    const io = fakeIo([json({ error: { code: "api_key_invalid" } }, 401)], {});
    io.readStdin = () => Promise.resolve("sk_wrong");
    expect(await run(["login"], io)).toBe(1);
    expect(await run(["whoami"], io)).toBe(2);
  });

  it("shows the help of a command and the version", async () => {
    const io = fakeIo([]);
    expect(await run(["help", "list-conversions"], io)).toBe(0);
    expect(io.out.join("")).toContain("--starting_after");
    expect(io.out.join("")).toContain("Use --all");
    expect(await run(["--version"], io)).toBe(0);
    expect(io.out.at(-1)).toBe("9.9.9\n");
  });
});
