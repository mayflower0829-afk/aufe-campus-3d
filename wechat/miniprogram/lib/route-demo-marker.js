'use strict';
// Inverse of model-space progress, not a geographic position. Build once
// per route. Only geometry and distance are consumed; no user data or clock.
const {prepareRoute} = require('./route-progress');

function createDemoMarker(path) {
  const points = path && path.points;
  if (!Array.isArray(points) || points.length < 2 || points.length > 4096 ||
      !Number.isFinite(path.distance) || path.distance <= 0) return null;
  for (const p of points) {
    if (!Array.isArray(p) || p.length !== 2 ||
        !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
  }
  const {length,segments} = prepareRoute(points);
  if (!segments.length || Math.abs(length-path.distance) > 1e-8) return null;
  for (const s of segments) {
    // Roundoff must not silently swallow a segment in the cumulative index.
    if (s.start + s.size <= s.start) return null;
    const end = points[s.index+1];
    s.end = [end[0],end[1]];
  }

  function pointAt(along) {
    if (!Number.isFinite(along) || along < 0 || along > length) return null;
    // First segment with end >= along. Support seeks in either direction,
    // including original vertices after consecutive duplicate connectors.
    let lo = 0, hi = segments.length-1;
    while (lo < hi) {
      const mid = (lo+hi) >>> 1, s = segments[mid];
      if (s.start+s.size < along) lo = mid+1;
      else hi = mid;
    }
    const s = segments[lo];
    if (along === s.start) return [s.x,s.z];
    if (along === s.start+s.size) return s.end.slice();
    const t = Math.min(1,(along-s.start)/s.size);
    return [s.x+t*s.dx,s.z+t*s.dz];
  }
  return Object.freeze({length,pointAt});
}

module.exports = {createDemoMarker};
