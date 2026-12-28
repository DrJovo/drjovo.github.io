// Keeps the download honest: what has to load before the first screen, compressed.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const kb = (f) => gzipSync(readFileSync(`dist/assets/${f}`)).length / 1024, all = readdirSync('dist/assets'), first = all.filter((f) => /^(index|library-(?!text))/.test(f)), n = first.reduce((a, f) => a + kb(f), 0);
console.log(`First screen ${n.toFixed(0)} KB, everything ${all.reduce((a, f) => a + kb(f), 0).toFixed(0)} KB compressed`); if (n > 200) { console.error('Over the 200 KB limit'); process.exit(1); }
