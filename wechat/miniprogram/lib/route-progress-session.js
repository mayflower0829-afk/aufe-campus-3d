'use strict';
// Offline model only. Use the same immutable prepareRoute result per route;
// allocate a new one on reroute. The caller supplies both clocks in integer
// milliseconds from the same epoch. These timing limits are simulation values.
// fix.timestamp is synthetic. WeChat OnLocationChangeListenerResult does not
// declare a source timestamp: never substitute callback receipt time for
// sampling time. Passing this gate cannot establish device fix freshness.
const {updateProgress, reacquireProgress} = require('./route-progress');
const DEFAULTS = Object.freeze({maxAgeMs: 3000, maxGapMs: 10000});
const validTime = value => Number.isSafeInteger(value) && value >= 0;

// Feed the entire result back on every event, including rejected events.
// Only a non-null progress is a new model observation. The retained anchor
// contains no input coordinates or match history; never count it as evidence.
function step(route, fix, nowMs, previous, options, explicit) {
  const cfg = Object.assign({}, DEFAULTS, options);
  if (!validTime(cfg.maxAgeMs)) throw new RangeError('maxAgeMs');
  if (!validTime(cfg.maxGapMs) || cfg.maxGapMs === 0) throw new RangeError('maxGapMs');
  const same = previous && previous.route === route;
  const base = {
    route, progress:null, reacquired:false, anchor:same ? previous.anchor : null,
    pending:!!(same && previous.pending),
    lastOnRouteMs:same ? previous.lastOnRouteMs : null,
    lastSampleMs:previous ? previous.lastSampleMs : null,
    lastClockMs:previous ? previous.lastClockMs : null
  };
  if (!validTime(nowMs)) return {...base, status:'invalid-clock'};
  if (base.lastClockMs !== null && nowMs < base.lastClockMs) return {...base, status:'clock-rollback'};
  base.lastClockMs = nowMs;
  const time = fix && fix.timestamp;
  if (!fix || !validTime(time)) return {...base, status:'invalid-time'};
  if (time > nowMs) return {...base, status:'future'};
  if (nowMs - time > cfg.maxAgeMs) return {...base, status:'stale'};
  if (base.lastSampleMs !== null && time <= base.lastSampleMs) return {...base, status:'not-new'};

  // Also expire a stale anchor during a stream of fresh but unreliable fixes.
  // A gap is measured on the sample timeline, not by callback delivery time.
  const gap = same && ((base.lastSampleMs !== null && time - base.lastSampleMs > cfg.maxGapMs) ||
    (base.lastOnRouteMs !== null && time - base.lastOnRouteMs > cfg.maxGapMs));
  base.lastSampleMs = time;
  if (gap || base.pending) {
    base.anchor = null;
    base.lastOnRouteMs = null;
    base.pending = true;
    if (!explicit) return {...base, status:'reacquire-required'};
  }

  const progress = explicit ? reacquireProgress(route, fix, cfg.progress) :
    updateProgress(route, fix, base.anchor, cfg.progress);
  const accepted = progress.status === 'on-route';
  const pending = (explicit || base.pending) && !accepted;
  return {...base, progress, status:progress.status, pending, reacquired:explicit && accepted,
    anchor:pending ? null : {along:progress.along, offCount:progress.offCount},
    lastOnRouteMs:accepted ? time : pending ? null : base.lastOnRouteMs};
}

// Own only the state used by the next step. Preserve route identity and leave
// one-event diagnostics mutable; neither their match nor point feeds the anchor.
function snapshot(state) {
  if (state.anchor) {
    const {along, offCount} = state.anchor;
    state.anchor = Object.freeze({along, offCount});
  }
  return Object.freeze(state);
}

function updateSession(route, fix, nowMs, previous = null, options) {
  return snapshot(step(route, fix, nowMs, previous, options, false));
}

// Confirm a reset deliberately, with a NEW sample. Duplicate, stale and
// ambiguous fixes cannot unlock the session. Never reuse a previous fix.
function reacquireSession(route, fix, nowMs, previous = null, options) {
  return snapshot(step(route, fix, nowMs, previous, options, true));
}

module.exports = {updateSession, reacquireSession, DEFAULTS};
