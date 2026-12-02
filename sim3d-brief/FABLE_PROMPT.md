# Brief for Fable: the Farm2Home 3D warehouse simulator

**Fable, this file is your task.** Read the brief's `.md` files in this order:

1. this file, all of it: what to build and how to work;
2. `SIM_SPEC.md`, all of it: what the simulator must do;
3. `research/`: four notes with the evidence behind the spec. Skim them now, and come back to them for details as
   you build;
4. the repository files listed in section 2.

Reading is only the start. Then work as section 9 says: plan first, in `docs/PLAN.md`, and show me the plan before
you build anything.

**Where your files go.** Every file you write, `docs/PLAN.md` included, goes in
`~/Desktop/Projects/CSD/farm2home-sim3d`; create the folder if it is missing. Nothing goes in the team repository,
this folder included. If you cannot write to that folder, or cannot read the team repository at
`~/Desktop/Projects/CSD/CSL559_CSD_Group_Project`, stop and ask me to add it to the session.

---

## 1. What to build, and why

Build a **3D working model of our micro-warehouse network**, JustInTimeFarm2Home: a simulator that shows, live and
in 3D, how produce and orders flow between **farmers, hubs (micro-warehouses), hub staff, customers and delivery
agents** across **Durg, Bhilai and Raipur** in Chhattisgarh, India. Every metric of the warehouse must be on screen,
and the viewer must be able to **hinder any metric, or the resource behind it, and watch how the other metrics and
the flow respond**.

This is for CSL559 Computer System Design at IIT Bhilai. After our mid-progress presentation the professor asked us
to demonstrate the warehouse model as a working 3D model: how the flow goes, with every type of metric involved, and
what happens to the other metrics and the flow when one metric is hindered. I will give the demo live, on a laptop,
possibly with poor internet (the campus Wi-Fi has blocked our own server before).

The bar is **stable and convincing in front of a professor**. It must never crash or freeze, the same seed must give
the same run, it must stay smooth (at least 30 fps, aim for 60), and it must work offline. Every number on screen must
be explainable from a stated rule.

## 2. Read these first, in this order

All paths below are in the team repository `~/Desktop/Projects/CSD/CSL559_CSD_Group_Project` (main at `0a3211a`).

1. `sim3d-brief/SIM_SPEC.md`: **the specification.** It covers:
   - the actors and how they connect;
   - every flow and state machine;
   - every metric, with its formula, target and the code that computes it;
   - the cause-and-effect graph and the hindrance cases with their expected effects;
   - the Durg–Bhilai–Raipur geography, the parameters, how to reuse the code base, and the acceptance tests.

   This file says how to build; the spec says what the model must do. If they disagree on behaviour, the spec wins.
2. `sim3d-brief/research/`: the research notes behind the spec, with every value cited as `file:line`.
   - `workflows_and_actors.md`: flows, state machines, events, timers, failure branches.
   - `metrics_catalogue.md`: every metric and KPI.
   - `parameters_geography_code.md`: settings, algorithms, seed data, reusable code, API endpoints.
   - `hld_and_handbook.md`: the design document's targets, sizing and failure modes.

   Use them to check details, and cite them in your code comments.
3. In the repository, read only:
   - **Docs:** `docs/HANDOVER.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md`.
   - **Settings and data:** `app/config.py`, `app/seed.py`, `app/demo_supply.py`, `app/demo_hub.py`.
   - **Module code:** the `service.py` of these modules in `app/modules/`: `delivery`, `fulfilment`, `pickpack`,
     `replenishment`, `forecasting`, `serviceability`, `farms`, `network_planning`, `dashboard`.
   - **Scripts:** `generate_sales.py`, `generate_demand.py`, `simulate_orders.py`, `compare_picking.py`, all in
     `scripts/`.
   - **Web pages:** `web/network.js`, `web/ops.js`.
   - **Tests:** `tests/test_delivery.py`, `tests/test_open_hub.py`. These are executable specs of the rules.
4. The design documents:
   - `handout/JustInTimeFarm2Home_HLD_Micro_Warehousing_261124_115823.pdf`: the HLD, 21 pages; its metrics table is on
     page 18, and pages 11–12 and 15–17 cover sizing and simulation.
   - `docs/handbook/parts/*.html`: the handbook of what was built.

## 3. Ground rules

- **The team repository is read-only for you.**
  - Build everything in `~/Desktop/Projects/CSD/farm2home-sim3d`, as its own git repository.
  - Never edit, commit to or push the team repository.
- **Commits:**
  - No `Co-Authored-By` trailer and no "Generated with Claude Code" footer.
  - Commit with `--no-verify`, and never use GitGuardian or `ggshield`.
  - Ask me before creating a remote, pushing, or opening a pull request.
- **No secrets.** Do not call the staging server unless I ask; the optional live mode points at a local backend by
  default.
- **Offline first.**
  - Bundle every font, model, texture and library into the build. No CDN at run time.
  - Online map tiles may only be an optional layer, with attribution, and the app must work without them.
- **Every behaviour rule cites its source**, as a code comment with `file:line` in the repository, or the HLD page.
- **Invented values are labelled.** Where the code and the documents give no value (walking speed, scan time, a
  farmer's driving), put the value in the one parameters file, mark it `ASSUMPTION`, give the reason, and make it a
  slider in the UI.
- **Simple, plain English** in every screen and every document.

## 4. What the viewer can do

### 4.1 Region view (3D)

- **The map.** A 3D map of the Durg–Bhilai–Raipur region (spec §7), drawn offline: ground, city areas, the NH-53
  corridor, labels.
- **Hubs** as small warehouse buildings coloured by status: open, busy (backlog > 5), or closed. Each hub shows its
  delivery zone as H3 resolution-9 hexagons; the nearer hub wins a cell where zones overlap, and a busy hub shrinks
  to 0.7 × its radius.
- **Farms** in a ring outside the cities, with crops.
- **The mother hub / warehouse** for packaged goods (spec §7).
- **Customers** as points or hex columns of demand, in clusters.
- **Unserved demand:** turned-away lookups and requests for delivery as a heat layer, and suggested new hub sites
  as dashed rings.
- **Moving things:**
  - farmers' vehicles bringing lots in the 06:00–09:00 window;
  - trucks from the mother hub;
  - delivery agents riding their trips, stop by stop;
  - order pulses from customer to hub;
  - flow arcs whose thickness is the flow rate.
- **Hover and click:** hovering any object shows its live state; clicking a hub opens the hub view.

### 4.2 Hub view (3D, the "warehouse model")

Show the inside of one hub, built to match the code (spec §3):

- **The dock:** the scale and the grading table, with lots waiting, being weighed, graded A / B / C / reject, and
  kilograms turning into packs plus trim.
- **The shelves:** 18 bins in walking order: ambient `A-01-01..A-03-04` (200 units each), chilled `C-01-01..04`
  (150 each), frozen `F-01-01..02` (100 each). Fill level is the bin's height or colour. Near-expiry and
  rescue-priced batches are tinted.
- **Pickers** walking the bins in `walk_seq` order, batching 3 orders into totes A, B and C when 4 or more wait.
- **The packing desk.**
- **Crate slots** `S-01…` with packed bags waiting.
- **Agents** arriving, loading bags and leaving.
- **Queue counters** above each station: lots on the dock, jobs waiting, bags waiting.

### 4.3 Metrics

- **Every metric in spec §4**, at three levels: per hub, per city, and the whole region.
- **KPI tiles:** value, target, and green / amber / red. Show the build's target and the HLD target side by side
  where they differ.
- **Sparklines and a time-series panel**, with a ghost line for the baseline run.
- **An event ticker** using the real event names (`order.paid`, `trip.formed`, `stock.low`, `listing.received`…).
- **"Why is this red?":** clicking a tile shows the formula, today's numerator and denominator, the target, and the
  upstream causes that moved it most (from the causal graph, spec §5).

### 4.4 Hinder, stress and compare

- **A lever panel** with every lever and every case in spec §6, each with an intensity and a duration.
- **"Stress this metric"** on every KPI tile. It applies the lever that hinders that metric (the mapping is in
  spec §6.3) and lights up the causal graph as the effect spreads.
- **Presets** for each case: festival rush, farmer no-shows, cold-room failure, picker shortage, agent shortage,
  monsoon traffic, phantom stock, payment outage, hub closure, forecast bias, truck delay, and the rest in spec §6.
- **A/B compare:** two engines with the same seed run side by side, baseline and hindered, showing the difference in
  every metric. Fixed seeds make this fair.
- **Recovery:** removing a lever shows how long each metric takes to come back.

### 4.5 Time

- A clock in India time, with play, pause and single step.
- Speeds of 1×, 10×, 60× (one day in 24 minutes, as in the HLD), 600× and 3600×.
- "Jump to 06:00 / 12:00 / 18:00", and multi-day runs with weekday and weekend demand.

### 4.6 Guided demo mode

A scripted tour of about 6 minutes that I can run in front of the professor:

1. Start with the baseline day.
2. Follow one order from farm to door.
3. Show the hub's interior.
4. Run three hindrance cases and point at the metrics that move.
5. Recover.

It can be paused and taken over by hand at any step. Section 10 gives the storyline.

### 4.7 Live mode (optional, after everything else)

- Connect to a locally running backend of the team repository:
  - read its topology and KPIs: `GET /v1/stores`, `/v1/stores/{id}/kpis`, `/v1/stores/{id}/dispatch`,
    `/v1/network-planning/heatmap`;
  - subscribe to `WS /v1/ws/events?store_id=N`, sending the staff token as the first message (protocol in
    `web/ops.js:146-182`).
- Animate the real events on the same 3D scene.
- The backend exposes no agent positions and no zone cells: compute the zones with the same rule, and animate
  agents along assumed paths.
- Live mode must never be needed for the demo.

## 5. The simulation engine

- **A discrete-event simulation** in plain TypeScript with no DOM, so it runs both in a Web Worker and headless in
  Node:
  - a priority queue of timed events;
  - simulation time in seconds;
  - a seeded random number generator, so the same seed and the same levers give the same run;
  - fixed tie-breaking in the event queue.
- **Entities, as the code has them:**
  - cities, hubs, bins, items and units, batches with use-by dates, stock levels (on hand, reserved, safety buffer);
  - farms, listings, lots and quality checks;
  - goods receipts and transfer orders;
  - customers, holds, orders, fulfilment jobs and pick tasks;
  - pickers, receivers and agents;
  - trips and stops;
  - the event log.
- **Rules ported from the code**, with source comments; the full list is in spec §3 and §9.2. The main ones:
  - ATP = on hand − reserved − buffer;
  - all-or-nothing cart holds of 10 minutes;
  - FEFO allocation by (use-by, walk_seq);
  - batch picking at a backlog of ≥ 4, in batches of 3;
  - the busy rule: more than 5 unpacked jobs;
  - pooling: due at ≥ 4 orders or 10 minutes, at most 6 per trip, grouped by compass bearing, with stops in the
    order found by brute force;
  - the agent free longest gets the trip;
  - road km = straight line × 1.7;
  - door code with 5 tries;
  - the drop slot 06:00–09:00 and hub choice within 60 km (5 candidates), the half-shelf-life rule at the dock, and
    kg turning into units plus trim;
  - the rescue price, 30% off in the last day;
  - hourly expiry write-off and a near-expiry flag at 2 days;
  - the forecast models and WAPE, ROP and target stock, and replenishment in whole cases capped by zone space;
  - zones as H3 resolution-9 cells within the hub radius, nearer hub wins;
  - network planning: misses + 5 × requests, greedy site choice;
  - cycle counts, auto-approved under ₹500.
- **Designed but not built in the code.** Simulate these as the design describes, and label them "design, not yet
  in the app":
  - hubs posting stock requests to farms (DESIGN §5.1, HLD flow D);
  - what happens to a returned bag (DESIGN §4.7);
  - agent movement and an ETA;
  - truck travel from the mother hub.
- **Behaviour the code leaves open** is set as assumptions, listed in spec §8 with defaults: picking, packing,
  intake and riding times, arrival profiles, basket sizes, no-shows, payment behaviour, shrinkage.
- **Metrics** are computed inside the engine with exactly the code's formulas, over the code's windows, with the
  windows scaled to the run length and labelled.
- **Performance.** A headless run of 1 simulated day for all hubs finishes in under 10 seconds on a laptop. A run of
  7 days stays within memory, with no unbounded arrays; use ring buffers for time series.

## 6. Architecture and stack (suggested; change it with a reason)

- **App:** Vite + React + TypeScript (strict) + three.js through `@react-three/fiber` and `@react-three/drei`.
- **State and charts:** `zustand` for UI state; a light chart library (uPlot or plain canvas).
- **Geography:** `h3-js` (the same H3 v4 rules as the backend's Python `h3`).
- **Tests:** Vitest for the engine; Playwright for a smoke test of the built app.
- **Packages:**
  - `engine/`: pure TS, all rules and metrics;
  - `data/`: JSON made from the repository;
  - `app/`: the React and three.js views;
  - `tools/`: exporter, headless runner, reports.
- **Rendering:**
  - Use `InstancedMesh` for many similar things: hexes, crates, customers, agents.
  - Use low-poly shapes and merged static geometry, with no shadows on cheap layers.
  - Cap the device pixel ratio at 2.
  - Pause rendering when the tab is hidden, and handle WebGL context loss.
  - Have one React error boundary per panel.
- **Engine to UI:** the worker posts a compact snapshot 10–20 times a second, and the renderer interpolates
  movement between snapshots. Simulation speed must never depend on the frame rate.

## 7. How to use the current code base

Spec §9 has the full reuse map. In short:

1. **Data.** Write `tools/export_from_repo.py`. It reads Python literals from `app/config.py`, `app/seed.py` and
   `app/demo_supply.py` with the `ast` module only: no imports of the app, no database. It writes
   `data/params.json`, `data/catalogue.json` and `data/seed_region.json` with the source line of every value.
   - The data covers the cities, the four Bhilai hubs, the bins, the 12 produce items and their units, the 16
     groceries, the demo farms and their lot shapes, and every setting.
   - Add Durg and Raipur as described in spec §7; the code knows only Bangalore and Bhilai.
2. **Pure functions to port to TypeScript**, keeping the names (spec §9.2 lists each with `file:line`):
   - geography and ETA: `distance_km`, `eta_minutes`, the zone build;
   - pooling: `due`, `bearing`, `one_load`, `route`;
   - `door_code`, `in_rescue`, `rescue_price`;
   - the forecast models and WAPE, the reorder point and target stock, `_whole_cases` and the space cap;
   - substitutes: `_offer_for`;
   - intake: `next_drop_slot` and the kg-to-units arithmetic;
   - network planning: `suggest_sites`;
   - demand history: `draw_history`, a Poisson generator with weekday, festival and evening shape, from
     `scripts/generate_sales.py`.
3. **Mirror the repository's tests.** Port the key cases of `tests/test_delivery.py` (pooling and routing),
   `tests/test_open_hub.py` (zones), and the intake and rescue tests as Vitest cases. The TS rules must give the same
   answers on the same inputs.
4. **Actors already scripted in the repo, as templates:**
   - `scripts/simulate_orders.py`: picker loop and walking model;
   - `app/demo_hub.py`: the autopacker;
   - `app/demo_supply.py`: farm top-ups;
   - `scripts/hub_intake.py`: the receiver's call sequence;
   - `scripts/generate_demand.py`: the demand clusters;
   - `scripts/compare_picking.py`: the walk cost, 2 × the furthest `walk_seq`.
5. **Visual identity:**
   - reuse the project's colours from `mobile/src/theme`;
   - reuse the produce photos in `mobile/assets/produce`, with the credits listed in `mobile/ASSETS.md`;
   - follow the network map's H3 drawing approach in `web/network.js`.
6. **Validation (stretch).** A small Python harness replays one generated hour through the real backend on a
   throwaway PostGIS database and compares its KPIs with the TS engine's on the same inputs. It is modelled on
   `scripts/simulate_orders.py` and `scripts/scratch.py`; see `docs/HANDOVER.md` for running the backend with
   `docker compose`.

## 8. Stability and quality requirements

- **The headless engine is deterministic:** the same seed and the same levers give byte-identical reports. A test
  checks this.
- **No crashes in a 2-hour soak** at 600×:
  - no console errors;
  - memory flat within ±10%;
  - frame time stable.
- **Graceful degradation:** if frames drop below 30 fps, reduce particle and agent detail automatically, and show a
  small note.
- **Robust inputs:** every lever is validated and clamped. A preset can be applied or removed at any moment without
  breaking an invariant.
- **Invariants are checked continuously** in development builds:
  - stock never negative;
  - reserved ≤ on hand;
  - no unit both on a shelf and in a bag;
  - every order in exactly one state;
  - ledger totals equal stock (the backend's stock audit idea).
- **The production build** is static files that run from `npx serve dist`, or from opening a local server with no
  internet.

## 9. How to work

1. **Load your skills** before the work that needs them:
   - `threejs` before any three.js or React Three Fiber code;
   - `dataviz` before any chart;
   - `ui-craft` or `frontend-design` for layout and look;
   - `superpowers:brainstorming`, then `superpowers:writing-plans` before coding;
   - `superpowers:test-driven-development` for engine rules;
   - `superpowers:verification-before-completion` before saying anything is done.
2. **Plan first.** Write `docs/PLAN.md` with the milestones below, and show it to me before building.
3. **Milestones, each with its exit check:**
   - **M0 Skeleton.**
     - Work: the repo, Vite app, engine package, Vitest, and the exporter writing `data/*.json`.
     - Exit check: tests green; a 3D ground with the hubs at the right coordinates.
   - **M1 Engine core.**
     - Work: flows A (farm supply), B (order), C (pick and pack) and the delivery pooling, with every metric of
       spec §4, and a headless runner writing `reports/<scenario>-<seed>.md`.
     - Exit check: the baseline day is deterministic and runs in under 10 s; its KPIs are compared with their
       targets in the report.
   - **M2 Region view.**
     - Work: hubs, zones, farms, customers, moving vehicles, flow arcs, time controls, KPI tiles.
   - **M3 Hub view.**
     - Work: dock, shelves, pickers on walk_seq routes, packing, crate slots, agents, queue counters, all in step
       with the engine.
   - **M4 Hinder and compare.**
     - Work: levers, presets for every case in spec §6, "stress this metric", A/B compare, the causal graph
       panel, "why is this red".
     - Exit check: the acceptance table in spec §10 passes headless.
   - **M5 Wider flows.**
     - Work: the mother hub and trucks (packaged goods), stock requests to farms (design §5.1), network planning
       (misses → suggested sites → open a hub → zones rebuilt).
   - **M6 Demo polish.**
     - Work: the guided demo mode, offline build, soak test, performance pass, docs, screenshots.
4. **Check in a real browser.**
   - Start the dev server with the browser preview tools.
   - Take screenshots of each view.
   - Read the console for errors.
   - Fix what you see before you report it done.
5. **Keep me informed** in plain English at each milestone: what works, what was assumed, and what is next.

## 10. The demo storyline (for the guided mode)

1. **Region at 06:00.**
   - Farmers drive in for the 06:00–09:00 drop.
   - At the dock, kilograms become packs; trim and rejections show.
   - Shelves fill, and the shop's ATP rises.
2. **Morning peak.**
   - Orders pulse in from Supela, Nehru Nagar, IIT Bhilai, Durg Station Road and Raipur's areas.
   - Holds tick down from 10 minutes, and orders get paid.
   - Pickers batch orders, bags fill the crate slots.
   - Trips form at 4 orders, and agents ride out and hand over against the door code.
   - Most KPI tiles are green.
   - "Packed to rider" may be amber off-peak: a lone bag waits up to 10 minutes for company. Point this out as the
     pooling trade-off (spec §4.1).
3. **One order, end to end.** Follow it from the farm's lot to the customer's door, with its state timeline:
   placed → confirmed → packed → pooled → out for delivery → delivered.
4. **Hinder 1, picker shortage.** Pickers go from 4 to 1 at BH-01.
   - The backlog grows, and order-to-packed p90 passes 120 s.
   - The hub turns busy and its zone shrinks to 70%, so Risali-side lookups are turned away.
   - Misses rise, and the planner suggests a site.
   - Pooling grows while on-time delivery falls.
5. **Hinder 2, cold-room failure.** BH-04's chilled zone fails.
   - 9 of the 12 items are chilled.
   - Near-expiry and rescue prices jump, then expiry write-offs follow.
   - Wastage passes 1%, and stock-outs of chilled items rise.
   - Farm lots are routed to the next hub within 60 km.
6. **Hinder 3, monsoon evening.** Riding speed is halved, and failed deliveries double.
   - Agents return late, and bags wait.
   - Packed-to-rider p90 passes 300 s.
   - On-time delivery falls, and pooling rises.
7. **The pooling knob (case C22).** Raise the trip trigger from 4 orders / 10 min to 8 orders / 30 min.
   - km per order and the pooling factor improve.
   - Order-to-door time and on-time delivery get worse.
   - This is the trade-off the HLD calls "the pooling knob". Show the order rate at which pooling pays (spec §4.4,
     Y6).
8. **Recover.** Remove the levers, show how long each metric takes to recover, and end on the A/B summary table.

## 11. Deliverables

- **The app**, with a `README.md` for me. It says how to install, run, build, run offline, run headless scenarios,
  and give the guided demo.
- **`docs/MODEL.md`:** every rule, with its source and the assumptions, kept apart.
- **`docs/METRICS.md`:** every metric's formula, target and source.
- **`docs/SCENARIOS.md`:** every case with its measured result from the headless runner, at seed 42.
- **`reports/`:** a baseline report and one report per case.
- **Screenshots** of the region view, the hub view and A/B compare, in `docs/img/`.
- **An optional short screen recording.**

When anything in this brief is unclear or conflicts with the code, follow the code, write the decision in
`docs/MODEL.md` under "Decisions", and tell me at the next milestone.
