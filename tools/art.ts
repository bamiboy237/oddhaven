// One build owns both the atlas and its tile indices. Requires uv and Bun.
import { join } from "node:path";
import { loadTiledMap } from "../packages/engine/src/map";

export async function generateArt(places: {name: string}[]) {
  const root = join(import.meta.dir, "..");
  const result = Bun.spawn(["uv", "run", "--script", "tools/illustrate.py"], {
    cwd: root, stdin: new Blob([JSON.stringify(places)]), stdout: "pipe", stderr: "inherit",
  });
  const json = await new Response(result.stdout).text();
  if (await result.exited !== 0) throw new Error("Art generation failed");
  const tiled = JSON.parse(json);
  const { width, height, locations, walkable, paths } = loadTiledMap(tiled);
  const spawn = 65 * width + 38;
  if (!walkable[spawn] || !paths[spawn] || locations.length !== 37) {
    throw new Error("Invalid spawn or roster");
  }

  // Check the pedestrian network independently. A lawn shortcut can hide a broken bridge.
  const seen = new Set([spawn]);
  for (const i of seen) {
    for (const next of [i - width, i + width, i - 1, i + 1]) {
      if (next < 0 || next >= width * height || !paths[next]) continue;
      if (Math.abs(next % width - i % width) <= 1) seen.add(next);
    }
  }
  for (const place of locations) {
    if (!seen.has(place.y * width + place.x)) {
      throw new Error(`No footpath to ${place.id} at ${place.x},${place.y}`);
    }
  }
  for (let i = 0; i < paths.length; i++) {
    if (paths[i] && (!walkable[i] || !seen.has(i))) {
      throw new Error(`Blocked or isolated path at ${i % width},${Math.floor(i / width)}`);
    }
  }
  for (const layer of tiled.layers) {
    if (layer.data?.some((gid: number) => gid < 0 || gid > tiled.tilesets[0].tilecount)) {
      throw new Error("Invalid tile in " + layer.name);
    }
  }
  for (const folder of ["client/public/assets", "shared/src/data", "server/src/data"]) {
    await Bun.write(join(root, "packages", folder, "town.json"), json);
  }
  console.log(locations.length, "destinations reachable,", seen.size, "connected footpath tiles");
}

if (import.meta.main) await Bun.$`bun run ${join(import.meta.dir, "town.ts")}`;
