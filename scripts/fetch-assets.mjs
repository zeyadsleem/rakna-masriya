// Binary assets are deploy-only (snapshot pushes are text-only).
// This restores any missing asset from the live site so a fresh clone runs.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const BASE = "https://rakna-masriya.pages.dev";
const FILES = [
  "assets/wheel.png","assets/brake.png","assets/gas.png",
  "assets/facade-brick.webp","assets/skyline.webp",
  "assets/icons/camera.png","assets/icons/coins.png","assets/icons/garage.png",
  "assets/icons/horn.png","assets/icons/pause.png","assets/icons/pedal-icon.png",
  "assets/icons/sound.png","assets/icons/star.png","assets/icons/wheel-icon.png",
  "icons/icon-192.png","icons/icon-512.png",
];
for (const f of FILES) {
  const dest = join("public", f);
  if (existsSync(dest)) continue;
  const res = await fetch(`${BASE}/${f}`);
  if (!res.ok) { console.warn(`skip ${f}: ${res.status}`); continue; }
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  console.log(`fetched ${f}`);
}
