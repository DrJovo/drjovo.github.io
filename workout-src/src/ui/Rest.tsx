import type { JSX } from 'preact';
import { Explore, Library, LogAny, NewExercise, Quick, Skills } from './Explore';
import { AppSettings, Ask, Body, Data, InjuryPage, Know, Me, Method, Places, ReturnTrack, Training } from './Me';
import { Life, PlanEdit, PlanPage } from './Plan';
import { Commitments, Log, Progress, Records, Tests } from './Progress';
import { SeedPage, Start, Welcome } from './Setup';
import { Page } from './parts';

/** Every screen that is not Today or the live workout. Loaded after those, so they open first. */
export default function Rest({ page, a, b }: { page: string; a?: string; b?: string }): JSX.Element {
  const key = [page, a].filter(Boolean).join('/');
  const table: Record<string, () => JSX.Element> = {
    start: () => <Start />, welcome: () => <Welcome />, plan: () => <PlanPage />, 'plan/edit': () => <PlanEdit />, 'plan/life': () => <Life />,
    explore: () => <Explore />, 'explore/quick': () => <Quick focus={b} />, 'explore/library': () => <Library />, 'explore/new': () => <NewExercise />, 'explore/log': () => <LogAny />, 'explore/skills': () => <Skills id={b} />,
    progress: () => <Progress />, 'progress/records': () => <Records />, 'progress/log': () => <Log />, 'progress/tests': () => <Tests />, 'progress/commitments': () => <Commitments />,
    me: () => <Me />, 'me/training': () => <Training />, 'me/body': () => <Body />, 'me/places': () => <Places />, 'me/app': () => <AppSettings />, 'me/data': () => <Data />, 'me/know': () => <Know />, 'me/method': () => <Method />, 'me/injury': () => <InjuryPage />, 'me/return': () => <ReturnTrack />, 'me/seed': () => <SeedPage />,
  };
  if (page === 'ask') return <Ask id={a} />;
  return (table[key] ?? (() => <Page title="Nothing here" back="#/today"><p class="gap-s">That page does not exist.</p></Page>))();
}
