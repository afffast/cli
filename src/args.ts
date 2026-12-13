/** The parsed command line: the words and the flags. A flag can repeat. */
export interface ParsedArgs {
  positionals: string[];
  flags: Map<string, string[]>;
}

/** Flags that take no value. `--all users` keeps `users` as a word. */
export const BOOLEAN_FLAGS: ReadonlySet<string> = new Set(["all", "csv", "help", "version"]);

const SHORT_FLAGS: Readonly<Record<string, string>> = { "-h": "help", "-v": "version" };

function addFlag(flags: Map<string, string[]>, name: string, value: string): void {
  const values = flags.get(name) ?? [];
  values.push(value);
  flags.set(name, values);
}

/**
 * Parse the arguments. `--name=value` and `--name value` set a flag. A flag with no value, or a flag in
 * BOOLEAN_FLAGS, is `"true"`. `--` ends the flags.
 */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string[]>();
  let index = 0;
  while (index < argv.length) {
    const arg = argv[index] ?? "";
    index += 1;
    const short = SHORT_FLAGS[arg];
    if (arg === "--") {
      positionals.push(...argv.slice(index));
      break;
    }
    if (short !== undefined) {
      addFlag(flags, short, "true");
    } else if (!arg.startsWith("--") || arg.length === 2) {
      positionals.push(arg);
    } else {
      index += readFlag(flags, arg.slice(2), argv[index]);
    }
  }
  return { positionals, flags };
}

/** Add one `--name` flag. Return 1 when it used the next argument as its value. */
function readFlag(flags: Map<string, string[]>, body: string, next: string | undefined): number {
  const equals = body.indexOf("=");
  if (equals >= 0) {
    addFlag(flags, body.slice(0, equals), body.slice(equals + 1));
    return 0;
  }
  if (BOOLEAN_FLAGS.has(body) || next === undefined || next.startsWith("--")) {
    addFlag(flags, body, "true");
    return 0;
  }
  addFlag(flags, body, next);
  return 1;
}

/** The last value of a flag. */
export function flag(args: ParsedArgs, name: string): string | undefined {
  return args.flags.get(name)?.at(-1);
}

/** Whether a boolean flag is on. */
export function isOn(args: ParsedArgs, name: string): boolean {
  const value = flag(args, name);
  return value !== undefined && value !== "false";
}
