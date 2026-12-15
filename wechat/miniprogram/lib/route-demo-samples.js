'use strict';
// Deterministic model-space walkthrough only. The synthetic clock starts at
// zero per selection. It never reads device position, storage or wall time.
const {classifyRouteStart} = require('./route-start');
const MAX_POINTS = 4096;
const MAX_SAMPLES = 16384;
const SPEED = 1.5; // model metres per simulated second
const DWELL = 2;   // additional one-second samples at the destination

function createDemoSamples(path, from, to) {
  if (path && Array.isArray(path.points) && path.points.length > MAX_POINTS)
    return {status:'too-long'};
  const start = classifyRouteStart(path, from, to);
  if (start.status !== 'ready') return {status:start.status};
  // Keep only segments, not an expanded array of interpolated samples.
  // prepareRoute removed consecutive zero-length connectors, preserving
  // indices. Capture exact endpoints so rounding dx + x cannot move a turn.
  const segments = start.route.segments;
  let count = 1 + DWELL, durationMs = 1000 * DWELL;
  for (const s of segments) {
    s.duration = Math.max(100, Math.ceil(s.size / SPEED * 1000));
    s.hops = Math.ceil(s.duration / 1000);
    count += s.hops;
    if (count > MAX_SAMPLES) return {status:'too-long'};
    durationMs += s.duration;
    s.end = path.points[s.index + 1].slice();
  }
  let index = 0, hop = 0, elapsed = 0, emitted = 0;
  function next() {
    if (emitted >= count) return null;
    emitted++;
    if (emitted === 1)
      return {point:[segments[0].x,segments[0].z], timestamp:0, accuracy:1, along:0, phase:'walk'};
    if (index === segments.length) {
      elapsed += 1000;
      return {point:segments[index-1].end.slice(), timestamp:elapsed, accuracy:1,
        along:start.route.length, phase:'dwell'};
    }
    const s = segments[index];
    const offset = Math.round(++hop * s.duration / s.hops);
    const t = offset / s.duration;
    const point = hop === s.hops ? s.end.slice() : [s.x+s.dx*t, s.z+s.dz*t];
    const fix = {point, timestamp:elapsed+offset, accuracy:1, along:s.start+s.size*t, phase:'walk'};
    if (hop === s.hops) {
      elapsed += s.duration;
      index++;
      hop = 0;
    }
    return fix;
  }
  return {status:'ready', count, durationMs, next};
}
module.exports = {createDemoSamples};
