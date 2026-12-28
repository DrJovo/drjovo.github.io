import { useEffect } from 'preact/hooks';
let ctx: AudioContext | null = null;
/** iPhone only allows sound after a tap, so every Done tap wakes the audio. */
export function wakeAudio() { try { ctx ??= new AudioContext(); if (ctx.state !== 'running') void ctx.resume(); } catch { /* silent phone, silent app */ } }
export function beep(kind: 'end' | 'tick' = 'end') {
  if (!ctx || ctx.state !== 'running') return; const t = ctx.currentTime;
  for (const [f, at, len] of kind === 'end' ? [[660, 0, 0.14], [880, 0.18, 0.24]] : [[520, 0, 0.07]]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.35, t + at + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + at + len); o.connect(g).connect(ctx.destination); o.start(t + at); o.stop(t + at + len + 0.02); }
}
/** Keeps the screen on while a workout is open, and asks again after coming back to the app. */
export function useAwake(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return; let lock: WakeLockSentinel | null = null, live = true;
    const get = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then((l) => { if (live) lock = l; else void l.release(); }).catch(() => undefined); };
    get(); document.addEventListener('visibilitychange', get); return () => { live = false; document.removeEventListener('visibilitychange', get); void lock?.release(); };
  }, [on]);
}
/** Only a native switch toggled by his own tap can tick on iPhone, so one lies invisibly over the big buttons there. */
export const canTick = () => 'switch' in HTMLInputElement.prototype && navigator.maxTouchPoints > 0;
export async function shareFile(name: string, text: string, type = 'application/json'): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = new File([text], name, { type });
  if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) try { await navigator.share({ files: [file] }); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); return 'saved';
}
