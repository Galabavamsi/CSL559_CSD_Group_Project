// Guided demo mode: a scripted tour of about six minutes (brief, section 10). It only presses the same buttons a
// person could press, and it can be paused and taken over by hand at any step.
import { useEffect } from 'react';
import { focusOn, openBestSite, overview, send, showHub, showRegion, syncView } from '../client';
import { useUi } from '../store';
import { startFollow } from './Side';

interface Step { title: string; say: string[]; run(): void; watch?: string[] }
const hub = (code: string) => useUi.getState().world!.hubs.find((h) => h.code === code)!;
const tab = (t: string) => useUi.getState().set({ tab: t });
const level = (l: string) => { useUi.getState().set({ level: l }); syncView(); };
const play = (speed: number) => { send({ type: 'speed', speed }); send({ type: 'play', on: true }); };
/** Fast-forward to an hour, and only then pull the levers and start the clock: a case applied before the jump would
 *  have run out by the time the clock arrived. */
const jumpThen = (hour: number, speed: number, cases: { id: string; hubId?: number; hours?: number }[] = []) =>
  send({ type: 'jump', hour, then: [...cases.map((c) => ({ type: 'case' as const, id: c.id, on: true, hubId: c.hubId, hours: c.hours })), { type: 'speed', speed }, { type: 'play', on: true }] });

export const STEPS: Step[] = [
  { title: '1. The region at 06:00', watch: ['lotsOnDock', 'unitsReceived', 'atp'],
    say: ['Seven hubs across Durg, Bhilai and Raipur. Each colour is one hub and its delivery zone, drawn as the real H3 cells.', 'Farmers drive in for the 06:00–09:00 drop. At the dock, kilograms become packs; shelves fill and the shop has stock to promise.'],
    run() { send({ type: 'clearAll' }); showRegion(false); level('region'); tab('farm'); overview(); jumpThen(6, 600); } },
  { title: '2. The morning peak', watch: ['ordersPerHour', 'poolingFactor', 'packedToRiderP90'],
    say: ['Orders pulse in from Supela, Nehru Nagar, IIT Bhilai, Durg and Raipur. A cart is held for 10 minutes, then paid.', 'Trips form at 4 orders or after 10 minutes. "Packed to rider" can be amber off-peak: a lone bag waits for company. That is the pooling trade-off, not a fault.'],
    run() { showRegion(false); level('region'); tab('board'); jumpThen(8, 120); const h = hub('BH-01'); focusOn(h.x, h.z, 16); } },
  { title: '3. One order, end to end', watch: ['orderToDoorP50'],
    say: ['Follow one order: placed and confirmed, packed, pooled, out for delivery, delivered against the door code.', 'The card shows the farm its produce came from and each state with its time.'],
    run() { showRegion(false); play(60); startFollow(); } },
  { title: '4. Inside a hub', watch: ['orderToPackedP90', 'fillRate'],
    say: ['The warehouse model: 18 bins in walking order, the cold room, the dock, the packing desk and the crate slots.', 'Pickers walk the bins in order. When 4 or more orders wait, one picker takes 3 at once, in totes A, B and C.'],
    run() { useUi.getState().set({ follow: undefined }); showHub(hub('BH-01').id); tab('picking'); play(30); } },
  { title: '5. Hinder 1: picker shortage', watch: ['orderToPackedP90', 'hubsBusy', 'misses', 'coverage'],
    say: ['Pickers go from 4 to 1 at BH-01 in the evening peak. The queue passes 4 and batching starts; past 5 the hub turns busy.', 'A busy hub serves only 70% of its radius: watch its zone shrink, lookups get turned away, and the planner note the unmet demand.'],
    run() { showHub(hub('BH-01').id); tab('board'); jumpThen(18, 120, [{ id: 'C7', hubId: hub('BH-01').id }]); } },
  { title: '6. Hinder 2: cold-room failure', watch: ['nearExpiryUnits', 'wastage', 'lotsRedirected', 'stockOutRate'],
    say: ['BH-04\'s chilled zone fails for 12 hours. 9 of the 12 items are chilled.', 'Chilled stock ages eight times as fast: near-expiry and rescue prices jump, write-offs follow, and farm lots are sent on to the next hub.'],
    run() { send({ type: 'case', id: 'C7', on: false }); showHub(hub('BH-04').id); level(`hub:${hub('BH-04').id}`); tab('inventory'); jumpThen(7, 600, [{ id: 'C10', hours: 12 }]); } },
  { title: '7. Hinder 3: monsoon evening', watch: ['tripMinutes', 'onTime', 'packedToRiderP90', 'failedDeliveries'],
    say: ['Riding speed is halved and failed deliveries rise. Trips take twice as long, agents return late, and bags wait.', 'On-time delivery falls while pooling rises: fewer free agents means fuller trips.'],
    run() { send({ type: 'case', id: 'C10', on: false }); showRegion(false); level('region'); tab('delivery'); overview(); jumpThen(17, 300, [{ id: 'C20' }]); } },
  { title: '8. The pooling knob', watch: ['poolingFactor', 'kmPerOrder', 'orderToDoorP50', 'onTime'],
    say: ['Raise the trip trigger from 4 orders / 10 minutes to 8 orders / 30 minutes.', 'km per order and the pooling factor improve; order-to-door time gets worse. This is the trade-off the HLD calls the pooling knob.'],
    run() { send({ type: 'case', id: 'C20', on: false }); showRegion(true); tab('delivery'); send({ type: 'case', id: 'C22', on: true, hours: 6 }); play(600); } },
  { title: '9. Recover', watch: ['orderToPackedP90', 'onTime'],
    say: ['Remove every lever. The Hinder panel times how long each case takes to come back within 10% of the baseline twin.', 'The A/B table on the left lists what still differs. Same seed, so the difference is the levers and nothing else.'],
    run() { send({ type: 'clearAll' }); showRegion(true); tab('board'); play(600); } },
  { title: 'Extra: grow the network', watch: ['misses', 'coverage', 'unmetDemand'],
    say: ['Demand in Risali and Kumhari lies outside every zone. Misses and requests pile up as red cells, and the planner suggests a site (dashed ring).', 'Press "Open the suggested hub": 18 bins, zones rebuilt, coverage up. The same rule placed the three Raipur hubs.'],
    run() { send({ type: 'clearAll' }); showRegion(false); level('region'); tab('network'); send({ type: 'case', id: 'C16', on: true }); const h = hub('BH-01'); focusOn(h.x, h.z + 3, 20); play(600); } },
];

export function Demo() {
  const { demo, set, world, metrics } = useUi();
  useEffect(() => { if (demo >= 0 && world) STEPS[demo].run(); }, [demo, !!world]);
  if (demo < 0 || !world) return null;
  const s = STEPS[demo];
  const idx = new Map(world.metrics.map((m, i) => [m.id, i]));
  return (
    <div className="card demo" role="region" aria-label="Guided demo">
      <div className="demo-head"><b>Guided demo</b><span>{demo + 1} of {STEPS.length}</span><button onClick={() => set({ demo: -1 })}>End tour</button></div>
      <h3>{s.title}</h3>
      {s.say.map((p, i) => <p key={i}>{p}</p>)}
      {s.watch && metrics && <p className="watch">Watch: {s.watch.map((id) => world.metrics[idx.get(id)!]?.name).join(' · ')}</p>}
      <div className="row">
        <button disabled={demo === 0} onClick={() => set({ demo: demo - 1 })}>Back</button>
        <button onClick={() => send({ type: 'play', on: !useUi.getState().playing })}>Pause / play</button>
        {s.title.startsWith('Extra') && <button onClick={() => { if (!openBestSite()) useUi.getState().toast('No site is suggested yet: let a few more lookups be turned away.'); }}>Open the suggested hub</button>}
        <button className="primary" disabled={demo === STEPS.length - 1} onClick={() => set({ demo: demo + 1 })}>Next</button>
      </div>
      <small className="muted">You can take over by hand at any time: the tour only presses the same buttons.</small>
    </div>
  );
}
