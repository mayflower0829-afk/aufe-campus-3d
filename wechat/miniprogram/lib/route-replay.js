'use strict';
// Offline, model metres and synthetic millisecond clocks only. No device API.
// A selection returns an opaque token to capture in that replay's callbacks.
// Do not fetch the latest token when delivering an old event. Even selecting
// the same path twice invalidates the old token and all approach evidence.
const {classifyRouteStart} = require('./route-start');
const {updateSession, reacquireSession} = require('./route-progress-session');
const {updateArrival} = require('./route-arrival');

function createRouteReplay() {
  const radius = 8; // simulation policy, not a field-validated threshold
  // Synthetic walking model only. Allow up to 3 m/s plus a bounded
  // uncertainty budget, not another full jitter allowance per callback.
  const walkMps = 3, jitterCap = 3, dwellMs = 2000;
  let route, token, session, arrival, approached, motion, entered;
  function clearEvidence() {
    approached = false;
    arrival = motion = entered = null;
  }
  function stop() {
    route = token = session = null;
    clearEvidence();
  }
  function select(path, from, to) {
    stop();
    const start = classifyRouteStart(path, from, to);
    if (start.status !== 'ready') return {status:start.status, token:null};
    route = start.route;
    token = Object.freeze({});
    return {status:'ready', token};
  }
  function step(key, fix, nowMs, explicit) {
    // Foreign callbacks cannot advance, cancel or reset the active replay.
    if (!route || key !== token)
      return {status:route ? 'obsolete' : 'inactive', arrived:false, count:0, along:null};
    const advance = explicit ? reacquireSession : updateSession;
    const next = advance(route, fix, nowMs, session);
    const {progress, ...retained} = next;
    session = retained; // internal only; discard match coordinates immediately
    if (explicit || next.pending) clearEvidence();
    const accepted = next.status === 'on-route' && progress;
    if (accepted) {
      const last = route.segments[route.segments.length - 1];
      const distance = Math.hypot(fix.point[0] - (last.x + last.dx),
        fix.point[1] - (last.z + last.dz));
      // Track the current projection (not high-water progress) and planar
      // travel: mirrored fixes can have identical unsigned road/end distances.
      // Keep just one synthetic position by value, never an input or trace.
      const along = progress.match.along, [x,z] = fix.point;
      let debt = 0;
      if (motion) {
        const displacement = Math.max(Math.abs(along - motion.along),
          Math.hypot(x - motion.x, z - motion.z));
        const allowance = walkMps * (fix.timestamp - motion.time) / 1000;
        debt = Math.max(0, motion.debt + displacement - allowance);
        if (debt > Math.min(jitterCap, motion.accuracy + fix.accuracy) + 1e-9) {
          // Consume the timestamp but not the implausible progress. Require
          // a fresh, explicit check rather than waiting out the jump in place.
          session = {...retained, anchor:null, lastOnRouteMs:null, pending:true};
          clearEvidence();
          return {status:'reacquire-required', reason:'motion', along:null, count:0, arrived:false};
        }
      }
      motion = {time:fix.timestamp, accuracy:fix.accuracy, along, x, z, distance, debt};
    }
    if (accepted && !approached) {
      // A short path may start wholly within the arrival circle. Do not
      // convert stationary dwell (or a lateral excursion) into a completed
      // walk. Require an earlier fix clearly outside, on the path, with
      // remaining progress beyond the terminal window, before counting.
      approached = motion.distance > radius + fix.accuracy &&
        route.length - progress.along > radius + fix.accuracy &&
        progress.match.distance <= fix.accuracy;
    }
    arrival = updateArrival(route, fix, accepted || null, arrival, {radius});
    const nearby = !approached && arrival.reason === 'inside';
    if (nearby || !arrival.count) entered = null;
    else if (arrival.count === 1) entered = fix.timestamp;
    if (nearby) arrival = null; // never bank pre-approach dwell
    return {status:next.status, along:accepted ? progress.along : null,
      reason:nearby ? 'nearby' : arrival.reason, count:nearby ? 0 : arrival.count,
      arrived:!nearby && arrival.arrived && entered !== null && fix.timestamp - entered >= dwellMs};
  }
  return {select, stop,
    update:(key, fix, nowMs) => step(key, fix, nowMs, false),
    reacquire:(key, fix, nowMs) => step(key, fix, nowMs, true)};
}
module.exports = {createRouteReplay};
