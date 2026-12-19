(function () {
  const CITY = new Map();
  window.CITIES.forEach((c) => CITY.set(c[1], c));

  const STORE_KEY = 'travel-map-v1';
  const COLOR_KEY = 'travel-map-colors-v1';
  const DEFAULT_COLORS = { flight: '#38bdf8', train: '#f59e0b' };
  const EARTH_KM = 40075;
  const DEFAULT_TYPE = 'train';
  const TYPE_LABEL = { flight: '飞机', train: '火车' };

  const $ = (id) => document.getElementById(id);
  const fmtKm = (km) => Math.round(km).toLocaleString('zh-CN') + ' km';
  const fmtDate = (iso) => (iso ? iso.replace(/-/g, '.') : '未填日期');
  const today = () => new Date().toISOString().slice(0, 10);

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      const list = Array.isArray(raw) ? raw : raw && raw.trips;
      if (!Array.isArray(list)) return [];
      return list.filter((t) => t && (t.type === 'flight' || t.type === 'train') && CITY.get(t.from) && CITY.get(t.to));
    } catch (e) { /* corrupt storage: start empty */ }
    return [];
  }
  function save() {
    localStorage.setItem(STORE_KEY, JSON.stringify({ version: 1, trips }));
  }
  function loadColors() {
    try { return Object.assign({}, DEFAULT_COLORS, JSON.parse(localStorage.getItem(COLOR_KEY) || '{}')); }
    catch (e) { return Object.assign({}, DEFAULT_COLORS); }
  }

  let trips = load();
  let colors = loadColors();
  let editingId = null;
  let pendingUndo = null;
  let toastTimer = null;
  const layerVisible = { flight: true, train: true };

  // ---------- city search ----------
  function searchCities(q) {
    q = (q || '').trim().toLowerCase();
    if (!q) return [];
    const res = [];
    for (const c of window.CITIES) {
      const hay = [c[1], c[2]].concat((c[6] || '').toLowerCase().split(/\s+/));
      let score = -1;
      if (c[0] === q || hay.includes(q)) score = 0;
      else if (c[0].startsWith(q)) score = 1;
      else if (hay.some((h) => h.startsWith(q))) score = 2;
      else if (c[0].includes(q) || c[1].includes(q)) score = 3;
      if (score >= 0) res.push({ c, score });
    }
    res.sort((a, b) => a.score - b.score);
    return res.slice(0, 8).map((r) => r.c);
  }

  function cityInput(inputId, listId, onChange) {
    const input = $(inputId), list = $(listId);
    let selected = null, items = [], active = -1;
    function close() { list.classList.remove('open'); items = []; active = -1; }
    function render() {
      list.innerHTML = '';
      items.forEach((c, i) => {
        const li = document.createElement('li');
        li.className = 'city-item' + (i === active ? ' active' : '');
        li.innerHTML = `<span>${c[0]}</span><small>${c[5]}</small>`;
        li.addEventListener('mousedown', (e) => { e.preventDefault(); choose(c); });
        list.appendChild(li);
      });
      list.classList.toggle('open', items.length > 0);
    }
    function choose(c) {
      selected = c[1];
      input.value = c[0];
      close();
      onChange();
    }
    input.addEventListener('input', () => {
      selected = null;
      items = searchCities(input.value);
      active = items.length ? 0 : -1;
      render();
      onChange();
    });
    input.addEventListener('keydown', (e) => {
      if (!items.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % items.length; render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + items.length) % items.length; render(); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(items[Math.max(0, active)]); }
      else if (e.key === 'Escape') { close(); }
    });
    input.addEventListener('blur', () => {
      setTimeout(close, 160);
      if (!selected && input.value.trim()) {
        const exact = searchCities(input.value).find((c) => c[0] === input.value.trim() || c[1] === input.value.trim().toLowerCase());
        if (exact) choose(exact);
      }
    });
    return {
      get: () => selected,
      set: (key) => { const c = CITY.get(key); if (c) choose(c); },
      reset: () => { selected = null; input.value = ''; close(); }
    };
  }

  // ---------- icons ----------
  const ICONS = {
    plane: '<svg viewBox="-13 -10 26 20"><path d="M12 0L9 -1.1L3 -1.4L-4 -9L-6.5 -9L-3 -1.4L-8 -1.2L-10.5 -4.5L-12 -4.5L-10.6 -0.9L-12 0L-10.6 0.9L-12 4.5L-10.5 4.5L-8 1.2L-3 1.4L-6.5 9L-4 9L3 1.4L9 1.1Z"/></svg>',
    train: '<svg viewBox="-13 -4.5 26 9"><path d="M12 0C12 -2.6 9 -3.6 5 -3.6L-11 -3.6Q-12.5 -3.6 -12.5 -2L-12.5 2Q-12.5 3.6 -11 3.6L5 3.6C9 3.6 12 2.6 12 0Z"/></svg>',
    edit: '<svg viewBox="0 0 18 18"><path d="M3 13.2V16h2.8l8.6-8.6-2.8-2.8L3 13.2zM15.1 4a1 1 0 0 0 0-1.4l-1.4-1.4a1 1 0 0 0-1.4 0l-1.5 1.5 2.8 2.8L15.1 4z"/></svg>',
    trash: '<svg viewBox="0 0 18 18"><path d="M5.5 6.5h7L11.8 16H6.2L5.5 6.5zM3.5 4.2h11v1.6h-11zM7 2.2h4v1.3H7z"/></svg>',
    swap: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5h11M12 3.5l3 3-3 3M14 11.5H3M6 8.5l-3 3 3 3"/></svg>',
    image: '<svg viewBox="0 0 18 18"><path d="M2.5 3.5h13v11h-13zM2.5 12l3.5-3.5 3 3 2.5-2.5 4 4M11.5 7a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z"/></svg>',
    download: '<svg viewBox="0 0 18 18"><path d="M8 2h2v6.2l2.6-2.6 1.4 1.4-5 5-5-5 1.4-1.4L8 8.2zM2.5 13h13v2.5h-13z"/></svg>',
    upload: '<svg viewBox="0 0 18 18"><path d="M8 16V9.8L5.4 12.4 4 11l5-5 5 5-1.4 1.4L10 9.8V16zM2.5 2.5h13V5h-13z"/></svg>',
    reset: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V3h4M15 11v4h-4M3.5 3.5l4 4M14.5 14.5l-4-4"/></svg>'
  };
  const icon = (name) => `<i class="ic">${ICONS[name]}</i>`;

  // ---------- form ----------
  const form = $('tripForm');
  const fromInput = cityInput('fromInput', 'fromList', updateHint);
  const toInput = cityInput('toInput', 'toList', updateHint);
  const typeRadios = Array.from(document.querySelectorAll('input[name="type"]'));
  const currentType = () => typeRadios.find((r) => r.checked).value;
  typeRadios.forEach((r) => r.addEventListener('change', updateHint));
  $('swapBtn').addEventListener('click', () => {
    const f = fromInput.get(), t = toInput.get();
    if (f) toInput.set(f); else toInput.reset();
    if (t) fromInput.set(t); else fromInput.reset();
    updateHint();
  });

  const ll = (key) => { const c = CITY.get(key); return { lon: c[3], lat: c[4] }; };
  function distanceFor(type, fromKey, toKey) {
    return window.Geo.tripDistance(type, ll(fromKey), ll(toKey));
  }
  function updateHint() {
    const f = fromInput.get(), t = toInput.get(), hint = $('distHint');
    if (!f || !t) { hint.textContent = '选择城市后自动估算里程'; return; }
    if (f === t) { hint.textContent = '出发与到达城市相同'; return; }
    const type = currentType();
    const km = distanceFor(type, f, t);
    if (type === 'flight') hint.textContent = `大圆距离 ${fmtKm(km)}`;
    else hint.textContent = `约 ${fmtKm(km)}（直线 ${fmtKm(window.Geo.haversine(ll(f), ll(t)))} × 1.3）`;
  }

  function setEditMode(id) {
    editingId = id;
    form.classList.toggle('editing', id !== null);
    $('submitBtn').textContent = id === null ? '添加行程' : '保存修改';
    $('cancelEdit').hidden = id === null;
  }
  $('cancelEdit').addEventListener('click', () => { fillForm(null); setEditMode(null); });

  function fillForm(trip) {
    typeRadios.forEach((r) => { r.checked = trip ? r.value === trip.type : r.value === DEFAULT_TYPE; });
    fromInput.reset(); toInput.reset();
    if (trip) { fromInput.set(trip.from); toInput.set(trip.to); }
    $('dateInput').value = trip ? trip.date : today();
    $('noInput').value = trip ? trip.no || '' : '';
    $('formError').textContent = '';
    updateHint();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const type = currentType(), from = fromInput.get(), to = toInput.get();
    const err = $('formError');
    if (!from || !to) { err.textContent = '请选择出发和到达城市'; return; }
    if (from === to) { err.textContent = '出发与到达城市不能相同'; return; }
    const date = $('dateInput').value || today();
    const no = $('noInput').value.trim();
    if (editingId !== null) {
      const t = trips.find((x) => x.id === editingId);
      if (t) Object.assign(t, { type, from, to, date, no });
      setEditMode(null);
    } else {
      trips.push({ id: Date.now(), type, from, to, date, no });
    }
    fillForm(null);
    refresh();
    const last = document.querySelector('.trip-row.flash') || document.querySelector('.trip-row:last-child');
    if (last) last.scrollIntoView({ block: 'nearest' });
  });

  // ---------- list ----------
  function routeText(t) {
    return `${CITY.get(t.from)[0]} → ${CITY.get(t.to)[0]}`;
  }
  function renderList() {
    const ul = $('tripList');
    ul.innerHTML = '';
    const sorted = trips.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id - b.id);
    $('listCount').textContent = trips.length;
    $('emptyList').hidden = trips.length > 0;
    for (const t of sorted) {
      const li = document.createElement('li');
      li.className = 'trip-row';
      li.dataset.id = t.id;
      const km = distanceFor(t.type, t.from, t.to);
      const meta = [fmtDate(t.date), t.no, t.type === 'train' ? '约 ' + fmtKm(km) : fmtKm(km)].filter(Boolean).join(' · ');
      li.innerHTML = `
        <i class="type-icon ${t.type}">${t.type === 'flight' ? ICONS.plane : ICONS.train}</i>
        <div class="trip-main">
          <div class="route">${routeText(t)}<small>${TYPE_LABEL[t.type]}</small></div>
          <div class="meta">${meta}</div>
        </div>
        <div class="row-actions">
          <button class="icon-btn" data-act="edit" title="编辑">${ICONS.edit}</button>
          <button class="icon-btn" data-act="del" title="删除">${ICONS.trash}</button>
        </div>`;
      li.querySelector('[data-act="edit"]').addEventListener('click', () => startEdit(t.id));
      li.querySelector('[data-act="del"]').addEventListener('click', () => removeTrip(t.id));
      ul.appendChild(li);
    }
  }
  function startEdit(id) {
    const t = trips.find((x) => x.id === id);
    if (!t) return;
    fillForm(t);
    setEditMode(id);
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function removeTrip(id) {
    const idx = trips.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const [removed] = trips.splice(idx, 1);
    if (editingId === id) { fillForm(null); setEditMode(null); }
    refresh();
    showUndo(`已删除 ${routeText(removed)}`, () => { trips.splice(idx, 0, removed); refresh(); });
  }
  function clearAll() {
    if (!trips.length) return;
    const backup = trips;
    trips = [];
    fillForm(null); setEditMode(null);
    refresh();
    showUndo(`已清空 ${backup.length} 条行程`, () => { trips = backup; refresh(); });
  }

  // ---------- undo toast ----------
  function showUndo(label, restore) {
    pendingUndo = { restore };
    const toast = $('toast');
    toast.innerHTML = `<span>${label}</span><button id="undoBtn">撤销</button>`;
    toast.classList.add('show');
    $('undoBtn').addEventListener('click', () => {
      const u = pendingUndo; pendingUndo = null;
      toast.classList.remove('show');
      u.restore();
    });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.classList.remove('show'); pendingUndo = null; }, 6000);
  }

  // ---------- stats ----------
  function renderStats() {
    let km = 0;
    const cities = new Set();
    for (const t of trips) {
      if (!CITY.get(t.from) || !CITY.get(t.to)) continue;
      km += distanceFor(t.type, t.from, t.to);
      cities.add(t.from); cities.add(t.to);
    }
    $('statTrips').textContent = trips.length;
    $('statKm').textContent = fmtKm(km);
    $('statCities').textContent = cities.size;
    $('statLaps').textContent = (km / EARTH_KM).toFixed(2);
    $('countFlight').textContent = trips.filter((t) => t.type === 'flight').length;
    $('countTrain').textContent = trips.filter((t) => t.type === 'train').length;
    $('emptyHint').hidden = trips.length > 0;
  }

  // ---------- map ----------
  const mapEl = $('map');
  const map = window.TravelMap(mapEl, {
    onHover: (trip, cx, cy) => {
      const r = mapEl.getBoundingClientRect();
      showTooltip(trip, cx - r.left, cy - r.top);
    },
    onLeave: hideTooltip,
    onSelect: (trip) => {
      const row = document.querySelector(`.trip-row[data-id="${trip.id}"]`);
      if (row) { row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 900); }
    }
  });
  map.setCityLookup(CITY);

  function showTooltip(t, x, y) {
    const tip = $('tooltip');
    const km = distanceFor(t.type, t.from, t.to);
    const dist = t.type === 'train' ? `约 ${fmtKm(km)}（直线 × 1.3 估算）` : `${fmtKm(km)}（大圆距离）`;
    tip.innerHTML = `
      <div class="tt-route"><i class="type-icon ${t.type}">${t.type === 'flight' ? ICONS.plane : ICONS.train}</i>${routeText(t)}</div>
      <div class="tt-meta">${fmtDate(t.date)}${t.no ? ' · ' + t.no : ''}</div>
      <div class="tt-dist">${dist}</div>`;
    tip.classList.add('show');
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(mapEl.clientWidth - w - 8, Math.max(8, x - w / 2)) + 'px';
    tip.style.top = Math.max(8, y - h - 18) + 'px';
    document.querySelectorAll('.trip-row.hover').forEach((r) => r.classList.remove('hover'));
    const row = document.querySelector(`.trip-row[data-id="${t.id}"]`);
    if (row) row.classList.add('hover');
  }
  function hideTooltip() {
    $('tooltip').classList.remove('show');
    document.querySelectorAll('.trip-row.hover').forEach((r) => r.classList.remove('hover'));
  }

  // ---------- legend & colors ----------
  function applyColors() {
    document.documentElement.style.setProperty('--flight', colors.flight);
    document.documentElement.style.setProperty('--train', colors.train);
    $('colorFlight').value = colors.flight;
    $('colorTrain').value = colors.train;
    map.setColors(colors);
  }
  $('colorFlight').addEventListener('input', (e) => { colors.flight = e.target.value; localStorage.setItem(COLOR_KEY, JSON.stringify(colors)); applyColors(); });
  $('colorTrain').addEventListener('input', (e) => { colors.train = e.target.value; localStorage.setItem(COLOR_KEY, JSON.stringify(colors)); applyColors(); });
  $('resetColors').addEventListener('click', () => { colors = Object.assign({}, DEFAULT_COLORS); localStorage.setItem(COLOR_KEY, JSON.stringify(colors)); applyColors(); });

  function toggleLayer(type) {
    layerVisible[type] = !layerVisible[type];
    $(type === 'flight' ? 'chipFlight' : 'chipTrain').classList.toggle('off', !layerVisible[type]);
    map.setLayer(type, layerVisible[type]);
  }
  $('chipFlight').addEventListener('click', () => toggleLayer('flight'));
  $('chipTrain').addEventListener('click', () => toggleLayer('train'));
  $('btnResetView').addEventListener('click', () => map.fitView());

  // ---------- import / export ----------
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  $('btnBackup').addEventListener('click', () => {
    const data = { version: 1, exportedAt: new Date().toISOString(), colors, trips };
    download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `行程备份-${today()}.json`);
  });
  $('importFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        const list = Array.isArray(data) ? data : data.trips;
        if (!Array.isArray(list)) throw new Error('bad');
        const valid = list.filter((t) => t && (t.type === 'flight' || t.type === 'train') && CITY.get(t.from) && CITY.get(t.to))
          .map((t) => ({ id: Number(t.id) || Date.now() + Math.random(), type: t.type, from: t.from, to: t.to, date: t.date || today(), no: t.no || '' }));
        const backup = trips;
        trips = valid;
        if (data.colors) { colors = Object.assign({}, DEFAULT_COLORS, data.colors); localStorage.setItem(COLOR_KEY, JSON.stringify(colors)); applyColors(); }
        fillForm(null); setEditMode(null);
        refresh();
        showUndo(`已导入 ${valid.length} 条行程` + (valid.length < list.length ? `，跳过 ${list.length - valid.length} 条无效数据` : ''), () => {
          trips = backup; refresh();
        });
      } catch (err) {
        alert('文件格式不正确，无法导入');
      }
    };
    reader.readAsText(file);
  });
  $('btnImage').addEventListener('click', () => map.exportPNG(2));
  $('btnClear').addEventListener('click', clearAll);

  // ---------- refresh ----------
  function refresh() {
    save();
    map.setTrips(trips);
    renderList();
    renderStats();
  }

  fillForm(null);
  applyColors();
  refresh();
})();
