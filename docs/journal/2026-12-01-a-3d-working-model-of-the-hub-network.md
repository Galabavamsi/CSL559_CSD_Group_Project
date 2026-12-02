# A 3D working model of the hub network: every metric, and what hindering one does to the rest

*1 December 2026, handed over on 2 December. Asked for by the professor after the mid-progress presentation.*

## Context

After the mid-progress presentation the professor asked to see the warehouse model as a working 3D model: how the
flow goes, with every metric involved, and what happens to the other metrics and the flow when one of them is
hindered, with hubs in Durg, Bhilai and Raipur.

Staging cannot show that. It runs real orders one at a time, a day takes a day, and a what-if would need a second
staging. Raipur is not in the code: a hub there is refused as `outside_city`.

## What was built

- **A brief, `sim3d-brief/`.** Read-only passes over the code, the documents and the HLD collected every metric (116
  in the code, 11 of them on the KPI board; 25 that only the documents name; 15 that nothing computes), every flow
  and state machine with its timers and failure branches, every setting, and the HLD's 16 targets, each with its
  `file:line` or page. `SIM_SPEC.md` turns them into a specification: who affects whom, flows A to H, the metric
  catalogue, a cause-and-effect graph with six feedback loops, 27 hindrance cases with the effects each should have,
  the geography, and acceptance tests.
- **The simulator, `sim3d/`,** built from the brief in a repository of its own the same evening (eight commits; the
  record is `sim3d/log.txt`), then moved here:
  - a seeded discrete-event engine in TypeScript that runs in a Web Worker and headless in Node. The Python's rules
    are ported with their source lines (pooling and routing, door code, rescue price, intake, forecast, site
    planning, zones) and tested against the Python's own answers;
  - a region view (seven hubs, H3 zones, 104 farms, 12 demand clusters, vehicles), a hub view (dock, 18 bins in
    walking order, pickers, packing, crate slots), and about 110 metrics, each drawn against a baseline twin: the
    same seed with no levers;
  - levers for the 27 cases and three presets, "stress this metric", "why is this red", A/B compare, and a guided
    demo of about six minutes;
  - an offline build of about 2 MB of static files.
- **Fitting it in.** The exporter reads the repository it sits in (`npm run export-data`), and the simulator's
  README and `CLAUDE.md` say where the Python is.

## Decisions, and why

- **An engine of its own, not the real backend.** The model must give the same run for the same seed, run a day in
  seconds, and work with no network on a campus whose Wi-Fi blocks staging. So the rules are ported, each with its
  source line, and tested against the Python's answers.
- **Raipur is a third city,** with three hubs (`RP-01` to `RP-03`) placed by the code's planning rules. Durg is
  `BH-03`, which the code counts as part of Bhilai. The mother hub at Kumhari, between Bhilai and Raipur, is an
  assumption. A hub at Risali can be opened live, which makes eight hubs, the HLD's pilot size.
- **A value that neither the code nor the documents give is marked ASSUMPTION** in `sim3d/engine/params.ts`, with a
  reason and a slider.
- The 21 choices made while building, such as a 50-minute on-time promise in place of the HLD's two-hour slot, are
  in `sim3d/docs/MODEL.md` under "Decisions".

## What went wrong

- A fresh review of the finished engine found one critical and six important faults. Among them: two cases that
  changed the same setting undid each other when one ended; the empty-shelf rule could write off units that pickers'
  carts held; a listed lot still counted as on its way after its drop window had shut. 13 new tests pin them; 11 of
  them failed before the fixes.
- Before the farmer no-show fix, stock-outs crept up day after day through a simulated week.
- The guided demo pulled its levers before its jump in time had finished.
- Looking at the guided demo by eye on 2 December found two faults the tests had missed. The "follow one order"
  card jumped to each newer paid order, so it never showed one order reach the door. The cold-room label said
  chilled stock ages 4×, where the engine uses 8×. Each now has a test that failed before its fix.

## What was checked

- 87 tests pass (`npm test` in `sim3d/`, about 50 s): the ported rules against the Python's answers, determinism,
  invariants checked every simulated minute (stock is conserved; nothing held is more than what is on hand), and the
  direction of every case at seed 42.
- The built app's smoke test (`npx playwright test`) starts it, runs a morning, opens each view, and sees no error
  and no request to the internet.
- The exporter, run again at `2c2df8c`, gives the same settings as the export from `0a3211a`.
- By eye, in a browser at laptop size: the region view, the hub view, A/B compare, all ten steps of the guided demo,
  "Why is this red?", "Cause and effect" and opening a suggested hub, with no console error.

## What it leaves open

- **Not built:** packaged goods from the mother hub (case C25 does nothing yet), live mode against a running backend,
  and a dark theme.
- **Not run:** the two-hour soak at 600×.
- At seeds other than 42, cases C3, C7, C10 and C12 do not always move every expected metric: their effect is small
  next to day-to-day chance.
- The simulator's tests are not part of `infra/test.ps1`.
- The citations name lines at `0a3211a`; pull request #104 has since moved some of them.
- **Inventory accuracy reads well under its 99.5% target with nothing hindered** (75% in the baseline report), by the
  code's own rule: a short pick writes off the bin's unpromised units and opens a blind count, and the count finds
  the units still on the shelf. With no units going missing, every count matches. The tile's "Why is this red?"
  says so.
- Step 9 of the tour (Recover) usually starts after the shop shuts at 22:00, so the tiles it points to read
  "No data". Jump to 06:00 first.
- Small things seen and left: below 1600 × 900 the "Cold room" and "Freezer" labels overlap; in A/B compare the
  tour card and the A/B table cover most of the baseline map.
- **What the model found, worth saying in the demo:** a hub's cold room limits it, so the baseline is about 205
  orders a hub a day, not the HLD's 300; stock-outs after 10:00 are about 2% on a weekday and 4% at the weekend
  (seven days at seed 42, `npx tsx tools/week.ts requestMargin 0.2`); and "packed to rider" misses its 300 s target
  off-peak by design, because a lone bag waits up to 10 minutes for company.

## Sources

- `sim3d-brief/SIM_SPEC.md` and `sim3d-brief/research/`: every value with its `file:line` or HLD page.
- `sim3d/docs/MODEL.md` (rules, assumptions, decisions, limits), `sim3d/docs/METRICS.md`, `sim3d/docs/SCENARIOS.md`
  (each case measured at seed 42), `sim3d/reports/`, `sim3d/log.txt`.
- The HLD (21 pages, 13 November 2026; not in this repository) and the handbook,
  [`docs/handbook/JustInTimeFarm2Home-handbook.pdf`](../handbook/JustInTimeFarm2Home-handbook.pdf).
