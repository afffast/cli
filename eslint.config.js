import { globalIgnores } from "eslint/config";
import { createConfig } from "./eslint.shared.js";

// eslint.shared.js is the shared config of the AffFast TypeScript code. This file adds the paths of this repo.
export default [globalIgnores(["src/generated/**"]), ...createConfig(import.meta.dirname)];
