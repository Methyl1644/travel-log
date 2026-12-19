window.Geo = (function () {
  const D2R = Math.PI / 180;
  const R_KM = 6371;
  const CUT_LAT = 17.5;
  const LON_MIN = 73.5, LON_MAX = 135.1, LAT_MAX = 53.6;
  const K = 1000 / ((LON_MAX - LON_MIN) * D2R);

  const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * D2R / 2));
  const TOP = mercY(LAT_MAX);

  function project(lon, lat) {
    return [(lon - LON_MIN) * D2R * K, (TOP - mercY(lat)) * K];
  }

  const BOUNDS = { x0: 0, y0: 0, x1: project(LON_MAX, 0)[0], y1: project(0, CUT_LAT)[1] };
  const INSET_BOUNDS = {
    x0: project(107, 0)[0], y0: project(0, CUT_LAT)[1],
    x1: project(122, 0)[0], y1: project(0, 2)[1]
  };

  function haversine(a, b) {
    const dLat = (b.lat - a.lat) * D2R, dLon = (b.lon - a.lon) * D2R;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLon / 2) ** 2;
    return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function greatCircle(a, b, n) {
    const toVec = (p) => {
      const la = p.lat * D2R, lo = p.lon * D2R;
      return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
    };
    const va = toVec(a), vb = toVec(b);
    const dot = Math.max(-1, Math.min(1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]));
    const omega = Math.acos(dot);
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      let x, y, z;
      if (omega < 1e-6) {
        x = va[0] + (vb[0] - va[0]) * t; y = va[1] + (vb[1] - va[1]) * t; z = va[2] + (vb[2] - va[2]) * t;
      } else {
        const s1 = Math.sin((1 - t) * omega) / Math.sin(omega), s2 = Math.sin(t * omega) / Math.sin(omega);
        x = s1 * va[0] + s2 * vb[0]; y = s1 * va[1] + s2 * vb[1]; z = s1 * va[2] + s2 * vb[2];
      }
      pts.push([Math.atan2(y, x) / D2R, Math.asin(Math.max(-1, Math.min(1, z))) / D2R]);
    }
    return pts;
  }

  function tripDistance(type, from, to) {
    const d = haversine(from, to);
    return type === 'train' ? d * 1.3 : d;
  }

  return { project, BOUNDS, INSET_BOUNDS, haversine, greatCircle, tripDistance, K };
})();
