import { Component, render, type ComponentChildren } from 'preact';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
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
  useEffect(() => { const f = () => { set(location.hash); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { const dark = matchMedia('(prefers-color-scheme: dark)'), f = () => { document.documentElement.dataset.theme = t.theme === 'system' ? (dark.matches ? 'dark' : 'light') : t.theme; }; f(); dark.addEventListener('change', f); return () => dark.removeEventListener('change', f); }, [t.theme]);
  useEffect(() => { document.documentElement.dataset.text = t.text; }, [t.text]);
  const [, page = 'today', a, b] = hash.split(/[#/]+/).map(decodeURIComponent), first = !s.data.meta.onboarded;
  if (first && page !== 'start' && page !== 'welcome') return <Suspense fallback={null}><Rest page={s.how === 'upgraded' || s.data.sessions.length ? 'welcome' : 'start'} /></Suspense>;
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
  const had = !!navigator.serviceWorker.controller;
  addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js').then((r) => { const look = () => { if (r.waiting && had) { store.updateReady = true; store.apply = () => r.waiting!.postMessage('apply'); store.emit(); } }; look(); r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', look)); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void r.update().catch(() => undefined); }); }).catch(() => undefined); });
  let fresh = false; navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !fresh && !store.data?.active) { fresh = true; location.reload(); } });
}
