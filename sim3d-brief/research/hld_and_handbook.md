# JustInTimeFarm2Home: what a 3D hub-network simulator must show

Extracted on 1 December 2026 from two read-only documents:

- **HLD**: `handout/JustInTimeFarm2Home_HLD_Micro_Warehousing_261124_115823.pdf`, "13 November 2026 · Draft 1",
  prepared by Galaba Vamsi, 21 pages. Cited as **HLD p.N §S**, where N is the page footer "N / 21".
- **Handbook (HB)**: `docs/handbook/parts/*.html`, the system design report, "status on 24 November 2026". Cited by
  file, for example **HB 6-metrics**.

Read these points first:

- **The handbook files are numbered differently from the request.** Metrics are in `6-metrics.html` (report
  section 4). "How a hub works" is in `2-flow.html` (report section 2, "Inside a hub"). Status is `1-intro.html`
  (report section 1, "Where it stands"). `7-next.html` lists what is not built, and the last file is
  `9-sources.html`, not "9-next".
- **The handbook never names the HLD.** When it says "the design", it means `docs/DESIGN.md`. The handbook's README
  says: "The design decisions in section 2 are a short version of `docs/DESIGN.md`". Section 8 below therefore keeps
  what the handbook states apart from what a comparison of the two documents shows.
- **The HLD names no real city.** It plans for "one tier-2 city" around "the campus". Bhilai, Durg, IIT Bhilai and
  Bangalore appear only in the handbook. **Raipur appears in neither document.** The code refuses to open a hub
  there (Appendix A).
- **The two documents give different kinds of number.** Most HLD numbers are targets or assumptions ("Worked
  examples use assumed numbers, marked as such", p.9). Handbook numbers are either measured, each with a date and
  method, or settings: "starting values chosen by the team, not measurements" (HB 4-decisions).

---

## 0. Checklist for the simulator (my synthesis, not a quote)

1. **Map.** Show one tier-2 city. Farms sit "in a ring outside the city". Customers are "denser at the centre".
   Each hub has a service radius: 3 km in the HLD; in the build, 3 km in Bhilai and 2 km in Bangalore. Draw each
   zone as a set of H3 cells (resolution 9 in the build). Show turned-away cells and delivery requests as heat
   (Risali, Kumhari) and candidate hub sites as dashed rings.
2. **Daily rhythm.**
   - Farm intake runs 06:00 to 09:00.
   - The hub is open 6 AM to 10 PM (an HLD assumption).
   - Orders peak 6–11 AM and 5–11 PM.
   - A festival day brings about 2× the orders.
   - At night the forecast runs and stock requests go to farms (HLD flow D; not built).
3. **Flows A to E.** Show them as moving things:
   - lots travelling from farms to a hub;
   - kilograms becoming packs at the dock;
   - putaway into bins;
   - cart holds of 10 minutes;
   - FEFO pick walks;
   - bags waiting in crate slots;
   - trips (HLD: a 2-hour slot and 8 orders per batch; build: when 4 orders wait or the oldest has waited
     10 minutes, at most 6 per trip);
   - the door code.
4. **Inside a hub.**
   - Temperature zones: ambient, cool and cold room in the HLD; ambient, chilled and frozen in the build.
   - Bins numbered in walking order.
   - Staging shelves for about 40 bags.
   - At peak: 4 packers, 2 QC stations and 5 agents per hub.
5. **Order states.** Show the state machine with its Cancelled and Delivery failed branches (3.7 and 3.10).
6. **KPI panel.** Show the HLD §17 targets beside the build's dashboard targets (section 1). Spoilage is the
   north-star metric.
7. **Disruptions** (section 5):
   - a farmer who does not show up, or a shortfall in supply;
   - a busy hub (longer ETA or smaller radius);
   - a payment that times out;
   - a failed delivery;
   - a batch near its use-by date (markdown);
   - a weak network or bad GPS;
   - a demand spike (festival day, or the Poisson tail);
   - a database failover.

   Neither document covers rain, power cuts or a cold-chain failure. "Weather" appears only as one cause of
   uncertain supply (HLD p.4). "Temperature sensors in cold rooms" are listed as future scope (HLD p.19).

---

## 1. Metrics and targets

### 1.1 HLD §17 Metrics (p.18)

The HLD says: "Spoilage rate is the north-star metric: it is what micro-warehousing exists to cut. Targets are our
choices for the pilot; references come from the sources."

| Metric | Formula | Target | Industry reference |
| --- | --- | --- | --- |
| Spoilage rate | expired kg ÷ kg received | < 5% | Ninjacart 4% vs up to 25% traditional; tomato loses 11.62% after harvest (NABCONS) |
| Fill rate | items delivered ÷ items ordered | ≥ 97% | — |
| Forecast accuracy | 1 − Σ\|actual − forecast\| ÷ Σ actual, per hub, item and day | ≥ 80% | Ninjacart reports 97% (2017) |
| Farm-to-door time | delivered time − harvest time | < 36 h | Ninjacart farm to store within 14 h |
| Order prep time | packed time − confirmed time | < 5 min | Blinkit about 2 min |
| Orders per hub per day | daily orders ÷ hubs | 300 (pilot) | Blinkit tier-2 500–700; Zepto 2,140, Blinkit 1,425, Instamart 1,093 (Q4 FY26) |
| Pooling factor | orders ÷ delivery batches | ≥ 4 at peak | — |
| Vehicle load factor | kg carried ÷ vehicle capacity | ≥ 80% | Ninjacart 92% |
| Hub coverage | orders within R of a hub ÷ all orders | ≥ 85% | CARTO example: 6 sites covered 82% |
| QC rejection rate | rejected kg ÷ delivered kg, per farm | < 8% | — |
| On-time delivery | delivered within slot ÷ delivered | ≥ 95% | — |
| Inventory days | average stock ÷ daily sales | ≤ 1.5 days | — |
| Inventory accuracy | system kg matching the shelf in cycle counts | ≥ 99.5% | Colleagues' HLD target 99.5% |
| Stock-out rate | top items at zero ATP during open hours | ≤ 2% | Colleagues' HLD target 2% |
| Picker productivity | items picked per picker-hour | ≥ 80 (weighing slows produce) | Colleagues' HLD target 100 for packaged goods |
| Catalog API latency | 95th percentile response time | < 300 ms | Colleagues target 100 ms at national scale |

### 1.2 Other HLD targets, limits and SLAs

| What | Value (quoted) | Where |
| --- | --- | --- |
| Load-test pass | "p95 latency under 300 ms, errors under 0.1%, zero oversells, and ledger totals equal to stock totals after the run" | p.17 §16 |
| Load-test steps | "pilot peak (14 req/s), 10× headroom (140 req/s), then city scale (400 req/s) to find where the design breaks" | p.17 §16 |
| Restart safety | "kill the worker mid-pooling and restart it; re-running the same slot must not create duplicate batches" | p.17 §16 |
| Concurrency | "50 parallel reservations for the last 1 kg": "Exactly one succeeds: no oversell" | p.17 §16 |
| Cart hold | "checkout holds the stock for 10 minutes"; "Holds expire after 10 minutes; a sweeper job releases expired holds every minute" | p.10 §10.4; p.13 §14 |
| Staleness allowed | "the catalog cache and dashboards may lag a second or two" | p.13 §14 |
| What the catalog shows | "The catalog shows an item only while ATP > 0"; ATP = on hand − reserved − safety buffer | p.10 §10.4 |
| Safety-stock service level | "95% service (z = 1.65)" (an example) | p.10 §10.5 |
| ETA | ETA = max(t agent arrives, t packed) + t last mile | p.11 §10.8 |
| Peak sizing | "each hub is sized for its peak hour on a festival day: about 4× an average hour, in line with the 3–4× our colleagues use" | p.11 §11 |
| Staging space | "the hub needs staging shelves for about 40 bags" | p.11 §11 |
| GPS: farm location | saved only when the phone reports accuracy "better than 50 m" | p.16 §16 |
| GPS: farm photo | location "within 1 km of the farm and taken within 24 hours; otherwise the hub reviews it" | p.16 §16 |
| GPS: agent | a ping "every 15 s"; "arrival means within 50 m of the drop, but only the OTP closes the delivery" | p.16 §16 |
| GPS: bad fixes | "Two pings that imply more than 120 km/h flag a spoofed or bad fix" | p.16 §16 |
| Alerts | "a spike in failed reservations, catalog cache and database stock drifting apart, a scheduled job (pooling, expiry, forecast) running late, or near-expiry stock piling up in a hub" | p.14 §14 |
| Monitoring | "Metrics on Prometheus and Grafana (in the pilot, the hub dashboard is enough)" | p.14 §14 |
| Stock adjustment | "above a set value it needs the hub manager's approval" (the value is not given) | p.7 §6 |
| Cycle counts | "Count fast movers daily and everything else weekly" | p.7 §6 |

**Not in the HLD:**
- an uptime or availability target;
- a cost per order;
- a delivery promise in minutes (delivery runs by slot, and on-time means "delivered within slot");
- a target for how full a hub is (hubs have `capacity_kg`, p.7, but nothing is set against it);
- any temperature limit for the cold chain.

### 1.3 The build's targets (handbook)

HB 6-metrics, "What the system measures about itself": "The ops dashboard shows each key figure of the design beside
its target, per hub. So far the figures come from scripted and test orders."

| Key figure | Build target | Nearest HLD §17 target |
| --- | --- | --- |
| Order to packed (90th percentile) | ≤ 120 s | Order prep time < 5 min |
| Fill rate | ≥ 99% of units ordered | ≥ 97% of items |
| Picker productivity | ≥ 100 items per picker-hour | ≥ 80 |
| Inventory accuracy | ≥ 99.5% of counted lines | ≥ 99.5% (kg in cycle counts) |
| Stock-out rate | ≤ 2% of carried items | ≤ 2% of top items |
| Wastage | ≤ 1% of sales value | Spoilage < 5% of kg received |
| Forecast error | ≤ 30% | Forecast accuracy ≥ 80% |
| Event relay lag | ≤ 30 s | none |

- **Latency.** The handbook says "One target is missed." The shop's read ("what can this hub deliver now?") took
  130 ms at the 99th percentile, and "The design's target is 100 ms" (HB 6-metrics; also a cover tile in HB 1-intro).
  The HLD's own target is a looser one: p95 under 300 ms.
- **Where the build's targets come from.** They match the dark-store references the HLD cites (100 items an hour,
  99.5%, 2%, 100 ms), not the HLD's own produce targets. The code has three more figures (Appendix A).

---

## 2. Actors and responsibilities

### 2.1 In the HLD

The HLD names five actors: "Five actors use the system: Farmer, Customer, Hub operator, Delivery agent and Admin
(platform team)" (p.3 §2). Two other places list more roles:
- the data model's `users.role`: "farmer / customer / hub_op / picker / agent / admin" (p.7 §8);
- security: "Farmer, Customer, Hub operator, Picker, Delivery agent, Hub manager, Admin; each acts only on its own
  hub or its own records" (p.14 §14).

| Actor | What they do (HLD) | Endpoints (p.9 §9) |
| --- | --- | --- |
| Farmer | Registers a farm with its location. Lists produce: "item, quantity (kg), price per kg, harvest date and real photos". Brings produce in the drop slot. Accepts stock requests (flow D). Farms are ranked by distance × (1 + r_f) | POST /farms, POST /listings, POST /photos |
| Customer | Confirms a location pin. Browses what the hubs serving that pin have in stock. Places an order (the cart is reserved). Pays within the time limit. Gives the OTP at the door | GET /catalog?lat=&lng=, POST /orders |
| Hub operator | Scans the stock request or listing ID. Weighs each crate. Grades it A / B / C / Reject. Takes a QC photo. Scans the crate, then the bin | POST /hubs/{id}/intake, POST /photos, PATCH /orders/{id}/status |
| Picker | Gets the next job "with items sorted in walking order through the bins". Takes several orders in one walk at peak. Scans every item. Weighs produce. Deals with a missing item. Puts the bag in a crate slot | GET /pickers/{id}/next-task, POST /pick-tasks/{id}/scans |
| Hub manager | Approves adjustments above a set value. Records damage, expiry, theft or a count fix. Receives near-expiry alerts | POST /stock-adjustments |
| Delivery agent | Takes a batch. Follows "a simple nearest-next-stop order". Marks each drop Delivered "with an OTP or a photo". Sends a GPS ping every 15 s | PATCH /orders/{id}/status, POST /photos |
| Admin (platform team) | Sees the demand estimate against stock, per item. Uses the hub placement tool. Adds the chosen hubs | GET /hubs/{id}/demand, GET /admin/hub-suggestions?k= |
| Scheduler (system) | Runs pooling at each slot cut-off, the nightly forecast and stock requests, and the expiry job. Sweeps expired holds every minute | POST /hubs/{id}/pool |
| Order module (system) | Holds, confirms and releases reservations | POST /reservations, POST /reservations/{id}/confirm, DELETE /reservations/{id} |

**Backend modules** (p.5 §4, Figure 1). There are six, in one service:
- Listings and Photos.
- Hub and Inventory: "Nearest hub, capacity, slots / Stock by batch, FEFO, expiry". This is the HLD's focus.
- Quality Check.
- Orders.
- Delivery Pooling: "Group by locality per slot / Batches by capacity, to agent".
- Demand and Hub Planning: "7-day average, stock requests / k-means hub site suggestions".

They share "PostgreSQL + PostGIS", "Supabase Storage" and a "Scheduler (APScheduler)" that runs "Pooling, demand,
expiry jobs".

**Events** (p.13–14 §14). Each event is an outbox row, written in the same transaction as the change.

| Event | Raised by | Used by |
| --- | --- | --- |
| order.paid | Orders | Hub and Inventory (starts fulfilment) |
| stock.changed | Hub and Inventory | Catalog cache, reorder-point check, dashboard |
| stock.low | Hub and Inventory | Demand and Hub Planning (stock request) |
| item.near_expiry | Nightly expiry job | Markdown pricing, hub manager alert |
| fulfilment.state_changed | Orders | Customer notification, dashboard |
| order.ready_for_pickup | Delivery Pooling | Agent app |
| stock_request.created | Demand and Hub Planning | Farmer app |
| goods.received | Quality Check | Hub and Inventory, Demand and Hub Planning (asked vs received) |

### 2.2 In the handbook (HB 1-intro, "Who uses what")

| Person | Screen | What they do there | Today |
| --- | --- | --- | --- |
| Farmer | Phone app | Registers a farm, lists produce, sees the hub's quality check | Real API |
| Hub receiver | Intake page (web) | Weighs and grades a lot, packs it into units, puts it in bins | Real API |
| Customer | Phone app | Shops what the hub has, holds a cart, pays, follows the order | Real API |
| Hub picker | Picker page (web) | Walks the bins in order, scans every unit, packs the bag | Real API |
| Delivery agent | Phone app | Checks bags out of the hub, hands each over against a code | Real API |
| Hub manager | Dashboard, map (web) | Problems first, key figures against targets, where the next hub goes | Real API |

- **Agents.** "An agent belongs to one hub and goes on duty in the app. A trip goes to the agent on duty there who
  has been free longest" (HB 4-decisions). "the platform team makes an agent's account" (HB 3-architecture).
- **People simulated on staging** (HB 8-try, 4-decisions):
  - Demo farms: "every half hour, a hub with fewer than six units of a produce item gets a lot from a demo farm".
  - Demo hub: "an order no picker has claimed after 45 seconds is claimed, scanned and packed by the server".
  - Short wait: "A lone packed order leaves after half a minute, not ten".
  - Agents sign up: anyone may sign in as an agent and choose a hub.

---

## 3. Flows

### 3.1 to 3.5: HLD §5 Core flows (p.5–6)

The HLD says: "Five flows carry the system. Flows A, B and C run every day; D runs nightly; E is an admin tool."

**A. Supply: farm to hub, with quality check**
1. Farmer lists produce: item, quantity (kg), price per kg, harvest date and real photos.
2. System picks the nearest hub with free capacity (PostGIS nearest-neighbour search, filtered by capacity).
3. Farmer gets a drop slot and brings the produce to the hub.
4. Hub operator weighs it, grades it A / B / C / Reject and takes a QC photo.
5. Accepted kg enter hub inventory with expiry = harvest date + that item's shelf life. Farmer sees accepted and
   rejected kg.

**B. Order: customer to hub**
1. Customer confirms a location pin; system finds hubs whose service radius covers it.
2. App shows items in stock at those hubs, with grade, price, photos and expiry.
3. Customer places the order; the whole cart is reserved in one transaction (state Placed).
4. Payment within the time limit moves it to Confirmed; otherwise it is Cancelled and the stock is released.
5. Hub packs the order, picking the oldest-expiry stock first (FEFO).

**C. Delivery pooling, per hub per slot**
1. A job runs at each slot cut-off (for example every 2 hours).
2. It takes the hub's Packed orders and groups them by locality (H3 cell).
3. Each group is split to fit vehicle capacity (kg and number of stops), giving delivery batches.
4. Each batch gets an agent and a simple nearest-next-stop order. Full route optimisation is the Routing team's
   aspect.
5. Agent marks each drop Delivered with an OTP or a photo.

**D. Just-in-time hub stocking (nightly)**
1. Estimate tomorrow's demand per hub per item from recent sales (section 10.3).
2. Gap = order quantity Q* − stock that will still be in date tomorrow.
3. If the gap is positive, send a stock request to farms near the hub, best-ranked first, until the gap is covered.
4. A farmer who accepts gets a listing with a reserved drop slot, and flow A takes over.

**E. Hub placement (admin tool)**
1. Take customer locations from the simulated order history.
2. Run k-means to find k cluster centres; each centre is a candidate hub site.
3. Admin checks how many customers each candidate covers within the service radius, then adds the chosen hubs.

### 3.6 Inside the hub (HLD §6, p.6–7), which extends flows A and B

The HLD says: "Every kilogram in a hub has a bin address and moves only by scan, so the system count matches the
shelf."

**Layout and slotting**
- "Bin address: zone → rack → shelf → slot."
- "Zones for produce: ambient (onion, potato, garlic), cool (tomato, fruit), and a cold room (leafy greens, herbs)
  where the hub has cold storage."
- "Slotting rules: fast movers nearest the packing table, heavy sacks on low shelves, items often bought together
  side by side, every item inside its temperature zone."

**Intake and putaway (extends flow A)**
1. The farmer arrives in the drop slot; the hub operator scans the stock request or listing ID.
2. Each crate is weighed and graded; shortfall and rejected kg go on the goods receipt.
3. The system suggests a bin from the zone and slotting rules.
4. The operator scans the crate, then the bin; inventory adds that batch to that bin and writes a ledger row.
5. Stock becomes sellable at its bin scan, not when the whole drop is finished.

**Picking and packing (extends flow B)**
1. A paid order becomes a fulfilment job; the next free picker gets it, with items sorted in walking order through
   the bins.
2. Off-peak, one picker picks one order; at peak, a picker batches several orders in one walk.
3. Every item is scanned. Produce sold by weight is weighed at packing, and the bill follows the actual kg.
4. Item missing from its bin: try another bin with the same item, then offer a substitute, else refund that line
   and post a stock adjustment.
5. The bag goes into a crate slot; the sale is committed and on-hand stock drops.

**Cycle counts and adjustments**
- "Count fast movers daily and everything else weekly."
- "Every adjustment carries a reason (damage, expiry, theft, count correction); above a set value it needs the hub
  manager's approval."

### 3.7 Order lifecycle (HLD §7, p.7, Figure 2)

| From | To | When |
| --- | --- | --- |
| Placed | Confirmed | "payment done" |
| Placed | Cancelled | "not paid in time" |
| Confirmed | Packed | "hub packs, FEFO" |
| Packed | Pooled | "added to a batch" |
| Pooled | Out for delivery | "agent picks up" |
| Out for delivery | Delivered | "OTP confirmed" |
| Delivered | Completed | "no complaint raised" |
| Out for delivery | Delivery failed | "no one home" |
| Delivery failed | Pooled | "back to the pool" |

The HLD sums it up: "Orders end Completed or Cancelled; failed drops are re-pooled." And: "A failed drop goes back
to the pool for the next slot, or is written off if the produce has expired."

### 3.8 Closed loop: sales drive restocking (HLD §13, p.13, Figure 3)

The loop in Figure 3:
1. A customer orders. The catalog shows ATP above 0.
2. At checkout, stock is reserved: ATP = on hand − held − buffer.
3. Every sale asks: "Stock below ROP?"
   - No: wait for the next sale.
   - Yes: send a stock request to farms, with qty = Q* − in-date stock.
4. A farmer accepts and drops produce "harvested against the request" (with a photo).
5. QC at the hub: "accepted kg join inventory", and ATP rises.

In parallel, sales history feeds a "Nightly forecast" (per hub and item: mean, spread), which sets ROP and Q*.

The HLD's text: "Every sale lowers ATP and re-checks the reorder point; below it, the hub asks nearby farms for Q*
minus its in-date stock. Each night, sales history retrains the forecast that sets ROP and Q*, so the loop sharpens
with every order."

### 3.9 Algorithms behind the flows (HLD §10, p.9–11)

**10.1 H3 locality cells**
- "resolution 8 for pooling (average cell 0.74 km², edge about 0.53 km) and resolution 7 for demand heat-maps
  (5.16 km²)".
- Serviceability is ST_DWithin(hub, customer, R). "Start with R = 3 km, as Blinkit does in a tier-2 city."

**10.2 Hub placement**
- The exact problem is the p-median: min Σ_i Σ_j w_j d_ij x_ij. The HLD calls it NP-hard and uses the IIT Bombay
  greedy heuristic instead:
  1. Seed candidates with k-means centres.
  2. Score each candidate by the orders within R, and open the best.
  3. Remove the demand it covers, and repeat until p hubs are open.
  4. Report "coverage = covered orders ÷ all orders".

**10.3 Demand forecast**
- Exponential smoothing with a weekday factor: ℓ_t = α D_t / s_d(t) + (1 − α) ℓ_{t−1}, and the forecast is
  D̂_{t+1} = ℓ_t s_d(t+1).
- "α ≈ 0.3". "The spread of forecast errors over the last 28 days gives σ."

**10.4 ATP**
- ATP = on hand − reserved − safety buffer. Holds last 10 minutes.

**10.5 Reorder point**
- ROP = d̄L + zσ_d√L.
- Worked example (assumed numbers): tomato at one hub, "d̄ = 40 kg/day, σd = 12 kg, L = 1 day, 95% service
  (z = 1.65). Safety stock = 1.65 × 12 ≈ 20 kg, so ROP = 40 + 20 = 60 kg".

**10.6 Newsvendor**
- F(Q*) = Cu ÷ (Cu + Co), with Cu = p − c and Co = c − s. Worked examples use μ = 40 kg and σ = 12 kg:

| Item | p / c / s (₹ per kg) | Cu | Co | Critical ratio | Q* |
| --- | --- | --- | --- | --- | --- |
| Tomato | 35 / 20 / 10 | 15 | 10 | 0.60 | 40 + 0.25 × 12 ≈ 43 kg |
| Spinach | 30 / 20 / 5 | 10 | 15 | 0.40 | 40 − 0.25 × 12 ≈ 37 kg |

- "Request quantity = max(0, Q* − in-date stock)."

**10.7 FEFO and markdown**
- "Pick the batch with the earliest expiry that is still in date on the delivery day. A batch with one day left gets
  a markdown price so it sells before it spoils." The HLD gives no markdown size.

**10.8 Pooling and ETA**
1. "Group the slot's packed orders by H3 resolution-8 cell."
2. "Merge neighbouring cells (one ring) while total kg and stop count stay within vehicle capacity."
3. "Order stops nearest-first from the hub; improve with 2-opt if time allows."
- "Pooling factor = orders ÷ batches."

**10.9 Farmer ranking**
- "Rejection rate rf = rejected kg ÷ delivered kg over 30 days. Farms near the hub are ranked by distance × (1 +
  rf)."

### 3.10 The build's journey (HB 2-flow)

The numbers come from the end-to-end run of 24 November:

| Step | Where | What happens | Numbers from the run |
| --- | --- | --- | --- |
| 1 | Farmer's phone | Farmer lists a lot | "40 kg of tomatoes at ₹18 a kg, harvested today" |
| 2 | Backend | A hub and a slot are chosen | "nearest hub with room: 14.6 km; next slot, 06:00 to 09:00" |
| 3 | Receiver's phone | Weighed and graded | "39.5 kg arrived, 1.5 kg turned away, grade A" |
| 4 | Hub dock | Kilograms become packs | "38 kg accepted = 76 packs of 500 g, batch L1" |
| 5 | Hub shelves | Put away, on sale | "a pack is sellable the moment its bin is confirmed" |
| 6 | Customer's phone | Customer holds and pays | "two packs, ₹48, held for 10 minutes while paying" |
| 7 | Picker's phone | Picked and packed | "oldest batch first, every unit scanned, into crate slot S-01" |
| 8 | Agent's phone | A trip, and a code | "bags leave in one round; four digits at the door" |

**Order states in the build** (HB 2-flow, "What an order goes through"):

| State the customer sees | Set when |
| --- | --- |
| Placed, Confirmed | "The customer pays for a held cart. Payment is a stand-in, so the two are one moment." |
| Packed | "The picker packs the bag into a crate slot. Only now does stock on hand go down." |
| Pooled | "The order is put on a trip. The four-digit code appears on the customer's screen." |
| Out for delivery | "The agent has checked every bag of the trip out of the hub." |
| Delivered | "The agent types in the code the customer reads out at the door." |
| Cancelled | "The customer cancels before the order is packed, or the hub could find none of its items." |
| Delivery failed | "The agent could not hand the bag over, and records why." |

There is no Completed state. "Each state is written when it changes, with its time."

**Delivery rules in the build** (HB 4-decisions):
- **When a trip forms.** "A trip is formed when an agent is free and either 4 orders wait or the oldest has waited
  10 minutes. A trip takes at most 6."
- **Which orders go.** "the order that has waited longest and the orders nearest to it in compass direction from the
  hub".
- **Stop order.** "Every order of a trip's stops is tried, and the shortest round from the hub and back is kept. Six
  stops have 720 orders."
- **Distances.** "A leg is the straight line times 1.7: roads measured in Bhilai on 24 November were 1.6 to 1.9
  times it."
- **Agent.** The trip goes to the agent on duty at that hub who has been free longest. The agent checks each bag out
  by its crate slot.
- **Door code.** A four-digit code worked out as an HMAC of the order id. "five wrong tries lock the hand-over".

---

## 4. Capacities and sizing

### 4.1 HLD pilot sizing (§12, p.12)

The HLD says: "A one-city pilot of 8 hubs × 300 orders a day peaks at about 0.16 orders per second, so one PostgreSQL
server is plenty; photos, not orders, fill the storage."

| Assumption | Value | Why (HLD) |
| --- | --- | --- |
| Hubs | 8 | "One tier-2 city; Blinkit runs 5 stores off 1 mother hub in Ranchi" |
| Orders per hub per day | 300 | "About half a Blinkit tier-2 store (500–700); a new service starts lower" |
| Items and weight per order | 6 items, 4 kg | "Assumed household basket" |
| App sessions per day | 10,000, about 20 API calls each | "Assumed 1 in 4 sessions ends in an order" |
| Intake lots per day | 150 lots of about 70 kg | "Covers sales plus about 10% buffer" |
| Photos | 4 per lot at 300 KB; 1 per delivery at 150 KB | "Compressed on the phone" |

| Derived quantity | Calculation | Result |
| --- | --- | --- |
| Orders per day | 8 × 300 | 2,400 |
| Peak order rate (festival) | 2,400 × 12% × 2 ÷ 3,600 s | ≈ 0.16 orders/s |
| API rate | 10,000 × 20 ÷ 57,600 s (16 h), then × 4 at peak | ≈ 3.5 req/s average, ≈ 14 req/s peak |
| Produce flow | 2,400 × 4 kg sold; about 10% more taken in | ≈ 9.6 t out, ≈ 10.5 t in per day |
| Order and stock-ledger rows | 2,400 × about 22 rows × about 150 B | ≈ 8 MB/day, ≈ 3 GB/year |
| Photo storage | 150 × 4 × 300 KB + 2,400 × 150 KB | ≈ 0.54 GB/day, ≈ 200 GB/year |
| Delivery agents | 8 hubs × 5 at peak | ≈ 40 at peak |

**Per hub (my arithmetic from the table above):**
- 300 × 4 kg = 1.2 t out a day.
- 150 ÷ 8 ≈ 19 lots in a day, at about 70 kg each.

**"When the design has to change"** (p.12):

| Scale | Peak orders/s | What changes |
| --- | --- | --- |
| Pilot: 8 hubs × 300/day | ≈ 0.16 | "Nothing: one backend, one PostgreSQL + PostGIS, scheduled jobs" |
| One city at Blinkit density: 50 hubs × 1,400/day | ≈ 4.7 (API ≈ 400 req/s) | "Redis cache for each hub's catalog, read replicas, a job queue instead of in-process scheduling" |
| National, colleagues' sizing: 1,000 stores, 1.5M/day | ≈ 50 | "Shard by hub_id, Kafka events with the outbox pattern, an edge node in each hub for offline work" |

### 4.2 HLD traffic and staffing per hub (§11, p.11–12)

**Arrivals**
- N_h ~ Poisson(λ_h), with λ_h = orders per day × share of hour h, and σ_h = √λ_h.
- "At λ = 36 orders/h, σ = 6, so the 95th-percentile hour is about 36 + 1.65 × 6 ≈ 46 orders."

**Peak factor**
- "Blinkit's tier-2 stores peak 6–11 AM and 5–11 PM, and festival days run about 1.5–2× a normal day (1,000+ vs
  500–700 orders)."
- "Assumed: the hub is open 16 hours (6 AM–10 PM) and the busiest hour carries 12% of the day's orders, against 6.25%
  in an average hour. Peak factor = 12 ÷ 6.25 ≈ 1.9."
- "Design peak = 1.9 × 2 (festival) ≈ 4× an average hour."

**Little's law (L = λW)**
- "With 2-hour pooling slots, an order waits about half a slot (60 min) plus about 4 min of packing, so W ≈ 1.07 h.
  At λ = 36 orders/h, L ≈ 38 orders: the hub needs staging shelves for about 40 bags."
- "slot length is the pooling knob".

**Staffing** uses the square-root rule, N = R + β√R, with R = λ × service time and "β ≈ 1":

| Station | Load in peak hour | Service time | R | People needed |
| --- | --- | --- | --- | --- |
| Packing | 36 orders | 4 min (Blinkit takes about 2; produce needs weighing) | 2.4 | 2.4 + √2.4 ≈ 4 packers |
| Intake QC (6–9 AM) | about 7 lots | 5 min | 0.6 | 0.6 + √0.6 ≈ 2 QC stations |
| Delivery (per 2-h slot) | about 60 orders, 8 per batch → 8 batches | about 65 min per batch (8 stops × 5 min + 25 min riding) | — | about 1.8 batches per agent per slot → 5 agents |

### 4.3 HLD geography, dummy data and simulation inputs (§10.1, §15, §16)

**H3 and radius**
- H3 resolution 8 is used for pooling (0.74 km² cells, edge about 0.53 km).
- Resolution 7 is used for heat-maps (5.16 km²).
- R = 3 km (p.9).

**Dummy data** (p.15):
1. "Pick one city's bounding box (around the campus works)."
2. "Place 5–8 hubs in the city, about 100 farms on its outskirts and about 1,000 customers inside it."
3. "Give each item a shelf life (approximate: spinach ~2 days, tomato ~5, onion ~30)."
4. "Generate 60 days of orders with a weekday/weekend pattern."
5. Real photos are taken by the team and reused in the simulated listings.

**How locations are modelled** (p.16):

| Thing | How it is modelled |
| --- | --- |
| Customers | "Sampled from H3 cells weighted by population, denser at the centre, then snapped to the nearest road with OSRM" |
| Farms | "Points in a ring outside the city, snapped to roads" |
| Hubs | "Output of the hub-placement algorithm" |
| GPS fixes | "True point plus random error: about 10 m typical, occasional 50–100 m jumps and stale fixes (assumed values)" |
| Agent movement | "OSRM route between stops, replayed as a ping every 15 s" |
| Road speed | "OSRM travel time × a slowdown factor by hour and zone, slower in the city core" |

**Traffic for tests** (p.16):
- "Poisson per hour with the two-peak profile and the festival multiplier".
- Farmer behaviour (assumed): "accepts a stock request 80% of the time, misses the drop 5% of the time, arrives
  within ±20 min of the slot".
- Time compression: "one simulated day runs in 24 minutes (60×)".

**Simulation harness** (p.17, Figure 4)
- The inputs are:
  - an order generator ("Poisson by hour and H3 cell");
  - a farmer behaviour model ("accepts, no-shows, lateness");
  - a k6 load test ("same curve, 14 to 400 req/s");
  - an agent GPS replayer ("OSRM routes plus GPS noise");
  - an OSRM road engine.
- All of them drive "Our API (FastAPI) ... simulated clock at 60×".
- After each run comes a "Metrics report: spoilage, fill rate, on-time oversells, p95 latency".

### 4.4 HLD hub data model (§8, p.7–8)

| Table | Key columns |
| --- | --- |
| hubs | `id, name, location, service_radius_m, capacity_kg, has_cold_storage` |
| bins | `id, hub_id, zone (ambient / cool / cold), rack, shelf, slot, capacity_kg` |
| hub_inventory | `... qty_available_kg, expiry_date, version`, "one row per batch per bin" |
| delivery_batches | `id, hub_id, slot_start, agent_id, status` |
| batch_orders | `batch_id, order_id, stop_seq` |
| stock_requests | `id, hub_id, item, qty_kg, needed_by, status` |
| goods_receipts | `received_kg, rejected_kg, shortfall_kg` |

- There are 19 tables in all.
- Locations are stored as `geography(Point)` and also carry H3 ids.

### 4.5 Industry scale references (HLD §3, p.4)

- **Blinkit, Ranchi** (a tier-2 city): "1 mother hub feeds 5 dark stores. 2.5–3 km radius, 500–700 orders per store
  per day (1,000+ on festivals), about 2 min to prepare an order. Peaks 6–11 AM and 5–11 PM. Restocked every
  morning, topped up during the day."
- **Orders per store per day, Q4 FY26:** "Zepto about 2,140, Blinkit 1,425, Instamart 1,093."
- **Ninjacart:** "4% wastage vs up to 25% in traditional chains, 92% truck load factor, farm to store within 14
  hours (2017)."
- **CARTO:** "6 sites covered 82% of app sign-ups within 1 mile (Seattle simulation)."
- **IIT Bombay:** "score a coarse 10×10 grid, keep the top 5%, refine with 4×4 grids ... Traffic zones push stores
  outward."
- **Colleagues' dark-store HLD:** "Sized for 1,000 stores and about 50 orders/s."
- **NABCONS (2020–22):** post-harvest loss "11.62% for tomato and 15.05% for guava, most of it at the farm stage"
  (p.3).

### 4.6 Build sizing and settings (handbook)

**Cities** (HB 2-flow):

| City | Tier | Built-up radius | A hub serves | Hubs today |
| --- | --- | --- | --- | --- |
| Bangalore | 1 | 18 km | 2 km | 2 |
| Bhilai | 2 | 8 km | 3 km | 4 |

**"The numbers a hub runs on"** (HB 2-flow). These are deployment settings, "the same for every hub today":

| Rule | Value |
| --- | --- |
| A hub is looked for within | 60 km of the farm |
| A farm's GPS fix must be good to | 50 m |
| Largest lot; earliest listing before harvest | 2,000 kg; 7 days |
| Arriving weight may exceed the listing by | 10% |
| Shelf life a batch must still have at the dock | half |
| A cart is held for; expired holds swept every | 10 min; 30 s |
| Batch picking starts at; orders per walk | 4 waiting; 3 |
| An order with no scan returns to the queue after | 5 minutes |
| A batch is sold 30% cheaper in its last | day |
| A trip is formed when this many orders wait | 4 |
| or the oldest has waited (on staging) | 10 min (30 s) |
| Most orders on one trip | 6 |
| Wrong door codes before the hand-over locks | 5 |
| Delivery zone cell | H3 resolution 9 |

**Other build numbers:**
- **Hubs.** A hub is "a small room of shelves a few kilometres from the homes it serves" (HB 2-flow).
- **Zone cells.** An H3 resolution-9 cell "is about a tenth of a square kilometre" (HB 4-decisions).
- **Intake window.** "06:00 to 09:00 India time, never before the harvest date" (HB 2-flow).
- **Packs.** The demo uses 500 g packs; the onion run on 23 November used 1 kg packs (HB 6-metrics).
- **Bins.**
  - The hub diagram draws 15 bins, for illustration: 6 ambient, 6 chilled and 3 frozen.
  - "Bins are numbered in walking order from the packing desk. Each bin holds batches, each batch has one use-by
    date, and no bin is overfilled."
  - Example ids: bin "C-01-01" (chilled) and crate slot "S-01".
- **Counts.** Small differences are "approved automatically (under ₹500)". Expired batches are "written off every
  hour, by India's date".
- **Slotting** uses "14 days of sales".
- **Planning.** "a request counts as five lookups".
- **Demo supply.** Demo farms top up any item below six units, every half hour. The demo hub packs an order after
  45 seconds without a picker.
- **Infrastructure** (HB 3-architecture):
  - One app container on ECS Fargate, "0.5 vCPU, 1 GB".
  - RDS PostgreSQL 16 `db.t4g.medium` "with a standby in the second zone", "7 days of backups".
  - Staging costs "about 7.70" US dollars a day; the dev server (`m7i.xlarge`) costs 5.21.
- **Sign-in.** "a six-digit code by email, valid 10 minutes, 5 wrong tries". "One request a minute and five an hour
  per address (fifteen on staging)".

### 4.7 The two documents side by side

| Quantity | HLD | Build (handbook) |
| --- | --- | --- |
| Cities | one tier-2 city | Bangalore (tier 1) and Bhilai (tier 2) |
| Hubs | 8 in the pilot (§12); 5–8 in dummy data (§15) | 6: 2 in Bangalore, 4 in Bhilai |
| Service radius | R = 3 km | 3 km in Bhilai, 2 km in Bangalore |
| Cells | H3 res 8 for pooling, res 7 for heat-maps | H3 res 9 delivery zones |
| Orders per hub per day | 300 | not measured; every run is scripted |
| Order size | 6 items, 4 kg | units and packs; the demo order is 2 packs, ₹48 |
| Grouping orders | a slot cut-off (for example every 2 h); 8 orders per batch | 4 waiting or 10 min; at most 6 per trip |
| Agents | 5 per hub at peak; ≈ 40 for 8 hubs | one per trip, the one free longest |
| Farms | about 100 on the outskirts | demo farms; a hub is looked for within 60 km |
| Intake | 6–9 AM; about 7 lots in the peak hour; 2 QC stations | 06:00–09:00 India time, the next morning |
| Cart hold | 10 min; sweeper every minute | 10 min; sweep every 30 s |
| Distances | OSRM road distances | straight line × 1.7 |
| Time compression | 60× (one day in 24 min) | 0.05 s per bin-step in the rush experiment |

---

## 5. Failure modes, risks, mitigations and disruptions

### 5.1 HLD: "When things fail" (p.19 §18)

- "Hub full or offline: assign the next-nearest hub with capacity."
- "Payment not completed in time: cancel the order and release the reserved stock."
- "Delivery fails: order returns to the hub and is re-pooled in the next slot; stock past expiry is written off."
- "Photo upload fails on a weak network: save the listing as a draft and retry the upload."

### 5.2 HLD design trade-offs (p.18–19 §18)

| Decision | Why | Trade-off |
| --- | --- | --- |
| Hubs between farm and home | Pooling, one quality checkpoint, fewer farmer trips | Extra handling step; hub space and rent |
| Modular monolith, not microservices | Small team, one deploy, stock and order in one transaction | Must be split if it grows to many cities |
| PostGIS, not MongoDB geo | Geo queries and transactional joins in one database | Heavier setup |
| Atomic conditional UPDATE for stock | No overselling, no explicit locks | Very popular items contend on one row |
| FEFO picking | Least spoilage | Customer may get older (still in-date) stock |
| H3 cells for pooling, not a clustering algorithm | Simple, fast, predictable | Orders near a cell border may split across batches |
| One hub per order | Stock checks stay simple and strongly consistent | An item missing at one hub cannot be borrowed from the next |

### 5.3 HLD risks and future scope (p.19 §19)

| Risk | Mitigation |
| --- | --- |
| A new hub has no sales history | Seed its forecast from similar hubs (same city, similar locality) |
| Fresh produce spoils | Short request cycles, FEFO picking, markdown at one day left |
| Shelf count drifts from the system | Daily counts of fast movers; scan to confirm every pick and putaway |
| A farmer misses the drop or the harvest slips | Send each request to several nearby farms; size safety stock from no-show history |
| Local rules on warehouses in residential areas | Zoning check inside hub placement |
| Staff turnover | App-guided picking, so new staff are productive on day one |

Future scope:
- "Transfers between nearby hubs to rebalance stock".
- "Camera-based grading at intake and camera shelf counts".
- "Dynamic pricing for near-expiry produce, beyond a fixed markdown".
- "Temperature sensors in cold rooms, with alerts".

### 5.4 Other failure handling in the HLD

- **Hub overload** (p.14): "If a hub's pick backlog passes a threshold, serviceability marks it busy: the ETA grows
  or the delivery radius shrinks until the queue clears." The threshold is not given.
- **Overselling** (p.13): "stock is only ever reserved through a conditional update". "A stale catalog cache can
  only cause a failed reservation, never an oversell." "Every write API takes an Idempotency-Key header."
- **Missing item** (p.7): another bin, then a substitute, else refund the line and post a stock adjustment.
  Adjustments are for "damage, expiry, theft, count correction".
- **GPS** (p.16):
  - "Orders use a confirmed pin ... so jitter cannot flip an address in and out of range."
  - More than 120 km/h between two pings flags a spoofed fix.
  - "If location permission is denied or GPS is off, the app falls back to a manual pin."
- **Supply** (p.4): "Supply is uncertain (harvest, weather), so one stock request can go to several nearby farms."
- **Low-end phones** (p.3): "Usable on low-end phones and slow networks: compressed images, paginated lists."
- **Offline work** (p.14, p.12): the phone app has an "offline queue (expo-sqlite)". At national scale there would
  be "an edge node in each hub for offline work".
- **Privacy** (p.14): "Hub staff see an order ID and drop location, not more personal data than the job needs, in
  line with India's Digital Personal Data Protection Act, 2023."

### 5.5 Disruptions the request asked about

| Disruption | HLD | Handbook (build) |
| --- | --- | --- |
| Rain or weather | Only "Supply is uncertain (harvest, weather)" (p.4). No rain rule | Not mentioned |
| Traffic | "OSRM travel time × a slowdown factor by hour and zone, slower in the city core" (p.16). IIT Bombay: "Traffic zones push stores outward" (p.4). "Straight-line distance: misleads near rivers and highways" (p.15) | Straight line × 1.7 (roads measured at 1.6–1.9×). "Direction ignores railway lines: in Bhilai two areas in one direction can lie on opposite sides of the railway" (4-decisions) |
| Supply shortfall or no-show | Farmer misses 5% of drops and accepts 80% of requests (assumed, p.16). Requests go to several farms. Safety stock is sized from no-show history. `shortfall_kg` on goods receipts. Rejection rate below 8% | Demo farms top up items under 6 units every half hour. "The shop is empty": "The hub ran out between two rounds of the demo farms" (8-try). Hubs asking farms is not built |
| Cold chain | Zones ambient, cool and cold room. `has_cold_storage`. Temperature sensors are future scope | A hub is "passed over if it has no shelves of the item's temperature zone" (2-flow). Zones are ambient, chilled and frozen. No sensor |
| Power | Not mentioned | Not mentioned |
| Network outage | Weak network: listing saved as a draft. Offline queue. Edge node at national scale. "Hub full or offline: assign the next-nearest hub" | "Some networks block the staging address; a campus Wi-Fi did" (8-try). Maps are "never required" because the demo network "has already blocked the project's own address once" (4-decisions) |
| Demand spike | Festival days about 1.5–2× a normal day. Design peak about 4×. Poisson 95th-percentile hour of 46 at λ = 36. Batch picking at peak. Load tests to 140 and 400 req/s | Batch picking when 4 or more orders wait. In the load test, 78 of 1,110 holds were refused "for lack of stock: the hold doing its job" (6-metrics) |
| Hub overload | Marked busy, so a longer ETA or a smaller radius | Not described in the handbook. The code has a rule (Appendix A) |
| Payment failure | Not paid in time: Cancelled, and stock released | Payment is a stand-in. "409 price_changed" if the bill rose (4-decisions) |
| Failed delivery | Re-pooled into the next slot, or written off if expired | Ends as "Delivery failed" with a reason. "Shelf or write-off is not built" (7-next) |
| Spoilage and expiry | FEFO, markdown at one day left, a nightly expiry job, write-off | Rescue price 30% off in the last day. A batch with less than half its shelf life is refused at the dock. Expired stock written off hourly |
| Database failure | Not covered | Database failover: "2 failed calls in 14 s". Password rotation: 80 of 80 calls succeeded (6-metrics) |

### 5.6 Handbook: rules that were wrong, and troubleshooting

**"Three rules that were wrong"** (HB 4-decisions). All three were found on 24 November.

1. **The sweep.** The rule cut "the circle around the hub into fixed wedges and sent the wedge holding the oldest
   order", which "sent an agent out with one bag" while two could have gone. Now the trip is the longest-waiting
   order and its nearest neighbours by direction, "which always fills the trip".
2. **The price that rose unseen.** Two customers could each hold six packs while six remained at the rescue price,
   and whoever paid second was charged the full price. Now the checkout shows the hub's bill and refuses a higher
   total. Still open: units the hub fails to find are counted at full price in the bill.
3. **The date fault.** "today" came from the UTC clock, so "a pack stayed on sale until 05:30 on the morning after
   its use-by date". Now India's date is used everywhere. Still open: "Sales statistics still count a day from
   midnight UTC."

Two smaller ones:
- A migration was edited after it had been applied, and thirteen tests then failed.
- A staging setting was edited while a deploy was running.

**"If something goes wrong"** (HB 8-try):

| You see | Likely cause | Do |
| --- | --- | --- |
| "No connection" | A Wi-Fi network that blocks staging | Switch to mobile data |
| No code arrives | More than one a minute, or too many in an hour | Wait a minute; check spam |
| The shop is empty | The hub ran out between demo-farm rounds | Wait for the half hour, or choose another area |
| The order stays at Packed | No agent is on duty at that hub | Go on duty as the agent |
| The agent sees no trip | The order is from another hub | Choose the hub the customer's screen names |

**Other failure rules in the build** (HB 2-flow, 4-decisions):
- **Stuck orders.** "No scan for 5 minutes and the order returns to the queue."
- **Empty shelf.** The line moves to another bin, or "a substitute of the same kind that is never dearer is offered,
  or the line is dropped and comes off the bill".
- **Lot taken in once.** "Two receivers taking in the same lot at the same moment take turns".
- **One picker per order.** "Claiming a job is a guarded update."
- **One agent per trip.** "a trip cannot have two agents, nor an agent two trips".
- **Locked code.** It "cannot yet be released". A new server secret "changes every outstanding code".

---

## 6. City and location details

### 6.1 HLD

The HLD names no real city. Its only place references are:
- "One tier-2 city" (p.12). "Seed script generates ... for one city" (p.3).
- "Pick one city's bounding box (around the campus works)" (p.15). "Real phones on a short real route near campus"
  (p.17).
- R = 3 km "as Blinkit does in a tier-2 city" (p.9). Blinkit's Ranchi store is the tier-2 reference (p.4).
- "OSRM, self-hosted in Docker on the state's OpenStreetMap extract" (p.15).
- Seattle appears only in the CARTO example (p.4).

### 6.2 Handbook

**Two cities, six hubs.** "2 in Bangalore and 4 in Bhilai, the fourth beside IIT Bhilai, where the demo will be
given" (HB 1-intro). The demo is on "3 and 4 December 2026, Bhilai".

**Bhilai** (tier 2, built-up radius 8 km, each hub serves 3 km):
- **The four hubs:** "BH-01 Civic Centre, BH-02 Nehru Nagar, BH-03 Durg and BH-04 IIT Bhilai" (HB 2-flow).
- **Durg** appears only as the hub "BH-03 Durg".
- **IIT Bhilai.** BH-04 is "about half a kilometre from the campus at Kutelabhata" (HB 4-decisions).
  - Why it was added: "The campus is 4 km from the nearest hub and a hub in Bhilai serves 3 km."
  - Check on staging: "BH-04 serves the IIT Bhilai area, 0.66 km from the centre of the customer's H3 cell" (also
    HB 6-metrics).
- **Supela** "is in BH-01 Civic Centre's zone" (HB 5-pictures).
- **Risali** is where lookups were turned away, "just outside BH-01's 3 km". The network map's dashed ring is "a
  site where one more hub would serve them" (HB 5-pictures).
- **Kumhari** "is in no hub's zone". "Request delivery here" was tapped there (HB 5-pictures, 8-try).
- **In the run, the farm** was 14.6 km from BH-01 Civic Centre (HB 5-pictures).
- **Maps tested in Bhilai** (HB 6-metrics):
  - "Supela, Bhilai" and "Risali, Bhilai" were found within about 1 km.
  - "Street 12, Sector 6, Bhilai" came back as "A crossing in Sector 4".
  - The road is "1.6 to 1.9 times" the straight line: "3.1 km straight is 5.8 km by road".
  - The best order for four stops and back was "21.9 km, 47 minutes".
- **The railway** splits areas that lie in one direction from a hub (HB 4-decisions).

**Bangalore** (tier 1, built-up radius 18 km, each hub serves 2 km, 2 hubs):
- The shop "at MG Road, Bangalore, served by the hub DS-01 Central" (HB 5-pictures).
- Its hubs "still carry the packaged groceries of the dark-store prototype" (HB 7-next).

**Infrastructure:** "AWS in Mumbai" (HB 1-intro, 3-architecture).

### 6.3 Raipur

Raipur is absent from both documents. In the code it is a site that is refused, and the IIT Bhilai search result has
a second campus near Raipur (Appendix A).

---

## 7. Handbook digests

### 7.1 Metrics (`6-metrics.html`, report section 4): every value, with its method

HB 6-metrics opens: "Each number names its date and its method. Numbers from one order, one machine, light traffic or
compressed time say so, and are not claims about a city's traffic."

**Measured on 24 November 2026**

| What | Result | How it was measured |
| --- | --- | --- |
| Automated tests | 800 passed, in about 5 minutes | The whole suite on AWS CodeBuild, on the commit staging runs, against PostgreSQL 16 with PostGIS, with a migrations-match-models check |
| The whole journey, end to end | 9 recorded passes, none failed | The app's web build against the API on an empty database, driven by Playwright on the dev server: a farmer lists 40 kg of tomatoes, the hub takes them in, a customer orders, the hub picks and packs, an agent delivers with the customer's code |
| The order in that run | Six states, placed to delivered. One trip, one stop, planned at 5.55 km | Read from the run's database. The km are straight lines × 1.7, an estimate |
| An order packed with nobody at the hub | 50 seconds from payment to packed | One test order on staging. The setting waits 45 s and checks every 10 s, "so this is the setting at work, not a picker's speed" |
| Demo farms, first delivery | 71 lots across 6 hubs; asked again, none | A hub gets a lot only for an item with fewer than six units. The stock audit was consistent afterwards |
| Installable Android app | 36.8 MB; built in 11 min 24 s | Gradle on the dev server (4 vCPUs); a first build, including the SDK download |
| IIT Bhilai to its hub | 0.66 km | "Which hub serves this address", asked of staging: from BH-04 to the centre of the H3 cell |
| The site from outside | The smoke test passes | `infra/smoke.sh`: a verified certificate, TLS 1.1 refused, a hold made and released, a script tag refused by the firewall |

**Maps service in Bhilai** (24 November, Amazon Location Service)

| Asked | Answer | Verdict |
| --- | --- | --- |
| Supela and Risali | Found within about 1 km | Good |
| Street 12, Sector 6 | A crossing in Sector 4 | Not to the street |
| Road against straight line, five points | 1.6–1.9×; 3.1 km straight = 5.8 km by road | Why trips use 1.7 |
| Travel times, a hub and four areas (5 by 5) | All 25 answered | Good |
| Best order for four stops and back | 21.9 km, 47 minutes | Plausible |

**Staging over 24 hours** (CloudWatch, 23 Nov 05:24 UTC to 24 Nov 05:24 UTC)

| What | Number |
| --- | --- |
| Requests | 428 |
| Answers | 364 successful (2xx), 56 refused (4xx), no server errors (5xx); 8 requests unaccounted for |
| Load-balancer response time | median 7.5 ms; 90th percentile 270 ms; 99th percentile 706 ms |
| App containers | 1 running; CPU average 1.8%, peak 33%; memory average 12.5%, peak 14% |
| Database | PostgreSQL 16.15, `db.t4g.medium`, two zones; CPU average 5%, peak 9%; connections average 6, peak 17 |

The handbook calls this "a demo's light traffic, not a load test". It puts the slow tail down to cold starts after
several deploys, but "It was not measured."

**Measured on 23 November** (before orders, the shop list and delivery existed; "No repeat of these runs on the new
code is recorded")

*One hub under load, on one machine.* The dev server (4 vCPU, 16 GB) ran the app, PostgreSQL and the load generator
together. There were 8 clients for 60 s: about 9 calls in 10 read, 1 in 10 held a cart, and 1 hold in 5 was paid
(`scripts/load_test.py`).

| Call | Per second | Median | 99th percentile | Refused |
| --- | --- | --- | --- | --- |
| What can this hub deliver now? | 83 | 24 ms | 130 ms (missed) | none |
| Which hub serves this address? | 85 | 24 ms | 56 ms | none |
| Hold a cart | 18.5 | 45 ms | 73 ms | 78 of 1,110, for lack of stock |
| Pay | 2.9 | 80 ms | 140 ms | none |
| Release a hold | 14.3 | 44 ms | 77 ms | none |

In all, "About 200 calls a second in all, with no server error."

*Shipping and surviving* (on staging)
- From a chosen commit to running: 9 minutes. This covered tests (3 min 40 s then), the image build, a rolling
  update and the smoke test.
- Database failover: "2 failed calls in 14 s". Failures came at 20:20:35 and 20:20:44 UTC, with success again from
  20:20:49, and the container was not restarted.
- Database password change: "80 of 80 calls succeeded". The forced change took 74 s.

*Experiments on a throwaway copy of the demo hub*

| Question | Result | Method |
| --- | --- | --- |
| Does batch picking save walking at peak? | 48% less walking | 30 paid orders. One at a time: 30 walks, 622 bin-steps. In batches of up to 3: 12 walks, 322 steps. "A walk costs twice the furthest bin it visits." |
| Does slotting by sales save walking? | 1% overall; 8% for ambient-only orders | 200 random orders drawn by 14 days of sales. "Chilled and frozen bins sit at the far end of the walk whatever the plan" |
| What does the short cache on a hub's list buy? | Median read 10.8 ms → 2.7 ms | 2,000 reads, with a hold every 13 reads clearing the cache; 92% hits; p99 15.3 → 13.3 ms |
| Do the counts survive a rush? | 100 of 100 packed, fill rate 100%, stock audit clean | 100 paid orders, 3 scripted pickers, batch picking. Time compressed (0.05 s per bin-step, instant scanning), "so its speeds are not a real floor's" |

**The dashboard's targets** are in 1.3 above.

**"Not measured"**
- "Anything about pooling at volume: orders per trip, kilometres per order with and without pooling, minutes from
  order to door."
- "A trip of several stops, end to end."
- "Load on the new code, and load beyond one machine."
- "The app's speed on a phone, and an order placed from the installed app."
- "Real picking and riding speeds."
- "Trim and rejection on real lots." The only lots weighed so far are the pictured tomatoes and 20 kg of onions on
  23 November (20.4 kg arrived, 0.3 kg turned away, 20 packs of 1 kg, 0.1 kg trim).

### 7.2 How a hub works (`2-flow.html`, "Inside a hub")

HB 2-flow: "A hub does three things: it lets good produce in, it knows exactly what is on which shelf, and it never
promises a pack it does not have. Each rule below is in the code and has a test."

**The hub diagram has three lanes:**
1. **Goods in.**
   - Dock: weigh and grade ("kg received, kg rejected, grade A, B, C or reject").
   - Pack into units ("accepted kg become whole packs; the rest is trim").
   - Goods receipt ("units wait 'on the dock': counted, not yet for sale").
   - Put away: confirm the bin ("on sale from this moment, line by line").
2. **Shelves.** Ambient, Chilled and Frozen bins, numbered in walking order from the packing desk.
3. **Goods out.**
   - Hold ("a cart sets stock aside for 10 minutes").
   - Pick job ("bins chosen: oldest batch first").
   - Walk and scan ("every unit checked by barcode").
   - Pack ("only now does stock on hand go down").
   - Crate slot, then a trip ("the agent checks each bag out of the hub").

**Letting produce in**
- **Which hub.** Hubs within 60 km are tried nearest first. A hub is skipped if it has no shelves for the item's
  temperature zone or no room for the weight.
- **Room.** "Free room = capacity − produce on the shelves − lots already on their way."
- **When.** The intake window is 06:00–09:00 India time.
- **Grading.** One weigh-and-grade per lot. The farmer is judged on rejected ÷ delivered over 30 days.
- **Kilograms into packs.** Accepted grams ÷ pack size gives whole packs, and the rest is trim. The batch is
  `L<listing>`, with use-by = harvest date + shelf life.
- **Too old.** A batch with less than half its shelf life left is refused.
- **Once only.** A lot is taken in only once.

**Knowing what is where**

There are three stock records:
- Level: one row per hub and item, holding on hand and held.
- Shelf: one row per hub, item, bin and batch.
- Ledger: one row per movement.

Two invariants must hold: "on hand = sum of the shelves = sum of the ledger" and "0 ≤ held ≤ on hand". "Only one
module writes stock."
- **Counts.** A picker who finds a shelf empty corrects the count, and a count of that bin is opened. Differences
  under ₹500 are approved automatically; larger ones wait for a manager.
- **Expiry.** Expired batches are written off every hour.
- **Audit.** Every staff call goes in an audit log.

**Picking and packing**
- Paying creates the pick job, with bins chosen oldest batch first.
- One picker per order.
- With 4 or more orders waiting, a picker takes 3 in one walk, one tote each.
- Every unit is scanned.
- For an empty shelf: another bin, a substitute that is never dearer, or the line is dropped.
- Packing commits the sale.
- With no scan for 5 minutes, the order goes back to the queue.
- The packed bag waits in a numbered crate slot.

**Planning ahead**
- **Forecast.** A daily forecast per item: "Three simple models are compared by their measured error and the best is
  used; reorder points follow from it. It does not yet drive requests to farms."
- **Slotting.** Items are ranked by 14 days of sales, and fast sellers get the bins nearest the desk.
- **Next hub.** "Every address lookup is saved by its H3 cell ... served or turned away. The network map picks the
  sites that would cover the most turned-away customers."
- **Ops dashboard.** It lists "stalled orders, bags waiting and items out of stock first, then every key figure
  beside its target".

The settings table is in 4.6.

### 7.3 Status (`1-intro.html`, report section 1), in short

On 24 November 2026:
- **The whole journey runs on the real backend.** Delivery was built that day.
- **One FastAPI application with PostgreSQL**, on AWS in Mumbai. Staging runs main at merge commit `567ff67` (pull
  request 100).
- **One phone app** for customers, farmers and agents; it installs on Android from a file. Hub staff use web pages.
- **800 tests** pass.
- **Six hubs in two cities**: 2 in Bangalore, 4 in Bhilai.
- **New since 23 November:**
  - orders are server records;
  - the shop shows the next batch's grade, harvest date, use-by date and farm;
  - the 30% last-day rescue price, with the checkout showing the hub's bill;
  - delivery: trips and a four-digit door code;
  - "Request delivery here" outside every zone;
  - India's calendar.
- **Caveats the handbook states first:**
  - Payment is a stand-in.
  - On staging, demo farms and the 45-second demo hub simulate people.
  - The section 3 pictures come from a scripted run on the dev server.
  - The installed app has only been started, on one phone.
  - Not built: a map, the agent's position, a time of arrival, what the hub does with a returned bag, hubs asking
    farms for produce, and a simulated day of many orders.
- **The cover tiles** say: 800 tests; 6 hubs; 9 passes; 130 ms p99 against a 100 ms target, "missed".

`7-next.html` lists what is still to do, in "the design's order of work". Each piece has a fallback if it runs late:
1. The rest of delivery: a returned bag, a locked code, the dispatch page, the agent's position.
2. Maps.
3. Requests to farms ("Cut whole" if late).
4. The simulated day and its numbers.
5. A phone rehearsal.

---

## 8. Where the build differs from the HLD

### 8.1 What the handbook itself says

The handbook compares the build with "the design" (`docs/DESIGN.md`) and its own plans, never with the HLD by name.

- **Modular monolith.** "The design names separate services; the code keeps their boundaries as modules in one
  process" (3-architecture). This matches the HLD.
- **Delivery.**
  - Fixed slots were "Not taken ... the app promises minutes, and a slot would promise 'by 6 pm'". A route optimiser
    was not taken either: "at a few orders an hour it would choose what the rule chooses" (4-decisions).
  - The sweep rule "the design" first used was wrong and was replaced (5.6).
- **Agents.** "the design has the platform team attach agents". Choosing a hub in the app "is for a demo run by one
  person" (5-pictures).
- **Latency.** The shop read misses "the design's target of 100 ms" (6-metrics).
- **Not built** (7-next):
  - a map in the app, the agent's position and a time of arrival;
  - what happens to a bag that comes back;
  - releasing a locked code, and scanning a label;
  - the dispatch panel as a page;
  - a simulated day of many orders;
  - "Hubs asking farms for produce. The farmer offers; the hub does not ask";
  - real payment, refunds, and paying farmers;
  - a production environment, a second copy of the app, and real staff accounts.
- **Not built for the farmer:** "payment for the accepted weight, a photograph of the lot, and requests from a hub
  ... The asking price is recorded; it does not yet set the price on the shelf" (5-pictures).
- **Known limits** (7-next):
  - "Settings such as 4 orders, 10 minutes, 6 per trip and 30% are starting values".
  - "The bill follows the pack, not the actual weight".
  - Bangalore's hubs carry the dark-store prototype's packaged goods.
- **Maps.** Amazon Location Service was chosen on 24 November but is "not yet in the app". Distances use straight
  lines × 1.7 (4-decisions).
- **The prototype.** "The prototype also ran on SQLite", which has been removed (3-architecture). The event feed
  still shows "rider.assigned", "the prototype's made-up rider" (5-pictures).

### 8.2 Differences found by comparing the two documents (my comparison)

| Topic | HLD | Build (handbook) |
| --- | --- | --- |
| Scope | One tier-2 city, 8 hubs (p.12) | Two cities: Bangalore tier 1 (2 hubs, 2 km) and Bhilai tier 2 (4 hubs, 3 km) |
| Stock unit | Kilograms throughout (`qty_available_kg`); "the bill follows the actual kg" (p.7) | Kilograms become whole packs at the dock; trim is recorded; the bill follows the pack |
| Delivery zone | ST_DWithin within R = 3 km; H3 res 8 for pooling, res 7 for heat-maps | A set of H3 res 9 cells. "Each hub serves the cells nearer to it than to any other hub, within its radius", worked out when a hub opens |
| Grouping orders | A job at each slot cut-off ("for example every 2 hours"); group by res-8 cell, merge one ring, split by vehicle kg and stops; 8 orders per batch | No slots. A trip forms when an agent is free and 4 wait or the oldest has waited 10 min; at most 6. Chosen as the longest wait plus its neighbours by compass direction |
| Stop order and distance | Nearest-first plus 2-opt; OSRM road distances | Every permutation tried (720 for 6); straight line × 1.7 |
| Agent | "Each batch gets an agent" | Agents belong to one hub and go on duty; the agent free longest gets the trip; bags are checked out by crate slot with a tap, not a scan |
| Proof of delivery | "OTP or a photo"; GPS arrival within 50 m; pings every 15 s | A four-digit HMAC code; 5 wrong tries lock it. No GPS position, map or ETA |
| Order states | Placed → Confirmed → Packed → Pooled → Out for delivery → Delivered → Completed; failed drops re-pooled | Placed and Confirmed are one moment (stand-in payment). No Completed. Cancelled also when the hub found none of the items. Delivery failed is final for now (no re-pool or write-off) |
| When an order exists | POST /orders places it and reserves the cart (state Placed) | A hold is not an order. "An order is written inside the payment" |
| Hold sweep | Every minute | Every 30 s |
| ATP | on hand − reserved − safety buffer | "units on hand minus units held for other carts" (no buffer is mentioned) |
| Flow D (just-in-time requests) | Nightly forecast, ROP, newsvendor Q*, requests to farms ranked by distance × (1 + r_f) | Not built. A daily forecast exists ("Three simple models compared"); it does not drive requests |
| Forecast | Exponential smoothing with a weekday factor, α ≈ 0.3 | The best of three simple models by measured error |
| Flow E (hub placement) | k-means on simulated order history, then greedy coverage | Sites that cover the most turned-away lookups (H3 cells); a request counts as 5 lookups; an "Open a hub here" button |
| Markdown | "A batch with one day left gets a markdown price" (size not given) | "Rescue price": 30% off in the last day, priced by the batches actually picked; the checkout re-quotes "every 20 seconds"; `409 price_changed` |
| Intake | A QC photo for every lot; grades A/B/C/Reject | No photograph of the lot. Lots with less than half their shelf life are refused. At most +10% weight, at most 2,000 kg, listing up to 7 days before harvest; the hub is found within 60 km, counting lots already on their way |
| Zones | ambient (onion, potato, garlic), cool (tomato, fruit), cold room (leafy greens, herbs) | Ambient, Chilled, Frozen (frozen holds the prototype's packaged goods) |
| Picking at peak | "at peak, a picker batches several orders in one walk" | When 4 or more wait, 3 per walk, one tote each (48% less walking measured) |
| Missing item | Another bin → substitute → refund the line and post an adjustment | Another bin, or a substitute "never dearer", or the line dropped; the count is corrected on the spot; under ₹500 approved automatically |
| Cycle counts | Fast movers daily, the rest weekly | A count opens when a picker finds a shelf empty. No schedule is described |
| Expiry job | Nightly | Every hour, by India's date |
| KPI targets | §17 table (1.1) | Dashboard targets (1.3): stricter on fill rate, picker rate, prep time, wastage and latency; adds event lag |
| Customer location | "the customer drags a map pin and live GPS only suggests it" | "An area from a list or a GPS fix". No map in the app |
| Stack and hosting | Supabase Storage and Auth, APScheduler, self-hosted OSRM, a React + Vite dashboard with Leaflet, GitHub Actions, "a small cloud host" | AWS Mumbai: ECS Fargate, RDS PostgreSQL 16 with a standby, SES email codes, WAF, CodeBuild ("Nothing in GitHub can build or deploy"); hub pages are "plain web"; Amazon Location chosen; no passwords (email codes) |
| Modules | Six | Sixteen in the 3-architecture diagram: accounts, farms, serviceability, catalogue, orders, fulfilment, pick and pack, delivery, inbound, network planning, replenishment, forecasting, slotting, assortment, dashboard, and inventory ("the only code that writes stock") |
| Photos | Real farm, produce, QC and delivery photos | 40 Wikimedia Commons product photographs; no photos of lots or deliveries |
| Hub overload | Busy hub: longer ETA or smaller radius | Not described in the handbook (the code has it, Appendix A) |

---

## Appendix A. Outside the two documents: code, tests and journal

These are for placing hubs in 3D. They come from the code, the tests and the journal, not from the HLD or the
handbook.

**Cities** (`app/seed.py`, `CITIES`). Each city has a slug, name, tier, centre, built-up radius and hub radius:

| Slug | Name | Tier | Centre (lat, lng) | Built-up radius | Hub radius |
| --- | --- | --- | --- | --- | --- |
| bangalore | Bangalore | 1 | 12.9716, 77.5946 | 18.0 km | 2.0 km |
| bhilai | Bhilai | 2 | 21.1938, 81.3509 | 8.0 km | 3.0 km |

**Hubs** (`app/seed.py`):

| Hub | Lat | Lng | Note |
| --- | --- | --- | --- |
| DS-01 Central | 12.9716 | 77.5946 | Bangalore |
| DS-02 North | 13.0350 | 77.5970 | Bangalore |
| BH-01 Civic Centre | 21.1938 | 81.3509 | the centre of Bhilai |
| BH-02 Nehru Nagar | 21.2090 | 81.3260 | |
| BH-03 Durg | 21.1904 | 81.2849 | |
| BH-04 IIT Bhilai | 21.2400 | 81.3170 | "by the road to the campus at Kutelabhata, 0.5 km from it" |

The seed comment says: "Civic Centre, Supela, Nehru Nagar, Smriti Nagar and Durg Station Road are then served;
Risali and Kumhari are not."

**Test points** (`tests/test_open_hub.py`):
- Supela (21.207, 81.344): "1.6 km from it".
- Risali (21.165, 81.34): "3.4 km from it: outside a 3 km hub".
- A farm near Bhilai (21.10, 81.45): "about 15 km south-east of the centre".
- RAIPUR (21.2514, 81.6296): "30 km east: not Bhilai".
  - Opening "Raipur Hub" there returns 422 `outside_city`.
  - The journal for 23 November says: "Raipur, 30 km east of Bhilai's centre, is refused with the distance in the
    answer."
  - The journal for 24 November notes that Amazon Location also lists "the old transit campus near Raipur" under
    IIT Bhilai's name.
  - `docs/DESIGN.md` line 82: autocomplete for "Nehru Nag" put Raipur's Nehru Nagar before Bhilai's.
- **What this means for the simulator.** A Raipur hub needs a third city in the build's model, with its own centre,
  built-up radius and hub radius.

**Settings** (`app/config.py`, `app/models.py`):

| Setting | Value | Code comment, quoted |
| --- | --- | --- |
| `BUSY_BACKLOG_THRESHOLD` | 5 | "a store with more than this many unpacked orders is marked 'busy'" |
| `BUSY_RADIUS_FACTOR` | 0.7 | "A busy store serves only cells within this share of its radius" |
| ETA model | `PACK_MINUTES` 2, `MINUTES_PER_KM` 3, `BUSY_PENALTY_MINUTES` 5 | "simple ETA model = pack time + travel time (+ penalty when the store is busy)" |
| `H3_RESOLUTION` | 9 | "~0.2 km edges (~0.1 km2) ... a 3 km zone is ~270 rows" |
| `HUB_CANDIDATES` | 5 | the nearest 5 hubs are tried for a listing |
| `NEW_SITE_RADIUS_KM` | 3.0 | radius for a suggested new site |
| `NO_GO_CELLS` | (list) | "Stands in for the zoning check" |
| `RIDER_WAIT_MINUTES` | 5 | a packed bag waiting longer is flagged |
| `PICK_STALL_MINUTES` | 5 | a pick with no activity is stalled |
| `EXPIRY_INTERVAL_SECONDS` | 3600 | the hourly expiry job |
| `KPI_WINDOW_DAYS` | 30 | |
| `FRESH_SHELF_LIFE_DAYS` | 7 | |
| `Store.capacity_kg` | default 5000 | "Produce the hub can hold, in kg: what is on its shelves plus lots farmers are bringing" |
| `Store.status` | open / busy / closed | |

**Dashboard figures** (`app/modules/dashboard/service.py`, `KPIS`). There are 11, three more than the handbook's
table:
- "Packed to rider (p90)" ≤ 300 s (commented "Not in HLD 12").
- "SKUs with the right days of cover": "100% of SKUs within 3–5 days of cover (fresh: 1–2 days)".
- "Transfers on time": "≥ 95% within the lead time".

The code labels these targets "HLD 12". This PDF's §12 is capacity and its metrics are §17, and the code also cites
"HLD 9.2" and "HLD 13.2", which this PDF does not have. Those references point to a different HLD, probably the
colleagues' dark-store HLD.
