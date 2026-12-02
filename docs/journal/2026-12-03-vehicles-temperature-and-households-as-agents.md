# Vehicles, temperature and households as agents: the 3D model gets deeper

*Night of 2 to 3 December 2026, on branch `f2h/sim3d-vehicles-agents`. Not merged; the demo runs from `main`.*

## Context

The project's focus is now the 3D model of the hub network in `sim3d/`. The aims were:
- every part of it backed by a formula;
- ordering modelled as the behaviour of agents, not only as statistics;
- the same questions answered as in the end-semester exam: how many warehouses for Bhilai, which vehicle, the cost
  of a kg, and the load on the digital side.

The research is in [`sim3d-brief/research/agents_and_sizing.md`](../../sim3d-brief/research/agents_and_sizing.md).

## What was built

- **Vehicles.**
  - Three kinds: an e-scooter, the exam's battery cart and electric auto.
  - Each has a payload, a range on a charge, a speed, a charge time and a cost.
  - A trip stops taking orders at the payload. A vehicle that cannot make its next round goes on charge.
  - An auto's 25 stops are routed by nearest-neighbour and 2-opt.
  - Cost per order and per kg count the agent's pay, the vehicle's loss of value and upkeep, and electricity at
    Rs 7.02 a kWh.
- **Temperature.** Produce ages by the Q10 rule: respiration doubles about every 10 °C. This replaces a fixed
  "8× out of the cold"; the rule gives 7.8× at 30 °C, close to it.
- **Five new cases:**
  - C28: a cold room running warm.
  - C29: a heat wave.
  - C30: no battery swap.
  - C31: battery carts.
  - C32: electric autos.
- **Households as agents, behind a switch.**
  - About 6,000 households, each with a pantry, a shopping hour, loyalty, satisfaction and a churn propensity.
  - Half subscribe.
  - Each picks us or another shop by a logit.
  - Each reacts to a failed shop with the published grocery stock-out shares.
  - Each learns from every delivery.
  - Each may leave, and new households join by word of mouth.
- **A Sizing panel:**
  - for the hubs in view, how many orders a day each station could handle, which station binds, and how many people
    that serves;
  - the exam's A3 sizing worked from inputs you can change.
- **On the map:**
  - each trip's route;
  - vehicles sized by kind;
  - charging counts;
  - in household mode, every household as a dot from red to green.

## Decisions, and why

- **No LLM in the running model.**
  - MiroFish and the LLM-agent simulators need a cloud model, so they break "offline" and "same seed, same run".
  - Their shoppers were judged believable, not accurate: prompted LLMs guessed the next shopping action 12% of the
    time on 31,865 real sessions.
  - Classical agent rules (a logit choice, habit, stock-out reactions, Beta churn, Bass word of mouth) are cheap,
    deterministic and published.
- **Households are off by default,** so every result the demo relies on is unchanged. They are calibrated so that,
  switched on, orders match the statistical model: about 205 a hub a day over a week.
- **The hub swaps batteries by default.** On a plug alone an 80 km scooter runs flat by mid-afternoon, because an
  agent rides about 108 km a day. On-time delivery then falls from 97% to 67%.

## What the model now says

- **The cold room still limits a hub,** at about 245 orders a day; the delivery agents come next.
- **The driver is 85–90% of a delivery's cost,** so pooling matters more than the vehicle.
- **An electric auto is cheap per kg only when full.** At today's volumes it costs more per kg than a scooter (C32).
  At the exam's scale it suits scheduled subscription rounds, and carts suit on-demand orders.
- **The exam's A3, worked:**
  - Bhilai needs 4 warehouses at a 6 km radius.
  - Feeding Durg's urban population takes 250 km² and 25,000 farmers.
  - A cart costs about Rs 2.2 a kg and an auto about Rs 1.0, but an auto's doors, not its 300 kg, limit it to
    about 4 trips a day.

## What was checked

- 111 tests pass (`npm test` in `sim3d/`). New tests cover:
  - the vehicle rules: the load is exactly the code's when nothing is over the payload; the 2-opt route stays near
    the Beardwood–Halton–Hammersley length; charging; battery fade;
  - households: calibration, determinism, and a bad day that leaves a tail;
  - the exam numbers.
- Every new case was measured at seeds 42 and 43 (C28 and C29 also at 44) before its expected directions were
  written down.
- The Sizing panel and the hub view were checked by eye in a browser at 1536 × 864.
- Route lines were not seen on screen. The browser here runs at reduced detail, where the app hides them as it
  hides stops. The data behind them was checked instead.

## What it leaves open

- Every household coefficient is an assumption: the logit, Beta(1.5, 98.5) churn, and Bass p and q. They need
  fitting to real order logs.
- Roads are not drawn. A road map of Bhilai, Durg and Raipur from OpenStreetMap could be bundled for offline use. It
  needs a download, and nobody has approved one.
- The basket is still about 1.6 kg, against the exam's 10.7 kg a delivery. The model represents households buying
  about a quarter of their produce from us.

## Sources

The research note lists every source, with what was read and what was not verified. The main ones:
- Helm & Hegenbart 2011 (stock-out reactions):
  https://epub.uni-regensburg.de/21309/1/Diskussionsbeitrag_Stock-out__management.pdf
- Lu et al. 2025 (LLM shoppers on real sessions): https://arxiv.org/abs/2503.20749
- MiroFish: https://github.com/666ghj/MiroFish
- NC State Extension, postharvest temperature: https://content.ces.ncsu.edu/postharvest-engineering-1-introduction
- Continuous approximation for routing: https://par.nsf.gov/servlets/purl/10073464
- Chhattisgarh EV tariff:
  https://www.thehitavada.com/Encyc/2025/7/12/Minor-hikes-for-domestic_-non-domestic_-agri-consumers_-significant-reforms-for-Industry.html
