// Pure model-space simulation only. All coordinates are [x,z] in model metres.
// These are per-sample test thresholds, NOT calibrated for a device or campus.
// Pass null as previous on route change, long gaps or deliberate reacquisition.
const DEFAULTS = Object.freeze({
  maxAccuracy: 15, offDistance: 20, offSamples: 3,
  backSlack: 6, forwardStep: 35, ambiguity: 5, branchGap: 12
});

function validPoint(p) {
  return Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
}

// findWalkingRoute returns {points, names, distance}. Recompute lengths from
// geometry; keep original point indices so directions.from/to still line up.
function prepareRoute(route) {
  const points = Array.isArray(route) ? route : route && (route.points || route.nodes);
  const segments = [];
  let length = 0;
  if (!Array.isArray(points)) return {segments, length};
  for (let i = 1; i < points.length; i++) {
    const a = points[i-1], b = points[i];
    // Never join the banks of a gap in malformed input.
    if (!validPoint(a) || !validPoint(b)) return {segments: [], length: 0};
    const dx = b[0]-a[0], dz = b[1]-a[1], size = Math.hypot(dx,dz);
    if (!Number.isFinite(length+size)) return {segments: [], length: 0};
    if (size === 0) continue;
    segments.push({index:i-1, x:a[0], z:a[1], dx, dz, size, start:length});
    length += size;
  }
  return {segments, length};
}

function settings(options) {
  const cfg = Object.assign({}, DEFAULTS, options);
  for (const key of Object.keys(DEFAULTS)) {
    if (!Number.isFinite(cfg[key]) || cfg[key] < 0) throw new RangeError(key);
  }
  if (!Number.isInteger(cfg.offSamples) || cfg.offSamples < 1) throw new RangeError('offSamples');
  return cfg;
}

// First equal-distance match wins (stable vertex indices). With a previous
// accepted along distance, prefer a nearby plausible leg over a parallel leg.
// An unambiguous jump outside the window is reported, not silently accepted.
function projectRoute(route, point, previousAlong = null, options, accuracy = null) {
  if (!route || !route.segments || !validPoint(point)) return null;
  const cfg = settings(options);
  const guarded = Number.isFinite(previousAlong);
  // Without accuracy this function remains a plain geometric query.
  const initial = !guarded && Number.isFinite(accuracy) && accuracy >= 0 ? [] : null;
  let nearest = null, local = null;
  for (const s of route.segments) {
    const dot = (point[0]-s.x)*(s.dx/s.size) + (point[1]-s.z)*(s.dz/s.size);
    const t = Math.max(0, Math.min(1, dot/s.size));
    const x = s.x + t*s.dx, z = s.z + t*s.dz;
    const distance = Math.hypot(point[0]-x, point[1]-z);
    if (!Number.isFinite(distance)) continue;
    const along = s.start + t*s.size;
    const match = {index:s.index, point:[x,z], distance, along};
    if (initial) initial.push(match);
    if (!nearest || distance < nearest.distance) nearest = match;
    // Subtracting a shifted origin inherits rounding from both world
    // coordinates. Scale the ulp budget accordingly, capped at one nanometre.
    const tolerance = Math.min(1e-9, Number.EPSILON * 8 * Math.max(
      1, Math.abs(previousAlong), Math.abs(along),
      Math.abs(point[0]), Math.abs(point[1]), Math.abs(s.x), Math.abs(s.z)));
    if (guarded && along >= previousAlong-cfg.backSlack-tolerance &&
        along <= previousAlong+cfg.forwardStep+tolerance &&
        (!local || distance < local.distance)) local = match;
  }
  if (!nearest) return null;
  const candidate = guarded && local && local.distance <= nearest.distance+cfg.ambiguity ? local : nearest;
  // A precise fix can disambiguate close legs; never impose a 5 m floor.
  // Ignore shared corners and small changes of along distance on one road.
  // A long detour back to nearly the same point is a different branch,
  // even when two adjoining segments reverse direction exactly.
  const radius = Math.max(accuracy, nearest.distance + Math.min(accuracy, cfg.ambiguity));
  const ambiguous = !!initial && initial.some(other => {
    if (other.distance > Math.min(cfg.offDistance, radius)) return false;
    const gap = Math.abs(other.along - nearest.along);
    const chord = Math.hypot(other.point[0]-nearest.point[0], other.point[1]-nearest.point[1]);
    return gap > cfg.branchGap && gap > 1.5 * chord;
  });
  return {...candidate, ambiguous, nearestDistance:nearest.distance, jump:guarded && candidate !== local};
}

// Feed the last return value back as previous. match is diagnostic only;
// along is the accepted high-water mark. A poor fix breaks the off-route run.
// Geometric distance, not a progress jump, determines off-route evidence.
function updateProgress(route, fix, previous = null, options) {
  const cfg = settings(options);
  const along = previous && Number.isFinite(previous.along) ? previous.along : null;
  const held = {along, match:null, offCount:0};
  if (!route || !route.segments || !route.segments.length) return {...held, along:null, status:'empty'};
  if (!fix || !validPoint(fix.point) || !Number.isFinite(fix.accuracy) ||
      fix.accuracy < 0 || fix.accuracy > cfg.maxAccuracy) return {...held, status:'unreliable'};
  const match = projectRoute(route, fix.point, along, cfg, fix.accuracy);
  if (!match) return {...held, status:'unreliable'};
  if (match.nearestDistance > cfg.offDistance) {
    const offCount = Math.min(cfg.offSamples, 1 + ((previous && previous.offCount) || 0));
    return {along, match, offCount, status:offCount >= cfg.offSamples ? 'off-route' : 'suspect'};
  }
  if (match.ambiguous) return {...held, status:'ambiguous'};
  if (match.jump || match.distance > cfg.offDistance) return {...held, match, status:'uncertain'};
  return {along:Math.max(along || 0, match.along), match, offCount:0, status:'on-route'};
}

// Explicitly discard the old anchor after a caller-confirmed gap/route
// change. No timestamp inference. Even a reset must pass acquisition gates.
function reacquireProgress(route, fix, options) {
  return updateProgress(route, fix, null, options);
}

module.exports = {prepareRoute, projectRoute, updateProgress, reacquireProgress, DEFAULTS};
