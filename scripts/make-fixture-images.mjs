// Generates the PNG assets used by tests/fixtures/*.html. Colours are chosen far from #808080
// so pixel assertions can tell "hidden" from "shown".
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './png.mjs';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'assets');

const images = {
  // opaque red/blue checkerboard
  'checker.png': [160, 120, (x, y) => ((Math.floor(x / 20) + Math.floor(y / 20)) % 2 ? [220, 30, 30, 255] : [30, 60, 220, 255])],
  // wide variant for srcset 2x
  'checker-2x.png': [320, 240, (x, y) => ((Math.floor(x / 40) + Math.floor(y / 40)) % 2 ? [220, 30, 30, 255] : [30, 60, 220, 255])],
  // green, used by <picture> <source>
  'green.png': [160, 120, () => [20, 180, 60, 255]],
  // yellow disc on a fully transparent background
  'transparent.png': [120, 120, (x, y) => ((x - 60) ** 2 + (y - 60) ** 2 < 45 ** 2 ? [240, 200, 0, 255] : [0, 0, 0, 0])],
  // orange, used as a CSS background
  'bg.png': [200, 100, (x) => [250, 120 + Math.floor(x / 4), 0, 255]],
  // purple, used by pseudo-element backgrounds
  'pseudo.png': [80, 80, () => [140, 40, 200, 255]],
  // video poster: cyan
  'poster.png': [320, 180, () => [0, 200, 220, 255]],
};

mkdirSync(outDir, { recursive: true });
for (const [name, [w, h, fn]] of Object.entries(images)) {
  const file = join(outDir, name);
  writeFileSync(file, encodePng(w, h, fn));
  console.log(`wrote ${file}`);
}
