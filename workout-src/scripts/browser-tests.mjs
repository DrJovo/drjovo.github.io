// Runs the browser tests against one long-lived browser per engine. Some virus scanners block a program that starts a browser dozens of times.
import { spawn } from 'node:child_process';
import { chromium, webkit } from '@playwright/test';
const args = process.argv.slice(2), only = args.find((a) => a.startsWith('--project='))?.slice(10), open = async (type) => { for (let i = 0; ; i++) try { return await type.launchServer(); } catch (e) { if (i > 5) throw e; await new Promise((r) => setTimeout(r, 3000)); } };
const env = { ...process.env }, servers = []; if (only !== 'webkit') { const s = await open(chromium); servers.push(s); env.WS_CHROMIUM = s.wsEndpoint(); } if (only !== 'chromium') { const s = await open(webkit); servers.push(s); env.WS_WEBKIT = s.wsEndpoint(); }
const code = await new Promise((r) => spawn(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', ...args], { stdio: 'inherit', env }).on('exit', r)); for (const s of servers) await s.close(); process.exit(code ?? 1);
