# Making the model deeper: customers as agents, every asset backed by a formula, and the exam's sizing question

*2 December 2026. Research for the next round of work on `sim3d/`, after the user narrowed the project to the 3D
warehouse model. Sources are listed at the end; anything not checked against an opened page is marked UNVERIFIED.*

## 1. Where the model stands

The simulator already has a real discrete-event engine: pickers, receivers, riders, bins and the cold room are
resources with queues, and the Python's rules are ported line by line. Two parts are still thin.

**Customers have no memory.** In `sim3d/engine/sim/customers.ts` every customer is a fresh, anonymous Poisson arrival
from a demand cluster. They pick 1 to 3 items, buy 1 or 2 units of each, and vanish. Nothing they live through, such as
a stock-out, a late bag or a rescue price, changes whether they come back. There are also no subscriptions, although
the exam assumes half the users subscribe.

**Many assets rest on a number, not a law.** `engine/params.ts` marks about 60 values as ASSUMPTION. Some only need a
source. Others stand in for a mechanism. One example is `coldAging` (8×), a fixed speed-up that a temperature law
would replace. Another is `vehicleKg` (25 kg), which feeds only a load-factor tile and never limits a trip.

The basket is also far smaller than the design's: the HLD sizes a hub for 6 items and about 4 kg an order, while the
model sells about 2 units. The exam works in kilograms per family per week.

## 2. The exam's sizing question, worked (A3)

These are the numbers the simulator should be able to reproduce. Inputs are the exam's; every other value is labelled.

### 2.1 Warehouses, land and farmers

| Quantity | Working | Result |
| --- | --- | --- |
| Bhilai population | 324 km² × 1,750 /km² | 567,000 people, 141,750 families |
| Area one warehouse covers, r = 6 km | circle πr² = 113.1 km²; circles cannot tile, so use the inscribed hexagon (3√3/2)r² = 93.5 km² | |
| Warehouses for Bhilai | 324 ÷ 113.1 = 2.9 (circles, leaves gaps); 324 ÷ 93.5 = 3.5 (no gaps) | **4** |
| Land to feed Durg's urban population | 1,000,000 ÷ 4,000 people per km² | **250 km²**, 12.5% of the 2,000 km² of arable land |
| Farmers | 250 km² ÷ 0.01 km² (10,000 m² each) | **25,000** (14,175 for Bhilai alone) |
| Food per family per week | 6 + 2 + 10 + 2.5 + 0.92 (1 litre of oil) | 21.4 kg, about 3.06 kg a day |
| Bhilai's daily food, everyone served | 141,750 × 3.06 | 434 t/day, about **108 t per warehouse a day** |

Today's model runs 3 km hubs, about 205 orders a hub a day and under a tonne of produce. At full adoption the exam's
warehouse moves a hundred times that. The honest way to say it: the exam sizes the city's whole need, the simulator
sizes the first few percent of it. Everything below scales linearly with the adoption share.

### 2.2 Cart or electric auto: trips, vehicles, cost per kg

**Trip length (Daganzo's continuous approximation).** A trip from the hub to n stops and back is about

  D ≈ 2·r̄·c + n·(k/√δ)·c

- r̄ = 2R/3 = 4 km, the average straight-line distance from the centre of a 6 km disc (geometry).
- c = 1.34, road km per straight km. This was measured in Bhilai (`docs/DESIGN.md`), and the world-cities range is
  1.2 to 2.0 with a mode of 1.3 to 1.4.
- k = 0.7124 (Beardwood–Halton–Hammersley).
- δ = stops per km² in the hour the trip gathers its orders.

At an order of 10.7 kg (half a family's week) a warehouse sends 10,134 orders a day. That is about 5.6 stops per km² in
an average hour, or about 0.30 km between neighbouring stops.

| | Battery cart | Electric auto |
| --- | --- | --- |
| Load per trip (about 85–90% full) | 4 orders, 43 kg | 25 orders, 268 kg |
| Trip length | 10.7 + 1.6 = 12.3 km | 10.7 + 10.1 = 20.8 km |
| Trip time (20 or 25 km/h, 4 min a door, loading) | about 58 min | about **160 min** |
| 10 trips a day, as the exam assumes | 9.7 h, 123 km: 3 charges of 40 km | 27 h: **not possible**; about 4 trips in a 10.5 h shift |

**The insight the exam hides.** The auto's 300 kg never binds; its doors do. 25 stops at 4 minutes each is 100 minutes
of handing over bags, so the last customer waits about 2.5 hours. That breaks a 50-minute promise but suits a delivery
slot.

That answers the exam's 50/50 split: **carts for on-demand, autos for subscriptions.**

**Cost per kg.** The formula is (capex ÷ days of life + energy + upkeep + driver pay) ÷ kg delivered.

The inputs:
- **Driver:** Rs 22,500 a month (the average gig-worker income) ÷ 26 days = Rs 865 a day.
- **Electricity:** Rs 7.02 a kWh, Chhattisgarh's low-voltage EV charging rate for 2025-26.
- **Energy use:** 0.03 kWh/km for the cart and 0.12 kWh/km for the auto. ASSUMPTION.
- **Life:** 3 years for the cart and 5 for the auto. ASSUMPTION.
- **Upkeep:** Rs 20 a day for the cart and Rs 50 for the auto. ASSUMPTION.

| | Cart | Auto, as the exam assumes (10 trips) | Auto, bound by doors (4 trips) |
| --- | --- | --- | --- |
| Cost a day | Rs 948 | Rs 1,200 | Rs 1,095 |
| kg a day | 428 | 2,700 | 1,070 |
| **Cost per kg** | **Rs 2.21** | Rs 0.44 | **Rs 1.02** |
| Cost per order | Rs 23.7 | Rs 4.8 | Rs 10.9 |
| Vehicles per warehouse for half the kg, full adoption | 127 | 21 | 51 |

The driver is 85–90% of every row, so pooling orders matters more than which vehicle is bought. The cart's Rs 23.7 an
order sits inside the Rs 15–27 that quick-commerce riders are paid per order in dense zones, which suggests the
assumptions are sane.

### 2.3 Compute, storage and running cost

The assumptions:
- Half the families order on demand, 3 times a week.
- Half subscribe, with 2 deliveries a week.
- An order takes 80 API calls (the HLD's 20 calls a session × 4 sessions an order).

Bhilai at full adoption:

| Quantity | Working | Result |
| --- | --- | --- |
| Orders a day | 30,375 on demand + 20,250 subscribed | 50,625 |
| Peak order rate | on-demand only × 12% busiest hour × 2 festival ÷ 3,600 s | 2.0 orders/s |
| Peak API rate | × 80 calls | about 160 req/s |
| In flight at once (Little, L = λW) | 160 req/s × 0.05 s | about 8 requests: two small app servers |
| Order and ledger rows | 50,625 × about 3.3 KB | 167 MB/day, 61 GB/year (2–3× with indexes) |
| Delivery photos | 50,625 × 150 KB | 7.6 GB/day, 2.8 TB/year: object storage with a lifecycle to cold storage |
| Vehicle GPS | 712 vehicles × a ping every 15 s × 12 h × 100 B | 205 MB/day |

Subscriptions change the shape of the load, not only its size. They are known the night before, so their orders are
written and their routes solved in a batch job off-peak (5,000 stops a warehouse, a vehicle-routing problem). Only the
on-demand half reaches the peak.

Prices are on-demand rates in Mumbai, from third-party aggregators. Confirm them on aws.amazon.com before quoting:
- EC2 t4g.medium: $0.0224 an hour.
- RDS db.t4g.micro: $0.042 an hour Multi-AZ. That is too small for this load; a db.t4g.medium-class instance is
  needed, at a price not checked (UNVERIFIED).

A few hundred dollars a month against about 1.5 million orders a month is under Rs 0.05 an order. The digital
infrastructure is a rounding error next to Rs 10–24 of delivery.

## 3. Customers as agents

### 3.1 What exists, and what fits

**MiroFish** (github.com/666ghj/MiroFish) is a "swarm intelligence" prediction engine. You feed it documents; it builds
a knowledge graph, generates personas, runs them on CAMEL-AI's OASIS social-media simulator, and a report agent
writes a forecast.

It is the wrong tool to run inside our model, for five reasons:
1. It needs a cloud LLM and Zep Cloud, so it cannot run offline.
2. It is not deterministic, so a seed would not reproduce a run.
3. It is AGPL-3.0.
4. Its agents post and repost; they do not buy, wait or switch shops.
5. It publishes no accuracy benchmark.

Its pipeline shape is worth copying: documents → personas → simulation → report.

**LLM agents as shoppers are not yet predictive.**
- Generative Agents (Park et al., 2023) were judged on believability, not accuracy.
- Agents built from two-hour interviews matched people's survey answers 85% as well as the people matched themselves
  two weeks later; agents built from demographics alone did worst (Park et al., 2024).
- On 31,865 real shopping sessions, prompted LLMs guessed the next action 11.9% of the time, and a fine-tuned 7B model
  17.3% (Lu et al., 2025).
- LLM "silicon samples" also flatten variety: answers bunch around the commonest response.

The conclusion: **no LLM in the running engine.** At most, use one before the run, to write household personas or fit
choice coefficients that are then frozen into JSON. AgentTorch's "LLM archetypes" scale this way: one query per type of
agent, not per agent.

**Classical agent-based models carry the behaviour cheaply and deterministically:**

| Mechanism | Rule | Source |
| --- | --- | --- |
| How a household decides | Consumat. Satisfied and certain → repeat the habit; satisfied but unsure → copy neighbours; dissatisfied → deliberate; dissatisfied and unsure → compare with others | Janssen & Jager 1999 |
| What it chooses | Logit: P(i) = e^{V_i} ÷ Σ_j e^{V_j}, with V = β_price·price + β_fresh·days left + β_eta·ETA + β_loyal·L, and an outside option "buy elsewhere" | Guadagni & Little 1983 |
| Loyalty | L ← αL + (1−α)·[ordered from us this time] | Guadagni & Little 1983 |
| On a stock-out | Switch item 19%, switch brand 26%, **switch shop 31%**, postpone 15%, cancel 9%; grocery studies range 14–48% for switching shop | Gruen, Corsten & Bharadwaj 2002 via Helm & Hegenbart 2011 |
| Subscription churn | Each subscriber has θ ~ Beta(a, b) and leaves with chance θ each period; bad experiences raise θ | Fader & Hardie 2007 (shifted-beta-geometric) |
| Word of mouth | A non-adopter joins with chance p + q·(adopting neighbours ÷ mean neighbours) | Bass 1969 on a network (Di Lucchio & Modanese 2024) |
| Engine shape | Discrete-event queues for resources, agents for the deciders; agents schedule events into the same queue | AnyLogic-style hybrid models (De Vito et al. 2024) |

### 3.2 The proposed household

- **Fixed at creation (from the seed):** home location, family size, archetype, budget band, weekly need in kg by
  category (from the exam: 10 kg of vegetables and 2.5 kg of fruit for a family of four), and its mode: on demand or
  subscription. If the archetypes are written by an LLM, it happens offline and is frozen.
- **Changing:** a pantry in kg that empties at the family's daily rate; loyalty L; satisfaction S, an average of
  recent experiences; churn chance θ; and the last few experiences as its memory.

**What it does:**
1. **When the pantry falls below the family's reorder level,** the household decides through Consumat and the logit
   whether to order from us now, wait, or buy elsewhere. Orders become endogenous: a family that bought a lot on
   Monday does not come back on Tuesday. The two-peak hourly curve stays, as the household's preferred times.
2. **The basket** is what the pantry lacks, in kg. Rescue prices and days of freshness shift item choice through the
   logit.
3. **On a stock-out,** the shares above apply, adjusted by L and by whether a substitute is in stock.
4. **After delivery,** an on-time, complete, fresh order raises S and L. A late or failed order, a short pick or a
   spoiled item lowers them and raises θ.
5. **Subscriptions** are planned the night before; a subscriber may churn each week.
6. **Neighbours:** joining and leaving spread through a seeded neighbour graph per H3 cell. This makes the Risali
   expansion case grow from word of mouth, not from a slider.

**What this adds to the demo.** A hindrance gains a tail. Today, a cold-room failure costs sales on the day. With
households it also costs customers who do not come back next week, so the A/B twin keeps diverging after the levers
are off. That is the "what happens to the rest" the professor asked for, carried across days.

**Farmers and riders** fit the same pattern later:
- a farmer accepts a request by a logit on our price against the mandi's, and their rejection history;
- a rider accepts or logs off by a logit on pay, distance and hours worked.

### 3.3 How it would be checked

**Description:** describe the households in ODD form (Grimm et al. 2020): purpose, entities, schedule, design concepts,
initialisation, inputs and submodels.

**Calibration:** accept a parameter set only when it reproduces several patterns at once (pattern-oriented modelling,
Grimm et al. 2005):
- the hourly curve and the weekend ratio;
- the gaps between a family's orders;
- how often baskets repeat;
- a cohort's retention curve;
- the stock-out reaction mix;
- an S-shaped adoption curve per area.

The tests stay as now: same seed, same run; invariants every simulated minute; a direction test per case.

## 4. Every asset backed by a formula

**In the engine** means the rule replaces an assumption; **check** means the formula is a test the engine's own output
must pass.

| Asset or process | Formula | Use |
| --- | --- | --- |
| Hub coverage | N = area ÷ (3√3/2)r² | check, and a sizing panel |
| Rider trips | exact route for 4 or fewer stops; D ≈ 2r̄c·tours + k√(nA)·c for the day | engine (route); check (daily km within ±15%) |
| Vehicle | payload kg and range per charge limit a trip; charges a day = km ÷ range; capacity fades linearly to 80% over its rated cycles (ASSUMPTION) | engine. Today `vehicleKg` limits nothing |
| Cost per kg and per order | (capex ÷ life + kWh/km × km × Rs 7.02 + upkeep + pay) ÷ kg | engine metric, replacing X5's hours-only estimate |
| Pickers and packers | Erlang C: P(wait) and Wq = P(wait) ÷ (cμ − λ); staffing c = R + β√R | check: the simulated queue against Erlang C at the same λ, μ, c |
| Staging shelves, bags in the hub | Little: L = λW | check: the time-average number in the hub = throughput × time in hub |
| Pick time | setup + lines × time per line + walk ÷ speed; travel is about 50% of a picker's time (De Koster et al. 2007) | engine (already); check the split |
| Shelf life against temperature | SL(T) = SL_ref · Q10^((T_ref − T)/10); respiration doubles about every 10 °C | engine, replacing the fixed `coldAging` 8× with a cold-room temperature lever |
| Cold room size | 3.4 m³ of chamber per tonne (National Horticulture Board), about 294 kg/m³ gross | engine: the capacity in kg from the room's size |
| Nightly request to farms | newsvendor: order up to F⁻¹(Cu ÷ (Cu + Co)); Co includes spoilage, Cu the lost margin and the lost customer | engine (a choice beside the code's z·σ rule); check fill rate ≈ critical ratio |
| FEFO | pick the earliest use-by first | engine (already) |
| Land and farmers | land = people ÷ 4,000 per km²; farmers = land ÷ holding | sizing panel |

## 5. What to build, in order

The demo is on 3 and 4 December, so nothing below should touch the engine before it.

1. **Before the demo, low risk:**
   - Put the worked numbers of section 2 in the talking points, especially "carts for on-demand, autos for
     subscriptions".
   - Optionally add a sizing panel to the app that computes section 2 from sliders. It is pure arithmetic beside the
     engine, so it cannot change a run.
2. **Assets by law:**
   - the cold-room temperature and Q10 in place of `coldAging`;
   - vehicle payload, range and charging, with a cart/auto choice per hub;
   - cost per kg and per order;
   - the Erlang C and Little checks as tests.
3. **Households as agents, behind a switch,** so the current statistical mode stays the default until the new one is
   calibrated:
   - pantry-driven orders, subscriptions, the logit and Consumat, stock-out reactions, churn, word of mouth;
   - a new case: "a bad week", whose damage lasts after the lever is off;
   - a seven-day A/B view.
4. **Farmers and riders as agents.**
5. **Optional, offline:** use an LLM once to write 20–50 household archetypes for Bhilai, Durg and Raipur, grounded in
   MoSPI's HCES 2023-24 spending shares. Freeze them to `data/archetypes.json`, with noise added so the households do
   not all act alike.

The Google and AWS keys are not needed for any of this. The model must stay offline, and its map data is already
frozen in `data/region.json`.

## Sources

Opened and read:
- MiroFish: https://github.com/666ghj/MiroFish. OASIS: https://github.com/camel-ai/oasis and https://arxiv.org/abs/2411.11581
- Park et al. 2023, Generative Agents: https://arxiv.org/abs/2304.03442
- Park et al. 2024, 1,000-person agents: https://arxiv.org/abs/2411.10109
- AgentSociety: https://arxiv.org/abs/2502.08691
- RecAgent: https://arxiv.org/abs/2306.02552. Agent4Rec: https://arxiv.org/abs/2310.10108
- Lu et al. 2025, LLMs on real shopping sessions: https://arxiv.org/abs/2503.20749
- Stock-out reactions, Helm & Hegenbart 2011, Table 1: https://epub.uni-regensburg.de/21309/1/Diskussionsbeitrag_Stock-out__management.pdf
- Bass diffusion on networks: https://arxiv.org/abs/2402.15528
- BHH constant: https://mathworld.wolfram.com/TravelingSalesmanConstants.html
- Continuous approximation, review: https://par.nsf.gov/servlets/purl/10073464
- Circuity in 70 cities: https://ar5iv.labs.arxiv.org/html/2302.06972
- De Koster, Le-Duc & Roodbergen 2007: https://pure.eur.nl/ws/portalfiles/portal/46713708/DesignandControl_2007.pdf
- Newsvendor: https://en.wikipedia.org/wiki/Newsvendor_model. Erlang C: https://en.wikipedia.org/wiki/Erlang_(unit)
- Postharvest temperature and respiration (NC State): https://content.ces.ncsu.edu/postharvest-engineering-1-introduction
- Cold-room volume (NHB): https://nhb.gov.in/guideline/12.pdf
- Swiggy Q4 FY26 shareholder letter: https://www.swiggy.com/corporate/wp-content/uploads/2026/05/Q4-FY2026-Shareholder-letter.pdf
- Rider pay per order: https://www.whalesbook.com/news/English/tech/Quick-Commerce-Earnings-CRASH-Delivery-Partners-Suffer-as-Zepto-Swiggy-Cut-Payouts-for-Customer-Perks/6915e8e7be33731b4f4163cd
- Gig income (Primus Partners): https://www.storyboard18.com/amp/how-it-works/gig-workers-earn-rs-22500-a-month-on-average-as-incomes-remain-modest-report-87453.htm
- EV cost per km (CEEW): https://www.pv-magazine-india.com/2025/06/17/electric-two-and-three-wheelers-already-cheaper-to-own-than-petrol-variants-ceew/
- Chhattisgarh EV tariff: https://www.thehitavada.com/Encyc/2025/7/12/Minor-hikes-for-domestic_-non-domestic_-agri-consumers_-significant-reforms-for-Industry.html
- AWS prices (aggregators): https://www.devzero.io/instances/aws/t4g.medium, https://sparecores.com/database/aws/db.t4g.micro

Seen only in search results:
- Consumat: https://jasss.soc.surrey.ac.uk/2/2/2.html
- Guadagni & Little 1983: https://ideas.repec.org/a/inm/ormksc/v2y1983i3p203-238.html
- Fader & Hardie: https://brucehardie.com/papers/021
- ODD 2020: https://jasss.soc.surrey.ac.uk/23/2/7.html
- Pattern-oriented modelling: https://www.usgs.gov/publications/pattern-oriented-modeling-agent-based-complex-systems-lessons-ecology
- LLM archetypes: https://arxiv.org/abs/2409.10568
- Hybrid warehouse models: https://scitepress.org/PublishedPapers/2024/127717

UNVERIFIED:
- an India-specific circuity figure (1.34 is our own Bhilai measurement);
- Q10 values by temperature band;
- kWh per km for the cart and the auto;
- battery cycle life;
- the RDS db.t4g.medium and ElastiCache prices in Mumbai;
- Bass p and q for Indian grocery;
- Corsten & Gruen 2003's own shares.
