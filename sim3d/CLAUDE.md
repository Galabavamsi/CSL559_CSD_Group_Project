# Farm2Home 3D hub simulator

A 3D working model of the JustInTimeFarm2Home hub network (Durg, Bhilai, Raipur) for CSL559, IIT Bhilai. It shows the
flows between farms, hubs, staff, customers and delivery agents, puts every metric on screen, and lets the viewer
hinder one metric and watch the others respond. Demo: 3 and 4 December 2026.

Start with `README.md`. The model and every decision are in `docs/MODEL.md`.

## Rules

- **The Python app around this folder is the source.** The behaviour comes from `../app`, `../scripts` and `../web`,
  ported from `main` at `0a3211a`. A citation such as `app/config.py:59` is relative to the repository root, not to
  this folder, which has an `app/` of its own. A change to the Python is a pull request of its own
  (`../CONTRIBUTING.md`).
- **The two design documents:** the HLD (21 pages, 13 November 2026), which is not in this repository (the brief
  names it by its file name under `handout/`), and the handbook, "system design report" (23 pages, status on 24
  November 2026), at `../docs/handbook/JustInTimeFarm2Home-handbook.pdf`. `../sim3d-brief/research/hld_and_handbook.md`
  quotes both page by page. "HLD p.N" in this project means the PDF's page.
- **Follow the code.** Where the brief, the HLD and the Python disagree, the Python wins. Write the choice in
  `docs/MODEL.md` under "Decisions" (the text lives in `tools/gen_docs.ts`).
- **Every rule cites its source** (`file:line` in the team repository, or an HLD page). A value that comes from
  neither goes in `engine/params.ts`, marked `ASSUMPTION` with a reason and a slider. That is the one parameters
  file; no numbers elsewhere.
- **Offline first.** Everything is bundled. No CDN, no fonts or tiles from the internet at run time.
- **Same seed, same run.** No `Math.random`, no wall-clock time in the engine. Use the named streams in
  `engine/core/rng.ts`.
- **No secrets.** Do not call the staging server.
- **Simple, plain English** in the app, the documents and the comments.
- **Branches, commits and pull requests** follow `../CONTRIBUTING.md`: a branch named `f2h/<topic>`, a commit message
  that says what changed in a sentence, and a pull request with What, Checked and Not checked.

## Keep the log

`log.txt` is the running record of this project. After any piece of real work, add one entry at the end, in the same
session, before the commit:

```
YYYY-MM-DD HH:MM | what changed, in one or two lines | how it was checked | commit hash or "not committed"
```

- Newest entry last. Never rewrite or delete old entries; correct a mistake with a new entry.
- Record decisions and things left undone, not only code changes.
- Keep this file (`CLAUDE.md`) true: if a command, a rule or the layout changes, change it here in the same commit.

## Commands

| What | Command |
| --- | --- |
| Run the app | `npm run dev`, then `http://localhost:5173` |
| Build for the demo | `npm run build`, then `npx serve dist` |
| Tests (121, about 3 min) | `npm test` |
| Type-check | `npm run typecheck` |
| Smoke test of the built app | `npx playwright test` (build first) |
| One case, headless | `npm run sim -- --scenario C7 --seed 42` |
| Every case | `npm run sim -- --scenario all --seed 42` |
| Baseline day | `npm run sim -- --scenario baseline --seed 42` |
| Seven-day drift | `npx tsx tools/week.ts requestMargin 0.2` |
| A week of households beside the statistical model | `npx tsx tools/households.ts 42 7` |
| How a case moves chosen metrics at several seeds | `npx tsx tools/peek.ts C28 rescueShare,expiredUnits 42,43,44` |
| Regenerate documents and reports (about 4 min) | `npm run docs` |
| Re-export settings from the Python app | `npm run export-data` |

## Layout

- `engine/`: the simulation, plain TypeScript with no DOM. Runs in a Web Worker and in Node.
  - `core/` seeded random numbers, event queue, Python-style arithmetic.
  - `rules/`, `geo/`: pure rules ported from the Python (pooling, door code, rescue price, intake, forecast, site
    planning, substitutes, expiry, zones, distance), and the simulator's own: `vehicles.ts` (payload, range,
    charging, cost) and `temperature.ts` (Q10).
  - `sim/`: the flows. `customers.ts`, `picking.ts`, `delivery.ts`, `supply.ts`, `upkeep.ts`, and `sim.ts` (the
    world, stock, settings), `households.ts` (households as agents, behind `householdMode`) and `street.ts` (street
    selling of stock near its use-by, behind `streetOn`).
  - `accounts.ts`: the profit and loss, shown in the Sizing panel's Accounts tab.
  - `sizing.ts`: capacity of each station and people served; the exam's A3 sizing. Shown in the Sizing panel.
  - `metrics/`: tallies, the registry of about 110 metrics, the cause-and-effect map.
  - `levers/cases.ts`: the 35 cases and 3 presets.
  - `index.ts`: the `Engine` class, the only thing the app, the tools and the tests use.
  - `params.ts`: every setting, with its source.
- `app/`: Vite, React, zustand, plain three.js. `worker/` runs two engines (the run and its baseline twin),
  `scene/scene.ts` draws the region and hub views, `panels/` are the React panels.
- `data/`: `params.json`, `catalogue.json`, `seed_region.json` (exported), `region.json` (frozen geography).
- `tools/`: exporter, headless runner, document generator, tuning helpers.
- `tests/`: `engine/rules.test.ts`, `engine/sim.test.ts`, `engine/review.test.ts`, `acceptance/cases.test.ts`,
  `e2e/smoke.spec.ts`.
- `docs/`: `MODEL.md`, `METRICS.md`, `SCENARIOS.md` are generated by `npm run docs`; do not edit them by hand.
  `PLAN.md` is the build plan. `reports/` is generated too.

## How to work here

- **Test first.** A bug fix starts with a test that fails. `tests/engine/review.test.ts` shows the pattern.
- **After any engine change:** `npm test`, then `npm run sim -- --scenario all --seed 42` (every case must still read
  "as expected"), then `npm run docs`, `npm run build`, `npx playwright test`.
- **Invariants** (`engine/invariants.ts`) must hold every simulated minute: stock is conserved, and nothing held is
  ever more than what is on hand.
- **To see the 3D views**, use the Playwright MCP tools at `http://localhost:5173`. A hidden browser pane shows a
  blank WebGL canvas.
- Do not match your own command line with `pkill -f`; it kills the shell.

## State (2026-12-01)

- Built: engine, region view, hub view, A/B compare, 35 cases, guided demo, offline build, documents, reports.
- Added 3 December: vehicles, a mixed fleet with bicycles, temperature (Q10), households as agents and street selling
  (both off by default), the Sizing panel with the accounts, routes on the map. On branch `f2h/sim3d-vehicles-agents`; the demo build on `main` does not have them.
- Not built: packaged goods from the mother hub (case C25 does nothing), live mode, a dark theme.
- Not run: the 2-hour soak at 600×.
- Demo with seed 42. At other seeds C3, C7, C10 and C12 do not always move every expected metric.
- Small things left as they are: `docs/MODEL.md`, "Known limits".
