import assert from "node:assert/strict";
import { resolve } from "node:path";
import { ESLint } from "eslint";
import ts from "typescript";

const eslint = new ESLint();
const application = "src/app/page.tsx";
const component = "src/components/ProductCard.tsx";
const library = "src/lib/auth.ts";

const examples = [
  {
    file: component,
    source: `
      import { useEffect, useState } from "react";
      export function Example({ name }: { name: string }) {
        if (name) useState(false);
        useEffect(() => console.log(name), []);
        return <img src="/placeholder.png" role="checkbox" />;
      }
    `,
    expected: [
      ["react-hooks/rules-of-hooks", 2],
      ["react-hooks/exhaustive-deps", 1],
      ["jsx-a11y/alt-text", 1],
      ["jsx-a11y/role-has-required-aria-props", 1],
      ["@next/next/no-img-element", 1],
    ],
  },
  {
    file: application,
    source: `
      "use client";
      export default async function Example() {
        return <script src="/blocking.js" />;
      }
    `,
    expected: [
      ["@next/next/no-async-client-component", 1],
      ["@next/next/no-sync-scripts", 2],
    ],
  },
  {
    file: component,
    source: `
      import { memo } from "react";
      const Anonymous = memo(() => <div />);
      export function Example() {
        return [1, 2].map((value) => <Anonymous data-value={value} />);
      }
    `,
    expected: [
      ["@eslint-react/no-missing-component-display-name", 2],
      ["@eslint-react/no-missing-key", 2],
    ],
  },
  {
    file: component,
    source: `
      import { Component } from "react";
      import ReactDOM from "react-dom";
      export class Example extends Component {
        componentWillMount() { this.isMounted(); }
        render() { return ReactDOM.findDOMNode(this); }
      }
    `,
    expected: [
      ["@eslint-react/no-component-will-mount", 2],
      ["no-restricted-syntax", 2],
      ["@eslint-react/dom-no-find-dom-node", 2],
    ],
  },
  {
    file: component,
    source: `
      import "@/lib/prisma";
      import "@/generated/prisma/client";
      import "@prisma/client";
      import "better-sqlite3";
      import "pg";
    `,
    expected: Array.from({ length: 5 }, () => ["no-restricted-imports", 2]),
  },
  {
    file: component,
    source: `
      import { createElement } from "react";
      export const duplicateContent = createElement("div", { dangerouslySetInnerHTML: { __html: "fixture" } }, "child");
      export const jsxContent = <div dangerouslySetInnerHTML={{ __html: "fixture" }}>child</div>;
      export default () => <div />;
    `,
    expected: [
      ["no-restricted-syntax", 2],
      ["@eslint-react/dom-no-dangerously-set-innerhtml-with-children", 2],
      ["import-x/no-anonymous-default-export", 1],
      ["no-restricted-syntax", 2],
    ],
  },
  {
    file: library,
    source: 'import "@/lib/prisma"; export default { name: "fixture" };',
    expected: [["import-x/no-anonymous-default-export", 1]],
  },
];

for (const { file, source, expected } of examples) {
  const [result] = await eslint.lintText(source, { filePath: file });
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
  const detected = result.messages.map(({ ruleId, severity }) => [ruleId, severity]);
  assert.deepEqual(detected.sort(), expected.sort(), `Unexpected lint results for ${file}`);
}

// Check JSX and removed React APIs with the application's actual compiler options.
const file = resolve("src/components/__lint-type-fixture__.tsx");
const source = [
  'import { Component } from "react";',
  'import { render } from "react-dom";',
  "export class MissingRenderResult extends Component { render() {} }",
  'export const duplicate = <span id="first" id="second" />;',
  "export const unresolved = <UnboundComponent />;",
  'export const legacyRef = <div ref="legacy" />;',
].join("\n");
const config = ts.getParsedCommandLineOfConfigFile("tsconfig.json", {}, {
  ...ts.sys,
  onUnRecoverableConfigFileDiagnostic(diagnostic) {
    throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
  },
});
assert.deepEqual(config.errors, []);
assert.equal(config.options.jsx, ts.JsxEmit.ReactJSX);
const host = ts.createCompilerHost(config.options);
const readFile = host.readFile.bind(host);
host.readFile = (name) => name === file ? source : readFile(name);
const program = ts.createProgram([file], config.options, host);
const diagnostics = ts.getPreEmitDiagnostics(program).map((item) => {
  assert.equal(item.file?.fileName, file);
  return [item.file.getLineAndCharacterOfPosition(item.start).line + 1, item.code];
});
assert.deepEqual(diagnostics, [[2, 2305], [3, 2416], [4, 17001], [5, 2304], [6, 2322]]);
console.log(`Lint coverage passed with ${examples.length} ESLint cases and ${diagnostics.length} TypeScript diagnostics.`);
