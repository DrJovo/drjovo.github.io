// House rules a type checker cannot see: one-way layers, pure logic, plain copy, sane content. Fails with a list.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
const bad = [], files = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : [p]; }), rank = { domain: 0, content: 1, engine: 2, coach: 3, store: 4, ui: 5 };
for (const f of files('src')) {
  const text = readFileSync(f, 'utf8'), rel = relative('src', f).replace(/\\/g, '/'), layer = rel.split('/')[0];
  if (/\p{Extended_Pictographic}/u.test(text.replace(/[©®™↔]/g, ''))) bad.push(`${rel}: emoji`);
  if (/https?:\/\/(?!www\.w3\.org)/.test(text) && !rel.startsWith('content/') ) bad.push(`${rel}: outside address`);
  if (!/\.tsx?$/.test(f)) continue;
  for (const m of text.matchAll(/from '\.\.?\/([a-z]+)\//g)) if (layer in rank && m[1] in rank && rank[m[1]] > rank[layer]) bad.push(`${rel}: imports ${m[1]}`);
  if (['domain', 'engine', 'coach'].includes(layer)) for (const w of [/Math\.random/, /Date\.now/, /new Date\(\)/, /\bdocument\./, /\bwindow\./, /localStorage/, /\bfetch\(/]) if (w.test(text)) bad.push(`${rel}: ${w.source}`);
  if (/\b(eval|innerHTML|dangerouslySetInnerHTML)\b/.test(text)) bad.push(`${rel}: unsafe html`);
  if (layer === 'ui' || layer === 'coach') for (const w of ['unlock your', 'crush it', 'journey', 'beast', 'amazing', 'awesome', 'AI-powered', 'streak']) if (text.toLowerCase().includes(w.toLowerCase())) bad.push(`${rel}: "${w}"`);
}
const lib = JSON.parse(readFileSync('src/content/library.json', 'utf8')), text = JSON.parse(readFileSync('src/content/library-text.json', 'utf8')), by = new Map(lib.map((e) => [e.id, e]));
if (by.size !== lib.length) bad.push('library: repeated id');
const known = new Set([...readFileSync('src/store/defaults.ts', 'utf8').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).concat(['pool', 'track', 'sled', 'rings', 'climbing_wall', 'parallettes', 'sliders', 'trx', 'suspension', 'ski_erg']));
for (const e of lib) {
  const t = text[e.id], easy = ['mobility', 'flexibility', 'warmup', 'breathing', 'cooldown', 'cardio', 'balance'].includes(e.modality); if (!t || !t.description || !t.steps?.length || (!easy && (!t.setup?.length || !t.cues?.length || !t.mistakes?.length))) bad.push(`${e.id}: notes incomplete`);
  for (const k of ['progressions', 'regressions', 'substitutes']) for (const x of e[k]) if (!by.has(x)) bad.push(`${e.id}: ${k} points to ${x}`);
  for (const x of e.regressions) if (by.get(x) && by.get(x).difficulty > e.difficulty) bad.push(`${e.id}: easier version ${x} is harder`); for (const x of e.progressions) if (by.get(x) && by.get(x).difficulty < e.difficulty) bad.push(`${e.id}: harder version ${x} is easier`);
  for (const q of e.equipment) if (!known.has(q)) bad.push(`${e.id}: unknown equipment ${q}`); if (!(e.difficulty >= 1 && e.difficulty <= 5) || !e.primary.length && !['breathing', 'mobility', 'flexibility'].includes(e.modality)) bad.push(`${e.id}: fields`);
}
const seen = new Map(), walk = (id, path) => { if (path.includes(id)) { bad.push(`circle: ${[...path.slice(path.indexOf(id)), id].join(' > ')}`); return; } if (seen.get(id)) return; seen.set(id, 1); for (const x of by.get(id)?.progressions ?? []) if (by.has(x)) walk(x, [...path, id]); }; for (const e of lib) walk(e.id, []);
for (const t of JSON.parse(readFileSync('src/content/skills.json', 'utf8'))) for (const k of t.skills) for (const x of k.prereqs) if (!t.skills.some((q) => q.id === x)) bad.push(`${t.id}/${k.id}: comes after unknown ${x}`);
if (bad.length) { console.log(bad.join('\n')); console.log(`${bad.length} problems`); process.exit(1); } console.log(`Clean: ${files('src').length} files, ${lib.length} exercises.`);
