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

/* eslint-disable @typescript-eslint/no-explicit-any */

import {
  CLASSES,
  ENUMS,
  FUNCTIONS,
  LIBRARIES,
  TAG_NAMES,
} from "./generated/api-surface";
import { __registerMockInstance } from "./registry";

// Fills in everything the hand-written mocks don't cover, based on the
// declarations in @types/google.maps (see src/generated/api-surface.ts):
//
// - enums become plain objects with the real values,
// - classes become generic mocks: every method is a jest.fn(), plain-object
//   constructor options are copied onto the instance, and instances are
//   recorded in `mockInstances`,
// - custom elements are registered under their real tag name,
// - namespace-level functions (e.g. google.maps.geometry.spherical.*) become
//   jest.fn().
//
// Hand-written mocks always take precedence.

const generatedClasses = new Map<string, any>();
const staticMocks: jest.Mock[] = [];

function splitPath(path: string): [string, string] {
  const index = path.lastIndexOf(".");
  return [path.slice(0, index), path.slice(index + 1)];
}

function lookup(root: any, path: string): any {
  // paths are absolute ("google.maps.places.Place"); root is google.maps
  const parts = path.split(".").slice(2);
  let value = root;
  for (const part of parts) {
    if (value === undefined || value === null) return undefined;
    value = value[part];
  }
  return value;
}

function ensureNamespace(root: any, ns: string): any {
  let value = root;
  for (const part of ns.split(".").slice(2)) {
    if (value[part] === undefined) value[part] = {};
    value = value[part];
  }
  return value;
}

function toKebabCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[._]/g, "-")
    .toLowerCase();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function inheritsFrom(ctor: any, base: any): boolean {
  for (let c = ctor; c; c = Object.getPrototypeOf(c)) {
    if (c === base) return true;
  }
  return false;
}

function resolveBase(root: any, base: string | null): any {
  if (base === null) return null;
  if (!base.startsWith("google.maps.")) {
    return (globalThis as any)[base] ?? null;
  }

  const existing = lookup(root, base);
  if (typeof existing === "function") return existing;

  const [ns, name] = splitPath(base);
  if (CLASSES[ns]?.[name]) return getGeneratedClass(root, ns, name);

  // e.g. google.maps.EventTarget, which is only declared as an interface
  return (globalThis as any)[name] ?? null;
}

/**
 * Returns the generic mock for a class declared in @types/google.maps. The
 * class is created on first use and reused afterwards, so that custom
 * elements are only registered once.
 */
export function getGeneratedClass(root: any, ns: string, name: string): any {
  const path = `${ns}.${name}`;
  const cached = generatedClasses.get(path);
  if (cached) return cached;

  const spec = CLASSES[ns][name];
  const Base = resolveBase(root, spec.base) ?? Object;
  const isElement =
    typeof HTMLElement !== "undefined" && inheritsFrom(Base, HTMLElement);
  const isEvent = typeof Event !== "undefined" && inheritsFrom(Base, Event);
  const isError = inheritsFrom(Base, Error);

  const Generated = class extends (Base as any) {
    constructor(...args: any[]) {
      if (isElement) super();
      else if (isEvent)
        super(typeof args[0] === "string" ? args[0] : name.toLowerCase());
      else if (isError) super(...args);
      else super(...args);

      // Only add methods that aren't already defined, so that subclasses
      // can override them.
      for (const method of spec.methods) {
        if (typeof (this as any)[method] !== "function") {
          (this as any)[method] = jest.fn();
        }
      }

      const options = args[0];
      if (!isEvent && !isError && isPlainObject(options)) {
        for (const [key, value] of Object.entries(options)) {
          try {
            (this as any)[key] = value;
          } catch {
            // ignore read-only properties
          }
        }
      }

      if (new.target === Generated) {
        __registerMockInstance(new.target, this);
      }
    }
  };

  Object.defineProperty(Generated, "name", { value: name });

  for (const method of spec.staticMethods) {
    const mock = jest.fn();
    staticMocks.push(mock);
    (Generated as any)[method] = mock;
  }

  if (isElement && typeof customElements !== "undefined") {
    const tagName =
      TAG_NAMES[path] ?? `gmp-mock-${toKebabCase(path.slice(12))}`;
    if (!customElements.get(tagName)) {
      customElements.define(tagName, Generated as any);
    }
  }

  generatedClasses.set(path, Generated);

  return Generated;
}

/**
 * Adds every enum, class and function from @types/google.maps that isn't
 * present in `root` (the google.maps namespace object).
 */
export function addGeneratedMocks(root: any): void {
  for (const mock of staticMocks) mock.mockClear();

  for (const [ns, enums] of Object.entries(ENUMS)) {
    const target = ensureNamespace(root, ns);
    for (const [name, values] of Object.entries(enums)) {
      if (target[name] === undefined) target[name] = { ...values };
    }
  }

  // Resolve classes in a stable order; bases are created on demand.
  for (const [ns, classes] of Object.entries(CLASSES)) {
    const target = ensureNamespace(root, ns);
    for (const name of Object.keys(classes)) {
      if (target[name] === undefined) {
        target[name] = getGeneratedClass(root, ns, name);
      }
    }
  }

  for (const [ns, functions] of Object.entries(FUNCTIONS)) {
    const target = ensureNamespace(root, ns);
    for (const name of functions) {
      if (target[name] === undefined) target[name] = jest.fn();
    }
  }
}

/**
 * Returns the object `google.maps.importLibrary(name)` resolves to, built
 * from the current contents of the global google.maps namespace.
 */
export function getLibrary(root: any, name: string): any {
  const keys = LIBRARIES[name];
  if (!keys) return undefined;

  const library: Record<string, unknown> = {};
  for (const [key, path] of Object.entries(keys)) {
    library[key] = lookup(root, path);
  }

  return library;
}
