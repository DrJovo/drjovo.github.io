// Builds and copies the app into ../workout. Everything has to pass first, and nothing outside workout/ is touched. It never pushes.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const run = (name, cmd, args, env = {}) => { console.log(`\n== ${name}`); execFileSync(process.execPath, [cmd, ...args], { stdio: 'inherit', env: { ...process.env, ...env } }); }, out = resolve('../workout'), repo = resolve('..');
const mods = 'node_modules';
run('House rules', 'scripts/lint.mjs', []); run('Types', `${mods}/typescript/bin/tsc`, ['--noEmit']); run('Logic and simulated athletes', `${mods}/vitest/vitest.mjs`, ['run']); run('Build', `${mods}/vite/bin/vite.js`, ['build']); run('Size', 'scripts/size.mjs', []);
if (!process.argv.includes('--quick')) { run('Chromium', 'scripts/browser-tests.mjs', ['--project=chromium', '--workers=3']); run('WebKit', `${mods}/@playwright/test/cli.js`, ['test', '--project=webkit', '--workers=1']); }
const pkg = process.env.WORKOUT_PACKAGE; if (pkg && existsSync(join(pkg, 'tools/privacy-scan.mjs'))) run('Privacy scan', join(pkg, 'tools/privacy-scan.mjs'), [repo]); else console.log('\n== Privacy scan skipped: set WORKOUT_PACKAGE to the package folder to run it');
for (const f of readdirSync(out)) rmSync(join(out, f), { recursive: true }); cpSync('dist', out, { recursive: true });
writeFileSync(join(out, '.built-from'), `Generated from workout-src/ (version ${JSON.parse(readFileSync('package.json', 'utf8')).version}). Do not edit files here.\nBuild again: cd workout-src, then npm run release:check\n`);
console.log('\nworkout/ is ready. Look at it with git diff --stat, commit, and push when you mean to publish.');
