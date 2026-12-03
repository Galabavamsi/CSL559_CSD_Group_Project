// "Sizing": how many people the hubs in view can serve and what limits them (from the running model), and the
// exam's sizing (CSL559 A3) worked from inputs you can change. Formulas: engine/sizing.ts and
// sim3d-brief/research/agents_and_sizing.md section 2.
import { useMemo, useState } from 'react';
import { useUi } from '../store';
import { EXAM_DEFAULTS, examSizing, type ExamInputs } from '../../engine/sizing';

const n0 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : Math.round(v).toLocaleString('en-IN'));
const n1 = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 1 });
const n2 = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });

const FIELDS: [keyof ExamInputs, string, number][] = [
  ['cityKm2', 'City area (km²)', 1], ['density', 'People per km²', 50], ['radiusKm', 'Warehouse radius (km)', 0.5],
  ['urbanPop', 'Urban population to feed', 10000], ['peoplePerKm2Farm', 'People 1 km² of farm feeds', 100], ['holdingM2', 'A farmer\'s land (m²)', 500],
  ['kgPerFamilyWeek', 'kg a family needs a week', 0.5], ['familySize', 'People a family', 1], ['adoption', 'Share of families served', 0.05],
  ['orderKg', 'kg an order', 0.5], ['stopMin', 'Minutes at a door', 0.5], ['shiftH', 'Driver\'s shift (h)', 0.5],
  ['driverPerMonth', 'Driver pay a month (INR)', 500], ['inrPerKWh', 'Electricity (INR/kWh)', 0.1], ['subShare', 'Share on subscription', 0.05],
  ['callsPerOrder', 'API calls an order', 5], ['festival', 'Festival peak (×)', 0.5],
];

export function Sizing() {
  const { metrics, set, level, world } = useUi();
  const [tab, setTab] = useState<'capacity' | 'accounts' | 'exam'>('capacity');
  const [x, setX] = useState<ExamInputs>(EXAM_DEFAULTS);
  const r = useMemo(() => examSizing(x), [x]);
  const cap = metrics?.capacity, acc = metrics?.accounts, fl = metrics?.fleet;
  const where = level === 'region' ? 'all hubs' : level.startsWith('hub:') ? world?.hubs.find((h) => `hub:${h.id}` === level)?.name ?? level : level.replace('city:', '');
  return (
    <div className="drawer wide" role="dialog" aria-label="Sizing">
      <div className="drawer-head">
        <div><small>engine/sizing.ts · agents_and_sizing.md §2</small><h2>Sizing</h2></div>
        <button onClick={() => set({ panel: 'none' })}>Close</button>
      </div>
      <div className="drawer-body">
        <div className="group seg tabs-row"><button className={tab === 'capacity' ? 'on' : ''} onClick={() => setTab('capacity')}>This run: capacity</button><button className={tab === 'accounts' ? 'on' : ''} onClick={() => setTab('accounts')}>Accounts</button><button className={tab === 'exam' ? 'on' : ''} onClick={() => setTab('exam')}>Exam A3 sizing</button></div>
        {tab === 'capacity' && (cap && cap.ordersNow === null ? <p className="muted">No orders yet in this window. Press Play: the shop opens at 06:00, and the capacities are measured from the work done.</p> : cap ? <>
          <p className="lead">For <b>{where}</b> ({cap.hubs} hub{cap.hubs === 1 ? '' : 's'}): how many orders a day each station could handle at the rate it works now, kept at 85% busy so queues stay short. The smallest one is the limit.</p>
          <div className="big-row">
            <div><small>Orders a day now</small><b>{n0(cap.ordersNow)}</b></div>
            <div><small>Limit</small><b>{n0(cap.rows.find((x) => x.binding)?.perDay)}</b><em>{cap.limit}</em></div>
            <div><small>People it can serve</small><b>{n0(cap.peopleServed)}</b></div>
          </div>
          <table className="mini"><thead><tr><th>Station</th><th>Orders a day</th><th>How</th></tr></thead><tbody>
            {[...cap.rows].sort((a, b) => (a.perDay ?? 1e12) - (b.perDay ?? 1e12)).map((row) => (
              <tr key={row.station} className={row.binding ? 'binding' : ''}><td>{row.binding ? '▶ ' : ''}{row.station}</td><td>{n0(row.perDay)}</td><td><small>{row.formula}</small></td></tr>
            ))}
          </tbody></table>
          <p className="muted">People served: {cap.peopleFormula}. In household mode the "People served" tile counts them directly.</p>
          <p className="muted">Try it: open a hub, set Pickers to 1 or the cold room to 12 °C, and watch the limit move to another station.</p>
          {fl && fl.length > 0 && <>
            <h3>The fleet</h3>
            <table className="mini"><thead><tr><th>Vehicle</th><th>Agents now</th><th>Share of trips</th><th>kg delivered</th><th>Cost per kg</th></tr></thead><tbody>
              {fl.map((r) => <tr key={r.name}><td>{r.name}</td><td>{r.agents}</td><td>{r.tripShare === null ? '—' : `${Math.round(r.tripShare * 100)}%`}</td><td>{n0(r.kg)}</td><td>{r.costPerKg === null ? '—' : `INR ${n1(r.costPerKg)}`}</td></tr>)}
            </tbody></table>
            <p className="muted">Cost per kg counts the agents' pay for their hours on duty, the vehicle and its electricity. The smallest free vehicle that can take every waiting order takes the trip; set the mix under "Vehicles and fleet".</p>
          </>}
        </> : <p className="muted">Waiting for the first measurements…</p>)}
        {tab === 'accounts' && (acc && acc.orders > 0 ? <>
          <p className="lead">Profit and loss for <b>{where}</b> over the run so far ({n1(acc.days)} trading day{acc.days >= 1.5 ? 's' : ''}, {n0(acc.orders)} orders). Every rate is a slider under "Accounts". Farmers are paid when their produce arrives in the morning, so before the day ends the figures look worse than they will at midnight.</p>
          <div className="big-row">
            <div><small>Profit a hub a day</small><b className={acc.profitPerHubDay < 0 ? 'neg' : ''}>INR {n0(acc.profitPerHubDay)}</b></div>
            <div><small>Profit per order</small><b className={(acc.profitPerOrder ?? 0) < 0 ? 'neg' : ''}>INR {acc.profitPerOrder === null ? '—' : n1(acc.profitPerOrder)}</b></div>
            <div><small>Orders a hub needs a day to break even</small><b>{n0(acc.breakEvenOrdersPerHubDay)}</b><em>each order leaves INR {acc.contributionPerOrder === null ? '—' : n1(acc.contributionPerOrder)} after produce, fees and power, against INR {n0(acc.fixedPerHubDay)} a hub a day of pay, vehicles, rent and servers</em></div>
          </div>
          <table className="mini"><tbody>
            {acc.lines.map((l) => <tr key={l.label} className={l.kind === 'total' ? 'total' : l.kind === 'memo' ? 'memo' : ''}><td>{l.label}</td><td className="num">{l.kind === 'cost' ? '−' : ''}INR {n0(l.amount)}</td><td><small>{l.note}</small></td></tr>)}
          </tbody></table>
          <p className="muted">A rider earns about INR {n0(acc.riderPerDay)} for a 16-hour open day (INR {n0(acc.riderPerHour)} an hour), street commission included; two shifts would share that day.</p>
          <p className="muted">Try it: switch on street selling, raise the delivery fee, or cut the pickers to what the capacity tab says is needed, and watch the profit line.</p>
        </> : <p className="muted">No orders yet in this window. Press Play: the accounts fill in as the day goes.</p>)}
        {tab === 'exam' && <>
          <p className="lead">The exam's question worked from its inputs. Change any input; the defaults are the exam's (Bhilai) and the note's assumptions.</p>
          <div className="form-grid">
            {FIELDS.map(([k, label, step]) => (
              <label key={k}><span>{label}</span><input type="number" step={step} value={x[k]} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setX({ ...x, [k]: v }); }} /></label>
            ))}
          </div>
          <button onClick={() => setX(EXAM_DEFAULTS)}>Back to the exam's numbers</button>
          <h3>Warehouses, land, farmers</h3>
          <table className="mini"><tbody>
            <tr><td>Population, families</td><td>{n0(r.pop)} people, {n0(r.families)} families</td></tr>
            <tr><td>One warehouse covers</td><td>circle {n1(r.circle)} km²; the hexagon inside it, so circles leave no gaps, {n1(r.hex)} km²</td></tr>
            <tr className="binding"><td>Warehouses</td><td><b>{r.warehouses}</b> (area ÷ hexagon = {n2(x.cityKm2 / r.hex)}, rounded up)</td></tr>
            <tr><td>Land to feed the urban population</td><td><b>{n0(r.landKm2)} km²</b>, {n1(r.landShare * 100)}% of 2,000 km² arable</td></tr>
            <tr><td>Farmers</td><td><b>{n0(r.farmers)}</b></td></tr>
            <tr><td>Food a day, served families</td><td>{n0(r.kgDay / 1000)} t; {n0(r.kgPerWh / 1000)} t a warehouse; {n0(r.ordersDay)} orders a warehouse</td></tr>
          </tbody></table>
          <h3>Vehicles (Daganzo: trip = 2 × 2R/3 + stops × 0.7124 ÷ √density, × road factor)</h3>
          <table className="mini"><thead><tr><th></th>{r.vehicles.map((v) => <th key={v.name}>{v.name}</th>)}</tr></thead><tbody>
            <tr><td>Orders and kg a trip</td>{r.vehicles.map((v) => <td key={v.name}>{v.ordersPerTrip} orders, {n1(v.kgPerTrip)} kg</td>)}</tr>
            <tr><td>Trip</td>{r.vehicles.map((v) => <td key={v.name}>{n1(v.tripKm)} km, {n0(v.tripMin)} min</td>)}</tr>
            <tr><td>Trips a day (at most 10, in a shift)</td>{r.vehicles.map((v) => <td key={v.name}>{v.tripsPerDay}{v.tripsPerDay < 10 ? ' — the doors limit it, not the payload' : ''}</td>)}</tr>
            <tr><td>Charges in the day</td>{r.vehicles.map((v) => <td key={v.name}>{v.charges}</td>)}</tr>
            <tr className="binding"><td>Cost per kg</td>{r.vehicles.map((v) => <td key={v.name}><b>INR {n2(v.costPerKg)}</b> (INR {n1(v.costPerOrder)} an order)</td>)}</tr>
            <tr><td>Vehicles a warehouse for half the kg</td>{r.vehicles.map((v) => <td key={v.name}>{n0(v.fleetForHalf)}</td>)}</tr>
          </tbody></table>
          <p className="muted">Cost per day = vehicle price ÷ life + upkeep + kWh × tariff + driver pay. The driver is most of it, so pooling matters more than the vehicle. A long auto round suits a subscription slot; a cart suits on-demand.</p>
          <h3>Digital side</h3>
          <table className="mini"><tbody>
            <tr><td>Orders a day</td><td>{n0(r.digital.ondemand)} on demand + {n0(r.digital.sub)} subscribed</td></tr>
            <tr><td>Peak</td><td>{n2(r.digital.peakOrdersS)} orders a second; {n0(r.digital.peakApi)} API calls a second; about {n0(r.digital.inFlight)} in flight (Little, 50 ms each)</td></tr>
            <tr><td>Storage a day</td><td>{n0(r.digital.rowsMBDay)} MB of rows; {n1(r.digital.photosGBDay)} GB of delivery photos</td></tr>
          </tbody></table>
        </>}
      </div>
    </div>
  );
}
