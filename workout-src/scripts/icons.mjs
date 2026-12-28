// Draws the PNG icons from public/icon.svg. Run once after changing the drawing.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
const svg = readFileSync('public/icon.svg', 'utf8'), b = await chromium.launch(), p = await b.newPage();
for (const [name, size, pad] of [['icon-192', 192, 0], ['icon-512', 512, 0], ['icon-maskable-512', 512, 0.1]]) {
  await p.setViewportSize({ width: size, height: size }); await p.setContent(`<body style="margin:0;background:#123527"><div style="padding:${size * pad}px"><img width="${size * (1 - 2 * pad)}" style="display:block" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">`);
  await p.waitForTimeout(100); await p.screenshot({ path: `public/${name}.png` });
}
await b.close();
