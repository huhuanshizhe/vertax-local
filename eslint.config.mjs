import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

const eslintConfig = defineConfig([
  js.configs.recommended,
  ...tseslint.configs.recommended,
  globalIgnores([
    "out/**",
    "build/**",
    "web-dist/**",
    "release/**",
    "src/generated/**",
    "src/components/ui/**",
    // Ignore script files that use CommonJS
    "scripts/**",
    ".vercel-tmp/**",
    "export-candidates.cjs",
  ]),
  {
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      // Allow unused vars that start with underscore
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // Relax any type warnings to warnings instead of errors
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
]);

export default eslintConfig;
