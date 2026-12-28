import { diffDays, longDay, MONTHS, WEEKDAYS, weekday } from '../domain/util';

const SMALL = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** Small counts read better as words. Weights and reps stay as digits. */
export const word = (n: number) => (Number.isInteger(n) && n >= 1 && n <= 12 ? SMALL[n] : String(n));
export const Word = (n: number) => cap(word(n));
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const count = (n: number, one: string, many = `${one}s`) => `${n === 0 ? 'no' : word(n)} ${n === 1 ? one : many}`;
/** The last thing said on Today or between sets. Summaries do not count toward repeated openings. */
export const lastHead = (said: { type: string; head: string }[]) => said.filter((x) => /^(open|set):/.test(x.type)).at(-1)?.head;
export const nth = (n: number) => ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][n] ?? `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
/** The way a person refers to a past day. Reads well after "on", "since" or alone: see `on`. */
export function when(day: string, today: string): string {
  const n = diffDays(today, day); if (n === 0) return 'today'; if (n === -1) return 'tomorrow'; if (n < 0) return n > -7 ? WEEKDAYS[weekday(day)] : longDay(day); if (n === 1) return 'yesterday'; if (n < 7) return WEEKDAYS[weekday(day)]; if (n < 14) return `last ${WEEKDAYS[weekday(day)]}`;
  if (n < 49) return `${word(Math.round(n / 7))} weeks ago`; const m = MONTHS[+day.slice(5, 7) - 1]; return n < 330 ? `back in ${m}` : `in ${m} ${day.slice(0, 4)}`;
}
export const on = (day: string, today: string) => { const w = when(day, today); return WEEKDAYS.some((x) => w.startsWith(x)) ? `on ${w}` : w; };
export const When = (day: string, today: string) => cap(on(day, today));
const PROPER = /\b(romanian|bulgarian|arnold|nordic|pallof|pendlay|smith|turkish|copenhagen|cossack|ez|rdl|t-bar|l-sit|v-sit|ab)\b/g;
/** A name inside a sentence: lower case, without the bracketed variant, proper nouns and a closing letter kept. */
export const lower = (s: string) => s.replace(/\s*\(.*?\)/g, '').replace(/^.*?(?= [A-Z]$|$)/, (m) => m.toLowerCase()).replace(PROPER, (m) => ({ ez: 'EZ', rdl: 'RDL', 't-bar': 'T-bar', 'l-sit': 'L-sit', 'v-sit': 'V-sit', ab: 'ab' })[m] ?? m.charAt(0).toUpperCase() + m.slice(1));
export const list = (xs: string[]) => (xs.length < 2 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

