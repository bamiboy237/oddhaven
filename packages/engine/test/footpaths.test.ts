import { describe, expect, test } from "bun:test";
import { findPath } from "../src/pathfinding.js";
import type { TownMap } from "../src/map.js";

function mapWithPaths(width: number, height: number, pathTiles: Array<[number, number]>): TownMap {
  const walkable = new Uint8Array(width * height).fill(1);
  const paths = new Uint8Array(width * height);
  for (const [x, y] of pathTiles) paths[y * width + x] = 1;
  return { width, height, tileWidth: 32, walkable, paths, locations: [] };
}

describe("footpath preference", () => {
  test("prefers a slightly longer lane over the direct grass route", () => {
    // Direct: 8 grass tiles (cost 13.2). Lane: 2 down + 8 across + 2 up = 12
    // path tiles (cost 12), so the lane wins.
    const lane: Array<[number, number]> = [];
    for (let y = 1; y <= 3; y++) lane.push([1, y]);
    for (let x = 1; x <= 9; x++) lane.push([x, 3]);
    for (let y = 1; y <= 3; y++) lane.push([9, y]);
    const map = mapWithPaths(12, 6, lane);
    const path = findPath(map, [1, 1], [9, 1]);
    expect(path).not.toBeNull();
    const pathTiles = path!.filter(([x, y]) => map.paths[y * 12 + x] === 1);
    expect(pathTiles.length).toBeGreaterThanOrEqual(path!.length - 2);
  });

  test("without lanes it takes the direct route", () => {
    const map = mapWithPaths(12, 6, []);
    const path = findPath(map, [1, 1], [9, 1]);
    expect(path).toEqual([
      [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1], [9, 1],
    ]);
  });

  test("a blocked lane tile does not override collision", () => {
    const lane: Array<[number, number]> = [];
    for (let x = 1; x <= 9; x++) lane.push([x, 1]);
    const map = mapWithPaths(12, 6, lane);
    map.walkable[1 * 12 + 5] = 0;
    const path = findPath(map, [1, 1], [9, 1]);
    expect(path).not.toBeNull();
    expect(path!.some(([x, y]) => x === 5 && y === 1)).toBe(false);
  });
});
