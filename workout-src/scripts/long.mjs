// A full simulated year for every athlete, six seeds each. Takes a few minutes.
import { execFileSync } from 'node:child_process';
execFileSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'test/sim'], { stdio: 'inherit', env: { ...process.env, LONG: '1' } });
