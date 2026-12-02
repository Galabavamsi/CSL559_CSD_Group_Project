# Farm2Home 3D warehouse simulator: plan

Written 2026-12-01 from `sim3d-brief/` (`FABLE_PROMPT.md`, `SIM_SPEC.md`, `research/`) and the team repository at
`main` `0a3211a`. **Nothing is built yet.** Check sections 1 to 4 first: they hold the questions and the calls I
made for you.

## Status on 2026-12-01 (night)

Built to the cut line of section 6, for a demo on 3 December.

| Milestone | State |
| --- | --- |
| M0 Skeleton | Done: repository, exporter, region data, ported rules with tests |
| M1 Engine core | Done: flows A to D, G and H, the small form of E, about 110 metrics, invariants, headless reports. One simulated day runs in under a second |
| M2 Region view | Done |
| M3 Hub view | Done |
| M4 Hinder and compare | Done: 26 cases with effects, 3 presets, "stress this metric", A/B compare, recovery times, "why is this red?", the cause-and-effect panel. Every directional test passes at seed 42 |
| M5 Wider flows | Partly: network growth (open a hub live) and the pooling sweep are done. Packaged goods from the mother hub are **not** built, so case C25 does nothing |
| M6 Demo polish | Partly: guided demo, offline build, smoke test, documents, screenshots are done. The 2-hour soak, live mode and a dark theme are **not** done |

Changes from this plan are listed under "Decisions" in `docs/MODEL.md`. The main one: the 3D views use plain
three.js instead of React Three Fiber.

> **For agentic workers:** use `superpowers:executing-plans` (or `superpowers:subagent-driven-development`) to work
> through this plan task by task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** a 3D working model of the Durg–Bhilai–Raipur hub network that shows every metric live and lets the viewer
hinder any of them and watch the others respond, stable enough to demo offline in front of the professor.

**Architecture:** a discrete-event engine in plain TypeScript, with no DOM, holds every rule and every metric. It
runs in a Web Worker for the app and in Node for headless reports and tests. A React + three.js app draws
snapshots from the engine and never decides behaviour itself.

**Tech stack:** Vite, React, TypeScript (strict), three.js through `@react-three/fiber` and `@react-three/drei`,
`zustand`, `h3-js`, uPlot plus plain canvas, Vitest, Playwright, Python 3 (`ast` only) for the exporter.

**Spec:** `~/Desktop/Projects/CSD/CSL559_CSD_Group_Project/sim3d-brief/SIM_SPEC.md` (behaviour) and
`FABLE_PROMPT.md` (how to build). Where they disagree on behaviour, the spec wins; where the spec and the code
disagree, the code wins and the decision goes in `docs/MODEL.md`.

---

## 1. What I understood

- **What:** one app with a region view (3D map, hubs, zones, farms, customers, moving vehicles), a hub view (dock,
  18 bins, pickers, packing desk, crate slots, agents), a metrics board (every metric of spec §4 at hub, city and
  region level), a lever panel (27 cases, presets, "stress this metric"), A/B compare against a same-seed baseline,
  time controls, and a 6-minute guided demo.
- **Who for:** you, giving a live demo to the CSL559 professor on a laptop, perhaps with no internet.
- **Why:** after the mid-progress presentation the professor asked to see the warehouse as a working 3D model: the
  flow, every metric, and what happens to the rest when one is hindered.
- **The bar:** never crashes or freezes; the same seed gives the same run; at least 30 fps; works offline; every
  number on screen can be explained from a stated rule with its source.

## 2. Questions for you

1. **When is this demo?** Your course note says the live demo is on **3 and 4 December**. If the 3D model is due
   then, there are about two days, and I would build in the "storyline first" order of section 6 and stop at the
   cut line marked there. If it is due later, I build every milestone in full. This is the one answer that changes
   the order of work.
2. **How should I run the build?** I recommend doing it myself in this session, milestone by milestone, with a
   fresh reviewer at the end of M1 and M4. The tasks share the engine's interfaces closely, so splitting them
   between many agents would cost more than it saves.

## 3. Approaches

| Approach | What it is | Verdict |
| --- | --- | --- |
| **A. Own engine in TypeScript + 3D app** | The brief's suggestion. Rules ported from the code, each with its source line | **Chosen.** Offline, deterministic, fast enough for 3600× and for two engines side by side |
| B. Drive the real backend with a compressed clock, and draw its events | What `docs/DESIGN.md` §8 imagined | Rejected as the main path. It needs PostgreSQL + PostGIS on the demo laptop, cannot repeat a run exactly, cannot run an A/B twin, and the backend has no travel, no agent positions and no zone cells. It stays as optional live mode (§4.7 of the brief) and the stretch validation harness |
| C. A Python (SimPy) engine that writes a trace, replayed in a 3D viewer | Engine in the repository's own language | Rejected. A recorded trace cannot answer a lever pulled live, which is the point of the demo |

## 4. Calls I made (say so if any is wrong)

**Engine**

1. **Stock is counted, not one object per unit.** A stock row is (hub, bin, SKU, batch, quantity). The rule "every
   unit is in exactly one place" is checked by totals: received = on dock + in bins + in totes + in bags + delivered
   + written off, per hub and SKU.
2. **Two counts per stock row: what the system believes and what is on the shelf.** They differ only through
   shrinkage. This is what makes phantom stock (C12), empty-shelf reports, blind counts and inventory accuracy
   emerge without scripting.
3. **A run is its seed plus a lever log.** Every lever change is stored with its simulated time. Replaying the log
   on the same seed gives the same run, so the app can recover from a worker crash, and a report names exactly
   what was done.
4. **Random numbers come from named streams** (demand, baskets, payment, farms, intake, picking, delivery,
   shrinkage), each seeded from the run seed. A lever on agents then does not reshuffle which customers arrive, so
   A/B differences come from the lever and not from luck.
5. **A baseline twin always runs.** The ghost line on every chart, "why is this red" and recovery times all need
   it, so the worker always runs two engines: baseline and live.
6. **The run starts warm.** 60 days of generated sales (the shape of `scripts/generate_sales.py`) feed the first
   forecast, and one hidden warm-up day fills the shelves. Day 1 is Tuesday 1 December 2026, and the visible clock
   starts at 05:00 India time. All of this is labelled on screen.
7. **Supply needs a driver from the first milestone.** The code has no rule for how much farmers list. I use a
   small form of Flow E (hubs ask farms each evening for forecast + margin − stock) in M1, labelled "design, not
   yet in the app". M5 adds the rest: the request board, farm ranking and the newsvendor option.
8. **`draw_history` is ported by shape, not by draws.** Python's random generator cannot be matched cheaply in
   TypeScript, so the port gives the same distribution (Poisson, weekend ×1.35, festival ×2, evening peak), and
   its tests compare statistics. Every other ported function must give the same answers as the Python.
9. **Time is in seconds, rounded to the millisecond**, so long runs do not drift.

**App**

10. **One registry for metrics and one for levers and cases.** Tiles, "why is this red", the causal graph,
    `docs/METRICS.md`, `docs/SCENARIOS.md` and the acceptance tests are all generated from them, so the screen and
    the documents cannot disagree.
11. **Light theme by default**, in the phone app's colours (leaf green `#2A8540`, tomato `#C7402A`, mango, warm
    paper neutrals from `mobile/src/theme/colors.ts`). A light screen reads better on a classroom projector. A
    dark theme is a toggle.
12. **One package, four folders** (`engine/`, `data/`, `app/`, `tools/`), not npm workspaces. The engine gets its
    own `tsconfig` without the DOM library, so using a browser API in it fails to compile.
13. **Every hub carries produce from M1 and groceries from M5.** In the code Bhilai hubs sell produce only and the
    16 groceries exist only in Bangalore; the spec (§1) puts both chains in one hub, so I follow the spec and
    label it.
14. **Raipur hubs are named "Raipur North / Central / South"** unless I can check a locality name. Online map
    tiles are left out unless time remains.
15. **Versions are pinned at M0** to what installs and passes the tests today (npm currently offers three 0.187,
    React 19.3, Vite 8.4, TypeScript 7.0, Vitest 5.1, h3-js 4.5.0, which is the backend's own H3 version).

**The main screen (sketch)**

```text
+--------------------------------------------------------------------------------------------------+
| Farm2Home sim   Tue 1 Dec 06:42 IST   [<<] [play] [step]  1x 10x 60x 600x 3600x   Jump 06 12 18  |
+----------------+------------------------------------------------------------+--------------------+
| HINDER         |                                                            | KPI BOARD  [hub v] |
|  Presets  v    |      3D view: Region  |  Hub BH-01  |  A/B compare         | Order to packed    |
|  Supply        |                                                            |  96 s  <=120 (5min)|
|   No-shows 5%  |   hubs, hex zones, farms, customers, agents, trucks,       |  ~~~~~ sparkline   |
|  Hub           |   flow arcs; click a hub to go inside                      | Fill rate  99.4%   |
|   Pickers  4   |                                                            | Packed to rider    |
|  Demand        |                                                            |  410 s  <=300  RED |
|  Delivery      |                                                            |  [Why?] [Stress]   |
|  Planning      |                                                            | ... every metric,  |
|  Platform      |                                                            | grouped by stage   |
+----------------+------------------------------------------------------------+--------------------+
| 06:41:58 trip.formed BH-02 4 orders 7.9 km | 06:41:40 listing.received BH-04 Tomato 23 packs ...  |
+--------------------------------------------------------------------------------------------------+
```

---

## 5. Global constraints

- Every file goes in `~/Desktop/Projects/CSD/farm2home-sim3d`, its own git repository. The team repository is
  read-only: never edited, committed or pushed.
- Commits: no `Co-Authored-By` trailer, no "Generated with Claude Code" footer, always `--no-verify`, never
  GitGuardian or `ggshield`. Ask before creating a remote, pushing or opening a pull request.
- No secrets. No call to the staging server unless asked. Live mode points at a local backend by default.
- Offline first: every font, model, texture and library is in the build; no CDN at run time.
- Every behaviour rule carries a comment with `file:line` in the team repository, or the HLD page.
- Every invented value lives in the one parameters file, marked `ASSUMPTION` with its reason, and has a slider.
- Simple, plain English on every screen and in every document.
- The engine has no DOM and runs unchanged in a Web Worker and in Node.
- Same seed + same lever log → byte-identical report.
- One simulated day for all hubs runs headless in under 10 s; 7 days stay within memory (ring buffers only).
- At least 30 fps at 600×; device pixel ratio capped at 2; rendering pauses when the tab is hidden; WebGL context
  loss is handled; one error boundary per panel.
- The production build is static files that run from `npx serve dist` with no internet.

## 6. Order of work

The brief's milestones M0 to M6 stand. Inside them I work **storyline first**: whatever the demo storyline
(brief §10) needs is built before the rest, and from M2 on every milestone ends with a production build that runs
offline. So there is always something that can be shown.

**Cut line if the demo is on 3 December:** M0, M1, M2, M3, then from M4 the levers, the eight storyline cases
(C7, C10, C19, C20, C22, C14, C12, C13), "stress this metric", the baseline ghost and the A/B table, then the
guided demo and the offline build from M6. After the cut line: the other 19 cases, the causal graph panel, M5, the
soak test, live mode.

## 7. File structure

```text
farm2home-sim3d/
  package.json  tsconfig.json  tsconfig.engine.json  vite.config.ts  vitest.config.ts  index.html
  data/
    params.json  catalogue.json  seed_region.json      exported from the team repo, each value with its source line
    region.json                                        Durg, Raipur, mother hub, farms, clusters (spec §7), frozen
  engine/
    core/      rng.ts  queue.ts  clock.ts  sim.ts  pymath.ts
    params.ts                                          the one parameters file: code values + ASSUMPTION entries
    geo/       distance.ts  zones.ts  projection.ts
    model/     types.ts  world.ts
    rules/     holds.ts  allocation.ts  pickpack.ts  busy.ts  pooling.ts  doorcode.ts  rescue.ts  intake.ts
               expiry.ts  forecast.ts  replenishment.ts  counts.ts  slotting.ts  planning.ts
    actors/    customers.ts  farmers.ts  receivers.ts  pickers.ts  agents.ts  trucks.ts  jobs.ts
    metrics/   registry.ts  collect.ts  percentile.ts  series.ts  causal.ts
    levers/    registry.ts  cases.ts
    invariants.ts  snapshot.ts  report.ts  index.ts
  app/
    main.tsx  App.tsx  store.ts  theme.ts
    worker/    engine.worker.ts  client.ts
    scene/     RegionScene.tsx  HubScene.tsx  layers/*  interpolate.ts
    panels/    TimeBar  KpiBoard  LeverPanel  Ticker  WhyRed  CausalGraph  Compare  Demo  Credits
    assets/    fonts/  produce/
  tools/       export_from_repo.py  run.ts  sweep_pooling.ts  gen_docs.ts  soak.ts
  tests/       engine/*.test.ts  acceptance/*.test.ts  e2e/smoke.spec.ts
  docs/        PLAN.md  MODEL.md  METRICS.md  SCENARIOS.md  img/
  reports/
```

**The engine's public interface** (`engine/index.ts`), which the worker, the headless runner and the tests share:

```ts
createEngine(opts: { seed: number; data: WorldData; params?: Partial<Params> }): Engine

interface Engine {
  now(): number                                   // simulated seconds since the run began
  runUntil(t: number): void                       // process events up to t
  setLever(id: LeverId, value: number, at?: { hubId?: number; untilS?: number }): void   // validated and clamped
  applyCase(id: CaseId, intensity?: number, durationS?: number): void
  clearCase(id: CaseId): void
  openHub(site: { name: string; lat: number; lng: number }): OpenHubResult
  leverLog(): LeverLogEntry[]
  snapshot(): Snapshot                            // compact, typed arrays for movers, for the app
  metrics(level: Level, window: 'hour' | 'run'): MetricValues   // null means "No data", never NaN
  series(metric: MetricId, level: Level): Float32Array
  events(sinceSeq: number): SimEvent[]            // real event names, for the ticker
  report(): string                                // deterministic markdown
  checkInvariants(): string[]                     // empty when all hold
}
```

---

## 8. Milestones

### M0 Skeleton

Exit check: tests green; a 3D ground with the hubs at the right coordinates.

- [ ] **0.1 Repository and tooling.** `git init`; Vite + React + strict TypeScript; Vitest; `tsconfig.engine.json`
      with `lib: ["ES2023"]` and no DOM; scripts `dev`, `build`, `test`, `sim`. Check: `npm test` runs one
      passing test; `npm run build` writes `dist/`.
- [ ] **0.2 Exporter** `tools/export_from_repo.py`, `ast` only, no import of the app, no database.
      Reads `app/config.py` (the default inside each `os.getenv`), `app/seed.py:30-39, 43-96, 107-112`,
      `app/demo_supply.py:34-64`, the bin layout at `serviceability/service.py:25, 107-119`, the preset places,
      demand clusters and sales shape. Writes `data/params.json`, `data/catalogue.json`, `data/seed_region.json`;
      each value is `{ "value": …, "source": "app/config.py:66" }`, and the files record the commit `0a3211a`.
      Test `tests/engine/data.test.ts`: `RESERVATION_TTL_MINUTES` 10, `POOL_MIN_ORDERS` 4, `TRIP_MAX_ORDERS` 6,
      `ROAD_FACTOR` 1.7, `BUSY_BACKLOG_THRESHOLD` 5, `BUSY_RADIUS_FACTOR` 0.7; 4 Bhilai hubs with BH-04 at
      21.2400, 81.3170; 18 bins with capacities 200 / 150 / 100; 12 produce items of which 9 are chilled; 16
      groceries.
- [ ] **0.3 Region data** `data/region.json`: Durg and Raipur city rows, the mother hub at Kumhari (21.266,
      81.519), demand clusters, about 100 seeded farms in a 10–60 km ring (spec §7), each marked `ASSUMPTION`
      where the spec says so. RP-01 to RP-03 are placed in M1 by `suggest_sites` and then frozen here.
- [ ] **0.4 Geography core** `engine/geo/`: `distance_km`, `eta_minutes`, `bearing`, the projection of spec §7.6.
      Tests: BH-01–BH-02 3.09 km, BH-01–BH-03 6.85, BH-02–BH-04 3.57; Raipur centre 29.59 km from Bhilai's;
      `eta_minutes` = ceil(2 + 3 × km), + 5 when busy.
- [ ] **0.5 First 3D scene:** ground, city discs, NH-53 polyline, seven hub markers and labels from the data,
      orbit camera, bundled font. Load the `threejs` skill first. Check in the browser preview: screenshot, no
      console errors.

### M1 Engine core

Exit check: the baseline day is deterministic and runs in under 10 s; the report compares its KPIs with their
targets. Each task is test-first (`superpowers:test-driven-development`), and each rule cites its source.

- [ ] **1.1 Core** `engine/core/`: seeded generator with named streams; binary-heap event queue ordered by (time,
      priority, sequence number); India-time calendar (UTC + 330 min); `pymath.ts` with Python-compatible `round`
      (half to even), modulo and floor division.
      Tests: two engines with the same seed pop the same events; events at one instant come out in insertion
      order; `pyRound(24.5)` = 24, `pyRound(31.5)` = 32, `pyMod(-30, 360)` = 330.
- [ ] **1.2 Zones** `engine/geo/zones.ts`: `rebuildZones` as `serviceability/service.py:81-104`, `serving(cell)`
      with the busy rule (0.7 × radius) and closed hubs.
      Tests (mirroring `tests/test_open_hub.py`): with the four Bhilai hubs the cell counts are BH-01 209, BH-02
      159, BH-03 247, BH-04 220; a lone 3 km hub has about 257 cells; Supela is served by BH-01, Risali and
      Kumhari by nobody; a busy hub drops cells beyond 2.1 km.
- [ ] **1.3 Stock, holds and ATP** `engine/rules/holds.ts`: ATP = on hand − reserved − buffer; all-or-nothing
      hold of 10 minutes; the 30 s sweep; pay / release / expire; `insufficient_stock`, `hold_expired`,
      `price_changed`. Source `inventory/service.py:135-209`.
      Tests: a two-line cart with one short line holds nothing; an unpaid hold frees its units at the first sweep
      after 10 minutes; reserved never exceeds on hand.
- [ ] **1.4 Farm supply (Flow A)** `engine/rules/intake.ts`, `actors/farmers.ts`, `actors/receivers.ts`:
      `next_drop_slot`, hub choice (60 km, nearest 5, right zone, room in kg), `too_old`, the over-weight
      tolerance, kg → units + trim, batch `L<id>`, putaway bin order, and the small nightly stock request of
      call 7.
      Tests: 12 kg of tomato with 0.5 kg rejected gives 23 units of 500 g and no trim
      (`tests/test_demo_supply.py:79`); 20.4 kg of onion with 0.3 kg rejected gives 20 packs and 0.1 kg trim; a
      lot listed at 07:00 gets tomorrow's 06:00–09:00 slot; a full hub is passed over; no hub gives
      `no_hub_with_room`.
- [ ] **1.5 Orders (Flow B)** `actors/customers.ts`, `rules/rescue.ts`: lookup → hub or miss → request for
      delivery; ETA quote; the shop with rescue prices; hold, pay, cancel; arrivals as Poisson per hour with the
      two-peak day.
      Tests: `rescue_price` of 28, 35, 45 and 24 is 20, 24, 31 and 17; a lookup in Risali is a miss and a request
      counts 5; a refused customer retries at the set rate.
- [ ] **1.6 Picking and packing (Flow C)** `rules/allocation.ts`, `rules/pickpack.ts`, `rules/busy.ts`,
      `actors/pickers.ts`: FEFO by (use-by, walk_seq); the batch claim (3 at once when ≥ 4 wait); the walk model
      (2 × the furthest `walk_seq`); the empty-shelf report with re-allocation, drop, refund, `_offer_for` and the
      blind count; pack; busy above 5 unpacked jobs; the 5-minute stall; the late bag.
      Tests: earlier use-by is picked first and the nearer bin breaks a tie; 30 orders walk less in batches than
      one at a time (the code measured 622 → 322 bin-steps); the sixth unpacked job turns the hub busy and
      packing one turns it open again; a substitute is the same category and never dearer.
- [ ] **1.7 Delivery (Flow D)** `rules/pooling.ts`, `rules/doorcode.ts`, `actors/agents.ts`: `due`, `one_load`,
      `route` (every permutation, first of equal rounds kept, km × 1.7), the agent free longest, load every bag,
      door code with 5 tries, fail reasons, and the returned bag (labelled "design").
      Tests (mirroring `tests/test_delivery.py:117-260`): one order waits until 10 minutes; the fourth order
      sends a trip at once; no agent, no trip; with more than 6 waiting, the oldest goes with its 5 nearest by
      bearing; `route` gives the same answer every time; `door_code` matches the Python for three sample ids;
      the fifth wrong code locks the stop.
- [ ] **1.8 Keeping stock honest (Flow G)** `rules/expiry.ts`, `rules/counts.ts`: the hourly write-off, the
      near-expiry flag at 2 days once per batch per day, shrinkage on the shelf count, counts auto-approved up
      to ₹500.
- [ ] **1.9 Forecast** `rules/forecast.ts`: the three models, WAPE over 14 days, the reorder point and target
      stock (`forecasting/service.py:73-74, 103-129`), run nightly at 21:00 and labelled as an assumption.
- [ ] **1.10 Metrics** `engine/metrics/`: the registry (id, plain name, formula text, unit, build target, HLD
      target, window, levels, source) and collectors for every metric of spec §4.1 to §4.5, at hub, city and
      region level; percentiles; two ring buffers per series (1 minute × 24 hours, 15 minutes × 14 days).
      Tests: p90 on a known list; fill rate counts a job cancelled at pack as 0 of N; an empty window gives
      "No data"; a ring buffer never grows.
- [ ] **1.11 Invariants** `engine/invariants.ts`, checked every simulated minute in tests: the five of
      spec §10.1.
- [ ] **1.12 Headless runner** `tools/run.ts`: `npm run sim -- --scenario baseline --seed 42 --days 1` writes
      `reports/baseline-42.md` with every KPI beside its two targets and the lever log.
      Tests: two runs give byte-identical reports; one day takes under 10 s; seven days end with the same series
      lengths as one.
- [ ] **1.13 Calibrate the baseline** (spec §10.2) by changing only the assumptions of spec §8.3, and record the
      values reached. Place RP-01 to RP-03 and freeze them.
- [ ] **1.14 Review:** a fresh reviewer reads the engine against the spec before the app is built on it.

### M2 Region view

Load `threejs`, `ui-craft` and `dataviz` first.

- [ ] Worker and client: two engines (baseline and live), snapshots 10–20 times a second, speed independent of the
      frame rate, a cap on work per tick so a hidden or slow tab cannot cause a freeze.
- [ ] Layers, instanced where there are many: hub buildings coloured by status; H3 zones (shrinking when busy);
      farms; customer demand columns; the unserved-demand heat layer; farmers' vehicles; agents riding stop by
      stop; order pulses; flow arcs whose thickness is the flow rate. Movement is interpolated between snapshots.
- [ ] Hover cards and click-through to the hub.
- [ ] Time bar: clock, play, pause, step, the five speeds, jump to 06:00 / 12:00 / 18:00, multi-day runs.
- [ ] KPI board with tiles (value, both targets, colour, sparkline with the baseline ghost) at three levels, and
      the event ticker.
- [ ] Exit check: screenshots, a clean console, 60 fps at 600× on this laptop, and `npx serve dist` works with
      the network off.

### M3 Hub view

- [ ] The room built from the data: dock with scale and grading table, 18 bins in walking order with fill level
      and near-expiry and rescue tints, packing desk, crate slots, totes A, B and C.
- [ ] Pickers walking their `walk_seq` route, receivers at the dock, agents loading bags, queue counters above
      each station, all driven by the engine's state.
- [ ] "Follow one order": a timeline from the farm's lot to the door (storyline step 3).
- [ ] Exit check: screenshots; what the hub view shows matches the engine's counts at three random moments.

### M4 Hinder and compare

- [ ] Lever registry with validation and clamping, and the lever panel with intensity and duration.
- [ ] Cases C1 to C27 and the three combined presets, each defined as levers (spec §6). Storyline cases first.
- [ ] "Stress this metric" from the mapping in spec §6.7.
- [ ] A/B compare: split 3D view with one camera, and a table of the difference in every metric. If the frame rate
      falls, it drops to one view with an A/B switch.
- [ ] Recovery: the time each metric takes to return to within a band of the baseline after a lever is removed.
- [ ] "Why is this red?": formula, numerator, denominator, target, and the upstream nodes of the causal graph
      ranked by how far each has moved from the baseline twin.
- [ ] Causal graph panel (spec §5) that lights up as an effect spreads.
- [ ] Exit check: `tests/acceptance/` runs the 19 rows of spec §10.3 headless at seed 42. Each must move the
      stated way by more than noise (the same comparison at seeds 43 to 46 is reported beside it). Then a fresh
      reviewer.

### M5 Wider flows

- [ ] Packaged goods: the 16 groceries, replenishment every 15 minutes in whole cases capped by zone space,
      transfer orders, the truck from the mother hub, the dock's 50% shelf-life rule, transfers on time.
- [ ] Stock requests to farms in full (Flow E): the request board, acceptance at 0.8, ranking by
      distance × (1 + rejection rate), the newsvendor option.
- [ ] Network growth (Flow H): misses + 5 × requests → `suggest_sites` → open the Risali hub live → zones rebuilt.
- [ ] Slotting weekly and assortment figures.
- [ ] `tools/sweep_pooling.ts`: the order rate at which pooling pays (Y6).

### M6 Demo polish

- [ ] Guided demo mode following brief §10, pausable at any step.
- [ ] Automatic detail reduction below 30 fps, with a small note; WebGL context-loss recovery; error boundaries.
- [ ] Soak: 2 hours at 600× with no console errors, memory flat within ±10%, steady frame time.
- [ ] Playwright smoke test of the built app.
- [ ] `README.md`, `docs/MODEL.md`, `docs/METRICS.md`, `docs/SCENARIOS.md` (generated from the registries and the
      seed-42 reports), a report per case, screenshots in `docs/img/`, the credits screen for the produce photos.
- [ ] Optional: live mode against a local backend; the Python validation harness; a screen recording.

---

## 9. Review focus

What the spec implies but its acceptance tests do not exercise. Each gets a test in the task named.

1. **A lever changed at any moment** (pickers 4 → 0 while one is mid-walk, a hub closed with trips out, a case
   removed halfway). Expected: no invariant breaks, nobody is stuck for ever. Test in 1.11 and M4: random levers at
   random times over 200 seeds, invariants checked every minute.
2. **Extreme slider values:** no pickers, no agents, no demand, a trip trigger above the trip size (8 against 6).
   Expected: values are clamped, nothing divides by zero, an empty metric reads "No data". Test in 1.10 and M4.
3. **Python and JavaScript disagree quietly:** rounding half to even, the sign of a negative modulo, floor
   division, the order of permutations. Expected: the port gives the Python's answer. Tests in 1.1, 1.5 and 1.7.
4. **Day boundaries on a long run:** midnight in India against the UTC day the code uses for sales, the weekend
   factor, use-by dates rolling over. Expected: a 7-day run keeps its invariants and its memory. Test in 1.12.
5. **The app under stress:** 3600× then pause and step; the tab hidden for ten minutes; the worker crashing; the
   graphics context lost; a hub opened while orders are in flight. Expected: no freeze, recovery by replaying the
   lever log. Tests in M2 (worker), M4 (open hub) and M6 (smoke and soak).

## 10. Risks

| Risk | What I will do |
| --- | --- |
| **Chilled space against the HLD's demand.** A hub has 600 chilled units, 9 of the 12 produce items are chilled, and lots arrive only 06:00–09:00. 300 orders a day of about 4 units may empty the chilled bins by the afternoon, so the baseline cannot reach "stock-outs ≤ 2% after 10:00" | Measure it in 1.13. Tune only assumptions (orders per hub, the mix of items, basket size). If it still does not fit, report it as a finding rather than bend a rule: it would be a real limit of the design |
| Tools released very recently (TypeScript 7, Vite 8, React 19.3) may not work together | Pin at M0 to what passes; step one major version down where needed |
| Text in 3D fetching a font from the internet by default | Bundle the font file and test with the network off at M2 |
| One seed can pass or fail a directional test by luck | Require a minimum effect size, and report four more seeds beside seed 42 |
| Two engines and a split 3D view on one laptop | The engine is cheap (a day in seconds); the views share geometry; A/B falls back to one view |
| Time, if the demo is on 3 December | The storyline-first order and the cut line of section 6 |

## 11. Keeping you informed

At the end of each milestone: what works, what was assumed, what was decided against the brief (also written under
"Decisions" in `docs/MODEL.md`), and what is next, with screenshots from M2 on.
