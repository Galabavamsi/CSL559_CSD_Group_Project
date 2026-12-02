# Farm2Home 3D hub simulator

A working 3D model of the JustInTimeFarm2Home hub network in Durg, Bhilai and Raipur, for CSL559 Computer System
Design. It shows how produce and orders flow between farmers, hubs, hub staff, customers and delivery agents, puts
every metric on screen, and lets you hinder any of them and watch the others respond.

- Every rule is ported from the Python app in this repository (`main` at `0a3211a`) with its file and line, or taken
  from the HLD with its page.
- Every value that neither gives is marked **ASSUMPTION**, with a reason and a slider.
- The same seed and the same levers always give the same run.
- It runs offline: nothing is fetched from the internet at run time.

It lives in `sim3d/` of the JustInTimeFarm2Home repository and shares no code with the app around it: it reads the
Python only to refresh its data. A citation such as `app/config.py:59` is relative to the repository root, not to
this folder, which has an `app/` of its own. The brief it was built from, with the research behind it, is in
[`../sim3d-brief/`](../sim3d-brief/README.md).

![Region view](docs/img/region.jpg)

## Install

Needs Node 20 or later (built with Node 24).

```bash
npm install
```

## Run

```bash
npm run dev
```

Open http://localhost:5173. Add `?seed=7` to the address for another seed (the default is 42).

## Build and run offline

```bash
npm run build
```

```bash
npx serve dist
```

`dist/` is plain static files (about 2 MB). Any static server works; `npx vite preview` does too. With `npx serve`,
run it once while online so the `serve` package is cached, or install it (`npm i -g serve`). **For the demo, build
beforehand and serve `dist/`: then no internet is needed.**

## Giving the guided demo

1. Open the app and press **Guided demo** in the top bar. A card appears at the top left of the map.
2. Each step sets up the view, the clock and the levers, and tells you what to say and which tiles to watch. Press
   **Next** when ready. It takes about six minutes.
3. You can pause, change speed, click a hub or pull a lever by hand at any step: the tour only presses the same
   buttons you could.

| Step | What it shows |
| --- | --- |
| 1 | The region at 06:00: farmers drive in, kilograms become packs, shelves fill |
| 2 | The morning peak: holds, payments, trips forming at 4 orders or 10 minutes |
| 3 | One order end to end, from the farm's lot to the door |
| 4 | Inside a hub: 18 bins in walking order, pickers, totes A, B, C, crate slots |
| 5 | Hinder 1: picker shortage at BH-01. Queue, busy hub, zone shrinks to 70% |
| 6 | Hinder 2: cold-room failure at BH-04. Ageing, rescue prices, write-offs, lots sent on |
| 7 | Hinder 3: monsoon evening. Slow trips, bags waiting, on-time delivery falls |
| 8 | The pooling knob: 8 orders / 30 minutes. Fewer km per order, longer waits |
| 9 | Recover: levers off, recovery times, the A/B table |
| Extra | Grow the network: unmet demand in Risali, a suggested site, open the hub live |

Good things to point at:

- **"Why is this red?"** on any tile: the formula, the numbers behind it, both targets, the chart against the
  baseline twin, and the upstream causes that moved most.
- **"Stress this metric"** on any tile: applies the case that hinders that metric.
- **Cause and effect** (top bar): the links that are live now, and the six feedback loops.
- **A/B compare**: the same seed with and without your levers, side by side.

## The screen

- **Top bar:** clock (India time), play, pause, step, speeds 1× to 3600× (60× is one day in 24 minutes, as in the
  HLD), jump to 06:00 / 12:00 / 18:00, and the three views.
- **Left, "Hinder":** 35 cases and 3 presets, each with an intensity and a duration, and every setting as a slider.
  A slider changes every hub; open a hub first to change that hub alone.
- **Middle:** the 3D view. Region (hubs, H3 zones, farms, vehicles, agents, unserved demand, suggested sites),
  inside one hub, or A/B compare.
- **Right, "Metrics":** every metric as a tile, for the region, a city or a hub. The grey dashed line in each
  sparkline is the baseline twin: the same seed with no levers.
- **Bottom:** events, with the app's real event names.

## Headless runs

```bash
npm run sim -- --scenario baseline --seed 42 --days 1
```

```bash
npm run sim -- --scenario C7 --seed 42
```

```bash
npm run sim -- --scenario all --seed 42
```

Reports are written to `reports/`. A baseline day for all seven hubs takes under a second.

## Tests

```bash
npm test
```

121 tests: the ported rules against the Python's answers (zones, pooling, routing, door code, rescue price, intake,
forecast, planning); determinism; the invariants checked every simulated minute, including under random levers;
the directional test for each case (SIM_SPEC 10.3); 13 tests that pin the defects a fresh review found; and 2 that
pin faults found by eye in the guided demo.

```bash
npm run build && npx playwright install chromium && npx playwright test
```

The smoke test of the built app: it starts, runs a morning, opens each view, logs no error and makes no request
to the internet.

These tests are not part of the repository's check on AWS (`infra/test.ps1`): run them here, in `sim3d/`.

## Documents

| File | What it holds |
| --- | --- |
| `docs/MODEL.md` | Every rule with its source; what is design and not yet in the app; every assumption; the decisions made |
| `docs/METRICS.md` | Every metric: formula, targets, window, source |
| `docs/SCENARIOS.md` | Every case with its measured result at seed 42, and the order rate at which pooling pays |
| `reports/` | A baseline report (1 day and 7 days) and one report per case |
| `docs/PLAN.md` | The plan this was built from |

`docs/METRICS.md`, `docs/SCENARIOS.md`, `docs/MODEL.md` and the reports are generated from the engine itself:

```bash
npm run docs
```

## Refreshing the data from the Python app

```bash
npm run export-data
```

This reads the repository's `app/config.py`, `app/seed.py`, `app/demo_supply.py` and a few more files with
Python's `ast` module only (no import of the app, no database) and writes `data/params.json`,
`data/catalogue.json` and `data/seed_region.json`, each value with its source line. To read another checkout,
give its path: `python3 tools/export_from_repo.py <path>`. `data/region.json` (Raipur's hubs, farms, demand
clusters) is made by `npx tsx tools/make_region.ts` and is frozen.

## Layout

| Folder | What it holds |
| --- | --- |
| `engine/` | The discrete-event engine in plain TypeScript, with no DOM: rules, flows, metrics, cases |
| `data/` | JSON exported from the team repository, and the frozen region |
| `app/` | The React panels, the three.js views, and the worker that runs the engine |
| `tools/` | The exporter, the headless runner, the document generator |
| `tests/` | Engine tests, acceptance tests, the smoke test |

## Vehicles, temperature, households and sizing

Added on 3 December 2026 (research: [`../sim3d-brief/research/agents_and_sizing.md`](../sim3d-brief/research/agents_and_sizing.md)):

- **Vehicles** (`engine/rules/vehicles.ts`): an e-scooter, the exam's battery cart (50 kg, 40 km a charge, Rs 40,000)
  and electric auto (300 kg, 70 km, Rs 2,00,000). Trips stop at the payload; a vehicle short of range goes on charge
  (a 3-minute battery swap by default, or a plug); cost per order and per kg count the agent, the vehicle and the
  electricity. Sliders under "Vehicles"; cases C30 (no swap), C31 (carts), C32 (autos).
- **Temperature** (`engine/rules/temperature.ts`): produce ages by Q10 = 2.2 per 10 °C. Sliders for the room and the
  cold room; cases C28 (cold room at 12 °C) and C29 (heat wave).
- **Households as agents** (`engine/sim/households.ts`, off by default): about 6,000 households with pantries,
  shopping hours, loyalty, satisfaction and churn; half subscribe. Switch it on under "Households (agents)". A bad
  day then leaves households less satisfied and some gone after it ends. `npx tsx tools/households.ts 42 7` runs a
  week of both models side by side.
- **Sizing** (top bar): for the hubs in view, the orders a day each station could handle and which one limits them,
  and the people that serves; and the exam's A3 sizing (warehouses, land, farmers, cart against auto, the digital
  load) from inputs you can change.
- **On the map:** each trip's route, vehicles sized by kind, charging counts, street sellers in purple, and in
  household mode every household as a dot from red (unhappy) to green (happy).
- **A mixed fleet with bicycles:** sliders give the agents on autos, carts and bicycles; the smallest free vehicle
  that can take every waiting order takes the trip. Cases C33 (an auto) and C34 (bicycles).
- **Street selling** (`engine/sim/street.ts`, off by default): a partner takes stock near its use-by round the zone
  on a cart at 15:00, sells it at a discount and earns a commission. Case C35.
- **Accounts** (Sizing panel, `engine/accounts.ts`): income against every cost, profit a hub a day and per order, the
  orders a hub needs to break even, and what a rider earns.

## What to know before the demo

Findings the model produces, worth saying out loud (details in `docs/MODEL.md`, "Decisions"):

1. **The cold room limits a hub.** 600 chilled units of shelf against 9 chilled items and one drop a day: the
   baseline runs at about 205 orders a hub a day, not the HLD's 300.
2. **Baseline stock-outs after 10:00 are about 2% on a weekday and about 4% at the weekend:** 5% of farmers miss a
   drop, there is one drop a day, and weekend demand is 1.35× against the same cold room.
3. **Packed-to-rider misses its 300 s target off-peak by design:** a lone bag waits up to 10 minutes for company.
4. **Batch picking makes a hub robust to losing pickers:** one picker at full speed still carries the day.
5. **Baseline waste is near zero,** because requests net off the shelf and FEFO sells the oldest first. Waste shows
   up in a slump, a cold-room failure, or when bags come back.

6. **A scooter on a plug alone runs flat by mid-afternoon:** an agent rides about 108 km a day against an 80 km
   range, so the hub needs battery swaps (C30 shows the alternative).
7. **The driver is most of the cost of a delivery**, so pooling matters more than the vehicle; an electric auto is
   cheaper per kg only when it is full, which suits scheduled subscription rounds, not on-demand orders (C32).
8. **At today's volumes a hub loses money:** about 205 orders of about Rs 81 against 12 people paid all day. It needs
   about 500 orders a day to break even (Sizing → Accounts); a bigger basket, shifts or a delivery fee change that.

Not built yet: packaged goods from the mother hub (so case C25 does nothing), live mode against a running
backend, and a dark theme. The 2-hour soak test at 600× has not been run.
