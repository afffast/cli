import { randomUUID } from "node:crypto";
import { UsageError } from "./errors.js";
import type { ApiRequest } from "./request.js";

/** The answer of the API. */
export interface ApiResponse {
  status: number;
  contentType: string;
  text: string;
}

export interface ClientOptions {
  baseUrl: string;
  apiKey: string | undefined;
  apiVersion: string;
  userAgent: string;
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  /** The key for a POST. The CLI makes a random key when it is not set. */
  idempotencyKey?: string;
  /** Ask for a CSV file and not JSON. */
  csv?: boolean;
}

/** The CLI waits for `Retry-After` at most this long, and tries at most this many times after a 429. */
export const MAX_RETRY_SECONDS = 60;
export const MAX_RETRIES = 2;

/**
 * Check the base URL. The CLI sends the key only over HTTPS, or to the own machine for a local API.
 * @throws UsageError
 */
export function checkBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new UsageError(`The base URL is not a URL: ${value}`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new UsageError(`The base URL must use https: ${value}`);
  }
  return url.origin;
}

function headers(request: ApiRequest, options: ClientOptions): Headers {
  const result = new Headers({
    Accept: options.csv === true ? "text/csv" : "application/json",
    "Api-Version": options.apiVersion,
    "User-Agent": options.userAgent,
  });
  if (options.apiKey !== undefined) result.set("Authorization", `Bearer ${options.apiKey}`);
  if (request.body !== undefined) result.set("Content-Type", "application/json");
  if (request.method === "POST")
    result.set("Idempotency-Key", options.idempotencyKey ?? randomUUID());
  return result;
}

/** The wait in milliseconds before a retry, or undefined when the CLI does not retry. */
function retryDelay(response: Response, attempt: number): number | undefined {
  if (response.status !== 429 || attempt >= MAX_RETRIES) return undefined;
  const seconds = Number(response.headers.get("retry-after") ?? "1");
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_RETRY_SECONDS) return undefined;
  return seconds * 1000;
}

/** Send one request. Retry after a 429 with a short `Retry-After`. The same `Idempotency-Key` goes with each try. */
export async function send(request: ApiRequest, options: ClientOptions): Promise<ApiResponse> {
  const init: RequestInit = { method: request.method, headers: headers(request, options) };
  if (request.body !== undefined) init.body = request.body;
  const url = options.baseUrl + request.path;
  for (let attempt = 0; ; attempt += 1) {
    const response = await options.fetch(url, init);
    const delay = retryDelay(response, attempt);
    if (delay === undefined) {
      return {
        status: response.status,
        contentType: response.headers.get("content-type") ?? "",
        text: await response.text(),
      };
    }
    await response.body?.cancel();
    await options.sleep(delay);
  }
}

interface ListPage {
  object: "list";
  data: { id?: string }[];
  has_more: boolean;
}

function isListPage(value: unknown): value is ListPage {
  if (typeof value !== "object" || value === null) return false;
  const page = value as Partial<ListPage>;
  return page.object === "list" && Array.isArray(page.data);
}

function withCursor(path: string, cursor: string): string {
  const [base = "", query = ""] = path.split("?", 2);
  const params = new URLSearchParams(query);
  params.delete("ending_before");
  params.set("starting_after", cursor);
  return `${base}?${params.toString().replace(/%5B/g, "[").replace(/%5D/g, "]")}`;
}

/**
 * Read all pages of a list. Stop at the first error, or after `maxPages` pages. The answer is one list with all
 * objects. `has_more` is true only when the CLI stopped at `maxPages`.
 */
export async function sendAll(
  request: ApiRequest,
  options: ClientOptions,
  maxPages: number,
): Promise<ApiResponse> {
  const data: unknown[] = [];
  let path = request.path;
  let first: ListPage | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    const response = await send({ ...request, path }, options);
    if (response.status >= 300) return response;
    const parsed: unknown = JSON.parse(response.text);
    if (!isListPage(parsed)) return response;
    first ??= parsed;
    data.push(...parsed.data);
    const last = parsed.data.at(-1)?.id;
    if (!parsed.has_more || last === undefined) {
      return {
        status: 200,
        contentType: "application/json",
        text: JSON.stringify({ ...first, data, has_more: false }),
      };
    }
    path = withCursor(path, last);
  }
  return {
    status: 200,
    contentType: "application/json",
    text: JSON.stringify({ ...first, data, has_more: true }),
  };
}
