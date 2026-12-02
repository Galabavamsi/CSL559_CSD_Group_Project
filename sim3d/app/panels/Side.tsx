// Cards that sit over the 3D view: the hub's queues, the A/B table, and one order's story.
import { useUi } from '../store';
import { send, syncView } from '../client';
import { fmt, hhmm } from '../util';

export function HubSide() {
  const { hub, world } = useUi();
  if (!hub || !world) return null;
  const c = hub.counters;
  const info = world.hubs.find((h) => h.id === hub.id);
  if (!info) return null;
  return (
    <div className="card hubside">
      <h3>{hub.code} · {hub.status}{hub.cold ? ' · cold room down' : ''}</h3>
      <div className="counters">
        <div><b>{c.lotsOnDock}</b><span>lots on the dock</span></div>
        <div><b>{c.jobsWaiting}</b><span>orders waiting</span></div>
        <div><b>{c.picking}</b><span>being picked</span></div>
        <div><b>{c.bagsWaiting}</b><span>bags waiting</span></div>
        <div><b>{c.agentsFree}</b><span>agents free</span></div>
        <div><b>{c.holds}</b><span>carts on hold</span></div>
      </div>
      <details>
        <summary>Dock, pickers and shelves</summary>
        <h4>Dock</h4>
        {hub.dock.length ? <ul className="plain">{hub.dock.slice(0, 6).map((d, i) => <li key={i}>{d.item} {d.kg.toFixed(0)} kg · {d.weighed ? `${d.left} of ${d.units} packs to shelve` : 'waiting to be weighed'} · {d.waitedMin.toFixed(0)} min</li>)}</ul> : <p className="muted">No lots. Farmers drop 06:00–09:00.</p>}
        <h4>Pickers</h4>
        <ul className="plain">{hub.pickers.map((p) => <li key={p.id}>Picker {p.id}: {p.state === 'idle' ? 'free' : p.state === 'blocked' ? 'waiting (crate slots full or IT down)' : p.state}{p.totes ? ` · totes ${p.totes.split('').join(', ')}` : ''}{p.leaving ? ' · leaving after this walk' : ''}</li>)}{!hub.pickers.length && <li className="muted">No pickers on shift.</li>}</ul>
        <h4>Shelves</h4>
        <ul className="plain shelves">{hub.bins.map((b, i) => ({ b, i })).filter(({ b }) => b.items.length).map(({ b, i }) => (
          <li key={i}><code>{info.bins[i].code}</code> {b.items.slice(0, 3).map((it) => `${it.item} ${it.units} (${it.daysLeft} d left)`).join(', ')}</li>
        ))}</ul>
      </details>
      <div className="swatches"><span><i style={{ background: '#6FAE5C' }} /> stock</span><span><i style={{ background: '#E8A317' }} /> near use-by</span><span><i style={{ background: '#C7402A' }} /> last day: rescue price</span><span><i style={{ background: '#5B9BD5' }} /> chilled</span><span><i style={{ background: '#8E7CC3' }} /> frozen</span></div>
    </div>
  );
}

export function CompareTable() {
  const { world, metrics } = useUi();
  if (!world || !metrics) return null;
  const rows = world.metrics.map((m, k) => ({ m, a: metrics.base[k], b: metrics.live[k] }))
    .filter((r) => !Number.isNaN(r.a) && !Number.isNaN(r.b) && Math.abs(r.a - r.b) > 1e-9)
    .map((r) => ({ ...r, rel: Math.abs(r.b - r.a) / Math.max(Math.abs(r.a), Math.abs(r.b), 1e-9) }))
    .sort((x, y) => y.rel - x.rel).slice(0, 18);
  return (
    <div className="card compare">
      <h3>A/B summary: what differs from the baseline</h3>
      {rows.length ? (
        <table className="mini"><thead><tr><th>Metric</th><th>Baseline</th><th>This run</th><th>Change</th></tr></thead>
          <tbody>{rows.map(({ m, a, b }) => {
            const worse = m.better === 'none' ? null : m.better === 'up' ? b < a : b > a;
            return <tr key={m.id}><td>{m.name}</td><td>{fmt(a, m.unit)}</td><td>{fmt(b, m.unit)}</td><td className={worse === null ? '' : worse ? 'worse' : 'better'}>{a !== 0 ? `${b > a ? '+' : ''}${(((b - a) / Math.abs(a)) * 100).toFixed(0)}%` : 'new'} {worse === null ? '' : worse ? 'worse' : 'better'}</td></tr>;
          })}</tbody></table>
      ) : <p className="muted">The two runs are identical so far: same seed, no levers. Apply a case on the left and the differences appear here.</p>}
    </div>
  );
}

export function StoryCard() {
  const { story, follow, set } = useUi();
  if (follow === undefined) return null;
  return (
    <div className="card story">
      <h3>One order, end to end {story ? `· ${story.id} at ${story.hub}` : ''}</h3>
      {story ? <>
        <p className="muted">{story.lines.join(' · ')}{story.farm ? ` · grown at ${story.farm}` : ''}</p>
        <ol className="steps">{story.steps.map((s: any, i: number) => <li key={i}><time>{s.label === 'harvested' ? 'day ' + Math.floor(s.t / 86400) : hhmm(s.t)}</time>{s.label}</li>)}</ol>
        <p>Now: <b>{story.status.replaceAll('_', ' ')}</b></p>
      </> : <p className="muted">Waiting for the next order to be paid…</p>}
      <div className="row"><button onClick={() => { set({ follow: null }); syncView(); }}>Follow the next order</button><button onClick={() => { set({ follow: undefined }); syncView(); }}>Close</button></div>
    </div>
  );
}
export const startFollow = () => { const u = useUi.getState(); u.set({ follow: null }); send({ type: 'view', level: u.level, hubId: u.view === 'hub' ? u.hubId : null, compare: u.view === 'compare', followOrder: null }); };
