'use strict';
// Offline simulated walk. The caller supplies asynchronous setTimeout-like
// schedule(fn, ms) and clear(handle); delays affect presentation only.
// "complete" means the synthetic replay finished, NOT a physical arrival.
const {createDemoSamples} = require('./route-demo-samples');
const {createRouteReplay} = require('./route-replay');

function createDemoController({schedule, clear, onFrame}) {
  if (![schedule,clear,onFrame].every(fn => typeof fn === 'function'))
    throw new TypeError('schedule, clear and onFrame are required');
  const idle = Object.freeze({status:'idle', percent:0, along:0, elapsedMs:0});
  let frame = idle, run = null, ticket = null;
  function emit(next) {
    frame = Object.freeze(next);
    onFrame(frame);
    return frame;
  }
  function unschedule() {
    const old = ticket;
    ticket = null;
    if (old) clear(old.handle);
  }
  function cancel() {
    unschedule();
    if (run) run.replay.stop();
    run = null;
    frame = idle;
    return frame; // Deliberately silent for page disposal and reselection.
  }
  function queue(current) {
    if (run !== current || frame.status !== 'playing' || ticket) return;
    const pending = ticket = {};
    const delay = Math.ceil((current.next.timestamp - frame.elapsedMs) / 10);
    pending.handle = schedule(() => {
      if (ticket !== pending || current !== run) return;
      ticket = null; // Reject even a duplicate delivery of this callback.
      tick(current);
    }, delay);
  }
  function tick(current) {
    const fix = current.next;
    const result = current.replay.update(current.token, fix, fix.timestamp);
    if (result.status !== 'on-route' || !Number.isFinite(result.along)) {
      const held = frame;
      cancel();
      return emit({...held,status:'uncertain'});
    }
    current.next = current.stream.next();
    const status = current.next ? 'playing' : result.arrived ? 'complete' :
      result.reason === 'nearby' ? 'nearby' : 'uncertain';
    const percent = status === 'complete' ? 100 :
      Math.min(99, Math.floor(100 * result.along / current.length));
    if (!current.next) cancel();
    emit({status,percent,along:result.along,elapsedMs:fix.timestamp});
    queue(current); // onFrame may have paused, cancelled or replaced the walk.
    return frame;
  }
  function start(path, from, to) {
    cancel();
    const stream = createDemoSamples(path,from,to);
    if (stream.status !== 'ready') return emit({...idle,status:stream.status});
    const replay = createRouteReplay();
    const {token,status} = replay.select(path,from,to);
    if (!token) return emit({...idle,status});
    run = {stream,replay,token,length:path.distance,next:stream.next()};
    return tick(run);
  }
  function pause() {
    if (!run || frame.status !== 'playing') return frame;
    unschedule();
    return emit({...frame,status:'paused'});
  }
  function resume() {
    if (!run || frame.status !== 'paused') return frame;
    const current = run;
    emit({...frame,status:'playing'});
    queue(current);
    return frame;
  }
  return {start,pause,resume,cancel,snapshot:()=>frame};
}
module.exports = {createDemoController};
