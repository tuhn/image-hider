// Generates placeholder toolbar/store icons into extension/icons/. Owner replaces them before publishing (SPEC 7).
// Design: dark gray tile with a mid-gray (#808080) "picture" panel and a light mountain silhouette.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './png.mjs';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'extension', 'icons');
const SIZES = [16, 32, 48, 128];

const TILE = [0x5f, 0x63, 0x68, 255];
const PANEL = [0x80, 0x80, 0x80, 255];
const MOUNTAIN = [0xe8, 0xea, 0xed, 255];
const CLEAR = [0, 0, 0, 0];

function pixelFor(size) {
  const radius = size * 0.18;
  const inset = size * 0.16;
  return (x, y) => {
    const cx = x + 0.5;
    const cy = y + 0.5;
    // rounded tile
    const dx = Math.max(radius - cx, 0, cx - (size - radius));
    const dy = Math.max(radius - cy, 0, cy - (size - radius));
    if (dx * dx + dy * dy > radius * radius) return CLEAR;
    const inPanel = cx > inset && cx < size - inset && cy > inset && cy < size - inset;
    if (!inPanel) return TILE;
    // mountain: triangle peaking at 45% width, base on the panel bottom
    const base = size - inset;
    const peakX = size * 0.45;
    const peakY = size * 0.42;
    const halfWidth = ((cy - peakY) / (base - peakY)) * (size * 0.4);
    if (cy > peakY && Math.abs(cx - peakX) < halfWidth) return MOUNTAIN;
    return PANEL;
  };
}

mkdirSync(outDir, { recursive: true });
for (const size of SIZES) {
  const file = join(outDir, `icon-${size}.png`);
  writeFileSync(file, encodePng(size, size, pixelFor(size)));
  console.log(`wrote ${file}`);
}
