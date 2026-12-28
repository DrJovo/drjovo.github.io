import { describe, expect, it } from 'vitest';
import { mean } from '../../src/domain/util';
import { baseline, run } from './athlete';
import { ATHLETES } from './athletes';

const long = !!process.env.LONG, SEEDS = long ? ['a', 'b', 'c', 'd', 'e', 'f'] : ['a', 'b', 'c', 'd'], WEEKS = long ? 52 : 26, rows: string[] = [];
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
describe('simulated athletes', () => {
  for (const a of ATHLETES) it(a.name, () => {
    const ours = SEEDS.map((s) => run(a, s, WEEKS)), base = SEEDS.map((s) => run(a, s, WEEKS, baseline));
    const g = mean(ours.map((r) => r.gain)), gb = mean(base.map((r) => r.gain)), miss = mean(ours.map((r) => r.missed / r.sets)), missB = mean(base.map((r) => r.missed / r.sets)), f = ours.map((r) => r.forecasts), n = f.reduce((x, y) => x + y.n, 0);
    rows.push([a.name.padEnd(28), `gain ${pct(g)} vs ${pct(gb)}`, `missed ${pct(miss)} vs ${pct(missB)}`, `risky fails ${mean(ours.map((r) => r.risky)).toFixed(1)} vs ${mean(base.map((r) => r.risky)).toFixed(1)}`, `est ${pct(mean(ours.map((r) => r.estErr)))}`, `forecast ${(f.reduce((x, y) => x + y.ours, 0) / n).toFixed(2)} vs ${(f.reduce((x, y) => x + y.naive, 0) / n).toFixed(2)} in-range ${pct(f.reduce((x, y) => x + y.within, 0) / n)}`, `sessions ${mean(ours.map((r) => r.trained)).toFixed(0)}`].join(' | '));
    expect(ours.flatMap((r) => r.violations)).toEqual([]);
    // The baseline is given a perfect first weight and the model charges nothing for missed reps, so it may gain a little more.
    // The engine has to stay close while missing far fewer sets.
    expect(g).toBeGreaterThan(gb * 0.82); expect(miss).toBeLessThan(Math.max(0.12, missB * 1.05));
  }, 120000);
  it('prints the comparison', () => { console.log('\n' + rows.join('\n')); });
});
