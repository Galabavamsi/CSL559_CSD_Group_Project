# sim3d-brief

The brief that the 3D simulator in [`../sim3d/`](../sim3d/README.md) was built from: the specification of what it
must do, and the research behind it. It was written on 2026-12-01 from this repository at `main` `0a3211a`, after the
professor asked to see the warehouse model as a working 3D model, with hubs in Durg, Bhilai and Raipur.

| File | What it is |
| --- | --- |
| `SIM_SPEC.md` | The specification: actors, flows, every metric, the cause-and-effect graph, 27 hindrance cases, the geography, parameters, how to reuse the code, acceptance tests |
| `research/workflows_and_actors.md` | Every flow step by step, with state machines, events, timers and failure branches |
| `research/metrics_catalogue.md` | 116 metrics in the code, 25 that only the docs name, 15 gaps, and measured values |
| `research/parameters_geography_code.md` | Every setting, the algorithms, seed data and coordinates, reusable code, API endpoints |
| `research/agents_and_sizing.md` | Next round (2 December): customers as agents, a formula behind every asset, the exam's sizing question worked |
| `research/hld_and_handbook.md` | The HLD's targets, sizing, flows A–E and failure modes; the handbook's numbers |
| `FABLE_PROMPT.md` | The build task as it was given, kept unchanged. Its paths describe the set-up at the time: the simulator was built in a folder of its own next to this repository, which it only read |

- Every value in `research/` cites `file:line` in this repository at `0a3211a`, or a page of the HLD. `main` has
  moved since, so a few line numbers may be off by some lines.
- The HLD is the group's design document (21 pages, 13 November 2026). It is not in this repository; the brief names
  it by its file name under `handout/`. The handbook is [`docs/handbook/`](../docs/handbook/README.md).
- Where the simulator departs from the spec, [`sim3d/docs/MODEL.md`](../sim3d/docs/MODEL.md) says so under
  "Decisions", with the reason.
