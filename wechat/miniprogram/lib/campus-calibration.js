'use strict';

// Offline design, synthetic fixtures only. No surveyed control points exist yet.
// Never treat passing these provisional thresholds as field verification.
// Each control: {id, datum:'GCJ-02', latitude, longitude, x, z} in degrees
// and model metres. The caller must verify provenance and survey independence:
// a datum label alone cannot establish either. No datum conversion is performed.
const METRES_PER_DEGREE = 6371008.8 * Math.PI / 180;
const MAX_SPAN = 2000;
const MAX_ERROR = 5;

function check(condition, code) {
  if (!condition) throw new Error(code);
}

function checkGeo(p) {
  check(p && p.datum === 'GCJ-02', 'EXPECTED_GCJ_02');
  check(Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 80 &&
    Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180, 'INVALID_LOCAL_COORDINATES');
}

// Monotone chain on local metres. Only training points define coverage.
// Keep the boundary; do not add a buffer or stretch coverage to a holdout.
function trainingCoverage(points, roundoff) {
  const turn = ([x,y],[u,v],[p,q]) => (u-x)*(q-y) - (v-y)*(p-x);
  const sorted = points.slice().sort((a,b) => a[0]-b[0] || a[1]-b[1]);
  function half(rows) {
    const stack = [];
    for (const p of rows) {
      while (stack.length >= 2 && turn(stack[stack.length-2],stack[stack.length-1],p) <= 0) {
        stack.pop();
      }
      stack.push(p);
    }
    stack.pop(); // shared endpoint on the other chain
    return stack;
  }
  const hull = half(sorted).concat(half(sorted.slice().reverse()));
  check(hull.length >= 3, 'INSUFFICIENT_CONTROL_SPREAD');
  return p => {
    if (hull.every((a,i) => turn(a,hull[(i+1)%hull.length],p) >= 0)) return true;
    // Roundoff fallback measures distance to finite segments, not infinite
    // half-planes: an acute corner cannot amplify the tolerance.
    return hull.some(([x,y],i) => {
      const [u,v] = hull[(i+1)%hull.length];
      const dx = u-x, dy = v-y, px = p[0]-x, py = p[1]-y;
      const t = Math.max(0, Math.min(1, (px*dx + py*dy)/(dx*dx + dy*dy)));
      return Math.hypot(px-t*dx, py-t*dy) <= roundoff;
    });
  };
}

function fitCampusCalibration(train, holdout) {
  check(Array.isArray(train) && train.length >= 3, 'NEED_THREE_TRAINING_POINTS');
  check(Array.isArray(holdout) && holdout.length >= 1, 'NEED_INDEPENDENT_HOLDOUT');
  check(train.length + holdout.length <= 256, 'TOO_MANY_CONTROLS');
  const controls = [...train, ...holdout];
  const ids = new Set();
  for (const p of controls) {
    checkGeo(p);
    check(Number.isFinite(p.x) && Number.isFinite(p.z), 'INVALID_MODEL_COORDINATES');
    check(typeof p.id === 'string' && p.id.trim(), 'MISSING_CONTROL_ID');
    check(!ids.has(p.id.trim()), 'REUSED_CONTROL_ID');
    ids.add(p.id.trim());
  }

  // Local spherical equirectangular approximation for a <2 km campus only.
  // East and SOUTH match model +X and +Z. Curvature, ellipsoid and GCJ
  // distortions are not corrected; validate against separate survey points.
  // Only training points set the origin and the longitude scale.
  const n = train.length;
  const mean = key => train.reduce((sum,p) => sum + p[key], 0) / n;
  const lat0 = mean('latitude'), lon0 = mean('longitude');
  const x0 = mean('x'), z0 = mean('z');
  const eastScale = METRES_PER_DEGREE * Math.cos(lat0 * Math.PI / 180);
  const local = p => [(p.longitude - lon0) * eastScale, (lat0 - p.latitude) * METRES_PER_DEGREE];
  const points = controls.map(local);
  for (let i = 0; i < controls.length; i++) {
    for (let j = 0; j < i; j++) {
      const distance = Math.hypot(points[i][0]-points[j][0], points[i][1]-points[j][1]);
      const modelDistance = Math.hypot(controls[i].x-controls[j].x, controls[i].z-controls[j].z);
      check(distance < MAX_SPAN, 'OUTSIDE_LOCAL_FRAME');
      check(distance >= 5 && modelDistance >= 5, 'REUSED_OR_TOO_CLOSE_CONTROL');
    }
  }

  // The smaller covariance eigenvalue is the variance along the narrow
  // principal axis. Require >=10 m RMS there and >=40 m radial RMS.
  function checkSpread(rows) {
    let uu = 0, uv = 0, vv = 0;
    for (const [u,v] of rows) { uu += u*u; uv += u*v; vv += v*v; }
    const trace = uu + vv;
    const minor = (trace - Math.hypot(uu-vv, 2*uv)) / 2;
    check(trace >= n*40*40 && minor >= n*10*10 && minor >= 0.01*trace,
      'INSUFFICIENT_CONTROL_SPREAD');
    return trace;
  }
  const energy = checkSpread(points.slice(0,n));
  const model = train.map(p => [p.x-x0, p.z-z0]);
  checkSpread(model);
  // Least squares complex multiplication [a -b; b a]. det = a²+b² > 0.
  let dot = 0, cross = 0;
  for (let i = 0; i < n; i++) {
    const [u,v] = points[i], [x,z] = model[i];
    dot += u*x + v*z;
    cross += u*z - v*x;
  }
  const a = dot / energy, b = cross / energy;
  const scale = Math.hypot(a,b);
  check(scale >= 0.8 && scale <= 1.2, 'IMPLAUSIBLE_METRE_SCALE');

  // Decimal-degree rounding precedes subtraction of the local origin.
  // Use four machine epsilons at the original coordinate scale in metres,
  // bounded by 20 nanometres. This is NOT a survey or GPS error allowance.
  const magnitude = Math.max(MAX_SPAN, Math.abs(lat0)*METRES_PER_DEGREE, Math.abs(lon0)*eastScale);
  const roundoff = Math.min(2e-8, 4*Number.EPSILON*magnitude);
  const covered = trainingCoverage(points.slice(0,n), roundoff);
  function project([u,v]) {
    return [x0 + a*u - b*v, z0 + b*u + a*v];
  }
  // A good local fit does not bound error beyond the controls. A valid
  // out-of-coverage sample yields null, never a guessed or clamped position.
  function transform(p) {
    checkGeo(p);
    const uv = local(p);
    return covered(uv) ? project(uv) : null;
  }
  function errors(rows, reason) {
    return rows.map(p => {
      const uv = local(p);
      const [x,z] = project(uv); // diagnostics only, including external checks
      const metres = Math.hypot(x-p.x, z-p.z);
      check(metres <= MAX_ERROR, reason);
      return {id:p.id, metres, covered:covered(uv)};
    });
  }
  const trainingErrors = errors(train, 'EXCESSIVE_TRAINING_ERROR');
  const holdoutErrors = errors(holdout, 'EXCESSIVE_HOLDOUT_ERROR');
  // External checks may veto a bad fit, but cannot validate interpolation
  // inside the usable region. Require an independent check there as well.
  check(holdoutErrors.some(e => e.covered), 'NEED_HOLDOUT_IN_COVERAGE');
  return {transform, scale, trainingErrors, holdoutErrors};
}

module.exports = {fitCampusCalibration};
