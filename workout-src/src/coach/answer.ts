import type { AppData, Plan, Slot } from '../domain/types';
import { exOf, exposures, type Lib } from '../engine/lib';
import { candidates, choose, type PickCtx } from '../engine/planner';
import { learn } from './choose';

const pick = (d: AppData, lib: Lib, today: string, seed = ''): PickCtx => ({ lib, profile: d.profile, injuries: d.injuries.filter((i) => i.status === 'active'), place: d.profile.places.find((p) => p.id === d.profile.placeId) ?? d.profile.places[0], sessions: d.sessions, today, seed: `${d.plan?.id}:${seed}`, used: new Map(d.plan?.templates.flatMap((t) => t.slots.map((s) => [s.exerciseId, 1] as const)) ?? []), block: d.plan?.block ?? 0 });
export function alternatives(d: AppData, lib: Lib, today: string, slot: Slot) { const e = exOf(lib, slot.exerciseId), used = d.plan?.templates.flatMap((t) => t.slots.map((s) => s.exerciseId)) ?? []; return candidates({ role: slot.role, patterns: [e.pattern, ...slot.patterns.filter((p) => p !== e.pattern)] }, pick(d, lib, today)).filter((x) => !used.includes(x.ex.id)).slice(0, 8).map((x) => x.ex); }
export const mapSlots = (plan: Plan, f: (s: Slot) => Slot | null): Plan => ({ ...plan, templates: plan.templates.map((t) => ({ ...t, slots: t.slots.map(f).filter((s): s is Slot => !!s) })) });
export function replaceEx(d: AppData, lib: Lib, today: string, id: string): Plan | null { if (!d.plan) return null; return mapSlots(d.plan, (s) => { if (s.exerciseId !== id) return s; const e = exOf(lib, id), c = pick(d, lib, today, id); c.used.set(id, 50); const n = choose({ role: s.role, patterns: [e.pattern, ...s.patterns.filter((p) => p !== e.pattern)] }, c); return n && n.id !== id ? { ...s, exerciseId: n.id } : s; }); }
/** An answer has to change something, otherwise the question was not worth asking. Returns what changed, in his words. */
export function applyAnswer(d: AppData, lib: Lib, today: string, id: string, value: string): { patch: Partial<Pick<AppData, 'plan' | 'profile' | 'coach'>>; say: string; go?: string } {
  const coach = { ...d.coach, answers: { ...d.coach.answers, [id]: { value, day: today } }, asked: { ...d.coach.asked, [id]: today } }, [kind, ref] = id.split(/:(.*)/), name = ref ? exOf(lib, ref).name : '', p = d.profile;
  if (kind === 'swap' && value !== 'none') { const plan = replaceEx(d, lib, today, ref), ban = value === 'dislike' || value === 'bad'; return { patch: { coach, plan, ...(ban ? { profile: { ...p, bans: [...new Set([...p.bans, ref])] } } : {}) }, say: `${name} is out of your plan` }; }
  if (kind === 'skip' && value === 'drop' && d.plan) return { patch: { coach, plan: mapSlots(d.plan, (s) => (s.exerciseId === ref ? null : s)) }, say: `${name} is out of your plan` };
  if (kind === 'skip' && value === 'less' && d.plan) return { patch: { coach, plan: { ...d.plan, templates: d.plan.templates.map((t) => { const i = t.slots.findIndex((s) => s.exerciseId === ref); if (i < 2) return t; const s = [...t.slots], [x] = s.splice(i, 1); s.splice(1, 0, x); return { ...t, slots: s }; }) } }, say: `${name} comes second from now on` };
  if (id === 'body') return value === 'enter' ? { patch: { coach }, say: '', go: '#/me/body' } : { patch: { coach }, say: 'Fine. It works without.' };
  if (id === 'opener') { let c = coach; for (let i = 0; i < 4; i++) c = learn(c, value as Parameters<typeof learn>[1], true); return { patch: { coach: c }, say: 'Noted. Today will lean that way.' }; }
  if (id === 'harder' && value === 'yes') return { patch: { coach, profile: { ...p, push: p.push === 'steady' ? 'push' : 'relentless' } }, say: `Push is now on ${p.push === 'steady' ? 'push' : 'relentless'}` };
  return { patch: { coach }, say: 'Thanks. Noted.' };
}
/** Forgetting removes the fact and stops it from being learned back the same way. */
export function forget(d: AppData, id: string): Partial<Pick<AppData, 'profile' | 'coach' | 'facts'>> {
  const p = d.profile, c = d.coach, [kind, ref] = id.split(/:(.*)/);
  if (kind === 'ban') return { profile: { ...p, bans: p.bans.filter((x) => x !== ref) } }; if (kind === 'like') return { profile: { ...p, likes: p.likes.filter((x) => x !== ref) } }; if (kind === 'cannot') return { profile: { ...p, cannot: p.cannot.filter((x) => x.id !== ref) } };
  if (kind === 'setup') { const s = { ...p.setupNotes }; delete s[ref]; return { profile: { ...p, setupNotes: s } }; }
  if (kind === 'answer') { const a = { ...c.answers }; delete a[ref]; return { coach: { ...c, answers: a } }; }
  if (id === 'style') return { coach: { ...c, styles: {}, forgotten: [...c.forgotten, id] } }; if (id === 'hour') return { coach: { ...c, forgotten: [...c.forgotten, id], muted: [...new Set([...c.muted, 'usual-time'])] } };
  return { facts: d.facts.filter((f) => f.id !== id) };
}
export const everDone = (d: AppData, id: string) => exposures(d.sessions, id).length > 0;
