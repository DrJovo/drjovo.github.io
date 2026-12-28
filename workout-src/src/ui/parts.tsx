import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Units } from '../domain/types';
import { fromUnit, showNum, toUnit } from '../domain/units';
import { canTick } from './device';
import { store, useStore } from './store';

type Kids = { children?: ComponentChildren };
const TABS = [['today', 'Today'], ['plan', 'Plan'], ['explore', 'Explore'], ['progress', 'Progress']];
export const Nav = ({ at, alone }: { at?: string; alone?: boolean }) => (
  <nav class={`nav${alone ? ' alone' : ''}`} aria-label="Main">{TABS.map(([id, name]) => <a href={`#/${id}`} aria-current={at === id ? 'page' : undefined}><span>{name}</span></a>)}</nav>
);
/** The standard page: reading above, touching below. */
export function Page({ title, tab, back, right, deck, children, label }: Kids & { title?: ComponentChildren; tab?: string; back?: string; right?: ComponentChildren; deck?: ComponentChildren; label?: string }) {
  const h = useRef<HTMLHeadingElement>(null), s = useStore(); useEffect(() => { h.current?.focus({ preventScroll: true }); }, []);
  return <div class="app"><main>
    {(back || right) && <div class="between top">{back ? <a href={back}>Back</a> : <span class="mut">{label}</span>}{right ?? <span />}</div>}
    {title && <h1 ref={h} tabIndex={-1}>{title}</h1>}
    {children}
  </main>
    <div class="foot">{s.data.active && !location.hash.startsWith('#/live') && <a class="mini" href="#/live"><span>{s.data.active.session.name} is open</span><span>Go back in</span></a>}
    {deck ? <div class={`deck${tab ? ' has-nav' : ''}`}>{deck}{tab && <Nav at={tab} />}</div> : tab ? <Nav at={tab} alone /> : null}</div></div>;
}
export function Sheet({ title, onClose, children }: Kids & { title: string; onClose: () => void }) {
  const d = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => { const e = d.current!; if (!e.open) e.showModal(); return () => e.close(); }, []);
  return <dialog class="sheet" ref={d} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === d.current) onClose(); }}>
    <header><h2>{title}</h2><button class="plain" onClick={onClose}>Close</button></header>{children}
  </dialog>;
}
/** The big button. On iPhones that support it, an invisible native switch on top gives a real haptic tick. */
export function Go({ children, onClick, big, disabled }: Kids & { onClick: () => void; big?: boolean; disabled?: boolean }) {
  const tick = canTick() && store.data.settings.haptics;
  return <button class={`go${big ? ' big' : ''}`} disabled={disabled} onClick={(e) => { if ((e.target as HTMLElement).tagName !== 'INPUT') onClick(); }}>{children}{tick && !disabled && <input type="checkbox" class="tick" {...{ switch: true }} tabIndex={-1} aria-hidden="true" onChange={onClick} onClick={(e) => e.stopPropagation()} />}</button>;
}
export const Row = ({ title, sub, right, href, onClick }: { title: ComponentChildren; sub?: ComponentChildren; right?: ComponentChildren; href?: string; onClick?: () => void }) => {
  const inner = <><span>{title}{sub && <span class="mut sm">{sub}</span>}</span>{right != null && <span>{right}</span>}</>;
  return <li>{href ? <a class="row" href={href}>{inner}</a> : onClick ? <button class="row" onClick={onClick}>{inner}</button> : <div class="row">{inner}</div>}</li>;
};
export const Pick = <T extends string | number>({ options, value, onPick, label }: { options: [T, string][]; value?: T | null; onPick: (v: T) => void; label: string }) => (
  <div class="between wrap" role="group" aria-label={label} style={{ justifyContent: 'flex-start', gap: '8px' }}>{options.map(([v, t]) => <button class="line" aria-pressed={v === value} onClick={() => onPick(v)}>{t}</button>)}</div>
);
/** Weight or rep entry: real steps, a grid of quick values and a keypad. */
export function NumberSheet({ title, value, step, unit, quick, onSave, onClose }: { title: string; value: number; step: number; unit?: string; quick?: number[]; onSave: (v: number, typed: boolean) => void; onClose: () => void }) {
  const [v, set] = useState(value), [text, type] = useState<string | null>(null), shown = text ?? String(+v.toFixed(2));
  const key = (k: string) => { const t = text ?? ''; const n = k === 'del' ? t.slice(0, -1) : k === '.' && t.includes('.') ? t : (t + k).slice(0, 6); type(n); set(Number(n) || 0); };
  return <Sheet title={title} onClose={onClose}>
    <div class="step"><button aria-label={`Less, by ${step}`} onClick={() => { type(null); set(Math.max(0, +(v - step).toFixed(3))); }}>−</button><output aria-live="polite">{shown || '0'}{unit && <span class="unit">{unit}</span>}</output><button aria-label={`More, by ${step}`} onClick={() => { type(null); set(+(v + step).toFixed(3)); }}>+</button></div>
    {quick && <div class="chips ten gap-s">{quick.map((q) => <button aria-pressed={q === v && text == null} onClick={() => onSave(q, true)}>{q}</button>)}</div>}
    {!quick && <div class="pad">{['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map((k) => <button aria-label={k === 'del' ? 'Delete' : k === '.' ? 'Point' : k} onClick={() => key(k)}>{k === 'del' ? 'Del' : k}</button>)}</div>}
    <div class="gap-s"><button class="go" onClick={() => onSave(v, text != null)}>Use {shown || '0'}{unit ? ` ${unit}` : ''}</button></div>
  </Sheet>;
}
export const kgSheet = (kg: number, stepKg: number, u: Units) => ({ value: Number(showNum(kg, u)), step: Math.round(toUnit(stepKg, u) * 4) / 4, unit: u, toKg: (v: number) => fromUnit(v, u) });
export function Toast({ high }: { high?: boolean }) {
  const s = useStore(), t = s.toast; useEffect(() => { if (!t) return; const id = setTimeout(() => { if (store.toast === t) { store.toast = null; store.emit(); } }, 6000); return () => clearTimeout(id); }, [t]);
  return <div role="status" aria-live="polite">{t && <div class={`toast${high ? ' high' : ''}`}><span>{t.text}</span>{t.undo && <button onClick={() => { t.undo!(); store.toast = null; store.emit(); }}>Undo</button>}</div>}</div>;
}
export const Why = ({ text, why, onClose, extra }: { text: string; why: string[]; onClose: () => void; extra?: ComponentChildren }) => <Sheet title="Why am I seeing this?" onClose={onClose}><p class="say">{text}</p><p class="mut sm">It comes from:</p><ul class="rows gap-s">{why.map((w) => <li><div class="row">{w}</div></li>)}</ul>{extra}</Sheet>;
export const Txt = ({ label, value, onInput, area, type, mode }: { label: string; value: string; onInput: (v: string) => void; area?: boolean; type?: string; mode?: 'numeric' | 'decimal' | 'text' }) => <label class="field"><span>{label}</span>{area ? <textarea rows={2} value={value} onInput={(e) => onInput(e.currentTarget.value)} /> : <input type={(type ?? 'text') as 'text'} inputMode={mode} value={value} onInput={(e) => onInput(e.currentTarget.value)} />}</label>;
