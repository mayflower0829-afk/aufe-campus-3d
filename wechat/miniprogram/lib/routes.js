const THREE=require('./three');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const deg = d => d * Math.PI / 180;
function roadPoints(road) {
  const points = road.points || [];
  if (!road.smooth || points.length < 3) return points;
  const [firstX, firstZ] = points[0], [lastX, lastZ] = points[points.length - 1];
  const closed = firstX === lastX && firstZ === lastZ;
  const controls = (closed ? points.slice(0, -1) : points).map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(controls, closed);
  const spans = points.length - 1;
  const samples = Math.max(2, Math.ceil(curve.getLength() / (spans * 4)));
  return curve.getPoints(spans * samples).map(p => [p.x, p.z]);
}

/* ---------- 步行路网 ---------- */
const walkingGraphs = new Map();
const roadSnap = 0.24;

function routeProjection(point, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = clamp(((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / (dx * dx + dz * dz), 0, 1);
  const x = a[0] + t * dx, z = a[1] + t * dz;
  return { t, point: [x,z], distance: Math.hypot(point[0] - x, point[1] - z) };
}

function walkingGraph(campus, buildings) {
  if (walkingGraphs.has(campus.id)) return walkingGraphs.get(campus.id);
  const roads = campus.roads.map(road => ({points:roadPoints(road),name:road.name}));
  for (const b of buildings) {
    const bridge = b.detail?.lake?.crossing;
    if (!bridge) continue;
    const angle = deg(b.rot || 0), c = Math.cos(angle), s = Math.sin(angle);
    const points = [bridge.start,bridge.end].map(([x,z])=>[b.x+c*x-s*z,b.z+s*x+c*z]);
    roads.push({points,name:b.name+'步行桥'});
  }
  const segments = [], joins = [];
  for (const {points,name} of roads) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i-1], b = points[i];
      const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
      if (length > 0.02) segments.push({ a, b, name, cuts: [0,1] });
    }
  }
  function join(a, at, b, bt) {
    a.cuts.push(at);
    b.cuts.push(bt);
    joins.push([a,at,b,bt]);
  }
  function endpoint(a, t, b) {
    const p = routeProjection(t ? a.b : a.a,b.a,b.b);
    if (p.distance <= roadSnap) join(a,t,b,p.t);
  }
  for (let i = 0; i < segments.length; i++) {
    const a = segments[i];
    const ux = a.b[0]-a.a[0], uz = a.b[1]-a.a[1];
    for (let j = i+1; j < segments.length; j++) {
      const b = segments[j];
      if (Math.min(a.a[0],a.b[0]) > Math.max(b.a[0],b.b[0])+roadSnap ||
          Math.max(a.a[0],a.b[0]) < Math.min(b.a[0],b.b[0])-roadSnap ||
          Math.min(a.a[1],a.b[1]) > Math.max(b.a[1],b.b[1])+roadSnap ||
          Math.max(a.a[1],a.b[1]) < Math.min(b.a[1],b.b[1])-roadSnap) continue;
      const vx = b.b[0]-b.a[0], vz = b.b[1]-b.a[1];
      const dx = b.a[0]-a.a[0], dz = b.a[1]-a.a[1];
      const determinant = ux*vz-uz*vx;
      if (Math.abs(determinant) > 1e-7) {
        const at = (dx*vz-dz*vx)/determinant, bt = (dx*uz-dz*ux)/determinant;
        if (at >= 0 && at <= 1 && bt >= 0 && bt <= 1) {
          join(a,at,b,bt);
          continue;
        }
      }
      endpoint(a,0,b); endpoint(a,1,b); endpoint(b,0,a); endpoint(b,1,a);
    }
  }
  const points = [], adjacency = [], edges = [], nodeIds = new Map();
  function node(segment, t) {
    const x = lerp(segment.a[0],segment.b[0],t), z = lerp(segment.a[1],segment.b[1],t);
    const key = Math.round(x*1000) + ',' + Math.round(z*1000);
    if (!nodeIds.has(key)) {
      nodeIds.set(key,points.length);
      points.push([x,z]);
      adjacency.push([]);
    }
    return nodeIds.get(key);
  }
  function connect(a,b,name) {
    if (a === b) return;
    const distance = Math.hypot(points[a][0]-points[b][0],points[a][1]-points[b][1]);
    adjacency[a].push([b,distance,name]);
    adjacency[b].push([a,distance,name]);
  }
  for (const segment of segments) {
    const nodes = segment.cuts.sort((a,b)=>a-b).map(t=>node(segment,t));
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i-1], b = nodes[i];
      if (a === b) continue;
      edges.push({a,b,name:segment.name});
      connect(a,b,segment.name);
    }
  }
  for (const [a,at,b,bt] of joins) connect(node(a,at),node(b,bt));
  const places = new Map(buildings.map(b=>[b.id,b]));
  const graph = {points,adjacency,edges,places};
  walkingGraphs.set(campus.id,graph);
  return graph;
}

function routeDoor(b) {
  const side = b.detail?.entrance?.side;
  if (!side) return [b.x,b.z];
  const [x,z] = b.detail.entrance.anchor || [
    side === '+x' ? b.w/2 : side === '-x' ? -b.w/2 : 0,
    side === '+z' ? b.d/2 : side === '-z' ? -b.d/2 : 0
  ];
  const angle = deg(b.rot || 0), c = Math.cos(angle), s = Math.sin(angle);
  return [b.x + c*x - s*z, b.z + s*x + c*z];
}

function nearestWalkingPoint(graph, entry) {
  let closest;
  for (const edge of graph.edges) {
    const projected = routeProjection(entry,graph.points[edge.a],graph.points[edge.b]);
    if (!closest || projected.distance < closest.distance) closest = {...projected,edge};
  }
  return closest;
}

function findWalkingRoute(graph, start, end) {
  const {points,adjacency} = graph;
  function snap(place) {
    if (place.mapPin) return place.mapPin;
    const entry = graph.places.get(place.detail?.routeVia) || place;
    const hit = nearestWalkingPoint(graph,routeDoor(entry));
    const reach = entry.detail?.entrance?.side ? 34 : Math.max(24,Math.hypot(entry.w,entry.d)/2+10);
    return hit && hit.distance <= reach ? hit : null;
  }
  const from = snap(start), to = snap(end);
  if (!from || !to) return null;
  const first = points.length, last = first+1, pathPoints = [...points,from.point,to.point];
  const links = adjacency.map(neighbors => neighbors.slice()).concat([[],[]]);
  function link(i,j,name) {
    const d = Math.hypot(pathPoints[i][0]-pathPoints[j][0],pathPoints[i][1]-pathPoints[j][1]);
    links[i].push([j,d,name]); links[j].push([i,d,name]);
  }
  link(first,from.edge.a,from.edge.name);
  link(first,from.edge.b,from.edge.name);
  link(last,to.edge.a,to.edge.name);
  link(last,to.edge.b,to.edge.name);
  if (from.edge === to.edge) link(first,last,from.edge.name);
  const distances = new Float64Array(links.length).fill(Infinity);
  const previous = new Int32Array(links.length).fill(-1);
  // 非负边权。仅扫描已发现但未定距的路口，同距按节点编号保持原路径。
  const frontier = [first];
  const roadNames = [];
  distances[first] = 0;
  while (frontier.length) {
    let slot = 0;
    for (let i=1;i<frontier.length;i++) {
      const a=frontier[i], b=frontier[slot];
      if (distances[a]<distances[b] || (distances[a]===distances[b] && a<b)) slot=i;
    }
    const current=frontier[slot], best=distances[current];
    frontier[slot]=frontier[frontier.length-1];
    frontier.pop();
    if (current===last) break;
    for (const [next,cost,name] of links[current]) {
      if (best+cost >= distances[next]) continue;
      if (distances[next]===Infinity) frontier.push(next);
      distances[next] = best+cost;
      previous[next] = current;
      roadNames[next] = name;
    }
  }
  if (!Number.isFinite(distances[last])) return null;
  const route = [], names = [];
  for (let i = last; i !== -1; i = previous[i]) {
    route.push(pathPoints[i]);
    if (i !== first) names.push(roadNames[i]);
  }
  return {points:route.reverse(),names:names.reverse(),distance:distances[last]};
}

function walkingDirections(route,to) {
  const labels = ['北','东北','东','东南','南','西南','西','西北'];
  const bearing = (a,b)=>Math.atan2(b[0]-a[0],a[1]-b[1]);
  const diff = (a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
  const legs = [];
  let from = 0, distance = 0, estimate = 0, previousAngle = null, roadName;
  function append(last) {
    const a = route.points[from], b = route.points[last];
    const angle = bearing(a,b);
    if (distance < 0.5) return;
    const direction = labels[(Math.round(angle / (Math.PI/4))+8)%8];
    const change = previousAngle === null ? 0 : diff(previousAngle,angle);
    const turn = Math.abs(change) < 0.52 ? '' : change < 0 ? '左转，' : '右转，';
    const roadLabel = roadName ? '沿' + roadName : '';
    const meters = Math.max(1,Math.round(distance/(distance < 15 ? 1 : 5))*(distance < 15 ? 1 : 5));
    legs.push({turn:turn.slice(0,2),road:roadName||"",direction,text:turn+roadLabel+'向'+direction+'走约 '+meters+' 米',from,to:last,dist:distance});
    previousAngle = angle;
  }
  for (let i=1; i<route.points.length; i++) {
    const a=route.points[i-1], b=route.points[i];
    const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if (length < 0.02) continue;
    const angle=bearing(a,b);
    const name = route.names[i-1];
    // 无名称的小段来自路网拼接，保留前后路名；同方向换路也要提示。
    const changesRoad = name && roadName && name !== roadName && distance >= 1;
    if (changesRoad || (distance >= 8 && length >= 3 && Math.abs(diff(estimate,angle)) > 0.65)) {
      append(i-1);
      from=i-1;
      distance=0;
    }
    if (name) roadName = name;
    distance+=length;
    estimate=bearing(route.points[from],b);
  }
  append(route.points.length-1);
  const arrival = to.mapPin ? '到达你在'+to.mapPin.edge.name+'标记的终点' :
    to.detail?.arrival || (to.approachName ? '到达'+to.approachName+'入口附近，'+to.name+'与其相连' : '到达'+to.name+'附近的步道入口');
  const last = route.points.length-1;
  legs.push({text:arrival,from:last,to:last,dist:0});
  return legs;
}


module.exports={roadPoints,walkingGraph,findWalkingRoute,walkingDirections,nearestWalkingPoint};
