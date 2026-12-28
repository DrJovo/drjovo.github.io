import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diffDays } from '../../src/domain/util';
import { ATHLETES } from './athletes';
import { print, transcript, type Entry } from './transcript';

const BANNED = /crush|amazing|awesome|great job|keep it up|you got this|don.t give up|beast|smash|we missed you|proud of you|\bepic\b|unleash|journey|!/i;
const words = (t: string) => t.split(/\s+/).length;
describe('twelve weeks of the coach', () => {
  for (const i of [0, 2, 4, 5, 8, 9, 12]) {
    const a = ATHLETES[i]; let log: Entry[] = [];
    it(`${a.name}: never repeats, stays short and reads like a person`, () => {
      log = transcript(a, 'talk'); const dir = process.env.TRANSCRIPTS; if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(`${dir}/${a.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`, `${a.name}\n${print(log)}\n`); }
      const spoken = log.filter((x) => x.where === 'open' || x.where === 'set'), seen = new Map<string, string>(); let prev = '';
      for (const x of spoken) { const last = seen.get(x.text); if (last && x.type !== 'stop') expect(diffDays(x.day, last), x.text).toBeGreaterThanOrEqual(21); seen.set(x.text, x.day); if (x.type !== 'stop') { const h = x.text.split(/\s+/).slice(0, 2).join(' ').toLowerCase(); expect(h, x.text).not.toBe(prev); prev = h; } }
      for (const x of log) { expect(x.text).not.toMatch(BANNED); expect(x.text).not.toMatch(/ {2}|undefined|NaN|null|(?<![\d.])1 (reps|sets|days|weeks|sessions)\b|\bone (reps|sets|days|weeks|sessions)\b|\.\.|\$\{|Infinity|\d\.\d{3}/); expect(x.text).toMatch(/[.?”a-z0-9)]$/); if (x.where !== 'week' && x.where !== 'next') expect(words(x.text), x.text).toBeLessThanOrEqual(40); if (x.where === 'week') expect(words(x.text)).toBeLessThan(120); }
      const perDay = new Map<string, number>(); for (const x of log) if (x.where === 'open') perDay.set(x.day, (perDay.get(x.day) ?? 0) + 1); expect(Math.max(...perDay.values())).toBe(1);
    });
    it(`${a.name}: every number in an opener is in its evidence`, () => {
      const bad: string[] = []; for (const x of log) if (x.where === 'open' || x.where === 'set') { const ev = x.why.join(' '), nums = x.text.replace(/12 pull-ups/g, '').match(/\d+(\.\d+)?/g) ?? []; for (const n of nums) if (!ev.includes(n) && !(x.type === 'bias' && +n < 6)) bad.push(`${x.type}: ${n} in "${x.text}" [${ev}]`); }
      expect(bad.slice(0, 12)).toEqual([]);
    });
    it(`${a.name}: a line about more really asks for more`, () => {
      const amt = (t: string) => { const m = t.split(/[:,] /).at(-1)!.match(/^([\d.]+)(?: x ([\d.]+))?/); return m ? (m[2] ? { kg: +m[1], n: +m[2] } : { kg: 0, n: +m[1] }) : null; };
      for (const x of log) { if (x.type !== 'today-up' && !(x.type === 'today-hold' && /one better|one more rep|^Beat|past it|grows by/i.test(x.text))) continue; const was = amt(x.why[0]), now = amt(x.why[2]); if (!was || !now || /assist/i.test(x.why.join(' '))) continue; if (x.type === 'today-up') expect(now.kg, `${x.text} [${x.why}]`).toBeGreaterThan(was.kg); else expect(now.n, `${x.text} [${x.why}]`).toBeGreaterThan(was.n); }
    });
    it(`${a.name}: a big drop is a big drop`, () => { for (const x of log) if (x.type === 'drop') { const [b, c] = (x.why.join(' ').match(/(\d+)(?= reps| ?$|,| This|$)/g) ?? []).map(Number); if (b && c) expect(c, x.text).toBeLessThanOrEqual(b * 0.8 + 0.01); } });
  }
  it('says the same thing given the same data', () => { expect(print(transcript(ATHLETES[0], 'talk', 6))).toBe(print(transcript(ATHLETES[0], 'talk', 6))); });
});
