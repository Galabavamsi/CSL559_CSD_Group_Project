// The 3D views, in plain three.js. Everything drawn here comes from the worker's pictures of the engine; this file
// decides nothing about behaviour. Many similar things (hexes, farms, vehicles, agents, bags) are instanced.
// Map units are kilometres: x east, z south (SIM_SPEC 7.6). The hub view is in metres.
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { cellToBoundary, cellToLatLng } from 'h3-js';
import { project } from '../../engine/geo/distance';
import type { HubInfo, HubSnap, RegionSnap, StaticWorld, ZoneCells } from '../../engine/snapshot';
import { C, ZONE_COLOUR, hubColour } from '../theme';

const col = (hex: string) => new THREE.Color(hex);
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), TMP = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

function label(text: string, cls: string): CSS2DObject {
  const el = document.createElement('div');
  el.className = cls; el.textContent = text;
  return new CSS2DObject(el);
}
function setInstance(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rotY = 0): void {
  Q.setFromAxisAngle(UP, rotY); V.set(x, y, z); S.set(sx, sy, sz);
  M4.compose(V, Q, S); mesh.setMatrixAt(i, M4);
}
function hexShape(cell: string, y: number, out: number[]): void {
  const b = cellToBoundary(cell).map(([lat, lng]) => project(lat, lng));
  for (let i = 1; i + 1 < b.length; i++) out.push(b[0].x, y, b[0].z, b[i + 1].x, y, b[i + 1].z, b[i].x, y, b[i].z);
}

// ============================================================================ the region
export class RegionView {
  scene = new THREE.Scene();
  private hubMeshes = new Map<number, { group: THREE.Group; body: THREE.Mesh; ring: THREE.Mesh; label: CSS2DObject; info: HubInfo }>();
  private zoneMesh: THREE.Mesh | null = null;
  private zoneCells: ZoneCells | null = null;
  private heatMesh: THREE.Mesh | null = null;
  private columns: THREE.InstancedMesh;
  private movers: THREE.InstancedMesh; private agents: THREE.InstancedMesh; private stops: THREE.InstancedMesh; private pulses: THREE.InstancedMesh;
  private routes: THREE.LineSegments; private routePos = new Float32Array(4096 * 6); private routeCol = new Float32Array(4096 * 6);
  private homes: THREE.Points | null = null;
  private pulseList: { x: number; z: number; hx: number; hz: number; born: number; colour: string }[] = [];
  private rings: THREE.Group = new THREE.Group();
  private statusKey = '';
  farmsMesh: THREE.InstancedMesh;
  labels = new THREE.Group();
  detail = 1;                       // lowered automatically when frames drop

  constructor(private world: StaticWorld, private withLabels: boolean) {
    const sc = this.scene;
    sc.background = col(C.paper);
    sc.add(new THREE.HemisphereLight(0xffffff, 0xd8cfc0, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-30, 60, 20); sc.add(sun);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 200), new THREE.MeshLambertMaterial({ color: col(C.ground) }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; sc.add(ground);
    for (const c of world.cities) {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(c.radiusKm, 64), new THREE.MeshLambertMaterial({ color: col(C.city) }));
      disc.rotation.x = -Math.PI / 2; disc.position.set(c.x, 0, c.z); sc.add(disc);
      if (withLabels) { const l = label(c.name, 'lbl lbl-city'); l.position.set(c.x, 0, c.z + c.radiusKm * 0.82); this.labels.add(l); }
    }
    // NH-53: a flat ribbon through the city centres
    const pts = world.nh53.map((p) => new THREE.Vector3(p.x, 0.02, p.z));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.2);
    const road: number[] = [], samples = curve.getPoints(120), half = 0.14;
    for (let i = 0; i + 1 < samples.length; i++) {
      const a = samples[i], b = samples[i + 1], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1, nx = (-dz / len) * half, nz = (dx / len) * half;
      road.push(a.x + nx, 0.02, a.z + nz, b.x + nx, 0.02, b.z + nz, a.x - nx, 0.02, a.z - nz, b.x + nx, 0.02, b.z + nz, b.x - nx, 0.02, b.z - nz, a.x - nx, 0.02, a.z - nz);
    }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(road, 3)); rg.computeVertexNormals();
    sc.add(new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: col(C.road), side: THREE.DoubleSide })));
    if (withLabels) { const l = label('NH-53', 'lbl lbl-road'); const mid = samples[52]; l.position.set(mid.x, 0, mid.z + 0.9); this.labels.add(l); }
    // farms
    const cone = new THREE.ConeGeometry(0.32, 0.55, 5);
    this.farmsMesh = new THREE.InstancedMesh(cone, new THREE.MeshLambertMaterial({ color: 0xffffff }), world.farms.length);
    world.farms.forEach((f, i) => { setInstance(this.farmsMesh, i, f.x, 0.27, f.z, 1, 1, 1); this.farmsMesh.setColorAt(i, col(f.demo ? '#1E6B31' : '#6FAE5C')); });
    sc.add(this.farmsMesh);
    // mother hub
    const mh = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.5, 0.8), new THREE.MeshLambertMaterial({ color: col('#6B6257') }));
    mh.position.set(world.mother.x, 0.25, world.mother.z); sc.add(mh);
    if (withLabels) { const l = label('Mother hub (packaged goods)', 'lbl lbl-small'); l.position.set(world.mother.x, 0.9, world.mother.z); this.labels.add(l); }
    // instanced layers
    const lam = () => new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.columns = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.09, 1, 6), lam(), 4000); this.columns.count = 0; sc.add(this.columns);
    this.movers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.26, 0.26), lam(), 512); this.movers.count = 0; sc.add(this.movers);
    this.agents = new THREE.InstancedMesh(new THREE.ConeGeometry(0.13, 0.42, 8), lam(), 512); this.agents.count = 0; sc.add(this.agents);
    this.stops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), lam(), 1024); this.stops.count = 0; sc.add(this.stops);
    this.pulses = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), 300); this.pulses.count = 0; sc.add(this.pulses);
    // each trip's planned round, from the agent through the stops still to make and back to the hub
    const routeGeo = new THREE.BufferGeometry();
    routeGeo.setAttribute('position', new THREE.BufferAttribute(this.routePos, 3).setUsage(THREE.DynamicDrawUsage));
    routeGeo.setAttribute('color', new THREE.BufferAttribute(this.routeCol, 3).setUsage(THREE.DynamicDrawUsage));
    routeGeo.setDrawRange(0, 0);
    this.routes = new THREE.LineSegments(routeGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55 })); this.routes.frustumCulled = false; sc.add(this.routes);
    sc.add(this.rings); sc.add(this.labels);
    this.setHubs(world.hubs);
  }

  setHubs(hubs: HubInfo[]): void {
    for (const h of hubs) {
      if (this.hubMeshes.has(h.id)) continue;
      const group = new THREE.Group(); group.position.set(h.x, 0, h.z);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.66), new THREE.MeshLambertMaterial({ color: col(hubColour(h.id)) }));
      body.position.y = 0.25; body.userData.hubId = h.id;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.68, 0.3, 4), new THREE.MeshLambertMaterial({ color: col('#FFFCF7') }));
      roof.position.y = 0.65; roof.rotation.y = Math.PI / 4; roof.scale.set(1, 1, 0.75);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 40), new THREE.MeshBasicMaterial({ color: col(C.mango), side: THREE.DoubleSide, transparent: true }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = false;
      group.add(body, roof, ring);
      const l = label(h.code, 'lbl lbl-hub'); l.position.set(0, 1.5, 0); l.center.set(0.5, 1);
      if (this.withLabels) group.add(l);
      this.scene.add(group);
      this.hubMeshes.set(h.id, { group, body, ring, label: l, info: h });
    }
  }
  hubBodies(): THREE.Object3D[] { return [...this.hubMeshes.values()].map((h) => h.body); }

  /** Delivery zones: the real H3 resolution-9 cell outlines, coloured by the hub that owns each cell. */
  setZones(z: ZoneCells): void {
    this.zoneCells = z; this.statusKey = '';
    if (this.zoneMesh) { this.scene.remove(this.zoneMesh); this.zoneMesh.geometry.dispose(); }
    const pos: number[] = [];
    for (const cell of z.cells) hexShape(cell, 0.035, pos);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
    this.zoneMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
    this.scene.add(this.zoneMesh);
  }
  private paintZones(snap: RegionSnap): void {
    const z = this.zoneCells; if (!z || !this.zoneMesh) return;
    const key = snap.hubs.map((h) => h.status[0]).join('') + z.version;
    if (key === this.statusKey) return;
    this.statusKey = key;
    const status = new Map(snap.hubs.map((h) => [h.id, h.status]));
    const attr = this.zoneMesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const grey = col('#B8B0A2'), paper = col(C.ground);
    let v = 0;
    z.cells.forEach((_cell, i) => {
      const hubId = z.hubIds[i], st = status.get(hubId), info = this.hubMeshes.get(hubId)?.info;
      TMP.set(hubColour(hubId));
      // a busy hub serves only cells within 0.7 of its radius (app/config.py:213): the rest fade out
      if (st === 'closed') TMP.copy(grey); else if (st === 'busy' && info && z.km[i] > info.radiusKm * 0.7) TMP.copy(paper).lerp(grey, 0.5);
      const n = cellToBoundaryCount(z.cells[i]);
      for (let k = 0; k < (n - 2) * 3; k++) { attr.setXYZ(v++, TMP.r, TMP.g, TMP.b); }
    });
    attr.needsUpdate = true;
  }

  /** Unserved demand as a heat layer, demand served as columns, and the planner's suggested sites as rings. */
  /** Household mode: every household that uses us, as a dot from red (unhappy) to green (happy); subscribers are
   *  a little larger. */
  setHouseholds(dots: Float32Array): void {
    if (this.homes) { this.scene.remove(this.homes); this.homes.geometry.dispose(); this.homes = null; }
    if (!dots.length) return;
    const n = dots.length / 4, pos = new Float32Array(n * 3), colour = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = dots[i * 4]; pos[i * 3 + 1] = 0.05; pos[i * 3 + 2] = dots[i * 4 + 1];
      TMP.set(C.tomato).lerp(col('#2A8540'), Math.max(0, Math.min(1, (dots[i * 4 + 2] - 0.4) / 0.5)));
      colour[i * 3] = TMP.r; colour[i * 3 + 1] = TMP.g; colour[i * 3 + 2] = TMP.b;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    this.homes = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.09, vertexColors: true, transparent: true, opacity: 0.8 }));
    this.scene.add(this.homes);
  }

  setHeat(cells: string[], weight: Float32Array, sites: { x: number; z: number; radiusKm: number; gain: number }[], orderCells: string[], orderCount: Float32Array, onOpen?: (i: number) => void): void {
    if (this.heatMesh) { this.scene.remove(this.heatMesh); this.heatMesh.geometry.dispose(); this.heatMesh = null; }
    if (cells.length) {
      const pos: number[] = [], colour: number[] = [];
      let max = 1; for (const w of weight) max = Math.max(max, w);
      cells.forEach((cell, i) => {
        const before = pos.length; hexShape(cell, 0.06, pos);
        TMP.set('#F6C9BE').lerp(col(C.tomato), Math.min(1, Math.sqrt(weight[i] / max)));
        for (let k = before; k < pos.length; k += 3) colour.push(TMP.r, TMP.g, TMP.b);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
      this.heatMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
      this.scene.add(this.heatMesh);
    }
    const n = Math.min(orderCells.length, 4000);
    for (let i = 0; i < n; i++) {
      const [lat, lng] = cellToLatLng(orderCells[i]); const p = project(lat, lng);
      const h = Math.min(1.6, 0.05 + orderCount[i] * 0.05);
      setInstance(this.columns, i, p.x, h / 2 + 0.04, p.z, 1, h, 1);
      const owner = this.zoneCells ? this.zoneCells.hubIds[this.zoneCells.cells.indexOf(orderCells[i])] : 0;
      this.columns.setColorAt(i, TMP.set(owner ? hubColour(owner) : '#888888').multiplyScalar(0.8));
    }
    this.columns.count = this.detail < 0.6 ? 0 : n; this.columns.instanceMatrix.needsUpdate = true; if (this.columns.instanceColor) this.columns.instanceColor.needsUpdate = true;
    // suggested sites: dashed rings of the new hub's radius
    for (const c of [...this.rings.children]) { this.rings.remove(c); (c as any).geometry?.dispose?.(); }
    sites.forEach((s, i) => {
      if (s.gain < 15) return;                                    // a handful of stray misses is not a case for a hub
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 72; k++) pts.push(new THREE.Vector3(s.x + Math.cos((k / 72) * 2 * Math.PI) * s.radiusKm, 0.08, s.z + Math.sin((k / 72) * 2 * Math.PI) * s.radiusKm));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: col(C.tomato), dashSize: 0.35, gapSize: 0.25 }));
      line.computeLineDistances(); this.rings.add(line);
      if (this.withLabels && onOpen) {
        const el = document.createElement('button');
        el.className = 'lbl lbl-site'; el.textContent = `Suggested hub: +${Math.round(s.gain)} demand`; el.title = 'The planner\'s greedy choice (misses + 5 x requests). Click to open a hub here.';
        el.onclick = () => onOpen(i);
        const o = new CSS2DObject(el); o.position.set(s.x, 0.3, s.z); this.rings.add(o);
      }
    });
  }

  addPulses(p: Float32Array, now: number): void {
    for (let i = 0; i < p.length; i += 4) {
      const hub = this.hubMeshes.get(p[i + 2]); if (!hub) continue;
      this.pulseList.push({ x: p[i], z: p[i + 1], hx: hub.info.x, hz: hub.info.z, born: now, colour: hubColour(p[i + 2]) });
    }
    if (this.pulseList.length > 300) this.pulseList.splice(0, this.pulseList.length - 300);
  }

  /** Draw one frame of the moving things at simulated time `t`; `now` is wall-clock seconds, for the order pulses. */
  update(snap: RegionSnap, t: number, now: number): void {
    this.paintZones(snap);
    for (const h of snap.hubs) {
      const m = this.hubMeshes.get(h.id); if (!m) continue;
      const mat = m.body.material as THREE.MeshLambertMaterial;
      mat.color.set(h.status === 'closed' ? '#8A8478' : hubColour(h.id));
      m.ring.visible = h.status === 'busy';
      if (m.ring.visible) (m.ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.45 * Math.sin(now * 5);
      const txt = `${m.info.code}${h.status === 'busy' ? ' BUSY' : h.status === 'closed' ? ' CLOSED' : ''}${h.cold ? ' · cold room down' : ''}\n${h.backlog} to pack · ${h.bags} bags${h.dock ? ` · ${h.dock} lots` : ''}${h.charging ? ` · ${h.charging} charging` : ''}`;
      if (m.label.element.textContent !== txt) { m.label.element.textContent = txt; m.label.element.dataset.status = h.status; }
    }
    // farmers and trucks
    let n = 0; const mv = snap.movers;
    for (let i = 0; i < mv.length && n < 512; i += 8) {
      const k = (t - mv[i + 4]) / Math.max(1e-6, mv[i + 5] - mv[i + 4]);
      if (k < 0 || k > 1) continue;
      const x = mv[i] + (mv[i + 2] - mv[i]) * k, z = mv[i + 1] + (mv[i + 3] - mv[i + 1]) * k;
      setInstance(this.movers, n, x, 0.16, z, 1, 1, 1, -Math.atan2(mv[i + 3] - mv[i + 1], mv[i + 2] - mv[i]));
      this.movers.setColorAt(n, TMP.set(mv[i + 6] === 0 ? '#6B4E2E' : '#4A5568')); n++;
    }
    this.movers.count = n; this.movers.instanceMatrix.needsUpdate = true; if (this.movers.instanceColor) this.movers.instanceColor.needsUpdate = true;
    // delivery agents
    n = 0; const ag = snap.agents;
    const at = new Map<number, [number, number]>();                // where each trip's agent is now
    for (let i = 0; i < ag.length && n < 512; i += 10) {
      const k = Math.min(1, Math.max(0, (t - ag[i + 4]) / Math.max(1e-6, ag[i + 5] - ag[i + 4])));
      const x = ag[i] + (ag[i + 2] - ag[i]) * k, z = ag[i + 1] + (ag[i + 3] - ag[i + 1]) * k;
      at.set(ag[i + 8], [x, z]);
      // the vehicle's size shows its kind: e-scooter, battery cart (wider), electric auto (largest), bicycle (thin)
      const v = ag[i + 9], w = v === 2 ? 1.9 : v === 1 ? 1.35 : v === 3 ? 0.7 : 1, hgt = v === 2 ? 1.25 : v === 1 ? 0.9 : v === 3 ? 0.8 : 1;
      setInstance(this.agents, n, x, 0.24 * hgt, z, w, hgt, w);
      this.agents.setColorAt(n, TMP.set(ag[i + 6] === 4 ? '#7B4BA8' : ag[i + 6] === 2 ? C.mango : hubColour(ag[i + 7])).offsetHSL(0, 0, ag[i + 6] === 3 ? 0.18 : 0)); n++;
    }
    this.agents.count = n; this.agents.instanceMatrix.needsUpdate = true; if (this.agents.instanceColor) this.agents.instanceColor.needsUpdate = true;
    n = 0; const st = snap.stops;
    if (this.detail > 0.6) for (let i = 0; i < st.length && n < 1024; i += 4) { setInstance(this.stops, n, st[i], 0.1, st[i + 1], 1, 1, 1); this.stops.setColorAt(n, TMP.set(hubColour(st[i + 2]))); n++; }
    this.stops.count = n; this.stops.instanceMatrix.needsUpdate = true; if (this.stops.instanceColor) this.stops.instanceColor.needsUpdate = true;
    // routes: agent -> remaining stops in order -> hub, one line per trip in its hub's colour
    let seg = 0;
    const put = (x0: number, z0: number, x1: number, z1: number, c: THREE.Color) => {
      if (seg >= 4096) return;
      this.routePos.set([x0, 0.06, z0, x1, 0.06, z1], seg * 6); this.routeCol.set([c.r, c.g, c.b, c.r, c.g, c.b], seg * 6); seg++;
    };
    if (this.detail > 0.6) {
      let i = 0;
      while (i < st.length) {
        const trip = st[i + 3], hubId = st[i + 2], hub = this.hubMeshes.get(hubId);
        const start = at.get(trip), c = TMP.set(hubColour(hubId)).clone();
        let px = start ? start[0] : hub?.info.x ?? st[i], pz = start ? start[1] : hub?.info.z ?? st[i + 1];
        for (; i < st.length && st[i + 3] === trip; i += 4) { put(px, pz, st[i], st[i + 1], c); px = st[i]; pz = st[i + 1]; }
        if (hub) put(px, pz, hub.info.x, hub.info.z, c);
      }
    }
    this.routes.geometry.setDrawRange(0, seg * 2);
    (this.routes.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.routes.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    // order pulses: a dot runs from the customer to the hub
    n = 0;
    this.pulseList = this.pulseList.filter((p) => now - p.born < 1.4);
    for (const p of this.pulseList) {
      const k = (now - p.born) / 1.4, e = 1 - (1 - k) * (1 - k);
      setInstance(this.pulses, n, p.x + (p.hx - p.x) * e, 0.15 + Math.sin(k * Math.PI) * 0.6, p.z + (p.hz - p.z) * e, 1, 1, 1);
      this.pulses.setColorAt(n, TMP.set(p.colour)); n++;
    }
    this.pulses.count = this.detail < 0.4 ? 0 : n; this.pulses.instanceMatrix.needsUpdate = true; if (this.pulses.instanceColor) this.pulses.instanceColor.needsUpdate = true;
  }
}
const boundaryCount = new Map<string, number>();
function cellToBoundaryCount(cell: string): number { let n = boundaryCount.get(cell); if (n === undefined) boundaryCount.set(cell, (n = cellToBoundary(cell).length)); return n; }

// ============================================================================ inside one hub
const BIN_X = (seq: number) => 2.2 + Math.ceil(seq / 2) * 1.9;        // bins sit in pairs either side of one aisle
const BIN_Z = (seq: number) => (seq % 2 === 1 ? -2.1 : 2.1);
const TOTE = ['#C7402A', '#2F6DB5', '#2A8540', '#7B4BA8', '#B5651D', '#0F8B8D'];

export class HubView {
  scene = new THREE.Scene();
  private fills: THREE.Mesh[] = []; private binLabels: CSS2DObject[] = [];
  private pickers: THREE.InstancedMesh; private totes: THREE.InstancedMesh; private receivers: THREE.InstancedMesh;
  private lots: THREE.InstancedMesh; private bags: THREE.InstancedMesh; private agents: THREE.InstancedMesh;
  private lDock: CSS2DObject; private lQueue: CSS2DObject; private lBags: CSS2DObject; private lDesk: CSS2DObject; private lCold: CSS2DObject;
  private coldRoom: THREE.Mesh;
  center = new THREE.Vector3(10, 0, 0);

  constructor(private info: HubInfo) {
    const sc = this.scene;
    sc.background = col('#F6F1E7');
    sc.add(new THREE.HemisphereLight(0xffffff, 0xcfc6b6, 2.3));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(6, 20, 12); sc.add(sun);
    const lam = (c: string, o = 1) => new THREE.MeshLambertMaterial({ color: col(c), transparent: o < 1, opacity: o });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(34, 20), lam('#E9E2D3')); floor.rotation.x = -Math.PI / 2; floor.position.set(9, 0, 1.5); sc.add(floor);
    const aisle = new THREE.Mesh(new THREE.PlaneGeometry(20, 1.6), lam('#DCD3C1')); aisle.rotation.x = -Math.PI / 2; aisle.position.set(10.5, 0.01, 0); sc.add(aisle);
    // packing desk, nearest walk_seq 1
    const desk = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 2.6), lam('#B79B6E')); desk.position.set(1.2, 0.45, 0); sc.add(desk);
    this.lDesk = label('Packing desk', 'lbl lbl-station'); this.lDesk.position.set(1.2, 2.3, 0); sc.add(this.lDesk);
    // the 18 bins in walking order (app/modules/serviceability/service.py:107-119)
    for (const b of info.bins) {
      const x = BIN_X(b.walkSeq), z = BIN_Z(b.walkSeq) * 1.0;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.4, 1.1), new THREE.MeshLambertMaterial({ color: col(ZONE_COLOUR[b.zone]), transparent: true, opacity: 0.22 }));
      frame.position.set(x, 1.2, z * 1.25); sc.add(frame);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(frame.geometry), new THREE.LineBasicMaterial({ color: col(ZONE_COLOUR[b.zone]) }));
      edges.position.copy(frame.position); sc.add(edges);
      const fill = new THREE.Mesh(new THREE.BoxGeometry(1.34, 1, 0.94), lam('#7FB069')); fill.position.set(x, 0, z * 1.25); sc.add(fill); this.fills.push(fill);
      const l = label(b.code, 'lbl lbl-bin'); l.position.set(x, 2.75, z * 1.25); sc.add(l); this.binLabels.push(l);
    }
    // the cold room around the chilled bins (walk_seq 13-16) and the freezer (17-18)
    this.coldRoom = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3, 7.4), lam(C.cold, 0.1)); this.coldRoom.position.set((BIN_X(13) + BIN_X(16)) / 2, 1.5, 0); sc.add(this.coldRoom);
    this.lCold = label('Cold room (chilled)', 'lbl lbl-station'); this.lCold.position.set((BIN_X(13) + BIN_X(16)) / 2, 3.6, -3.2); sc.add(this.lCold);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(2.1, 3, 7.4), lam(C.frozen, 0.1)); fr.position.set(BIN_X(17), 1.5, 0); sc.add(fr);
    const lf = label('Freezer', 'lbl lbl-station'); lf.position.set(BIN_X(17), 3.6, -3.2); sc.add(lf);
    // the dock: scale and grading table
    const dock = new THREE.Mesh(new THREE.PlaneGeometry(14, 4.2), lam('#D5CCB9')); dock.rotation.x = -Math.PI / 2; dock.position.set(10, 0.012, 8.2); sc.add(dock);
    const scale = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.25, 1.3), lam('#6B6257')); scale.position.set(5, 0.13, 7.4); sc.add(scale);
    const table = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.85, 1.1), lam('#B79B6E')); table.position.set(7.6, 0.43, 7.4); sc.add(table);
    this.lDock = label('Dock', 'lbl lbl-station'); this.lDock.position.set(10, 2.4, 9.4); sc.add(this.lDock);
    // crate slots S-01...: staging shelves for packed bags
    const rack = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.1, 3.6), lam('#CFC5B0')); rack.position.set(-3.4, 0.05, -4.6); sc.add(rack);
    this.lBags = label('Crate slots', 'lbl lbl-station'); this.lBags.position.set(-3.4, 2.2, -4.6); sc.add(this.lBags);
    this.lQueue = label('Orders', 'lbl lbl-station'); this.lQueue.position.set(-0.6, 2.4, 3.6); sc.add(this.lQueue);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.6, 3), lam('#8A8478')); door.position.set(-7.6, 1.3, -1); sc.add(door);
    const inst = (g: THREE.BufferGeometry, n: number) => { const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0xffffff }), n); m.count = 0; sc.add(m); return m; };
    this.pickers = inst(new THREE.CapsuleGeometry(0.28, 0.9, 4, 10), 12);
    this.totes = inst(new THREE.BoxGeometry(0.34, 0.26, 0.34), 40);
    this.receivers = inst(new THREE.CapsuleGeometry(0.28, 0.9, 4, 10), 8);
    this.lots = inst(new THREE.BoxGeometry(0.7, 0.5, 0.7), 60);
    this.bags = inst(new THREE.BoxGeometry(0.42, 0.5, 0.3), 80);
    this.agents = inst(new THREE.CapsuleGeometry(0.26, 0.85, 4, 10), 16);
  }

  update(h: HubSnap, t: number): void {
    h.bins.forEach((b, i) => {
      const f = this.fills[i]; if (!f) return;
      const k = Math.min(1, b.units / b.cap), height = Math.max(0.02, 2.2 * k);
      f.scale.y = height; f.position.y = 0.1 + height / 2; f.visible = b.units > 0;
      // tint: units at the rescue price (last day) tomato, near expiry mango, otherwise green
      const mat = f.material as THREE.MeshLambertMaterial;
      mat.color.set(b.rescue > b.units * 0.3 ? C.tomato : b.near > b.units * 0.3 ? C.mango : '#6FAE5C');
      const txt = `${this.info.bins[i].code}\n${b.units}/${b.cap}`;
      if (this.binLabels[i].element.textContent !== txt) this.binLabels[i].element.textContent = txt;
    });
    (this.coldRoom.material as THREE.MeshLambertMaterial).color.set(h.cold ? C.tomato : C.cold);
    (this.coldRoom.material as THREE.MeshLambertMaterial).opacity = h.cold ? 0.28 : 0.1;
    this.lCold.element.textContent = h.cold ? `Cold room DOWN: chilled stock ageing ${h.coldAging}× at room temperature` : `Cold room (chilled) ${h.coldRoomC} °C`;
    // pickers walk the aisle in walk_seq order; their totes ride with them
    let n = 0, tn = 0;
    for (const p of h.pickers) {
      const k = p.t1 > p.t0 ? Math.min(1, Math.max(0, (t - p.t0) / (p.t1 - p.t0))) : 1;
      const moving = p.state === 'walking' || p.state === 'claiming';
      const seq = moving ? p.fromSeq + (p.toSeq - p.fromSeq) * k : p.toSeq;
      const idle = p.state === 'idle';
      const px = idle ? 0.2 - n * 0.75 : seq <= 0.01 ? 2.4 : 2.2 + ((seq + 1) / 2) * 1.9;
      const pz = idle ? 2.4 : p.state === 'scanning' ? BIN_Z(Math.round(seq)) * 0.55 : p.state === 'packing' || p.state === 'blocked' ? -0.2 + n * 0.5 : 0.25 * (n % 2 ? 1 : -1);
      setInstance(this.pickers, n, p.state === 'packing' || (p.state === 'blocked' && p.toSeq === 0) ? 2.3 : px, 0.75, pz, 1, 1, 1);
      this.pickers.setColorAt(n, TMP.set(idle ? '#A89F8F' : p.state === 'blocked' ? C.mango : '#2A8540'));
      for (let j = 0; j < p.totes.length && tn < 40; j++) {
        setInstance(this.totes, tn, (p.state === 'packing' ? 2.3 : px) + (j - (p.totes.length - 1) / 2) * 0.4, 1.75, pz, 1, 1, 1);
        this.totes.setColorAt(tn, TMP.set(TOTE[p.totes.charCodeAt(j) - 65] ?? '#888')); tn++;
      }
      n++;
    }
    this.pickers.count = n; this.totes.count = tn;
    n = 0;
    for (const r of h.receivers) {
      const b = r.binIdx >= 0 ? this.info.bins[r.binIdx] : null;
      const at = r.state === 'weighing' ? [5 + n * 2.6, 6.3] : r.state === 'putaway' && b ? [BIN_X(b.walkSeq), BIN_Z(b.walkSeq) * 0.6] : [9 + n * 0.8, 6.4];
      const k = r.state === 'putaway' && r.t1 > r.t0 ? Math.min(1, Math.max(0, (t - r.t0) / (r.t1 - r.t0))) : 1;
      const x = r.state === 'putaway' ? 8 + (at[0] - 8) * k : at[0], z = r.state === 'putaway' ? 6.3 + (at[1] - 6.3) * k : at[1];
      setInstance(this.receivers, n, x, 0.75, z, 1, 1, 1);
      this.receivers.setColorAt(n, TMP.set(r.state === 'idle' ? '#A89F8F' : '#2F6DB5')); n++;
    }
    this.receivers.count = n;
    n = 0;
    h.dock.forEach((d, i) => {
      if (n >= 60) return;
      const stack = d.weighed ? Math.max(1, Math.ceil((d.left / Math.max(1, d.units)) * 2)) : 2;
      for (let s = 0; s < stack && n < 60; s++) {
        setInstance(this.lots, n, 9.6 + (i % 8) * 0.85, 0.27 + s * 0.52, 7.4 + Math.floor(i / 8) * 0.9, 1, 1, 1);
        this.lots.setColorAt(n, TMP.set(d.busy ? '#2F6DB5' : d.weighed ? '#B79B6E' : '#8C6B3F')); n++;
      }
    });
    this.lots.count = n;
    n = 0;
    for (let i = 0; i < h.crate.length && n < 80; i++) {
      if (!h.crate[i]) continue;
      setInstance(this.bags, n, -5.8 + (i % 8) * 0.68, 0.36, -6.0 + Math.floor(i / 8) * 0.72, 1, 1, 1);
      this.bags.setColorAt(n, TMP.set(h.crate[i] === 1 ? '#2A8540' : C.mango)); n++;
    }
    this.bags.count = n;
    n = 0;
    let charging = 0;
    for (const a of h.agents) {
      if (a.state === 'charging') {                                 // at the charging bay, blinking while the battery fills
        setInstance(this.agents, n, -10.4, 0.72, -3 + charging * 0.8, 1, 1, 1);
        this.agents.setColorAt(n, TMP.set(Math.floor(performance.now() / 500) % 2 ? '#F2C14E' : '#2A8540')); n++; charging++;
        continue;
      }
      if (a.state !== 'idle' && a.state !== 'loading') continue;
      setInstance(this.agents, n, a.state === 'loading' ? -6.4 : -8.6, 0.72, a.state === 'loading' ? -3.6 - n * 0.2 : -3 + n * 0.8, 1, 1, 1);
      this.agents.setColorAt(n, TMP.set(a.state === 'loading' ? C.mango : C.tomato)); n++;
    }
    this.agents.count = Math.min(n, 16);
    for (const m of [this.pickers, this.totes, this.receivers, this.lots, this.bags, this.agents]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    const c = h.counters;
    this.lDock.element.textContent = `Dock: ${c.lotsOnDock} lot${c.lotsOnDock === 1 ? '' : 's'} here, ${c.lotsExpected} on the way`;
    this.lQueue.element.textContent = `${c.jobsWaiting} waiting · ${c.picking} being picked${h.status === 'busy' ? ' · BUSY' : ''}`;
    this.lQueue.element.dataset.status = h.status;
    const charged = h.agents.filter((a) => a.kind !== 3);          // bicycles have no battery
    const low = charged.length ? Math.min(...charged.map((a) => a.kmLeft)) : 0;
    this.lBags.element.textContent = `Crate slots: ${c.bagsWaiting} bag${c.bagsWaiting === 1 ? '' : 's'} waiting${c.bagsWaiting ? `, oldest ${Math.round(c.oldestBagS / 60)} min` : ''} · ${c.agentsFree} agent${c.agentsFree === 1 ? '' : 's'} free · ${h.vehicle}${charging ? `, ${charging} charging` : ''}, lowest battery ${Math.max(0, low).toFixed(0)} of ${h.fullKm.toFixed(0)} km`;
  }
}

// ============================================================================ the stage: renderer, camera, loop
export interface StageHooks { onHubClick(hubId: number): void; onHover(text: string | null, x: number, y: number): void; onFps(fps: number, detail: number): void; onContextLost(lost: boolean): void }

export class Stage {
  renderer: THREE.WebGLRenderer; labels: CSS2DRenderer; hubLabels: CSS2DRenderer; camera: THREE.PerspectiveCamera; controls: MapControls;
  region: RegionView | null = null; baseRegion: RegionView | null = null; hub: HubView | null = null;
  mode: 'region' | 'hub' | 'compare' = 'region';
  snap: RegionSnap | null = null; baseSnap: RegionSnap | null = null; hubSnap: HubSnap | null = null;
  simT = 0; private snapWall = 0; speed = 0; playing = false;
  private observer!: ResizeObserver;
  private raf = 0; private frames = 0; private fpsAt = 0; private low = 0; private ray = new THREE.Raycaster(); private mouse = new THREE.Vector2();
  private regionCam = { pos: new THREE.Vector3(2.5, 43, 31), target: new THREE.Vector3(2.5, 0, -1.5) };
  private world: StaticWorld | null = null;

  constructor(private host: HTMLElement, private hooks: StageHooks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));       // capped at 2 (brief, section 6)
    host.appendChild(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    Object.assign(this.labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    host.appendChild(this.labels.domElement);
    // a second label layer for the hub view: CSS2DRenderer leaves another scene's labels on screen otherwise
    this.hubLabels = new CSS2DRenderer();
    Object.assign(this.hubLabels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none', display: 'none' });
    host.appendChild(this.hubLabels.domElement);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 600);
    this.camera.position.copy(this.regionCam.pos);
    this.controls = new MapControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.regionCam.target);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.47; this.controls.minDistance = 3; this.controls.maxDistance = 160;
    const el = this.renderer.domElement;
    el.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(this.raf); this.hooks.onContextLost(true); });
    el.addEventListener('webglcontextrestored', () => { this.hooks.onContextLost(false); if (!this.dead) this.loop(); });
    el.addEventListener('pointermove', (e) => this.pick(e, false));
    el.addEventListener('click', (e) => this.pick(e, true));
    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(host);
    // rendering pauses while the tab is hidden (brief, section 6)
    document.addEventListener('visibilitychange', () => { if (this.dead) return; cancelAnimationFrame(this.raf); if (!document.hidden) { this.fpsAt = performance.now(); this.frames = 0; this.loop(); } });
    this.resize(); this.loop();
  }
  /** Stop drawing and free the graphics memory and the page elements. */
  dispose(): void {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.controls.dispose(); this.renderer.dispose();
    this.renderer.domElement.remove(); this.labels.domElement.remove(); this.hubLabels.domElement.remove();
  }
  private dead = false;
  resize(): void {
    const w = this.host.clientWidth || 800, h = this.host.clientHeight || 600;
    this.renderer.setSize(w, h); this.labels.setSize(w, h); this.hubLabels.setSize(w, h);
    this.camera.aspect = (this.mode === 'compare' ? w / 2 : w) / h; this.camera.updateProjectionMatrix();
  }
  setWorld(world: StaticWorld, zones: ZoneCells, onOpenSite: (i: number) => void): void {
    this.world = world; this.onOpenSite = onOpenSite;
    if (!this.region) { this.region = new RegionView(world, true); this.baseRegion = new RegionView(world, false); }
    this.region.setHubs(world.hubs);
    this.region.setZones(zones);
    if (!this.baseZonesSet) { this.baseRegion!.setZones(zones); this.baseZonesSet = true; }
  }
  private baseZonesSet = false; private onOpenSite: (i: number) => void = () => {};
  setHeat(m: { cells: string[]; weight: Float32Array; sites: any[]; orderCells: string[]; orderCount: Float32Array; households: Float32Array }): void {
    this.region?.setHeat(m.cells, m.weight, m.sites, m.orderCells, m.orderCount, this.onOpenSite);
    this.region?.setHouseholds(m.households);
  }
  setSnap(snap: RegionSnap, base: RegionSnap | null, hub: HubSnap | null, speed: number, playing: boolean): void {
    const now = performance.now() / 1000;
    this.snap = snap; this.baseSnap = base; this.hubSnap = hub; this.speed = speed; this.playing = playing; this.snapWall = now;
    this.region?.addPulses(snap.pulses, now);
    if (base) this.baseRegion?.addPulses(base.pulses, now);
  }
  setMode(mode: 'region' | 'hub' | 'compare', hubInfo: HubInfo | null): void {
    if (this.mode === 'region' || this.mode === 'compare') { this.regionCam.pos.copy(this.camera.position); this.regionCam.target.copy(this.controls.target); }
    const was = this.mode; this.mode = mode;
    if (mode === 'hub' && hubInfo) {
      if (!this.hub || (this.hub as any).info.id !== hubInfo.id) { this.hubLabels.domElement.replaceChildren(); this.hub = new HubView(hubInfo); }
      this.camera.position.set(8, 27, 25); this.controls.target.set(8, 0, 2.2);
      this.controls.minDistance = 6; this.controls.maxDistance = 60;
    } else if (was === 'hub') {
      this.camera.position.copy(this.regionCam.pos); this.controls.target.copy(this.regionCam.target);
      this.controls.minDistance = 3; this.controls.maxDistance = 160;
    }
    // each half of the split view is half as wide, so the camera steps back to keep the whole region in both
    if (mode === 'compare' && was !== 'compare') { this.controls.target.set(2.5, 0, 6); this.camera.position.set(2.5, 98, 70); }
    if (mode === 'region' && was === 'compare') this.overview();
    this.resize();
  }
  focus(x: number, z: number, dist = 9): void {
    if (this.mode === 'hub') return;
    this.controls.target.set(x, 0, z); this.camera.position.set(x + dist * 0.15, dist * 0.8, z + dist * 0.75);
  }
  overview(): void { this.controls.target.set(2.5, 0, -1.5); this.camera.position.set(2.5, 43, 31); }

  private pick(e: PointerEvent | MouseEvent, click: boolean): void {
    if (this.mode !== 'region' || !this.region) { if (!click) this.hooks.onHover(null, 0, 0); return; }
    const r = this.renderer.domElement.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.mouse, this.camera);
    const hit = this.ray.intersectObjects(this.region.hubBodies(), false)[0];
    if (hit) {
      const id = hit.object.userData.hubId as number;
      if (click) { this.hooks.onHubClick(id); return; }
      const h = this.snap?.hubs.find((x) => x.id === id), info = this.world?.hubs.find((x) => x.id === id);
      this.renderer.domElement.style.cursor = 'pointer';
      this.hooks.onHover(h && info ? `${info.name}\nStatus: ${h.status}${h.cold ? ', cold room down' : ''}\n${h.backlog} orders to pack, ${h.bags} bags waiting\n${h.dock} lots on the dock, ${h.expected} on the way\n${h.agentsFree} of ${h.agents} agents free, ${h.pickers} pickers\nClick to go inside` : null, e.clientX, e.clientY);
      return;
    }
    const farm = this.ray.intersectObject(this.region.farmsMesh, false)[0];
    if (farm && farm.instanceId !== undefined && this.world) {
      const f = this.world.farms[farm.instanceId];
      this.hooks.onHover(`${f.name}${f.demo ? ' (one of the code\'s demo farms)' : ''}\nGrows: ${f.items.join(', ')}`, e.clientX, e.clientY);
      this.renderer.domElement.style.cursor = 'default';
      return;
    }
    this.renderer.domElement.style.cursor = 'grab';
    if (!click) this.hooks.onHover(null, 0, 0);
  }

  private loop = (): void => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.loop);
    const nowMs = performance.now(), now = nowMs / 1000;
    this.controls.update();
    // the page interpolates movement between the worker's pictures
    if (this.snap) this.simT = this.snap.t + (this.playing ? Math.min(0.25, now - this.snapWall) * this.speed : 0);
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const r = this.renderer;
    if (this.mode === 'hub' && this.hub && this.hubSnap) {
      this.hub.update(this.hubSnap, this.simT);
      r.setScissorTest(false); r.setViewport(0, 0, w, h);
      r.render(this.hub.scene, this.camera); this.hubLabels.render(this.hub.scene, this.camera);
    } else if (this.region && this.snap) {
      this.region.update(this.snap, this.simT, now);
      if (this.mode === 'compare' && this.baseRegion && this.baseSnap) {
        this.baseRegion.update(this.baseSnap, this.simT, now);
        r.setScissorTest(true);
        r.setViewport(0, 0, w / 2, h); r.setScissor(0, 0, w / 2, h); r.render(this.baseRegion.scene, this.camera);
        r.setViewport(w / 2, 0, w / 2, h); r.setScissor(w / 2, 0, w / 2, h); r.render(this.region.scene, this.camera);
        r.setScissorTest(false);
        this.labels.domElement.style.display = 'none';
      } else {
        r.setScissorTest(false); r.setViewport(0, 0, w, h);
        r.render(this.region.scene, this.camera);
        this.labels.domElement.style.display = '';
        this.labels.render(this.region.scene, this.camera);
      }
    }
    this.hubLabels.domElement.style.display = this.mode === 'hub' ? '' : 'none';
    if (this.mode === 'hub') this.labels.domElement.style.display = 'none';
    // graceful degradation: under 30 fps for two seconds running, lower the detail and say so
    this.frames++;
    if (nowMs - this.fpsAt >= 1000) {
      const fps = (this.frames * 1000) / (nowMs - this.fpsAt);
      this.frames = 0; this.fpsAt = nowMs;
      this.low = fps < 30 && fps > 4 && !document.hidden ? this.low + 1 : Math.max(0, this.low - 1);   // under 4 fps is a throttled background tab, not a slow scene
      if (this.region) {
        if (this.low >= 2 && this.region.detail > 0.3) { this.region.detail -= 0.35; this.low = 0; if (this.region.detail < 0.6) this.renderer.setPixelRatio(1); }
        this.hooks.onFps(fps, this.region.detail);
      }
    }
  };
}
