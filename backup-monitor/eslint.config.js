import frontendConfig from "../frontend/eslint.config.js";

export default [
  ...frontendConfig,
  {
    files: ["src/**/*.ts"],
    languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } },
    // It restricts dates to functions that only the frontend has.
    rules: { "no-restricted-syntax": "off" },
  },
];
