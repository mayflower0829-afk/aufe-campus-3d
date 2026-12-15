'use strict';

const {prepareRoute} = require('./route-progress');

// Classify findWalkingRoute's result before starting a model replay. The two
// selections must come from the current campus, including any temporary pins.
// A null result covers both a disconnected graph and an unsnappable endpoint.
// No result here asserts that a person has arrived at a building.
function classifyRouteStart(path, start, end) {
  const invalid = {status:'invalid', route:null};
  const selected = p => p && typeof p.id === 'string' && p.id.trim() !== '';
  if (!selected(start) || !selected(end)) return invalid;
  if (start.campus && end.campus && start.campus !== end.campus) return invalid;
  if (path === null) return {status:'unavailable', route:null};
  if (!path || !Array.isArray(path.points) || path.points.length < 2 ||
      !Array.isArray(path.names) || path.names.length !== path.points.length-1 ||
      !Number.isFinite(path.distance) || path.distance < 0) return invalid;
  // Check every index, including holes. Never filter broken points and join
  // the two sides. Graph connectors may legitimately lack a road name.
  for (let i = 0; i < path.points.length; i++) {
    const p = path.points[i];
    if (!Array.isArray(p) || p.length !== 2 ||
        !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return invalid;
    if (i && path.names[i-1] != null && typeof path.names[i-1] !== 'string') return invalid;
  }
  const route = prepareRoute(path);
  // prepareRoute intentionally collapses invalid geometry to an empty route;
  // check that such a result really consists of coincident points.
  const first = path.points[0], last = path.points[path.points.length-1];
  const atStart = p => first[0] === p[0] && first[1] === p[1];
  if (!route.segments.length && !path.points.every(atStart)) return invalid;
  if (Math.abs(path.distance-route.length) > 1e-8 ||
      (path.distance < 1) !== (route.length < 1)) return invalid;
  if (start.id === end.id) return route.length === 0 ? {status:'same-selection',route:null} : invalid;
  // Sharing a snapped point is valid only when no walk is needed. A
  // nonzero loop cannot represent that case, even below the UI threshold.
  if (route.length > 0 && atStart(last)) return invalid;
  // Match the mini-program plan() threshold, including short nonzero routes.
  // Two distinct destinations may share an entrance or a snapped road point.
  if (route.length < 1) return {status:'shared-access', route:null};
  return {status:'ready', route};
}

module.exports = {classifyRouteStart};
