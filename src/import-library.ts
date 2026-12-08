/**
 * Copyright 2022 Google LLC. All Rights Reserved.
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

import { getLibrary } from "./generated-mocks";

/**
 * Mock for `google.maps.importLibrary()`. The returned library contains the
 * values that are currently set on the global `google.maps` namespace, so
 * replacing e.g. `google.maps.Map` in a test also changes the result of
 * `importLibrary("maps")`.
 */
export const importLibrary = jest.fn(async (name: string): Promise<any> => {
  const library = getLibrary(google.maps, name);
  if (library === undefined) {
    throw new TypeError(`unknown library name: ${name}`);
  }

  return library;
});
