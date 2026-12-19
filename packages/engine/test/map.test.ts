import { describe, expect, test } from "bun:test";
import { findLocation, isWalkable, loadTiledMap, nearestWalkableTile } from "../src/map.js";
import mapJson from "../src/data/town-placeholder.json";

const map = loadTiledMap(mapJson);

describe("Tiled map loading", () => {
  test("loads dimensions and all points of interest", () => {
    expect(map.width).toBe(64);
    expect(map.height).toBe(48);
    expect(map.locations.length).toBe(27);
    const library = findLocation(map, "library");
    expect(library?.label).toBe("Library");
    expect(library?.x).toBe(26);
  });

  test("borders and the building block are blocked, POIs are walkable", () => {
    expect(isWalkable(map, 0, 0)).toBe(false);
    expect(isWalkable(map, 51, 25)).toBe(false);
    expect(isWalkable(map, 32, 24)).toBe(true);
    expect(isWalkable(map, 8, 30)).toBe(true);
  });

  test("maps without a footpaths layer default to open ground", () => {
    expect(map.paths.every((value) => value === 0)).toBe(true);
  });

  test("reads a footpaths marker layer when present", () => {
    const tiled = {
      width: 4,
      height: 2,
      tilewidth: 32,
      layers: [
        { name: "collision", type: "tilelayer", data: new Array(8).fill(0) },
        { name: "footpaths", type: "tilelayer", data: [1, 1, 0, 0, 0, 1, 0, 0] },
      ],
    };
    const withPaths = loadTiledMap(tiled);
    expect(Array.from(withPaths.paths)).toEqual([1, 1, 0, 0, 0, 1, 0, 0]);
  });

  test("nearestWalkableTile snaps a blocked tile to the closest open one", () => {
    const snapped = nearestWalkableTile(map, 51, 25)!;
    expect(isWalkable(map, snapped[0], snapped[1])).toBe(true);
    expect(Math.max(Math.abs(snapped[0] - 51), Math.abs(snapped[1] - 25))).toBe(2);
    expect(nearestWalkableTile(map, 32, 24)).toEqual([32, 24]);
  });
});
