import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The OpenAPI file of the CLI package in `packageRoot`: `openapi.yaml` in the package folder when it exists (the
 * public repo of the CLI), else the file of the monorepo.
 */
export function specPath(packageRoot: string): string {
  const local = resolve(packageRoot, "openapi.yaml");
  return existsSync(local) ? local : resolve(packageRoot, "../../spec/openapi/openapi.yaml");
}
