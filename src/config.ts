import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type Env = Readonly<Record<string, string | undefined>>;

interface ConfigFile {
  api_key?: string;
}

/** The config file: `$AFFFAST_CONFIG`, else `$XDG_CONFIG_HOME/afffast/config.json`, else `~/.config/afffast/config.json`. */
export function configPath(env: Env): string {
  const own = env["AFFFAST_CONFIG"];
  if (own !== undefined && own !== "") return own;
  const xdg = env["XDG_CONFIG_HOME"];
  const base = xdg !== undefined && xdg !== "" ? xdg : join(homedir(), ".config");
  return join(base, "afffast", "config.json");
}

function readConfig(path: string): ConfigFile {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8")) as ConfigFile;
  } catch {
    return {};
  }
}

/** The API key: `$AFFFAST_API_KEY`, else the key of `afffast login`. */
export function readApiKey(env: Env): string | undefined {
  const fromEnv = env["AFFFAST_API_KEY"];
  if (fromEnv !== undefined && fromEnv !== "") return fromEnv;
  const saved = readConfig(configPath(env)).api_key;
  return saved !== undefined && saved !== "" ? saved : undefined;
}

/** Save the key. Only the user can read the file (mode 0600) and the folder (mode 0700). */
export function saveApiKey(env: Env, apiKey: string): string {
  const path = configPath(env);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, `${JSON.stringify({ ...readConfig(path), api_key: apiKey }, null, 2)}\n`, {
    mode: 0o600,
  });
  chmodSync(path, 0o600);
  return path;
}

/** Delete the saved key. Return false when there was no file. */
export function removeApiKey(env: Env): boolean {
  const path = configPath(env);
  if (!existsSync(path)) return false;
  rmSync(path);
  return true;
}
