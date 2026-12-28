// Builds src/lib/item-meta.json from PrismarineJS minecraft-data (https://github.com/PrismarineJS/minecraft-data):
// each item's stack size, and the last listed Minecraft version that did not have it yet.
// Run: bun tools/item-meta/build.mjs
import { readFileSync, writeFileSync } from "node:fs";

const RAW = "https://raw.githubusercontent.com/PrismarineJS/minecraft-data/master/data";
const get = async (path) => {
  const res = await fetch(`${RAW}/${path}`);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
};
const parts = (v) => v.split(".").map(Number);
const compare = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

const paths = (await get("dataPaths.json")).pc;
// Item IDs took their present form in 1.13; only versions with an item list of their own are read.
const versions = Object.keys(paths)
  .filter((v) => /^\d+\.\d+(\.\d+)?$/.test(v) && paths[v].items === `pc/${v}` && compare(v, "1.13") >= 0)
  .sort(compare);

const stack = {};
const after = {};
let previous = "";
for (const version of versions) {
  for (const item of await get(`pc/${version}/items.json`)) {
    if (!(item.name in after) && previous) after[item.name] = previous;
    if (!(item.name in after)) after[item.name] = "";
    if (item.stackSize !== 64) stack[item.name] = item.stackSize;
    else delete stack[item.name];
  }
  previous = version;
}
for (const id of Object.keys(after)) if (!after[id]) delete after[id];
// Items the picker lists that minecraft-data doesn't know yet are newer than its newest version.
const known = new Set(Object.keys(after).concat(Object.keys(stack)));
const base = new Set();
for (const item of await get(`pc/${previous}/items.json`)) base.add(item.name);
for (const tab of JSON.parse(readFileSync("src/lib/creative-tabs.json", "utf8")).tabs)
  for (const id of tab.items) if (!known.has(id) && !base.has(id)) after[id] = previous;
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync("src/lib/item-meta.json", `${JSON.stringify({ versions, stack: sorted(stack), after: sorted(after) })}\n`);
console.log(`${versions.length} versions, ${Object.keys(stack).length} stack sizes, ${Object.keys(after).length} later items`);
