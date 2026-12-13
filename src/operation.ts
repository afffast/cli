/** The HTTP methods of the API. */
export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** One path or query parameter of an operation. The CLI sends header parameters itself. */
export interface Param {
  name: string;
  in: "path" | "query";
  required: boolean;
  /** The name ends with `[]`: the flag can repeat. */
  array: boolean;
  /** The first sentence of the description in the OpenAPI file. */
  description: string;
}

/** Whether the operation takes a JSON body. */
export type BodyMode = "none" | "optional" | "required";

/** One public operation of the API, made from the OpenAPI file. */
export interface Operation {
  /** The operationId, for example `listConversions`. */
  id: string;
  /** The command name, for example `list-conversions`. */
  command: string;
  method: Method;
  path: string;
  summary: string;
  tag: string;
  params: Param[];
  body: BodyMode;
  /** A list operation with cursor pagination (`starting_after`). `--all` reads all pages. */
  list: boolean;
  /** The operation can answer with a CSV file (`--csv`). */
  csv: boolean;
}

/** `listConversions` becomes `list-conversions`. */
export function commandName(operationId: string): string {
  return operationId.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}
