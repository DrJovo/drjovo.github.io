import { Component, render, type ComponentChildren } from 'preact';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import './ui/app.css';
import { ExercisePage } from './ui/Exercise';
import { Live } from './ui/Live';
import { Book, Summary } from './ui/Summary';
import { Today } from './ui/Today';
import { shareFile } from './ui/device';
import { store, useStore, VERSION } from './ui/store';

const Rest = lazy(() => import('./ui/Rest'));
function App() {
  const s = useStore(), [hash, set] = useState(location.hash), t = s.data.settings;
  useLayoutEffect(() => {     // Going back returns to the same spot on the page. Going forward starts at the top.
    history.scrollRestoration = 'manual'; const spots = new Map<string, number>(); let here = location.hash; const mark = () => spots.set(here, scrollY), tap = (e: Event) => { const a = (e.target as Element).closest?.('a'); back = !!a && a.textContent === 'Back'; }; let back = false;
    const f = () => { const known = history.state?.seen === true, y = known || back ? spots.get(location.hash) ?? 0 : 0; back = false; here = location.hash; if (!known) history.replaceState({ seen: true }, ''); set(location.hash); scrollTo(0, 0); if (y) { let n = 0; const go = () => { scrollTo(0, y); if (Math.abs(scrollY - y) > 2 && n++ < 20) setTimeout(go, 25); }; setTimeout(go, 0); } };
    history.replaceState({ seen: true }, ''); addEventListener('click', tap, true); addEventListener('scroll', mark, { passive: true }); addEventListener('hashchange', f); return () => { removeEventListener('click', tap, true); removeEventListener('scroll', mark); removeEventListener('hashchange', f); }; }, []);
  useEffect(() => { const dark = matchMedia('(prefers-color-scheme: dark)'), f = () => { document.documentElement.dataset.theme = t.theme === 'system' ? (dark.matches ? 'dark' : 'light') : t.theme; }; f(); dark.addEventListener('change', f); return () => dark.removeEventListener('change', f); }, [t.theme]);
  useEffect(() => { document.documentElement.dataset.text = t.text; }, [t.text]);
  const [, page = 'today', a, b] = hash.split(/[#/]+/).map(decodeURIComponent), m = s.data.meta, first = !m.onboarded || (m.v1 && !m.upgradeSeen && !s.data.active);
  if (first) return <Suspense fallback={null}><Rest page={m.v1 ? 'welcome' : 'start'} /></Suspense>;
  return <>{s.failed && <div class="panel warnbox" role="alert"><p>{s.failed}</p><button class="line" onClick={() => void shareFile('workout-backup.json', s.backup())}>Export a backup</button></div>}
    {page === 'live' ? <Live /> : page === 'summary' ? <Summary key={a} id={a} /> : page === 'ex' ? <ExercisePage key={a} id={a} /> : page === 'book' ? <Book /> : page === 'today' || page === 'easier' ? <Today key={hash} /> : <Suspense fallback={null}><Rest key={hash} page={page} a={a} b={b} /></Suspense>}</>;
}
/** If a screen breaks, his data is still one tap from safety. */
class Guard extends Component<{ children: ComponentChildren }, { e?: Error }> {
  state: { e?: Error } = {}; componentDidCatch(e: Error) { this.setState({ e }); }
  render() { const { e } = this.state; return e ? <Broken e={e} /> : this.props.children; }
}
function Broken({ e }: { e: Error }) { return <main><h1>Something broke</h1><p class="gap-s">Your training data is still saved on this phone.</p><div class="stack gap-s"><button class="go" onClick={() => { location.hash = '#/today'; location.reload(); }}>Open the app again</button><button class="line" onClick={() => void shareFile('workout-backup.json', store.backup())}>Export a backup</button></div><p class="mut sm gap-s">Version {VERSION}. {e.message}</p></main>; }
function NoStart({ e }: { e: Error & { problems?: string[] } }) { return <main><h1>Your data could not be opened</h1><p class="gap-s">Nothing was changed or deleted. Close other tabs of this app and try again.</p><button class="go gap-s" onClick={() => location.reload()}>Try again</button><p class="mut sm gap-s">{(e.problems ?? [e.message]).slice(0, 3).join('. ')}</p></main>; }

const root = document.getElementById('root')!;
store.start().then(() => { render(<Guard><App /></Guard>, root); void navigator.storage?.persist?.(); }).catch((e: Error) => render(<NoStart e={e} />, root));
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const had = !!navigator.serviceWorker.controller; let asked = false;
  addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js').then((r) => { const look = () => { if (r.waiting && had) { store.updateReady = true; store.apply = () => { asked = true; r.waiting!.postMessage('apply'); }; store.emit(); } }; look(); r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', look)); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void r.update().catch(() => undefined); }); }).catch(() => undefined); });
  // Only a tap on "Update now" reloads the page. Anything else could pull a screen away from under him.
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked) { asked = false; location.reload(); } });
}
