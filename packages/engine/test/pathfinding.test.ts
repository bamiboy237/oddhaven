import { describe, expect, test } from "bun:test";
import { findPath } from "../src/pathfinding.js";
import type { TownMap } from "../src/map.js";

function blankMap(width: number, height: number, blocked: Array<[number, number]>): TownMap {
  const walkable = new Uint8Array(width * height).fill(1);
  for (const [x, y] of blocked) walkable[y * width + x] = 0;
  return {
    width,
    height,
    tileWidth: 32,
    walkable,
    paths: new Uint8Array(width * height),
    locations: [],
  };
}

describe("A* pathfinding", () => {
  test("returns a straight path on open ground", () => {
    const map = blankMap(10, 10, []);
    const path = findPath(map, [1, 1], [6, 1]);
    expect(path).toEqual([[2, 1], [3, 1], [4, 1], [5, 1], [6, 1]]);
  });

  test("routes around a wall through the gap", () => {
    const wall: Array<[number, number]> = [];
    for (let y = 0; y < 10; y++) {
      if (y !== 7) wall.push([5, y]);
    }
    const map = blankMap(10, 10, wall);
    const path = findPath(map, [1, 1], [8, 1]);
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(8);
    for (const [x, y] of path!) {
      expect(map.walkable[y * 10 + x]).toBe(1);
    }
    expect(path!.at(-1)).toEqual([8, 1]);
  });

  test("returns null when the goal is unreachable", () => {
    const wall: Array<[number, number]> = [];
    for (let y = 0; y < 10; y++) wall.push([5, y]);
    const map = blankMap(10, 10, wall);
    expect(findPath(map, [1, 1], [8, 1])).toBeNull();
  });

  test("returns an empty path when already at the goal", () => {
    const map = blankMap(10, 10, []);
    expect(findPath(map, [3, 3], [3, 3])).toEqual([]);
  });
});
