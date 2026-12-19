// SVG travel map: dark aeronautical-chart China map with directional arcs.
window.TravelMap = function (container, hooks) {
  const NS = 'http://www.w3.org/2000/svg';
  const FONT = "'PingFang SC','Microsoft YaHei','Segoe UI',sans-serif";
  const MONO = "'SF Mono',Menlo,Consolas,monospace";
  const LAND_FILL = '#12233a';
  const PROV_STROKE = 'rgba(96,170,228,0.34)';
  const BORDER_STROKE = 'rgba(96,170,228,0.7)';
  const SEA = '#070d17';
  const DOT_R = 3.5;

  const hooks_ = hooks || {};
  const colors = { flight: '#38bdf8', train: '#f59e0b' };
  const layerVisible = { flight: true, train: true };
  let cities = new Map();
  let trips = [];
  let W = 0, H = 0, fitK = 1, insetScale = 1;
  const view = { k: 1, x: 0, y: 0 };
  let atFit = true;

  const scaledItems = []; // { node, x, y, rot, pulse? }
  const gratLabels = [];
  let movers = [];
  let arcNodes = new Map(); // trip id -> { hit, line, arrow, mover }
  let insetGroup;

  function mk(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  const f1 = (v) => Math.round(v * 10) / 10;

  // ---------- static scaffold ----------
  const svg = mk('svg', { class: 'tm-svg', 'font-family': FONT, xmlns: NS }, container);
  const defs = mk('defs', {}, svg);
  const bgGrad = mk('radialGradient', { id: 'tm-bg', cx: '50%', cy: '45%', r: '75%' }, defs);
  mk('stop', { offset: '0', 'stop-color': '#0b1728' }, bgGrad);
  mk('stop', { offset: '1', 'stop-color': SEA }, bgGrad);
  const glowGrad = mk('radialGradient', { id: 'tm-glow' }, defs);
  mk('stop', { offset: '0', 'stop-color': '#9fe3ff', 'stop-opacity': '0.9' }, glowGrad);
  mk('stop', { offset: '0.35', 'stop-color': '#5fb8f0', 'stop-opacity': '0.35' }, glowGrad);
  mk('stop', { offset: '1', 'stop-color': '#5fb8f0', 'stop-opacity': '0' }, glowGrad);
  const landGlow = mk('filter', { id: 'tm-land-glow', x: '-10%', y: '-10%', width: '120%', height: '120%' }, defs);
  mk('feGaussianBlur', { in: 'SourceAlpha', stdDeviation: '3', result: 'b' }, landGlow);
  mk('feFlood', { 'flood-color': '#3fa6e8', 'flood-opacity': '0.45', result: 'c' }, landGlow);
  mk('feComposite', { in: 'c', in2: 'b', operator: 'in', result: 'g' }, landGlow);
  const merge = mk('feMerge', {}, landGlow);
  mk('feMergeNode', { in: 'g' }, merge);
  mk('feMergeNode', { in: 'SourceGraphic' }, merge);

  mk('rect', { width: '100%', height: '100%', fill: 'url(#tm-bg)' }, svg);
  const viewport = mk('g', { class: 'tm-viewport' }, svg);
  const gGrat = mk('g', {}, viewport);
  const gLand = mk('g', { filter: 'url(#tm-land-glow)' }, viewport);
  const gArcs = mk('g', {}, viewport);
  const gArc = { flight: mk('g', {}, gArcs), train: mk('g', {}, gArcs) };
  const gCities = mk('g', {}, viewport);
  const gMovers = mk('g', {}, viewport);
  const gMover = { flight: mk('g', {}, gMovers), train: mk('g', {}, gMovers) };
  insetGroup = mk('g', { class: 'tm-inset' }, svg);

  // ---------- base map ----------
  function ringPath(ring, proj) {
    const p = proj(ring[0], ring[1]);
    let d = 'M' + f1(p[0]) + ' ' + f1(p[1]);
    for (let i = 2; i < ring.length; i += 2) {
      const q = proj(ring[i], ring[i + 1]);
      d += 'L' + f1(q[0]) + ' ' + f1(q[1]);
    }
    return d + 'Z';
  }
  function polygonPath(poly, proj) {
    let d = '';
    for (const r of poly.rings) d += ringPath(r, proj);
    return d;
  }

  function buildGraticule() {
    gGrat.textContent = '';
    const b = window.Geo.BOUNDS;
    const style = { stroke: 'rgba(120,160,200,0.11)', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', fill: 'none' };
    for (let lon = 80; lon <= 130; lon += 10) {
      const x = f1(window.Geo.project(lon, 0)[0]);
      mk('path', Object.assign({ d: `M${x} ${f1(b.y0)}L${x} ${f1(b.y1)}` }, style), gGrat);
      addLabel(x, b.y0 + 12, lon + '°E');
    }
    for (let lat = 20; lat <= 50; lat += 10) {
      const y = f1(window.Geo.project(0, lat)[1]);
      mk('path', Object.assign({ d: `M${f1(b.x0)} ${y}L${f1(b.x1)} ${y}` }, style), gGrat);
      addLabel(b.x0 + 6, y - 4, lat + '°N');
    }
  }
  function addLabel(x, y, text) {
    const t = mk('text', { x: 0, y: 0, 'font-size': 9, 'font-family': MONO, fill: 'rgba(140,175,210,0.55)', 'text-anchor': 'middle' }, gGrat);
    t.textContent = text;
    gratLabels.push({ node: t, x, y, rot: 0 });
  }

  function buildLand() {
    gLand.textContent = '';
    const geo = window.CHINA_GEO;
    for (const poly of geo.main) {
      mk('path', {
        d: polygonPath(poly, window.Geo.project), 'fill-rule': 'evenodd',
        fill: poly.jd ? BORDER_STROKE : LAND_FILL,
        stroke: poly.jd ? 'none' : PROV_STROKE, 'stroke-width': 1, 'stroke-linejoin': 'round',
        'vector-effect': 'non-scaling-stroke'
      }, gLand);
    }
  }

  function buildInset() {
    insetGroup.textContent = '';
    const b = window.Geo.INSET_BOUNDS;
    const w = (b.x1 - b.x0) * insetScale, h = (b.y1 - b.y0) * insetScale;
    const narrow = window.matchMedia('(max-width: 880px)').matches;
    const ix = W - w - 14, iy = H - h - 14 - (narrow ? 68 : 0);
    const oldClip = defs.querySelector('#tm-inset-clip');
    if (oldClip) oldClip.remove();
    const clip = mk('clipPath', { id: 'tm-inset-clip' }, defs);
    mk('rect', { x: 1, y: 1, width: w - 2, height: h - 2 }, clip);
    const frame = mk('g', { transform: `translate(${ix} ${iy})` }, insetGroup);
    mk('rect', { x: 0, y: 0, width: w, height: h, rx: 2, fill: 'rgba(7,13,23,0.75)', stroke: 'rgba(96,170,228,0.4)', 'stroke-width': 1 }, frame);
    const clipped = mk('g', { 'clip-path': 'url(#tm-inset-clip)' }, frame);
    const inner = mk('g', { transform: `scale(${insetScale}) translate(${-b.x0} ${-b.y0})` }, clipped);
    const sw = 1 / insetScale;
    for (const poly of window.CHINA_GEO.inset) {
      mk('path', {
        d: polygonPath(poly, window.Geo.project), 'fill-rule': 'evenodd',
        fill: poly.jd ? BORDER_STROKE : LAND_FILL, stroke: poly.jd ? 'none' : PROV_STROKE,
        'stroke-width': sw, 'stroke-linejoin': 'round'
      }, inner);
    }
    const label = mk('text', { x: w - 6, y: h - 6, 'font-size': 10, fill: 'rgba(150,185,215,0.75)', 'text-anchor': 'end' }, frame);
    label.textContent = '南海诸岛';
  }

  // ---------- view ----------
  function applyView() {
    viewport.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
    const inv = 1 / view.k;
    for (const it of scaledItems) {
      it.node.setAttribute('transform', `translate(${it.x} ${it.y})${it.rot ? ` rotate(${it.rot})` : ''} scale(${inv})`);
    }
    scheduleArcRefresh();
  }
  function fitView() {
    const b = window.Geo.BOUNDS;
    const pad = Math.max(16, Math.min(W, H) * 0.04);
    fitK = Math.min((W - pad * 2) / b.x1, (H - pad * 2) / b.y1);
    view.k = fitK;
    view.x = (W - b.x1 * fitK) / 2;
    view.y = (H - b.y1 * fitK) / 2;
    atFit = true;
    applyView();
  }
  function clampView() {
    const b = window.Geo.BOUNDS;
    view.k = Math.max(fitK * 0.6, Math.min(fitK * 16, view.k));
    view.x = Math.max(-b.x1 * view.k + 80, Math.min(W - 80, view.x));
    view.y = Math.max(-b.y1 * view.k + 80, Math.min(H - 80, view.y));
  }
  function zoomAt(sx, sy, factor) {
    const k2 = Math.max(fitK * 0.6, Math.min(fitK * 16, view.k * factor));
    const wx = (sx - view.x) / view.k, wy = (sy - view.y) / view.k;
    view.x = sx - wx * k2; view.y = sy - wy * k2; view.k = k2;
    clampView(); applyView();
  }

  // ---------- arcs ----------
  function cityLL(key) { return cities.get(key); }

  function trimPolyline(pts, start, end) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1];
    const a = Math.min(start, total * 0.4), b = Math.max(total - end, total * 0.6);
    const at = (dist) => {
      let i = 1;
      while (i < cum.length - 1 && cum[i] < dist) i++;
      const t = (dist - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
    };
    const out = [at(a)];
    for (let i = 0; i < pts.length; i++) if (cum[i] > a && cum[i] < b) out.push(pts[i]);
    out.push(at(b));
    return out;
  }
  function polylinePath(pts) {
    let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
    for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
    return d;
  }

  function buildArcPoints(trip, offset) {
    const A = cityLL(trip.from), B = cityLL(trip.to);
    const pa = window.Geo.project(A[3], A[4]), pb = window.Geo.project(B[3], B[4]);
    const dx = pb[0] - pa[0], dy = pb[1] - pa[1];
    const len = Math.hypot(dx, dy) || 1;
    let nx = dy / len, ny = -dx / len;
    if (ny > 0) { nx = -nx; ny = -ny; }
    const la = { lon: A[3], lat: A[4] }, lb = { lon: B[3], lat: B[4] };
    let pts, extra = 0;
    if (trip.type === 'flight') {
      const n = Math.max(16, Math.min(48, Math.round(len / 25)));
      pts = window.Geo.greatCircle(la, lb, n).map((p) => window.Geo.project(p[0], p[1]));
      let dev = 0;
      for (const p of pts) dev = Math.max(dev, Math.abs((p[0] - pa[0]) * nx + (p[1] - pa[1]) * ny));
      extra = Math.max(0, Math.min(10, len * 0.08) - dev);
    } else {
      const n = 24;
      const bow = Math.max(5, Math.min(70, len * 0.12));
      const cx = (pa[0] + pb[0]) / 2 + nx * bow, cy = (pa[1] + pb[1]) / 2 + ny * bow;
      pts = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, u = 1 - t;
        pts.push([u * u * pa[0] + 2 * u * t * cx + t * t * pb[0], u * u * pa[1] + 2 * u * t * cy + t * t * pb[1]]);
      }
    }
    const shift = offset + extra;
    if (shift) {
      pts = pts.map((p, i) => {
        const taper = Math.sin(Math.PI * (i / (pts.length - 1))) ** 0.7;
        return [p[0] + nx * shift * taper, p[1] + ny * shift * taper];
      });
    }
    return pts;
  }

  function makePlane(parent) {
    const g = mk('g', {}, parent);
    mk('path', {
      d: 'M12 0L9 -1.1L3 -1.4L-4 -9L-6.5 -9L-3 -1.4L-8 -1.2L-10.5 -4.5L-12 -4.5L-10.6 -0.9L-12 0L-10.6 0.9L-12 4.5L-10.5 4.5L-8 1.2L-3 1.4L-6.5 9L-4 9L3 1.4L9 1.1Z',
      fill: colors.flight, stroke: 'rgba(5,12,22,0.8)', 'stroke-width': 0.8
    }, g);
    return g;
  }
  function makeTrain(parent) {
    const g = mk('g', {}, parent);
    mk('path', {
      d: 'M12 0C12 -2.6 9 -3.6 5 -3.6L-11 -3.6Q-12.5 -3.6 -12.5 -2L-12.5 2Q-12.5 3.6 -11 3.6L5 3.6C9 3.6 12 2.6 12 0Z',
      fill: colors.train, stroke: 'rgba(5,12,22,0.8)', 'stroke-width': 0.8
    }, g);
    mk('rect', { x: -9, y: -1.6, width: 13, height: 1.2, rx: 0.6, fill: 'rgba(5,12,22,0.55)' }, g);
    return g;
  }

  function renderTrips(keepPhase) {
    const prevMovers = keepPhase ? new Map(movers.map((m) => [m.id, m])) : null;
    gArc.flight.textContent = ''; gArc.train.textContent = '';
    gMover.flight.textContent = ''; gMover.train.textContent = '';
    gCities.textContent = '';
    scaledItems.length = 0;
    scaledItems.push(...gratLabels);
    movers = [];
    arcNodes = new Map();

    const groups = new Map();
    const sorted = trips.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id - b.id);
    for (const t of sorted) {
      if (!cityLL(t.from) || !cityLL(t.to)) continue;
      const key = [t.from, t.to].sort().join('|');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    const sk = view.k;
    const spacing = 11 / sk;
    const trim = (DOT_R + 4) / sk;
    const arrowBack = 5.5 / sk;
    const tailLen = 9 / sk;

    for (const arr of groups.values()) {
      arr.forEach((trip, i) => {
        const offset = (i - (arr.length - 1) / 2) * spacing;
        const pts = trimPolyline(buildArcPoints(trip, offset), trim, trim + arrowBack);
        if (pts.length < 2) return;
        const d = polylinePath(pts);
        const color = colors[trip.type];
        const parent = gArc[trip.type];
        const width = trip.type === 'train' ? 2 : 2.2;
        const line = mk('path', {
          d, fill: 'none', stroke: color, 'stroke-width': width,
          'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke',
          'stroke-dasharray': trip.type === 'train' ? '7 5' : 'none'
        }, parent);
        const end = pts[pts.length - 1], prev = pts[pts.length - 2];
        let dx = end[0] - prev[0], dy = end[1] - prev[1];
        const dl = Math.hypot(dx, dy) || 1;
        dx /= dl; dy /= dl;
        const ang = Math.atan2(dy, dx) * 180 / Math.PI;
        const tail = mk('path', {
          d: `M${f1(end[0] - dx * tailLen)} ${f1(end[1] - dy * tailLen)}L${f1(end[0])} ${f1(end[1])}`,
          fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linecap': 'butt',
          'vector-effect': 'non-scaling-stroke'
        }, parent);
        const arrow = mk('path', { d: trip.type === 'train' ? 'M0.5 0L-6.5 3.6L-6.5 -3.6Z' : 'M0.5 0L-7 4L-7 -4Z', fill: color, stroke: 'none' }, parent);
        scaledItems.push({ node: arrow, x: end[0] + dx * arrowBack, y: end[1] + dy * arrowBack, rot: ang });
        const hit = mk('path', { d, fill: 'none', stroke: 'rgba(0,0,0,0)', 'stroke-width': 16, 'vector-effect': 'non-scaling-stroke', class: 'tm-hit' }, parent);
        const mover = mk('g', { class: 'tm-mover' }, gMover[trip.type]);
        (trip.type === 'flight' ? makePlane : makeTrain)(mover);
        const len = line.getTotalLength();
        const dur = Math.max(2.5, Math.min(9, (len * sk) / 90));
        const mv = { id: trip.id, node: mover, line, len, t: Math.random(), v: 1 / dur, wait: 0, type: trip.type };
        const old = prevMovers && prevMovers.get(trip.id);
        if (old) { mv.t = old.t; mv.wait = old.wait; }
        movers.push(mv);
        hit.addEventListener('pointerenter', (e) => {
          line.setAttribute('stroke-width', '3.6');
          tail.setAttribute('stroke-width', '3.6');
          line.style.filter = `drop-shadow(0 0 6px ${color})`;
          hooks_.onHover && hooks_.onHover(trip, e.clientX, e.clientY);
        });
        hit.addEventListener('pointermove', (e) => hooks_.onHover && hooks_.onHover(trip, e.clientX, e.clientY));
        hit.addEventListener('pointerleave', () => {
          line.setAttribute('stroke-width', width);
          tail.setAttribute('stroke-width', width);
          line.style.filter = '';
          hooks_.onLeave && hooks_.onLeave();
        });
        hit.addEventListener('click', () => { if (!moved) hooks_.onSelect && hooks_.onSelect(trip); });
        arcNodes.set(trip.id, { line, hit, arrow });
      });
    }
    arcK = view.k;
    renderCities();
    applyView();
  }

  let arcK = 1, arcTimer = null;
  function scheduleArcRefresh() {
    if (Math.abs(view.k / arcK - 1) < 0.08) return;
    clearTimeout(arcTimer);
    arcTimer = setTimeout(() => renderTrips(true), 150);
  }

  function renderCities() {
    const seen = new Map();
    for (const t of trips) {
      if (!cityLL(t.from) || !cityLL(t.to)) continue;
      seen.set(t.from, cityLL(t.from)); seen.set(t.to, cityLL(t.to));
    }
    for (const [key, c] of seen) {
      const p = window.Geo.project(c[3], c[4]);
      const g = mk('g', {}, gCities);
      const pulse = mk('circle', { r: 11, fill: 'url(#tm-glow)' }, g);
      mk('circle', { r: DOT_R, fill: '#eaf6ff', stroke: 'rgba(10,20,35,0.9)', 'stroke-width': 1 }, g);
      const label = mk('text', { x: 8, y: 4.2, 'font-size': W < 520 ? 10.5 : 12, fill: '#dbe9f7', stroke: 'rgba(7,13,23,0.85)', 'stroke-width': 3, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }, g);
      label.textContent = c[0];
      scaledItems.push({ node: g, x: p[0], y: p[1], rot: 0, pulse });
    }
  }

  // ---------- animation ----------
  let lastTs = 0;
  function frame(ts) {
    const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0);
    lastTs = ts;
    const inv = 1 / view.k;
    for (const m of movers) {
      if (!layerVisible[m.type]) continue;
      if (m.wait > 0) { m.wait -= dt; continue; }
      m.t += m.v * dt;
      if (m.t >= 1) { m.t = 0; m.wait = 1.2; }
      const l = m.t * m.len;
      const p = m.line.getPointAtLength(l);
      const q = m.line.getPointAtLength(Math.min(m.len, l + 0.5));
      const a = Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI;
      m.node.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${a}) scale(${inv})`);
      m.node.setAttribute('opacity', m.t < 0.05 ? m.t / 0.05 : m.t > 0.9 ? (1 - m.t) / 0.1 : 1);
    }
    const t = ts / 1000;
    for (const it of scaledItems) {
      if (it.pulse) it.pulse.setAttribute('r', 9 + Math.sin(t * 2 + it.x) * 1.5);
    }
    requestAnimationFrame(frame);
  }

  // ---------- interaction ----------
  const pointers = new Map();
  let dragStart = null, pinchStart = null, moved = false, lastTap = 0;
  function svgPoint(e) {
    const r = svg.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  svg.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.tm-inset')) return;
    try { svg.setPointerCapture(e.pointerId); } catch (err) { /* synthetic or stale pointer */ }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    moved = false;
    if (pointers.size === 1) {
      dragStart = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      pinchStart = { d: Math.hypot(b[0] - a[0], b[1] - a[1]), k: view.k, mid, x: view.x, y: view.y };
      dragStart = null;
    }
  });
  svg.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1 && dragStart) {
      const dx = e.clientX - dragStart.x, dy = e.clientY - dragStart.y;
      if (Math.hypot(dx, dy) > 3) { moved = true; atFit = false; }
      if (moved) { view.x = dragStart.vx + dx; view.y = dragStart.vy + dy; clampView(); applyView(); }
    } else if (pointers.size === 2 && pinchStart) {
      const [a, b] = [...pointers.values()];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const k2 = Math.max(fitK * 0.6, Math.min(fitK * 16, pinchStart.k * (d / pinchStart.d)));
      const r = svg.getBoundingClientRect();
      const sx = pinchStart.mid[0] - r.left, sy = pinchStart.mid[1] - r.top;
      const wx = (sx - pinchStart.x) / pinchStart.k, wy = (sy - pinchStart.y) / pinchStart.k;
      const mx = mid[0] - r.left, my = mid[1] - r.top;
      view.k = k2; view.x = mx - wx * k2; view.y = my - wy * k2;
      atFit = false; moved = true; clampView(); applyView();
    }
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStart = null;
    if (pointers.size === 0) {
      if (!moved && e.pointerType === 'touch') {
        const now = Date.now();
        if (now - lastTap < 320) { fitView(); lastTap = 0; } else lastTap = now;
      }
      dragStart = null;
    }
  };
  svg.addEventListener('pointerup', endPointer);
  svg.addEventListener('pointercancel', endPointer);
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [sx, sy] = svgPoint(e);
    zoomAt(sx, sy, Math.exp(-e.deltaY * 0.0015));
    atFit = false;
  }, { passive: false });
  svg.addEventListener('dblclick', (e) => { e.preventDefault(); fitView(); });

  // ---------- resize ----------
  function resize() {
    const r = container.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const b = window.Geo.BOUNDS;
    const pad = Math.max(16, Math.min(W, H) * 0.04);
    fitK = Math.min((W - pad * 2) / b.x1, (H - pad * 2) / b.y1);
    insetScale = fitK * 0.5;
    buildInset();
    if (atFit) fitView(); else { clampView(); applyView(); }
  }
  new ResizeObserver(resize).observe(container);

  // ---------- export ----------
  function exportPNG(scale) {
    scale = scale || 2;
    const clone = svg.cloneNode(true);
    clone.setAttribute('width', W * scale);
    clone.setAttribute('height', H * scale);
    clone.querySelectorAll('[vector-effect]').forEach((n) => {
      n.removeAttribute('vector-effect');
      const sw = parseFloat(n.getAttribute('stroke-width') || '1');
      n.setAttribute('stroke-width', sw / view.k);
      const dash = n.getAttribute('stroke-dasharray');
      if (dash) n.setAttribute('stroke-dasharray', dash.trim().split(/[\s,]+/).map((v) => +v / view.k).join(' '));
    });
    const str = new XMLSerializer().serializeToString(clone);
    const url = URL.createObjectURL(new Blob([str], { type: 'image/svg+xml;charset=utf-8' }));
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = W * scale; c.height = H * scale;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((blob) => {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'travel-map.png';
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
          resolve();
        }, 'image/png');
      };
      img.onerror = reject;
      img.src = url;
    });
  }

  // ---------- public ----------
  const api = {
    resize,
    fitView,
    exportPNG,
    setCityLookup(map) { cities = map; },
    setTrips(list) { trips = list; renderTrips(); },
    setColors(c) {
      Object.assign(colors, c);
      renderTrips();
    },
    setLayer(type, visible) {
      layerVisible[type] = visible;
      gArc[type].style.display = visible ? '' : 'none';
      gMover[type].style.display = visible ? '' : 'none';
    }
  };

  buildGraticule();
  buildLand();
  resize();
  requestAnimationFrame(frame);
  return api;
};
