/** Every number that steers advice, with where it comes from. "Choice" means it was picked by judgment and checked in simulation. */
export interface Rule { rule: string; basis: string; src: string[] }
export const RULES: Rule[] = [
  { rule: 'Main lifts sit mostly at 4 to 8 reps, smaller ones at 8 to 15.', basis: 'Heavier loads favour strength. Muscle grows across a wide range when sets are hard.', src: ['acsm-2026'] },
  { rule: 'Most sets stop one to three reps before failure. Failure is only ever suggested on machines, cables and small lifts.', basis: 'Strength grows about as well with a few reps left. Muscle gains a little more closer to failure, though the studies had to estimate how close.', src: ['robinson-2024', 'acsm-2026'] },
  { rule: 'Weekly sets per muscle start around 6 to 13, depending on experience, days and time.', basis: 'More sets give more growth with shrinking returns, and guidelines suggest about ten. Counting indirect sets as half predicted results best. Starting lower and building is a choice.', src: ['acsm-2026', 'pelland-2026'] },
  { rule: 'A weight goes up after every set reached the top of the range, or after one clearly easy session.', basis: 'Progressive overload is well supported. The exact trigger is a choice, tuned in simulation.', src: ['acsm-2026'] },
  { rule: 'The estimate of your best single uses weight x (1 + reps / 30).', basis: 'The Epley formula. It drifts at high reps, so sets above 12 count less.', src: [] },
  { rule: 'After two weeks off the weight stays and the reps ease off. After three weeks weights start lower, and more after six.', basis: 'Reviews find strength mostly holds for two to three weeks, with thin evidence after that. The exact steps are a choice on the careful side.', src: ['detraining-2022'] },
  { rule: 'Each block ends with an easy week, but only if you trained enough to need one.', basis: 'Coaches agree on easy weeks more than trials do, so this is a choice.', src: ['bell-2023'] },
  { rule: 'If something hurts, the weight drops and does not rise until a session without pain.', basis: 'A choice, on the safe side.', src: [] },
  { rule: 'No training is planned with a fever, chest pain, fainting or unusual breathlessness.', basis: 'Standard medical advice.', src: [] },
  { rule: 'Never two hard leg days in a row when a missed session is moved.', basis: 'A choice, so tired legs do not decide your heavy sets.', src: [] },
  { rule: 'Return to jumping is judged on pain, range, strength, balance and trust in the ankle, never on the calendar.', basis: 'The areas come from an expert consensus. It gives no cut-offs, so the numbers in each step are cautious choices.', src: ['smith-2021'] },
  { rule: 'Forecasts come with a miss rate. Your summary shows what was said and what happened.', basis: 'Measured on your own sets.', src: [] },
];
export const LIMITS = ['It cannot see your form. A clean rep is your call.', 'It cannot remind you while it is closed. Use the calendar entry for that.', 'Estimates are weakest on new lifts, high reps and exercises you rarely repeat.', 'In simulation it progressed about as fast as a perfectly started classic program, with fewer failed sets. That is a computer test, not a trial with people.', 'It is not medical advice.'];
