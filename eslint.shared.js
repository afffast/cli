import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

/**
 * The shared ESLint config of the monorepo. The root file `eslint.config.js` calls it.
 * `rootDir` is the directory of the root config. The type-aware rules read the tsconfig files from there.
 * @param {string} rootDir
 */
export function createConfig(rootDir) {
  return defineConfig(
    globalIgnores([
      "**/schema.d.ts",
      "**/api-client/src/generated/**",
      "**/globe/src/generated/**",
      "**/cli/src/generated/**",
      "**/routeTree.gen.ts",
      "**/.source/**",
      "**/.tanstack/**",
      "**/dist/**",
      "**/.turbo/**",
      "**/coverage/**",
      "**/node_modules/**",
    ]),
    js.configs.recommended,
    tseslint.configs.strictTypeChecked,
    tseslint.configs.stylisticTypeChecked,
    {
      languageOptions: {
        globals: globals.node,
        parserOptions: {
          projectService: true,
          tsconfigRootDir: rootDir,
        },
      },
      rules: {
        "@typescript-eslint/consistent-type-imports": "error",
        "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
        "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
        // Simplicity and strict types (#826). Each package keeps the findings that existed when a
        // rule came in, in its file `eslint-suppressions.json`. New code cannot add findings. Fix
        // a finding, then run `eslint . --prune-suppressions` in the package.
        // A `default` does not make a switch over a union exhaustive: name each member.
        "@typescript-eslint/switch-exhaustiveness-check": [
          "error",
          {
            considerDefaultExhaustiveForUnions: false,
            allowDefaultCaseForExhaustiveSwitch: false,
            requireDefaultForNonUnion: true,
          },
        ],
        // Use `satisfies` or a typed variable, not `{...} as T`.
        "@typescript-eslint/consistent-type-assertions": [
          "error",
          { assertionStyle: "as", objectLiteralTypeAssertions: "never" },
        ],
        // A condition is a boolean. Compare a string, a number or a nullable value explicitly.
        "@typescript-eslint/strict-boolean-expressions": [
          "error",
          { allowString: false, allowNumber: false, allowNullableObject: true },
        ],
        complexity: ["error", 20],
        "max-depth": ["error", 4],
        "max-params": ["error", 5],
        "no-nested-ternary": "error",
        "no-else-return": ["error", { allowElseIf: false }],
      },
    },
    {
      files: [
        "apps/dashboard/**/*.{ts,tsx}",
        "apps/docs/**/*.{ts,tsx}",
        "apps/website/**/*.{ts,tsx}",
        "packages/globe/**/*.{ts,tsx}",
        "packages/theme/**/*.{ts,tsx}",
      ],
      extends: [reactHooks.configs.flat.recommended],
      languageOptions: { globals: globals.browser },
      rules: {
        // TanStack Router redirects with `throw redirect(...)` and `throw notFound()`.
        // These values are not Error objects.
        "@typescript-eslint/only-throw-error": [
          "error",
          {
            allow: [
              { from: "package", package: "@tanstack/router-core", name: "Redirect" },
              { from: "package", package: "@tanstack/router-core", name: "NotFoundError" },
            ],
          },
        ],
      },
    },
    {
      // The API parity suite reads JSON replies of any shape. A reply body has the type `any`. The
      // OpenAPI schema check (`check` in `tests/api-parity/src/support/http.ts`) is the type check.
      files: ["tests/api-parity/src/**/*.ts"],
      rules: {
        "@typescript-eslint/no-unsafe-member-access": "off",
        "@typescript-eslint/no-unsafe-assignment": "off",
        "@typescript-eslint/no-unsafe-argument": "off",
        "@typescript-eslint/no-unsafe-call": "off",
        "@typescript-eslint/no-unsafe-return": "off",
      },
    },
    {
      // The Shopify theme extension ships plain ES2019 scripts that run in the browser of a shop.
      files: ["integrations/shopify/extensions/**/assets/*.js"],
      languageOptions: { globals: globals.browser, sourceType: "script" },
      rules: { "no-var": "off", "@typescript-eslint/no-unused-vars": "off" },
    },
    {
      // Plain JavaScript files have no type information.
      files: ["**/*.js", "**/*.mjs"],
      extends: [tseslint.configs.disableTypeChecked],
    },
    prettier,
  );
}
