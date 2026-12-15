const js = require("@eslint/js");
const globals = require("globals");
const react = require("eslint-plugin-react");
const hooks = require("eslint-plugin-react-hooks");
const refresh = require("eslint-plugin-react-refresh");

module.exports = [
  { ignores: ["dist/**"] },
  {
    files: ["**/*.{js,jsx}"],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    settings: { react: { version: "18.2" } },
    plugins: { react, "react-hooks": hooks, "react-refresh": refresh },
    rules: {
      ...js.configs.recommended.rules,
      ...react.configs.recommended.rules,
      ...react.configs["jsx-runtime"].rules,
      ...hooks.configs.recommended.rules,
      "react/prop-types": "off",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    },
  },
  { files: ["createWorkerAccounts.js", "eslint.config.cjs"], languageOptions: { globals: globals.node } },
  {
    files: ["src/contexts/AuthContext.jsx", "src/contexts/ThemeContext.jsx"],
    rules: { "react-refresh/only-export-components": ["warn", { allowExportNames: ["useAuth", "useTheme"] }] },
  },
];
