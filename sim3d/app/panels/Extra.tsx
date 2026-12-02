// The cause-and-effect panel (SIM_SPEC section 5) and the About / credits screen.
import { useUi } from '../store';
import { EDGES, LOOPS } from '../../engine/metrics/causal';
import credits from '../assets/produce/credits.json';
import { fmt } from '../util';

const photos = import.meta.glob('../assets/produce/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const photoUrl = (file: string) => photos[`../assets/produce/${file}`];

export function CausalGraph() {
  const { world, metrics, set } = useUi();
  if (!world) return null;
  const idx = new Map(world.metrics.map((m, i) => [m.id, i]));
  const moved = (node: string): number => {
    if (!metrics) return 0;
    if (node.startsWith('p:')) {
      const k = node.slice(2), d = world.params[k];
      const hubVals = Object.values(metrics.hubParams).filter((p) => k in p).map((p) => p[k]);
      const v = hubVals.length ? hubVals[0] : metrics.params[k];
      return Math.abs(v - d.value) / Math.max(Math.abs(d.value), d.step || 1e-9);
    }
    const k = idx.get(node)!, x = metrics.live[k], y = metrics.base[k];
    return Number.isNaN(x) || Number.isNaN(y) ? 0 : Math.abs(x - y) / Math.max(Math.abs(y), Math.abs(x) * 0.5, 1e-9);
  };
  const name = (node: string) => (node.startsWith('p:') ? world.params[node.slice(2)].label : world.metrics[idx.get(node)!].name);
  const val = (node: string) => { if (!metrics) return ''; if (node.startsWith('p:')) return ''; const k = idx.get(node)!; return fmt(metrics.live[k], world.metrics[k].unit); };
  const hot = EDGES.map((e) => ({ e, m: Math.min(moved(e.from), 9) * Math.min(1, moved(e.to) * 4 + 0.15) })).sort((a, b) => b.m - a.m);
  const lit = hot.filter((h) => h.m > 0.03);
  return (
    <div className="drawer wide" role="dialog" aria-label="Cause and effect">
      <div className="drawer-head"><div><small>SIM_SPEC section 5</small><h2>Cause and effect</h2></div><button onClick={() => set({ panel: 'none' })}>Close</button></div>
      <div className="drawer-body">
        <p className="lead">This graph explains; it does not drive anything. A link lights up when both of its ends have moved away from the baseline twin (the same seed with no levers).</p>
        <h3>Links that are live now</h3>
        {lit.length ? <ul className="links">{lit.slice(0, 24).map(({ e, m }, i) => (
          <li key={i} style={{ borderLeftWidth: 2 + Math.min(6, m * 6) }}>
            <b>{name(e.from)}</b> <span className="sign">{e.sign === '+' ? 'raises' : 'lowers'}</span> <b>{name(e.to)}</b> {val(e.to) && <em>now {val(e.to)}</em>}
            <small>{e.why} · shows after: {e.delay}</small>
          </li>))}</ul> : <p className="muted">Nothing has moved from the baseline. Apply a case, or press "Stress this metric" on a tile, and watch the effect spread here.</p>}
        <h3>Feedback loops to point out</h3>
        <ul className="links">{LOOPS.map((l) => { const heat = Math.max(...l.path.map(moved)); return <li key={l.name} style={{ borderLeftWidth: 2 + Math.min(6, heat * 6) }} className={heat > 0.05 ? '' : 'quiet'}><b>{l.name}</b><small>{l.text}</small></li>; })}</ul>
        <details><summary>All {EDGES.length} links</summary><table className="mini"><thead><tr><th>From</th><th></th><th>To</th><th>After</th><th>Mechanism</th></tr></thead><tbody>
          {EDGES.map((e, i) => <tr key={i}><td>{name(e.from)}</td><td>{e.sign}</td><td>{name(e.to)}</td><td>{e.delay}</td><td>{e.why}</td></tr>)}</tbody></table></details>
      </div>
    </div>
  );
}

export function Credits() {
  const { set, world } = useUi();
  const used = new Set(world?.skus.map((s) => s.photo));
  return (
    <div className="drawer wide" role="dialog" aria-label="About">
      <div className="drawer-head"><div><small>CSL559 Computer System Design, IIT Bhilai</small><h2>About this simulator</h2></div><button onClick={() => set({ panel: 'none' })}>Close</button></div>
      <div className="drawer-body">
        <p>A working model of the JustInTimeFarm2Home hub network in Durg, Bhilai and Raipur. Every rule is ported from the team's code, with its file and line, or taken from the HLD with its page. Values that neither gives are marked <b>ASSUMPTION</b> and have a slider. The same seed and the same levers always give the same run.</p>
        <ul className="plain">
          <li><b>In the app's code:</b> holds, FEFO picking, batch picking, the busy rule, pooling, routing, door codes, intake, expiry, rescue price, zones, network planning.</li>
          <li><b>Design, not yet in the app</b> (simulated and labelled): hubs asking farms for stock, the hub's half of a failed delivery, agents' movement, travel times.</li>
          <li><b>Schedules added here:</b> the forecast and the requests to farms run nightly at 21:00; counts run at 14:00. In the app these happen only when a manager asks.</li>
          <li><b>Run start:</b> day 1 is Tuesday 1 December 2026, after one hidden warm-up day and 60 days of generated sales history.</li>
          <li><b>Not yet built here:</b> packaged goods from the mother hub (case C25) and live mode.</li>
        </ul>
        <h3>Produce photos</h3>
        <p className="muted">From the phone app (mobile/assets/produce in the team repository), with their credits.</p>
        <div className="credits">{(credits as any[]).filter((c) => used.has(c.file)).map((c) => (
          <figure key={c.file}><img src={photoUrl(c.file)} alt={c.file.replace('.jpg', '')} loading="lazy" /><figcaption><b>{c.file.replace('.jpg', '').replace('-', ' ')}</b><br />{c.author}, {c.licence}<br /><small>{c.source}</small></figcaption></figure>
        ))}</div>
      </div>
    </div>
  );
}
