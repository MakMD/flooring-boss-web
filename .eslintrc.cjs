module.exports = {
  root: true,
  env: { browser: true, es2020: true },
  extends: [
    "eslint:recommended",
    "plugin:react/recommended",
    "plugin:react/jsx-runtime",
    "plugin:react-hooks/recommended",
  ],
  ignorePatterns: ["dist", ".eslintrc.cjs"],
  parserOptions: { ecmaVersion: "latest", sourceType: "module" },
  settings: { react: { version: "18.2" } },
  plugins: ["react-refresh"],
  overrides: [
    { files: ["createWorkerAccounts.js"], env: { node: true } },
    {
      files: ["src/contexts/AuthContext.jsx", "src/contexts/ThemeContext.jsx"],
      rules: {
        "react-refresh/only-export-components": [
          "warn",
          { allowExportNames: ["useAuth", "useTheme"] },
        ],
      },
    },
  ],
  rules: {
    "react/prop-types": 0,
    "react-refresh/only-export-components": [
      "warn",
      { allowConstantExport: true },
    ],
  },
};
