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

import { initialize, mockInstances } from "./index";
import { CLASSES, ENUMS, FUNCTIONS, LIBRARIES } from "./generated/api-surface";

beforeEach(() => {
  initialize();
});

const get = (path: string): any =>
  path
    .split(".")
    .slice(2)
    .reduce((value: any, key) => value?.[key], google.maps);

describe("api surface", () => {
  test.each(Object.keys(LIBRARIES))(
    "importLibrary(%p) defines every key",
    async (name) => {
      const library: any = await google.maps.importLibrary(name);

      for (const key of Object.keys(LIBRARIES[name])) {
        expect([key, library[key]]).not.toEqual([key, undefined]);
      }
    }
  );

  test("every enum has the values from @types/google.maps", () => {
    for (const [ns, enums] of Object.entries(ENUMS)) {
      for (const [name, values] of Object.entries(enums)) {
        expect([`${ns}.${name}`, get(`${ns}.${name}`)]).toEqual([
          `${ns}.${name}`,
          expect.objectContaining(values),
        ]);
      }
    }
  });

  test("every class and function exists", () => {
    for (const [ns, classes] of Object.entries(CLASSES)) {
      for (const name of Object.keys(classes)) {
        expect([`${ns}.${name}`, typeof get(`${ns}.${name}`)]).toEqual([
          `${ns}.${name}`,
          "function",
        ]);
      }
    }
    for (const [ns, functions] of Object.entries(FUNCTIONS)) {
      for (const name of functions) {
        expect([`${ns}.${name}`, typeof get(`${ns}.${name}`)]).toEqual([
          `${ns}.${name}`,
          "function",
        ]);
      }
    }
  });

  test("unknown libraries are rejected", async () => {
    await expect(google.maps.importLibrary("nope")).rejects.toThrow(
      "unknown library name: nope"
    );
  });
});

describe("generated class mocks", () => {
  test("methods are mocks and options are applied", async () => {
    const { Place } = (await google.maps.importLibrary(
      "places"
    )) as google.maps.PlacesLibrary;

    const place = new Place({ id: "some-place-id" });

    expect(place.id).toBe("some-place-id");
    expect(jest.isMockFunction(place.fetchFields)).toBe(true);
    expect(jest.isMockFunction(Place.searchByText)).toBe(true);
    expect(mockInstances.get(Place)).toEqual([place]);
  });

  test("static method mocks are cleared by initialize()", () => {
    google.maps.places.Place.searchByText({ textQuery: "pizza" } as any);
    expect(google.maps.places.Place.searchByText).toHaveBeenCalledTimes(1);

    initialize();

    expect(google.maps.places.Place.searchByText).not.toHaveBeenCalled();
    expect(mockInstances.get(google.maps.places.Place)).toEqual([]);
  });

  test("custom elements are registered under their tag names", () => {
    const map = document.createElement("gmp-map");
    const autocomplete = document.createElement("gmp-place-autocomplete");

    expect(map).toBeInstanceOf(google.maps.MapElement);
    expect(autocomplete).toBeInstanceOf(
      google.maps.places.PlaceAutocompleteElement
    );
    expect(mockInstances.get(google.maps.MapElement)).toEqual([map]);
  });

  test("element subclasses inherit from their base mocks", () => {
    const marker = new google.maps.maps3d.Marker3DInteractiveElement();

    expect(marker).toBeInstanceOf(google.maps.maps3d.Marker3DElement);
    expect(marker).toBeInstanceOf(HTMLElement);
  });

  test("generated classes extend the hand-written MVCObject", () => {
    const overlay = new google.maps.GroundOverlay("https://example.com", {
      north: 1,
      south: 0,
      east: 1,
      west: 0,
    });

    expect(overlay).toBeInstanceOf(google.maps.MVCObject);
    expect(jest.isMockFunction(overlay.setMap)).toBe(true);
    expect(jest.isMockFunction(overlay.addListener)).toBe(true);
  });

  test("subclasses can override generated methods", () => {
    const bounds = { north: 1, south: 0, east: 1, west: 0 };

    class TestOverlay extends google.maps.GroundOverlay {
      public getOpacity() {
        return 0.5;
      }
    }

    expect(new TestOverlay("https://example.com", bounds).getOpacity()).toBe(
      0.5
    );
  });

  test("events can be constructed", () => {
    const event = new google.maps.places.PlaceSelectEvent("gmp-select");

    expect(event).toBeInstanceOf(Event);
    expect(event.type).toBe("gmp-select");
  });

  test("namespace functions are mocks", () => {
    const { spherical } = google.maps.geometry;

    spherical.computeDistanceBetween({ lat: 0, lng: 0 }, { lat: 1, lng: 1 });

    expect(spherical.computeDistanceBetween).toHaveBeenCalledTimes(1);
  });
});
