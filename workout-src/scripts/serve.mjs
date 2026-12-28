// Test server. Serves the built app, or the last v1 release, at the same address. A cookie picks which, so an upgrade can be tested for real.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
const V1 = '6d15013', root = '.cache/v1', port = Number(process.env.PORT ?? 4199);
if (!existsSync(`${root}/index.html`)) for (const f of execFileSync('git', ['ls-tree', '-r', '--name-only', '--full-tree', V1, 'workout/'], { encoding: 'utf8' }).trim().split('\n')) { const to = join(root, f.slice(8)); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, execFileSync('git', ['show', `${V1}:${f}`], { maxBuffer: 1e8 })); }
const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
createServer((q, r) => {
  const path = decodeURIComponent(new URL(q.url, 'http://x').pathname), v1 = /(^|;\s*)v=1/.test(q.headers.cookie ?? ''), dir = v1 ? root : process.env.DIST ?? 'dist';
  if (!path.startsWith('/workout/')) { r.writeHead(path === '/' ? 200 : 404, { 'content-type': 'text/html' }); return void r.end('<title>other site</title>'); }
  const rel = normalize(path.slice(9) || 'index.html'), file = join(dir, rel); if (rel.startsWith('..') || !existsSync(file)) { r.writeHead(404); return void r.end(); }
  // Cookie v=next plays a later release: same files, new version name.
  if (rel === 'sw.js' && /(^|;\s*)v=next/.test(q.headers.cookie ?? '')) { r.writeHead(200, { 'content-type': type['.js'], 'cache-control': 'no-cache' }); return void r.end(readFileSync(file, 'utf8').replace(/wm-v2-\w+/, 'wm-v2-next')); }
  r.writeHead(200, { 'content-type': type[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }); r.end(readFileSync(file));
}).listen(port, '127.0.0.1');
