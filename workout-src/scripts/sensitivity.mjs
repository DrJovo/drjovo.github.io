/** Nudges the engine's own choices by about a quarter, one at a time, and runs the simulated athletes on each copy. A design that breaks here is fragile. */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const P = 'src/engine/progress.ts', S = 'src/engine/strength.ts';
const CASES = [
  ['as built', null],
  ['smaller weight steps', P, 'kg0 * 1.1)', 'kg0 * 1.075)'], ['bigger weight steps', P, 'kg0 * 1.1)', 'kg0 * 1.125)'],
  ['open sets stop earlier', P, 'hi + 10', 'hi + 7'], ['open sets stop later', P, 'hi + 10', 'hi + 13'],
  ['lighter after time off', P, '? 0.05 : gap < 42 ? 0.08 : gap < 90 ? 0.18 : 0.3', '? 0.063 : gap < 42 ? 0.1 : gap < 90 ? 0.225 : 0.375'], ['heavier after time off', P, '? 0.05 : gap < 42 ? 0.08 : gap < 90 ? 0.18 : 0.3', '? 0.038 : gap < 42 ? 0.06 : gap < 90 ? 0.135 : 0.225'],
  ['time off counts sooner', P, 'COMEBACK_DAYS = 12', 'COMEBACK_DAYS = 9'], ['time off counts later', P, 'COMEBACK_DAYS = 12', 'COMEBACK_DAYS = 15'],
  ['finding the weight slower', P, 'kg0 * 1.35', 'kg0 * 1.26'], ['finding the weight faster', P, 'kg0 * 1.35', 'kg0 * 1.44'],
  ['more careful estimates', P, 'est.e1rm * Math.exp(-est.sd)', 'est.e1rm * Math.exp(-1.25 * est.sd)'], ['bolder estimates', P, 'est.e1rm * Math.exp(-est.sd)', 'est.e1rm * Math.exp(-0.75 * est.sd)'],
  ['less trust in one set', S, 'Math.max(o.sd, 0.06)', 'Math.max(o.sd, 0.075)'], ['more trust in one set', S, 'Math.max(o.sd, 0.06)', 'Math.max(o.sd, 0.045)'],
];
let broke = 0;
for (const [name, file, from, to] of CASES) {
  const dir = '.cache/sens'; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); for (const f of ['src', 'test', 'package.json', 'tsconfig.json']) cpSync(f, `${dir}/${f}`, { recursive: true });
  if (file) { const t = readFileSync(`${dir}/${file}`, 'utf8'); if (!t.includes(from)) throw Error(`${name}: "${from}" is gone from ${file}`); writeFileSync(`${dir}/${file}`, t.replaceAll(from, to)); }
  const r = spawnSync(process.execPath, ['../../node_modules/vitest/vitest.mjs', 'run', 'test/sim/sim.test.ts', '--root', '.', '--disable-console-intercept'], { cwd: dir, encoding: 'utf8' }), out = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, ''), rows = [...out.matchAll(/gain (-?[\d.]+)% vs (-?[\d.]+)% \| missed ([\d.]+)%/g)], avg = (i) => (rows.reduce((a, x) => a + +x[i], 0) / rows.length).toFixed(1), failed = +(out.match(/Tests\s+(\d+) failed/)?.[1] ?? 0);
  if (failed) broke++; console.log(name.padEnd(28), `gain ${avg(1)}%`, `missed sets ${avg(3)}%`, failed ? `${failed} checks failed: ${[...new Set([...out.matchAll(/×\s+(.*?)\s+\d+ms/g)].map((m) => m[1]))].join(', ')}` : 'all checks hold');
}
rmSync('.cache/sens', { recursive: true, force: true }); console.log(broke ? `${broke} of ${CASES.length - 1} changes broke a check` : 'No change broke a check');
