// Author: Mugdha Vairagade
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".claude/**", "**/node_modules/**", "**/dist/**", "**/.output/**", "**/.wxt/**", "fixtures/**", "packages/e2e/.profile/**", "packages/e2e/artifacts/**", "packages/e2e/test-results/**", "packages/e2e/playwright-report/**"] },
  ...tseslint.configs.recommended,
  {
    rules: {
      "no-console": ["error", { allow: ["warn", "error"] }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
);
