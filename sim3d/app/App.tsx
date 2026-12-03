import { Component, useEffect, useRef, type ReactNode } from 'react';
import { focusOn, send, setStage, showHub, showRegion, startWorker, syncView } from './client';
import { Stage } from './scene/scene';
import { useUi } from './store';
import { clock, hhmm } from './util';
import { KpiBoard } from './panels/KpiBoard';
import { LeverPanel } from './panels/LeverPanel';
import { MetricDetail } from './panels/MetricDetail';
import { CompareTable, HubSide, StoryCard } from './panels/Side';
import { Demo } from './panels/Demo';
import { CausalGraph, Credits } from './panels/Extra';
import { Sizing } from './panels/Sizing';

/** One error boundary per panel: a fault in one panel leaves the others, and the simulation, running. */
class Boundary extends Component<{ name: string; children: ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: Error) { return { err: e.message }; }
  render() {
    if (this.state.err) return <div className="panel-error"><b>{this.props.name} stopped.</b> The simulation is still running.<br /><small>{this.state.err}</small><br /><button onClick={() => this.setState({ err: null })}>Show it again</button></div>;
    return this.props.children;
  }
}

function TimeBar() {
  const { t, playing, speed, actualSpeed, jumping, view, world, hubId, set, fps, detailLevel, demo } = useUi();
  const lag = playing && actualSpeed < speed * 0.8 && speed > 1;
  return (
    <header className="timebar">
      <div className="brand"><b>Farm2Home</b> hub simulator</div>
      <div className="clock" title="India time. Day 1 of the run is Tuesday 1 December 2026; the day before is a hidden warm-up day.">{clock(t)} <small>IST</small></div>
      <div className="group">
        <button className="primary" onClick={() => send({ type: 'play', on: !playing })} aria-label={playing ? 'Pause' : 'Play'}>{playing ? 'Pause' : 'Play'}</button>
        <button onClick={() => send({ type: 'step', seconds: 60 })} title="Advance one simulated minute">Step 1 min</button>
      </div>
      <div className="group seg" role="group" aria-label="Speed">
        {[1, 10, 60, 600, 3600].map((s) => <button key={s} className={speed === s ? 'on' : ''} onClick={() => send({ type: 'speed', speed: s })} title={s === 60 ? 'One day in 24 minutes, as in the HLD' : `${s} simulated seconds a second`}>{s}×</button>)}
      </div>
      <div className="group">
        <span className="hint">Jump to</span>
        {[6, 12, 18].map((h) => <button key={h} disabled={jumping} onClick={() => send({ type: 'jump', hour: h })}>{String(h).padStart(2, '0')}:00</button>)}
      </div>
      <div className="group seg" role="group" aria-label="View">
        <button className={view === 'region' ? 'on' : ''} onClick={() => showRegion(false)}>Region</button>
        <button className={view === 'hub' ? 'on' : ''} onClick={() => showHub(hubId ?? 1)}>Inside a hub</button>
        <button className={view === 'compare' ? 'on' : ''} onClick={() => showRegion(true)}>A/B compare</button>
      </div>
      <div className="group">
        <button onClick={() => set({ demo: demo < 0 ? 0 : -1 })} className={demo >= 0 ? 'on' : ''}>Guided demo</button>
        <button onClick={() => set({ panel: 'graph' })}>Cause and effect</button>
        <button onClick={() => set({ panel: 'sizing' })} title="How many people the hubs can serve, what limits them, and the exam's sizing">Sizing</button>
        <button onClick={() => set({ panel: 'credits' })} title="About, sources and photo credits">About</button>
      </div>
      <div className="status">
        {jumping && <span className="note">Fast-forwarding…</span>}
        {lag && <span className="note" title="The engine is running as fast as this machine allows.">Running at {Math.round(actualSpeed)}×</span>}
        {detailLevel < 1 && <span className="note" title="Frames fell under 30 a second, so some detail was switched off.">Detail reduced to keep it smooth</span>}
        <span className="fps">{Math.round(fps)} fps · seed {world?.seed ?? ''}</span>
      </div>
    </header>
  );
}

function Ticker() {
  const events = useUi((s) => s.events);
  const world = useUi((s) => s.world);
  const code = (id: number) => world?.hubs.find((h) => h.id === id)?.code ?? '';
  return (
    <footer className="ticker" aria-label="Events">
      <div className="ticker-head">Events <small>the app's real event names</small></div>
      <ol>
        {events.slice(-7).reverse().map((e) => (
          <li key={e.seq}><time>{hhmm(e.t)}</time><code className={e.type === 'lever' ? 'lever' : ''}>{e.type}</code><span>{e.text}</span><small>{code(e.hubId)}</small></li>
        ))}
        {!events.length && <li><span>Press Play. Farmers start arriving at 06:00.</span></li>}
      </ol>
    </footer>
  );
}

function Viewport() {
  const host = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const { view, hubId, world, contextLost, set, demo } = useUi();
  useEffect(() => {
    if (!host.current) return;
    const stage = new Stage(host.current, {
      onHubClick: (id) => showHub(id),
      onHover: (text, x, y) => { const el = tip.current; if (!el) return; if (!text) { el.style.display = 'none'; return; } el.style.display = 'block'; el.textContent = text; el.style.left = `${x + 14}px`; el.style.top = `${y + 14}px`; },
      onFps: (fps, detailLevel) => { const u = useUi.getState(); if (Math.abs(u.fps - fps) > 2 || u.detailLevel !== detailLevel) u.set({ fps, detailLevel }); },
      onContextLost: (lost) => useUi.getState().set({ contextLost: lost }),
    });
    setStage(stage);
    return () => { setStage(null); stage.dispose(); };
  }, []);
  const hub = world?.hubs.find((h) => h.id === hubId);
  return (
    <main className="viewport">
      <div ref={host} className="canvas-host" />
      <div ref={tip} className="tooltip" role="tooltip" />
      {view === 'region' && demo < 0 && (
        <div className="legend-box">
          <b>Map</b>
          <span><i className="dot" style={{ background: '#2A8540' }} /> Hub and its H3 zone (one colour per hub)</span>
          <span><i className="dot ring" /> Busy hub: zone shrinks to 70%</span>
          <span><i className="dot" style={{ background: '#6FAE5C' }} /> Farm</span>
          <span><i className="dot" style={{ background: '#6B4E2E' }} /> Farmer bringing a lot</span>
          <span><i className="dot" style={{ background: '#C7402A' }} /> Unserved demand; dashed ring: suggested hub</span>
          <span>Cones: delivery agents. Columns: orders served.</span>
          <span className="muted">Drag to pan, scroll to zoom, right-drag to turn. Click a hub to go inside.</span>
        </div>
      )}
      {view === 'compare' && <><div className="split-label left">Baseline (same seed, no levers)</div><div className="split-label right">This run (with your levers)</div><div className="split-line" /></>}
      {view === 'hub' && hub && (
        <div className="hub-head">
          <button onClick={() => { showRegion(false); set({ level: 'region' }); syncView(); focusOn(hub.x, hub.z, 12); }}>← Back to the region</button>
          <select value={hub.id} onChange={(e) => showHub(Number(e.target.value))} aria-label="Hub">
            {world!.hubs.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
          <span className="muted">18 bins in walking order (1 is nearest the packing desk): 12 ambient, 4 chilled, 2 frozen.</span>
        </div>
      )}
      {contextLost && <div className="overlay-msg">The graphics card dropped the picture. It will come back by itself; the simulation is still running.</div>}
      <Boundary name="The side cards">
        {view === 'hub' && <HubSide />}
        {view === 'compare' && <CompareTable />}
        <StoryCard />
        <Demo />
      </Boundary>
    </main>
  );
}

export function App() {
  const { world, error, toasts, panel, detailMetric } = useUi();
  useEffect(() => { startWorker(Number(new URLSearchParams(location.search).get('seed') ?? 42) || 42); }, []);
  return (
    <div className="app">
      <Boundary name="The time bar"><TimeBar /></Boundary>
      <aside className="left"><Boundary name="The lever panel">{world && <LeverPanel />}</Boundary></aside>
      <Boundary name="The 3D view"><Viewport /></Boundary>
      <aside className="right"><Boundary name="The KPI board">{world && <KpiBoard />}</Boundary></aside>
      <Boundary name="The event ticker"><Ticker /></Boundary>
      {detailMetric !== null && <Boundary name="The metric details"><MetricDetail /></Boundary>}
      {panel === 'graph' && <Boundary name="The cause-and-effect graph"><CausalGraph /></Boundary>}
      {panel === 'credits' && <Credits />}
      {panel === 'sizing' && <Boundary name="The sizing panel"><Sizing /></Boundary>}
      <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className={t.bad ? 'toast bad' : 'toast'}>{t.text}</div>)}</div>
      {error && <div className="fatal"><b>Something went wrong in the engine.</b><pre>{error}</pre><button onClick={() => location.reload()}>Reload (same seed, same run)</button> <button onClick={() => useUi.getState().set({ error: null })}>Dismiss</button></div>}
      {!world && <div className="loading">Starting the engine and running the warm-up day…</div>}
    </div>
  );
}
