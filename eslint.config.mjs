// @ts-check
import js from "@eslint/js";
import tseslint from "@typescript-eslint/eslint-plugin";
import tsparser from "@typescript-eslint/parser";
import prettier from "eslint-config-prettier";
import globals from "globals";

export default [
  js.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        sourceType: "module",
      },
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    plugins: {
      "@typescript-eslint": tseslint,
    },
    rules: {
      ...tseslint.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" },
      ],
      // TypeScript itself catches undefined-reference errors (and knows
      // about global types like RequestInit/React's JSX namespace that
      // plain no-undef doesn't) - the standard typescript-eslint guidance
      // is to turn this off for .ts/.tsx files.
      "no-undef": "off",
    },
  },
  prettier,
  {
    ignores: ["**/dist/**", "**/cdk.out/**", "**/node_modules/**"],
  },
];
