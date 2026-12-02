// The lever panel: every case of SIM_SPEC section 6 with an intensity and a duration, and every setting as a slider.
import { useState } from 'react';
import { send } from '../client';
import { useUi } from '../store';
import { hhmm } from '../util';

const GROUPS = ['Preset', 'Supply', 'Hub', 'Demand', 'Delivery', 'Planning', 'Platform'] as const;
const GROUP_NAME: Record<string, string> = { Preset: 'Presets', Supply: 'Supply side (farmers)', Hub: 'Inside the hub', Demand: 'Demand side (customers)', Delivery: 'Delivery side (agents)', Planning: 'Planning', Platform: 'Platform' };
const SLIDER_GROUPS: [string, string[]][] = [
  ['Staff', ['pickers', 'receivers', 'agents', 'pickSpeed', 'receiverSpeed']],
  ['Households (agents)', ['householdMode', 'subShare', 'churnMult', 'bassP', 'bassQ', 'hhPenetration']],
  ['Demand', ['demandMult', 'peakMult', 'newAreaMult', 'abandonRate', 'retryRate', 'cancelRate', 'requestRate']],
  ['Picking', ['walkStepS', 'scanS', 'packS', 'batchPickBacklog', 'batchSize', 'busyBacklog', 'stagingBags']],
  ['Delivery', ['poolMinOrders', 'poolMaxWaitMin', 'tripMaxOrders', 'rideKmh', 'doorMin', 'failRate', 'wrongCodeRate', 'onTimeMin', 'roadFactor']],
  ['Vehicles and fleet', ['vehicleKind', 'fleetAuto', 'fleetCart', 'fleetBike', 'bikeMaxTripKm', 'batteryHealth', 'swapMin', 'inrPerKWh', 'agentCostPerHour']],
  ['Street selling', ['streetOn', 'streetHour', 'streetHours', 'streetDaysLeft', 'streetShare', 'streetDiscount', 'streetCommission', 'streetBuyersPerStop', 'streetBuyChance']],
  ['Accounts', ['staffCostPerHour', 'hubFixedPerDay', 'paymentFeeRate', 'deliveryFeeINR', 'itPerHubDay']],
  ['Farms and intake', ['supplyMult', 'noShowRate', 'lateMeanMin', 'rejectMean', 'harvestAgeDays', 'requestMargin', 'farmAcceptRate', 'weighBaseMin', 'putawayS', 'hubCapacityKg']],
  ['Stock', ['holdMinutes', 'shrinkPerDay', 'q10', 'ambientC', 'coldRoomC', 'rescueDiscount', 'rescueBoost', 'safetyBuffer', 'countsPerDay', 'forecastBias']],
];

function CaseRow({ id }: { id: string }) {
  const { world, active, hubId, view, t } = useUi();
  const c = world!.cases.find((x) => x.id === id)!;
  const [open, setOpen] = useState(false), [intensity, setIntensity] = useState(1), [hours, setHours] = useState(c.hours);
  const on = c.parts ? c.parts.every((p) => active.some((a) => a.id === p)) : active.find((a) => a.id === id);
  const until = c.parts ? active.find((a) => a.id === c.parts![0])?.until : active.find((a) => a.id === id)?.until;
  const single = c.levers.some((l) => l.hub);
  const target = single && view === 'hub' && hubId ? hubId : undefined;
  return (
    <li className={on ? 'case on' : 'case'}>
      <button className="case-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="case-id">{c.id}</span><span className="case-name">{c.name}</span>
        {on && <span className="case-on">on until {hhmm(until ?? t)}</span>}
      </button>
      {open && (
        <div className="case-body">
          <p><b>Lever:</b> {c.lever}. {c.what}</p>
          {c.needs && <p className="muted">Needs {c.needs}.</p>}
          {!c.parts && <label>Intensity {intensity.toFixed(2)}×<input type="range" min={0.25} max={2} step={0.25} value={intensity} onChange={(e) => setIntensity(Number(e.target.value))} /></label>}
          <label>Lasts {hours >= 1 ? `${hours.toFixed(hours < 10 ? 1 : 0)} h` : `${Math.round(hours * 60)} min`}<input type="range" min={0.1} max={72} step={0.1} value={hours} onChange={(e) => setHours(Number(e.target.value))} /></label>
          {single && <p className="muted">{target ? 'Applies to the hub you are looking at.' : `Applies to ${c.levers.find((l) => l.hub)!.hub}. Open a hub first to aim it there instead.`}</p>}
          <div className="row">
            <button className="primary" onClick={() => send({ type: 'case', id, on: true, intensity, hours, hubId: target })}>{on ? 'Apply again' : 'Apply'}</button>
            {on && <button onClick={() => send({ type: 'case', id, on: false })}>Remove</button>}
          </div>
        </div>
      )}
      {!open && on && <button className="case-off" onClick={() => send({ type: 'case', id, on: false })}>Remove</button>}
    </li>
  );
}

function Slider({ k }: { k: string }) {
  const { world, metrics, hubId, view } = useUi();
  const d = world!.params[k];
  if (!d) return null;
  const scope = view === 'hub' && hubId ? hubId : null;
  const value = (scope && metrics?.hubParams[scope]?.[k]) ?? metrics?.params[k] ?? d.value;
  const shown = d.step < 0.01 ? (value * 100).toFixed(2) + '%' : Number.isInteger(d.step) && d.max === 1 ? (value ? 'on' : 'off') : `${+value.toFixed(3)}${d.unit && d.unit !== 'x' ? ' ' + d.unit : d.unit === 'x' ? '×' : ''}`;
  return (
    <label className="slider" title={d.source}>
      <span><span className={`kind ${d.kind}`}>{d.kind === 'assumption' ? 'ASSUMPTION' : d.kind === 'hld' ? 'HLD' : 'code'}</span> {d.label}</span>
      <span className="slider-row"><input type="range" min={d.min} max={d.max} step={d.step} value={value} onChange={(e) => send({ type: 'lever', key: k, value: Number(e.target.value), hubId: scope })} /><output>{shown}</output></span>
    </label>
  );
}

export function LeverPanel() {
  const { world, active, metrics, view, hubId } = useUi();
  const [sliders, setSliders] = useState(false);
  const hub = world!.hubs.find((h) => h.id === hubId);
  return (
    <div className="levers">
      <div className="kpi-head"><h2>Hinder</h2>{active.length > 0 && <button onClick={() => send({ type: 'clearAll' })}>Remove all ({active.length})</button>}</div>
      <p className="lead">Each case only changes settings. Every effect you see comes out of the rules; nothing is scripted.</p>
      {metrics && metrics.recovery.length > 0 && (
        <div className="recovery"><b>Recovery</b>{metrics.recovery.map((r, i) => <span key={i}>{r.id} {r.name}: {r.minutes === null ? 'still recovering…' : `back within 10% of baseline after ${r.minutes.toFixed(0)} min`}</span>)}</div>
      )}
      {GROUPS.map((g) => (
        <section key={g}>
          <h3>{GROUP_NAME[g]}</h3>
          <ul>{world!.cases.filter((c) => c.group === g).map((c) => <CaseRow key={c.id} id={c.id} />)}</ul>
        </section>
      ))}
      <section>
        <h3><button className="link" onClick={() => setSliders(!sliders)} aria-expanded={sliders}>{sliders ? '▾' : '▸'} Every setting as a slider</button></h3>
        {sliders && <>
          <p className="lead">{view === 'hub' && hub ? `Changes apply to ${hub.code} only.` : 'Changes apply to every hub. Open a hub to change it alone.'} Hover a name for its source. ASSUMPTION marks a value neither the code nor the documents give.</p>
          {SLIDER_GROUPS.map(([name, keys]) => <div key={name} className="slider-group"><h4>{name}</h4>{keys.map((k) => <Slider key={k} k={k} />)}</div>)}
        </>}
      </section>
    </div>
  );
}
