/**
 * Copyright 2026 Google LLC. All Rights Reserved.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// Reads the declarations in @types/google.maps and writes
// src/generated/api-surface.ts: every enum with its values, every class with
// its method names, every namespace-level function, the custom-element tag
// names and the keys of every library returned by importLibrary().
//
// Run with `npm run generate` after updating @types/google.maps.

import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const typesFile = require.resolve("@types/google.maps/index.d.ts", {
  paths: [root],
});
const typesVersion = JSON.parse(
  readFileSync(resolve(dirname(typesFile), "package.json"), "utf8")
).version;

const source = ts.createSourceFile(
  typesFile,
  readFileSync(typesFile, "utf8"),
  ts.ScriptTarget.Latest,
  true
);

const hasModifier = (node, kind) =>
  !!node.modifiers?.some((modifier) => modifier.kind === kind);

const namespaceOf = (node) => {
  const parts = [];
  for (let n = node.parent; n; n = n.parent) {
    if (ts.isModuleDeclaration(n)) parts.unshift(n.name.text);
  }
  return parts.join(".");
};

const enums = {};
const classes = {};
const functions = {};
const tagNames = {};
const libraries = {};

const add = (target, ns, name, value) => {
  (target[ns] ??= {})[name] = value;
};

const qualify = (ns, name) => {
  if (name.startsWith("google.maps.")) return name;
  if (["HTMLElement", "Event", "Error"].includes(name)) return name;
  return `${ns}.${name}`;
};

function visit(node) {
  if (ts.isEnumDeclaration(node)) {
    const values = {};
    let next = 0;
    for (const member of node.members) {
      const init = member.initializer;
      let value;
      if (!init) value = next;
      else if (ts.isStringLiteral(init)) value = init.text;
      else if (ts.isNumericLiteral(init)) value = Number(init.text);
      else if (
        ts.isPrefixUnaryExpression(init) &&
        init.operator === ts.SyntaxKind.MinusToken
      )
        value = -Number(init.operand.text);
      else throw new Error(`unsupported initializer in ${node.name.text}`);
      if (typeof value === "number") next = value + 1;
      values[member.name.getText()] = value;
    }
    add(enums, namespaceOf(node), node.name.text, values);
  } else if (ts.isClassDeclaration(node) && node.name) {
    const ns = namespaceOf(node);
    const methods = new Set();
    const staticMethods = new Set();
    for (const member of node.members) {
      if (!ts.isMethodDeclaration(member) || !member.name) continue;
      if (hasModifier(member, ts.SyntaxKind.PrivateKeyword)) continue;
      const name = member.name.getText();
      // addEventListener / removeEventListener come from HTMLElement
      if (name === "addEventListener" || name === "removeEventListener")
        continue;
      (hasModifier(member, ts.SyntaxKind.StaticKeyword)
        ? staticMethods
        : methods
      ).add(name);
    }
    const extendsClause = node.heritageClauses?.find(
      (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword
    );
    const base = extendsClause
      ? qualify(ns, extendsClause.types[0].expression.getText())
      : null;
    add(classes, ns, node.name.text, {
      base,
      methods: [...methods].sort(),
      staticMethods: [...staticMethods].sort(),
    });
  } else if (ts.isFunctionDeclaration(node) && node.name) {
    const ns = namespaceOf(node);
    if (!(ns === "google.maps" && node.name.text === "importLibrary")) {
      (functions[ns] ??= new Set()).add(node.name.text);
    }
  } else if (ts.isInterfaceDeclaration(node)) {
    const ns = namespaceOf(node);
    if (ns === "google.maps" && node.name.text === "HTMLElementTagNameMap") {
      for (const member of node.members) {
        const tag = member.name.text;
        const type = member.type.getText();
        tagNames[type] = tag;
      }
    }
    if (ns === "google.maps" && node.name.text === "ImportLibraryMap") {
      for (const member of node.members) {
        const libraryName = member.name.getText().replace(/["']/g, "");
        const interfaceName = member.type
          .getText()
          .replace(/^google\.maps\./, "");
        libraries[libraryName] = interfaceName;
      }
    }
  }
  ts.forEachChild(node, visit);
}
visit(source);

// resolve each library interface to the paths of its members
const interfaces = {};
ts.forEachChild(source, function collect(node) {
  if (
    ts.isInterfaceDeclaration(node) &&
    namespaceOf(node) === "google.maps" &&
    node.name.text.endsWith("Library")
  ) {
    interfaces[node.name.text] = Object.fromEntries(
      node.members.map((member) => [
        member.name.getText(),
        member.type.getText().replace(/^typeof /, ""),
      ])
    );
  }
  ts.forEachChild(node, collect);
});

if (Object.keys(libraries).length === 0) {
  throw new Error("google.maps.ImportLibraryMap not found");
}

const libraryKeys = Object.fromEntries(
  Object.entries(libraries)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, iface]) => {
      if (!interfaces[iface]) throw new Error(`missing interface ${iface}`);
      return [name, interfaces[iface]];
    })
);

const sortObject = (obj) =>
  Object.fromEntries(
    Object.entries(obj).sort(([a], [b]) => a.localeCompare(b))
  );
const sortNested = (obj) =>
  sortObject(
    Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, sortObject(v)]))
  );

const functionList = sortObject(
  Object.fromEntries(
    Object.entries(functions).map(([ns, names]) => [ns, [...names].sort()])
  )
);

const json = (value) => JSON.stringify(value, null, 2);

const output = `/**
 * Copyright 2026 Google LLC. All Rights Reserved.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// This file is generated by scripts/generate-api-surface.mjs from
// @types/google.maps ${typesVersion}. Do not edit it by hand: run
// \`npm run generate\` instead.

/* eslint-disable */

export interface ClassSpec {
  base: string | null;
  methods: string[];
  staticMethods: string[];
}

export const TYPES_VERSION = ${json(typesVersion)};

export const ENUMS: Record<string, Record<string, Record<string, string | number>>> = ${json(sortNested(enums))};

export const CLASSES: Record<string, Record<string, ClassSpec>> = ${json(sortNested(classes))};

export const FUNCTIONS: Record<string, string[]> = ${json(functionList)};

export const TAG_NAMES: Record<string, string> = ${json(sortObject(tagNames))};

export const LIBRARIES: Record<string, Record<string, string>> = ${json(libraryKeys)};
`;

writeFileSync(resolve(root, "src/generated/api-surface.ts"), output);
console.log(
  `wrote src/generated/api-surface.ts from @types/google.maps ${typesVersion}`
);
