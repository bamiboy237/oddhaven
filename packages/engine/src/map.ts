/**
 * Tiled map loading. The engine reads the same JSON the Phaser client renders,
 * so headless and graphical runs share one town. It only needs the collision
 * grid and the point-of-interest objects; tilesets and art are client-only.
 */

export interface MapLocation {
  id: string;
  label: string;
  /** Tile coordinates. */
  x: number;
  y: number;
}

export interface TownMap {
  width: number;
  height: number;
  tileWidth: number;
  /** 1 = walkable, 0 = blocked. Index is y * width + x. */
  walkable: Uint8Array;
  /** 1 = authored footpath lane, 0 = open ground. Optional layer. */
  paths: Uint8Array;
  locations: MapLocation[];
}

interface TiledProperty {
  name: string;
  value: unknown;
}

interface TiledObject {
  name: string;
  type: string;
  x: number;
  y: number;
  properties?: TiledProperty[];
}

interface TiledLayer {
  name: string;
  type: string;
  data?: number[];
  objects?: TiledObject[];
  properties?: TiledProperty[];
}

interface TiledFile {
  width: number;
  height: number;
  tilewidth: number;
  layers: TiledLayer[];
}

function isCollisionLayer(layer: TiledLayer): boolean {
  if (layer.type !== "tilelayer") return false;
  if (layer.name === "collision") return true;
  return (layer.properties ?? []).some(
    (p) => p.name === "collision" && p.value === true,
  );
}

function objectProperty(object: TiledObject, name: string): unknown {
  return (object.properties ?? []).find((p) => p.name === name)?.value;
}

export function loadTiledMap(json: unknown): TownMap {
  const tiled = json as TiledFile;
  if (
    !tiled ||
    typeof tiled.width !== "number" ||
    typeof tiled.height !== "number" ||
    !Array.isArray(tiled.layers)
  ) {
    throw new Error("Not a Tiled map file: missing width, height or layers.");
  }

  const { width, height, tilewidth } = tiled;
  const walkable = new Uint8Array(width * height).fill(1);
  const paths = new Uint8Array(width * height);
  const locations: MapLocation[] = [];

  for (const layer of tiled.layers) {
    if (isCollisionLayer(layer)) {
      const data = layer.data ?? [];
      if (data.length !== width * height) {
        throw new Error(
          `Collision layer \`${layer.name}\` has ${data.length} tiles, expected ${width * height}.`,
        );
      }
      for (let i = 0; i < data.length; i++) {
        // In Tiled, tile id 0 means empty. Any non-zero collision tile blocks.
        if (data[i] !== 0) walkable[i] = 0;
      }
    }
    if (layer.type === "tilelayer" && layer.name === "footpaths") {
      const data = layer.data ?? [];
      if (data.length !== width * height) {
        throw new Error(
          `Footpaths layer has ${data.length} tiles, expected ${width * height}.`,
        );
      }
      for (let index = 0; index < data.length; index++) {
        if (data[index] !== 0) paths[index] = 1;
      }
    }
    if (layer.type === "objectgroup") {
      for (const object of layer.objects ?? []) {
        if (object.type !== "poi") continue;
        const label = objectProperty(object, "label");
        locations.push({
          id: object.name,
          label: typeof label === "string" ? label : object.name,
          x: Math.floor(object.x / tilewidth),
          y: Math.floor(object.y / tilewidth),
        });
      }
    }
  }

  return { width, height, tileWidth: tilewidth, walkable, paths, locations };
}

export function findLocation(
  map: TownMap,
  id: string,
): MapLocation | undefined {
  return map.locations.find((location) => location.id === id);
}

export function isWalkable(map: TownMap, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  return map.walkable[y * map.width + x] === 1;
}

/** Nearest walkable tile to the given tile, by expanding squares. Null only
 * when the entire map is blocked. */
export function nearestWalkableTile(
  map: TownMap,
  x: number,
  y: number,
): [number, number] | null {
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
  for (let radius = 0; radius < Math.max(map.width, map.height); radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const nx = clamp(x + dx, map.width - 1);
        const ny = clamp(y + dy, map.height - 1);
        if (isWalkable(map, nx, ny)) return [nx, ny];
      }
    }
  }
  return null;
}
