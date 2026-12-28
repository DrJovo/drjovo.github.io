import type { Exercise } from '../domain/types';

/** Simple side-view drawings. A pose is a set of limb directions in degrees: 0 is up, 90 is forward, 180 is down. */
type P = [number, number];
interface Pose { at: [Joint, P]; torso: number; thigh: number; shin: number; arm: number; fore: number; foot?: number; thigh2?: number; shin2?: number; head?: number }
type Joint = 'hip' | 'ankle' | 'hand' | 'shoulder' | 'knee' | 'toe';
interface Fig { a: Pose; b: Pose; gear?: 'bar' | 'bells' | 'cable' | 'none'; over?: 'back'; props?: 'bench' | 'pullbar' | 'seat' | 'box' | 'incline'; labels?: [string, string]; top?: number }
const L = { torso: 44, thigh: 33, shin: 33, foot: 11, arm: 23, fore: 22, head: 13 }, dir = (a: number, n: number): P => [Math.sin((a * Math.PI) / 180) * n, -Math.cos((a * Math.PI) / 180) * n], add = (p: P, q: P): P => [p[0] + q[0], p[1] + q[1]];
function joints(p: Pose) {
  const hip: P = [0, 0], shoulder = add(hip, dir(p.torso, L.torso)), head = add(shoulder, dir(p.head ?? p.torso, L.head)), knee = add(hip, dir(p.thigh, L.thigh)), ankle = add(knee, dir(p.shin, L.shin)), toe = add(ankle, dir(p.foot ?? 95, L.foot)), elbow = add(shoulder, dir(p.arm, L.arm)), hand = add(elbow, dir(p.fore, L.fore)), knee2 = add(hip, dir(p.thigh2 ?? p.thigh, L.thigh)), ankle2 = add(knee2, dir(p.shin2 ?? p.shin, L.shin)), toe2 = add(ankle2, dir(p.foot ?? 95, L.foot));
  const all = { hip, shoulder, head, knee, ankle, toe, elbow, hand, knee2, ankle2, toe2 }, o = all[p.at[0]], d: P = [p.at[1][0] - o[0], p.at[1][1] - o[1]]; for (const k of Object.keys(all) as (keyof typeof all)[]) all[k] = add(all[k], d); return all;
}
const F = 132, stand = (o: Partial<Pose> = {}): Pose => ({ at: ['ankle', [66, F]], torso: 2, thigh: 180, shin: 180, arm: 180, fore: 176, ...o });
const FIGS: Record<string, Fig> = {
  squat: { a: stand({ torso: 5, arm: 205, fore: 35 }), b: stand({ torso: 34, thigh: 96, shin: 206, arm: 215, fore: 50 }), gear: 'bar', over: 'back', labels: ['Stand tall', 'Hips to knee height'] },
  goblet: { a: stand({ arm: 165, fore: 40 }), b: stand({ torso: 26, thigh: 96, shin: 206, arm: 150, fore: 45 }), gear: 'bells', labels: ['Stand tall', 'Sit between the heels'] },
  hinge: { a: stand(), b: stand({ torso: 68, thigh: 158, shin: 184, arm: 180, fore: 180, head: 55 }), gear: 'bar', labels: ['Stand tall', 'Hips back, shins still'] },
  lunge: { a: stand({ at: ['hip', [72, 66]], thigh: 172, thigh2: 192, shin2: 192 }), b: stand({ at: ['hip', [72, 90]], thigh: 98, shin: 178, thigh2: 188, shin2: 268, torso: 4 }), gear: 'bells', labels: ['Split stance', 'Straight down'] },
  thrust: { a: { at: ['shoulder', [40, 100]], torso: 292, thigh: 50, shin: 176, arm: 100, fore: 92, head: 300 }, b: { at: ['shoulder', [40, 98]], torso: 271, thigh: 88, shin: 178, arm: 92, fore: 92, head: 285 }, gear: 'none', props: 'bench', labels: ['Hips low', 'Squeeze to level'] },
  bench: { a: { at: ['shoulder', [54, 92]], torso: 270, thigh: 78, shin: 180, arm: 0, fore: 0 }, b: { at: ['shoulder', [54, 92]], torso: 270, thigh: 78, shin: 180, arm: 128, fore: 0 }, gear: 'bar', props: 'bench', labels: ['Arms straight', 'Bar to the chest'] },
  pushup: { a: { at: ['toe', [13, F]], torso: 72, thigh: 252, shin: 252, foot: 170, arm: 180, fore: 180 }, b: { at: ['toe', [13, F]], torso: 86, thigh: 266, shin: 266, foot: 170, arm: 262, fore: 172 }, gear: 'none', labels: ['One straight line', 'Chest near the floor'] },
  press: { a: stand({ arm: 150, fore: 8 }), b: stand({ arm: 2, fore: 2 }), gear: 'bar', top: -48, labels: ['At the shoulders', 'Overhead'] },
  row: { a: stand({ torso: 62, thigh: 156, shin: 190, arm: 180, fore: 180, head: 50 }), b: stand({ torso: 62, thigh: 156, shin: 190, arm: 262, fore: 172, head: 50 }), gear: 'bar', labels: ['Arms long', 'Elbows to the hips'] },
  cablerow: { a: { at: ['hip', [44, 106]], torso: 6, thigh: 78, shin: 118, arm: 92, fore: 92 }, b: { at: ['hip', [44, 106]], torso: 0, thigh: 78, shin: 118, arm: 208, fore: 88 }, gear: 'cable', props: 'seat', labels: ['Reach', 'Pull to the waist'] },
  pullup: { a: { at: ['hand', [74, -32]], torso: 2, thigh: 184, shin: 200, arm: 0, fore: 0 }, b: { at: ['hand', [74, -32]], torso: 352, thigh: 176, shin: 205, arm: 148, fore: 8 }, gear: 'none', props: 'pullbar', top: -58, labels: ['Hang long', 'Chin over the bar'] },
  pulldown: { a: { at: ['hip', [60, 104]], torso: 352, thigh: 92, shin: 180, arm: 8, fore: 4 }, b: { at: ['hip', [60, 104]], torso: 344, thigh: 92, shin: 180, arm: 158, fore: 12 }, gear: 'cable', props: 'seat', labels: ['Reach up', 'Bar to the collarbone'] },
  curl: { a: stand({ arm: 182, fore: 172 }), b: stand({ arm: 178, fore: 32 }), gear: 'bells', labels: ['Arms long', 'Elbows stay put'] },
  extension: { a: stand({ torso: 8, arm: 172, fore: 66 }), b: stand({ torso: 8, arm: 180, fore: 172 }), gear: 'cable', labels: ['Elbows at your sides', 'Push to straight'] },
  calf: { a: stand({ foot: 90 }), b: stand({ at: ['toe', [77, F]], foot: 138 }), gear: 'none', top: -14, labels: ['Heels down', 'As high as you can'] },
  plank: { a: { at: ['toe', [12, F]], torso: 80, thigh: 260, shin: 260, foot: 170, arm: 180, fore: 92 }, b: { at: ['toe', [12, F]], torso: 80, thigh: 260, shin: 260, foot: 170, arm: 180, fore: 92 }, gear: 'none', labels: ['Elbows under shoulders', 'Hold the line'] },
  legraise: { a: { at: ['hand', [56, -32]], torso: 0, thigh: 180, shin: 180, foot: 150, arm: 0, fore: 0 }, b: { at: ['hand', [56, -32]], torso: 352, thigh: 80, shin: 88, foot: 60, arm: 4, fore: 2 }, gear: 'none', props: 'pullbar', top: -46, labels: ['Hang still', 'Legs up, no swing'] },
  jump: { a: stand({ torso: 42, thigh: 112, shin: 206, arm: 225, fore: 215 }), b: { at: ['toe', [76, 112]], torso: 4, thigh: 180, shin: 180, foot: 160, arm: 12, fore: 6 }, gear: 'none', top: -66, labels: ['Load', 'Land as softly as you left'] },
};
/** Only draws what it can draw correctly. No picture is better than a wrong one. */
function pick(e: Exercise): Fig | null {
  const id = e.id; if (/thruster|push-press|single-leg|bulgarian/.test(id)) return null; const f = e.family, p = e.pattern; let k: string | null = null;
  if (f === 'squat') k = /thruster|goblet|zercher|front|bodyweight|jump|wall|hack|leg-press|smith|sissy|box|overhead|pistol/.test(id) ? (/goblet|bodyweight/.test(id) ? 'goblet' : null) : 'squat'; else if (['deadlift', 'rdl'].includes(f)) k = 'hinge'; else if (f === 'split-squat' || (f === 'lunge' && !/lateral|curtsy/.test(id))) k = 'lunge'; else if (f === 'hip-thrust' && /thrust/.test(id)) k = 'thrust';
  else if (f === 'bench-press' && !/incline|decline|machine/.test(id)) k = 'bench'; else if (f === 'push-up' && !/incline|decline|pike|archer|one-arm|planche|suspension/.test(id)) k = 'pushup'; else if (f === 'overhead-press' && !/seated|machine|landmine|kneeling/.test(id)) k = 'press'; else if (f === 'row' && /barbell|bent|pendlay/.test(id)) k = 'row'; else if (f === 'row' && /cable/.test(id)) k = 'cablerow';
  else if (f === 'pull-up' && /pulldown/.test(id) && !/straight|half/.test(id)) k = 'pulldown'; else if (['pull-up', 'chin-up', 'weighted-pull-up', 'neutral-grip-pull-up', 'explosive-pull-up', 'negative-pull-up'].includes(id)) k = 'pullup'; else if (f === 'curl' && !/preacher|incline|concentration|cable|leg|nordic/.test(id) && p === 'elbow_flexion') k = 'curl'; else if (/pushdown/.test(id)) k = 'extension';
  else if (f === 'calf-raise' && !/seated|isometric/.test(id)) k = 'calf'; else if (id === 'plank') k = 'plank'; else if (/^hanging-.*raise$/.test(id)) k = 'legraise'; else if (['vertical-jump', 'broad-jump'].includes(id)) k = 'jump';
  if (!k) return null; const g = FIGS[k], free = e.loading === 'bodyweight' || e.loading === 'none'; return free ? { ...g, gear: 'none' } : e.loading === 'dumbbell_pair' || e.loading === 'dumbbell_single' || e.loading === 'kettlebell' ? { ...g, gear: 'bells', over: undefined } : g;
}
export const hasFigure = (e: Exercise) => !!pick(e);
export function Figure({ ex }: { ex: Exercise }) {
  const f = pick(ex); if (!f) return null; const one = (p: Pose, x: number, label: string) => {
    const j = joints(p), line = (...q: P[]) => q.map((z) => z.map((n) => n.toFixed(1)).join(',')).join(' '), grip: P = f.over === 'back' ? add(j.shoulder, [-7, 0]) : j.hand;
    return <g transform={`translate(${x} 0)`}>
      {f.props === 'bench' && <line class="floor" style={{ strokeWidth: 9 }} x1={f.gear === 'none' ? 20 : 34} x2={f.gear === 'none' ? 46 : 112} y1={f.gear === 'none' ? 110 : 104} y2={f.gear === 'none' ? 110 : 104} />}{f.props === 'seat' && <line class="floor" style={{ strokeWidth: 8 }} x1={j.hip[0] - 16} x2={j.hip[0] + 20} y1={j.hip[1] + 9} y2={j.hip[1] + 9} />}{f.props === 'pullbar' && <line class="gear" x1={j.hand[0] - 24} x2={j.hand[0] + 24} y1="-34" y2="-34" />}
      <line class="floor" x1="8" x2="142" y1="141" y2="141" />{(p.thigh2 != null) && <polyline class="bone far" points={line(j.hip, j.knee2, j.ankle2, j.toe2)} />}
      {f.gear === 'cable' && <line class="gear" style={{ strokeWidth: 2.5 }} x1={j.hand[0]} y1={j.hand[1]} x2={f.a === FIGS.cablerow.a ? 144 : j.hand[0] + 10} y2={f.a === FIGS.cablerow.a ? j.hand[1] : 4} />}
      <polyline class="bone" points={line(j.shoulder, j.hip, j.knee, j.ankle, j.toe)} /><circle class="head" cx={j.head[0]} cy={j.head[1]} r="8.5" /><polyline class="bone" style={{ strokeWidth: 6 }} points={line(j.shoulder, j.elbow, j.hand)} />
      {f.gear === 'bar' && <><circle class="gearf" cx={grip[0]} cy={grip[1]} r="13" style={{ opacity: 0.35 }} /><circle class="gearf" cx={grip[0]} cy={grip[1]} r="4.5" /></>}{f.gear === 'bells' && <rect class="gearf" x={j.hand[0] - 9} y={j.hand[1] - 5} width="18" height="10" rx="4" />}
      <text x="75" y="160" text-anchor="middle">{label}</text></g>;
  };
  const [l1, l2] = f.labels ?? ['Start', 'End']; return <svg class="fig" viewBox={`0 ${f.top ?? -6} 300 ${168 - (f.top ?? -6)}`} role="img" aria-label={ex.id === 'plank' ? `Drawing. ${l2}.` : `Drawing. ${l1}, then ${l2.toLowerCase()}.`}>{ex.id === 'plank' ? one(f.a, 75, l2) : <>{one(f.a, 0, l1)}{one(f.b, 150, l2)}</>}</svg>;
}
