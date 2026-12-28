# Workout app, source

A training planner and logger that runs offline on a phone. No server, no account, no tracking. The built files live in `../workout/`, which GitHub Pages serves.

| Command | What it does |
|---|---|
| `npm install` | Once, after cloning |
| `npm run dev` | Opens the app from source |
| `npm run check` | House rules, types, logic tests, 26 simulated weeks, build, size, Chromium |
| `npm run check:long` | The same plus WebKit and a full simulated year |
| `npm run release:check` | Everything, then writes `../workout/`. It never pushes |

Pushing `main` publishes the site.

**Layers**, each only using the ones before it: `domain` (types, units, dates), `content` (exercises, skills, injuries, method), `engine` (planning, progression, live workout), `coach` (what it says and why), `store` (database, upgrade from v1, backups), `ui`. The engine and the coach are plain functions: data, date and seed in, answer out.

**Data.** The app keeps everything in the browser database `workout-v2`. The first version used `adaptive-workout-manager`. That database is only ever read, never changed, so going back to the old build still finds its data. Do not remove it before April 2027.

**Tests.** `test/unit` for rules, `test/sim` for simulated athletes and twelve weeks of coach lines, `test/browser` for the built app at phone size, including an upgrade from the real v1 build taken from git history. Two tests read a sample export and are skipped unless `WORKOUT_PACKAGE` points to its folder.
