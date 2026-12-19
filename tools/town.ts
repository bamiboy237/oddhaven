// Run bun tools/town.ts to regenerate the art, Tiled maps and previews together.
import { generateArt } from "./art";

const destinations: [string, string, number, number][] = [
  ["pier", "Fishing Pier", 11, 47],
  ["town-square", "Town Square", 43, 41],
  ["library", "Library", 34, 37],
  ["town-hall", "Town Hall", 45, 36],
  ["cafe", "Rustproof Cafe", 21, 45],
  ["market", "Bellwether Market", 54, 38],
  ["bakery", "Ashby Bakery", 61, 38],
  ["post-office", "Post Office", 32, 48],
  ["sheriff-office", "Sheriff's Office", 57, 48],
  ["clinic", "Clinic", 49, 50],
  ["radio-station", "Radio Oddhaven", 68, 38],
  ["depot", "Bus Depot", 78, 38],
  ["boarding-house", "Boarding House", 86, 37],
  ["observatory", "Observatory", 77, 10],
  ["mine", "Abandoned Mine", 91, 8],
  ["lighthouse", "Lighthouse", 7, 35],
  ["house-01", "House", 30, 79],
  ["house-02", "House", 57, 57],
  ["house-03", "House", 12, 12],
  ["house-04", "House", 79, 55],
  ["house-05", "House", 87, 72],
  ["inherited-house", "The Inherited House", 38, 65],
  ["house-06", "House", 52, 78],
  ["house-07", "House", 69, 75],
  ["house-08", "House", 23, 13],
  ["house-09", "House", 35, 15],
  ["house-10", "House", 10, 25],
  ["house-11", "House", 21, 27],
  ["house-12", "House", 31, 26],
  ["house-13", "House", 51, 27],
  ["house-14", "House", 62, 26],
  ["house-15", "House", 76, 27],
  ["house-16", "House", 88, 25],
  ["gatehouse", "Cemetery Gatehouse", 54, 16],
  ["cemetery", "Cemetery", 58, 10],
  ["waterfall", "Waterfall", 70, 12],
  ["north-trail", "North Trailhead", 45, 16],
];

const places = destinations.map(([name, label, x, y], index) => ({
  id: 100 + index, name, type: "poi", x: x * 32, y: y * 32, width: 32, height: 32,
  properties: [{ name: "label", type: "string", value: label }],
}));

await generateArt(places);
