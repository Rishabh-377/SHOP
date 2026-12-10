import { defineConfig, globalIgnores } from "eslint/config";
import react from "@eslint-react/eslint-plugin";
import next from "@next/eslint-plugin-next";
import imports from "eslint-plugin-import-x";
import accessibility from "eslint-plugin-jsx-a11y-x";
import hooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores([
    ".next/**", ".next-demo/**", "out/**", "dist/**", "coverage/**",
    "test-results/**", "playwright-report/**", "src/generated/prisma/**", "next-env.d.ts",
  ]),
  {
    files: ["**/*.{js,cjs,mjs,ts,tsx}"],
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: { "no-debugger": "error", "no-unreachable": "error" },
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/no-duplicate-enum-values": "error",
      "@typescript-eslint/no-non-null-asserted-optional-chain": "error",
    },
  },
  {
    files: ["**/*.{jsx,tsx}", "src/**/*.{js,ts}"],
    extends: [next.configs["core-web-vitals"]],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: {
      "@eslint-react": react,
      "import-x": imports,
      "jsx-a11y": accessibility,
      "react-hooks": hooks,
    },
    rules: {
      "@next/next/no-img-element": "warn",
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "@eslint-react/no-missing-key": "error",
      "@eslint-react/no-missing-component-display-name": "error",
      "@eslint-react/no-component-will-mount": "error",
      "@eslint-react/no-component-will-receive-props": "error",
      "@eslint-react/no-component-will-update": "error",
      "@eslint-react/jsx-no-children-prop": "error",
      "@eslint-react/jsx-no-comment-textnodes": "error",
      "@eslint-react/dom-no-dangerously-set-innerhtml-with-children": "error",
      "@eslint-react/dom-no-script-url": "error",
      "@eslint-react/dom-no-find-dom-node": "error",
      "@eslint-react/dom-no-render-return-value": "error",
      "@eslint-react/dom-no-render": "error",
      "@eslint-react/dom-no-hydrate": "error",
      "@eslint-react/dom-no-void-elements-with-children": "error",
      "@eslint-react/no-direct-mutation-state": "error",
      "no-restricted-syntax": ["error", {
        selector: "CallExpression > MemberExpression.callee[object.type='ThisExpression'][property.name='isMounted']",
        message: "Do not call the legacy React isMounted API.",
      }, {
        selector: "ExportDefaultDeclaration > :matches(ArrowFunctionExpression, FunctionExpression[id=null], FunctionDeclaration[id=null]) :matches(JSXElement, JSXFragment)",
        message: "Give the default React component a name.",
      }, {
        selector: "CallExpression:matches([callee.name='createElement'], [callee.object.name='React'][callee.property.name='createElement'])[arguments.length>2] > ObjectExpression.arguments:nth-child(2) > Property[key.name='dangerouslySetInnerHTML']",
        message: "Pass children or dangerouslySetInnerHTML to createElement, never both.",
      }],
      "import-x/no-anonymous-default-export": "warn",
      "jsx-a11y/alt-text": ["warn", { elements: ["img"], img: ["Image"] }],
      "jsx-a11y/aria-props": "warn",
      "jsx-a11y/aria-proptypes": "warn",
      "jsx-a11y/aria-unsupported-elements": "warn",
      "jsx-a11y/role-has-required-aria-props": "warn",
      "jsx-a11y/role-supports-aria-props": "warn",
    },
  },
  {
    files: ["src/components/**/*.{js,jsx,ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{
        group: ["**/lib/prisma", "**/generated/prisma/**", "@prisma/*", "better-sqlite3", "pg"],
        message: "Keep database access on the server.",
      }] }],
    },
  },
]);
