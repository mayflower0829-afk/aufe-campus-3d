'use strict';
// Offline replay only, not a device location service. Coordinates and accuracy
// are model metres. Timestamps are monotone milliseconds on the replay clock.
// The thresholds below are hypotheses for simulation, not field calibration.
const {updateProgress, reacquireProgress} = require('./route-progress');

function settings({radius = 8, samples = 3, maxGapMs = 5000} = {}) {
  if (!Number.isFinite(radius) || radius <= 0) throw new RangeError('radius');
  if (!Number.isSafeInteger(samples) || samples < 2) throw new RangeError('samples');
  if (!Number.isSafeInteger(maxGapMs) || maxGapMs < 1) throw new RangeError('maxGapMs');
  return {radius, samples, maxGapMs};
}

function ordered(stamp, time) {
  return Number.isSafeInteger(stamp) && stamp >= 0 && (time === null || stamp > time);
}

// progress MUST be for this route and this fix. Supply null on a rejected
// session event. Pass null previous on route, policy or session changes.
function updateArrival(route, fix, progress, previous = null, options) {
  const {radius, samples, maxGapMs} = settings(options);
  const stamp = fix && fix.timestamp;
  const time = previous ? previous.time : null;
  const fresh = ordered(stamp, time);
  const segments = route && route.segments;
  const last = segments && segments[segments.length - 1];
  let reason = !fresh ? 'stale' : !progress ? 'rejected' : progress.status;
  let inside = false;
  if (fresh && last && progress && progress.status === 'on-route' && progress.match) {
    // An independent cold match checks quality and branch: continuity alone
    // can favour a wrong parallel leg. Never rely on high-water progress.
    const cold = reacquireProgress(route, fix);
    if (cold.status !== 'on-route' || cold.match.index !== progress.match.index)
      reason = 'ambiguous-leg';
    else if (Math.hypot(fix.point[0] - (last.x + last.dx),
      fix.point[1] - (last.z + last.dz)) + fix.accuracy > radius) reason = 'outside';
    else if (!(route.length - progress.match.along <= radius &&
               route.length - cold.match.along <= radius)) reason = 'earlier-leg';
    else {
      reason = 'inside';
      inside = true;
    }
  }
  const prior = fresh && time !== null && stamp - time <= maxGapMs ? previous.count : 0;
  const count = inside ? Math.min(samples, prior + 1) : 0;
  return {time:fresh && progress ? stamp : time, arrived:count === samples, count, reason};
}

// Convenience for standalone ordered replay. A gap breaks confirmation but
// must not silently bypass the jump guard. Reset for explicit reacquisition.
function createArrivalTracker(route, options) {
  const cfg = settings(options);
  let anchor = null, state = null;
  function reset() {
    anchor = null;
    state = null;
  }
  function update(fix) {
    const fresh = ordered(fix && fix.timestamp, state ? state.time : null);
    const progress = updateProgress(route, fresh ? fix : null, anchor);
    // Do not keep input coordinates, matches, or externally mutable results.
    anchor = {along:progress.along, offCount:progress.offCount};
    state = updateArrival(route, fix, progress, state, cfg);
    return {progress, ...state};
  }
  return {update, reset};
}

module.exports = {createArrivalTracker, updateArrival};
