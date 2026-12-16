/* ===== [S4] 环境：地面、道路、围墙、树木、路灯、旗杆 ===== */

/* 全局草地底板（两个校区共用） */
function addBaseGround() {
  const tex = grassTexture('#5f7d43').clone();
  tex.needsUpdate = true;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(150, 150);
  const mat = new THREE.MeshLambertMaterial({ map: tex });
  const geo = new THREE.PlaneGeometry(9000, 9000);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -0.04;
  mesh.receiveShadow = true;
  scene.add(mesh);
}

function addGround(campus, group) {
  // 校园外圈先铺一层远景地景，避免校区轮廓外大片空白；范围给足，边缘落到天景色上不显边。
  const span = Math.max(campus.size[0], campus.size[1]) * 9;
  const skirt = new THREE.Mesh(
    new THREE.PlaneGeometry(span, span),
    new THREE.MeshLambertMaterial({ map: surroundTexture(campus.ground || '#71984f') })
  );
  skirt.rotation.x = -Math.PI / 2;
  skirt.position.y = 0.004;
  group.add(skirt);

  const tex = grassTexture(campus.ground || '#71984f').clone();
  tex.needsUpdate = true;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(campus.size[0] / 26, campus.size[1] / 26);
  let geo;
  if (campus.outline) {
    const shape = new THREE.Shape(campus.outline.map(([x, z]) => new THREE.Vector2(x, -z)));
    geo = new THREE.ShapeGeometry(shape);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) / campus.size[0] + 0.5, uv.getY(i) / campus.size[1] + 0.5);
    }
  } else {
    geo = new THREE.PlaneGeometry(campus.size[0] + 4, campus.size[1] + 4);
  }
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex }));
  mesh.position.y = 0.01;
  mesh.receiveShadow = true;
  group.add(mesh);
}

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
  const visited = new Uint8Array(links.length);
  const roadNames = [];
  distances[first] = 0;
  while (true) {
    let current = -1, best = Infinity;
    distances.forEach((value,i) => {
      if (!visited[i] && value < best) { best = value; current = i; }
    });
    if (current < 0) return null;
    if (current === last) break;
    visited[current] = 1;
    for (const [next,cost,name] of links[current]) {
      if (best+cost >= distances[next]) continue;
      distances[next] = best+cost;
      previous[next] = current;
      roadNames[next] = name;
    }
  }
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
    legs.push({text:turn+roadLabel+'向'+direction+'走约 '+meters+' 米',from,to:last});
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
  legs.push({text:arrival,from:last,to:last});
  return legs;
}

function showWalkingRoute(route, group) {
  const overlay = new THREE.Group();
  overlay.name = 'walking-route';
  overlay.renderOrder = 1;
  // 导航标线在树冠上仍可辨认，按正常透明物件顺序在建筑标签下绘制。
  const overlayMaterial = color => new THREE.MeshBasicMaterial({
    color:new THREE.Color(color).convertSRGBToLinear(),toneMapped:false,fog:false, transparent:true, depthTest:false, depthWrite:false, side:THREE.DoubleSide
  });
  const material = overlayMaterial('#6e9fb1');
  const radius = 1.50, height = 0.65;
  const joints = new THREE.InstancedMesh(new THREE.CircleGeometry(radius,12).rotateX(-Math.PI/2),material,route.points.length);
  const frame = new THREE.Matrix4();
  route.points.forEach(([x,z],i)=>joints.setMatrixAt(i,frame.makeTranslation(x,height,z)));
  overlay.add(joints);
  const positions = [], arrows = [], offsets = [0];
  let travelled = 0;
  const spacing = clamp(route.distance / 8, 11, 32);
  let nextArrow = Math.min(spacing / 2, route.distance / 2);
  for (let i = 1; i < route.points.length; i++) {
    const [ax,az] = route.points[i-1], [bx,bz] = route.points[i];
    const dx = bx-ax, dz = bz-az, length = Math.hypot(dx,dz);
    if (length < 0.001) { offsets.push(positions.length/3); continue; }
    const x = dz/length*radius, z = -dx/length*radius;
    positions.push(ax-x,height,az-z, ax+x,height,az+z, bx+x,height,bz+z,
      ax-x,height,az-z, bx+x,height,bz+z, bx-x,height,bz-z);
    const ux = dx/length, uz = dz/length;
    while (nextArrow <= travelled+length) {
      const cx = ax+ux*(nextArrow-travelled), cz = az+uz*(nextArrow-travelled);
      arrows.push(cx+ux*2.2,height,cz+uz*2.2,
        cx-ux*1.3+x*0.85,height,cz-uz*1.3+z*0.85,
        cx-ux*1.3-x*0.85,height,cz-uz*1.3-z*0.85);
      nextArrow += spacing;
    }
    offsets.push(positions.length/3);
    travelled += length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  overlay.add(new THREE.Mesh(geometry,material));
  const section = new THREE.Mesh(geometry.clone(),overlayMaterial('#0055a1'));
  section.name = 'guide-section';
  section.userData.offsets = offsets;
  section.renderOrder = 1;
  overlay.add(section);
  const halo = new THREE.Mesh(new THREE.RingGeometry(2.9,3.65,32).rotateX(-Math.PI/2),overlayMaterial('#ffffff'));
  halo.name = 'guide-turn';
  halo.renderOrder = 4;
  overlay.add(halo);
  const arrowsGeo = new THREE.BufferGeometry();
  arrowsGeo.setAttribute('position',new THREE.Float32BufferAttribute(arrows,3));
  const directionArrows = new THREE.Mesh(arrowsGeo,overlayMaterial('#ffffff'));
  directionArrows.renderOrder = 2;
  overlay.add(directionArrows);
  for (const [point,color] of [[route.points[0],'#14856d'],[route.points[route.points.length-1],'#ba4b37']]) {
    const marker = new THREE.Mesh(new THREE.CircleGeometry(2.65,24).rotateX(-Math.PI/2),
      overlayMaterial(color));
    marker.renderOrder = 3;
    marker.position.set(point[0],height+0.05,point[1]);
    // 固定屏幕大小的程序化字牌在长路线和窄屏上也能分辨。
    const first = point === route.points[0];
    const canvas = makeCanvas(96,96), ctx = canvas.getContext('2d');
    ctx.beginPath(); ctx.arc(48,48,40,0,2*Math.PI);
    ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 48px sans-serif'; ctx.textAlign='center';
    ctx.textBaseline='middle'; ctx.fillText(first?'起':'终',48,50);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({map:canvasTexture(canvas,null),transparent:true,
      sizeAttenuation:false,depthTest:false,depthWrite:false,toneMapped:false, fog:false}));
    const size = 60 * Math.tan(deg(camera.fov)/2) / Math.max(280,renderer.domElement.clientHeight);
    label.scale.setScalar(size); label.center.set(first?0.91:0.09,0.09);
    label.position.copy(marker.position); label.renderOrder=8;
    label.name=first?'guide-start-label':'guide-end-label';
    overlay.add(label,marker);
  }
  group.add(overlay);
  return overlay;
}

function addPavedRoad(road, points, group, materials, junctions, surfaceHeight) {
  // 只在绘制时跳过重合点，保留导航中心线的全部实测节点。
  const line = points.filter((p,i) => !i || Math.hypot(p[0]-points[i-1][0],p[1]-points[i-1][1]) > 0.001);
  if (line.length < 2) return;
  const last = line.length - 1;
  const closed = Math.hypot(line[0][0]-line[last][0],line[0][1]-line[last][1]) < 0.001;
  const normals = [], distances = [0];
  for (let i = 1; i < line.length; i++) {
    const dx = line[i][0]-line[i-1][0], dz = line[i][1]-line[i-1][1];
    const length = Math.hypot(dx,dz);
    normals.push([-dz/length, dx/length]);
    distances.push(distances[i-1]+length);
  }
  // 转角两侧共用同一截面。短段和长段交会时也能保持平行道缘。
  const crossSections = line.map((_,i) => {
    const prev = normals[i === 0 && closed ? last-1 : Math.max(0,i-1)];
    const next = normals[i === last && closed ? 0 : Math.min(i,last-1)];
    const nx = prev[0]+next[0], nz = prev[1]+next[1];
    const length = Math.hypot(nx,nz);
    if (length < 0.001) return next;
    const scale = Math.min(2,2/length)/length;
    return [nx*scale,nz*scale];
  });
  function ribbon(width,height,material,name,marked=false) {
    const vertices = [], indices = [], uv = [];
    line.forEach(([x,z],i) => {
      const [nx,nz] = crossSections[i];
      for (const side of [-1,1]) {
        const px = x + nx*side*width/2, pz = z + nz*side*width/2;
        vertices.push(px,height,pz);
        if (marked) uv.push((side+1)/2,distances[i]/12);
        else uv.push(px/4,pz/4);
      }
      if (i > 0) {
        const j = (i-1)*2;
        indices.push(j,j+1,j+2,j+1,j+3,j+2);
      }
    });
    // 跨越两条命名道路的拐角，以及三支路的会合处，填补截面外侧的窄缺口。
    for (const i of [0,last]) {
      const [x,z] = line[i];
      const key = [road.surface || 'asphalt',x,z].join('|');
      if (closed || marked || junctions.get(key) !== road) continue;
      const start = vertices.length/3;
      vertices.push(x,height,z); uv.push(x/4,z/4);
      for (let j=0; j<16; j++) {
        const angle = j*Math.PI/8;
        const px = x + Math.cos(angle)*width/2, pz = z - Math.sin(angle)*width/2;
        vertices.push(px,height,pz); uv.push(px/4,pz/4);
        indices.push(start,start+1+j,start+1+(j+1)%16);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry,material);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const width = road.width || 6;
  if (surfaceHeight) {
    if (road.surface === 'ring') ribbon(width+1.45,0.031,materials.curb,road.name+'路缘');
    ribbon(width,surfaceHeight,materials[road.surface],road.name);
    return;
  }
  const walkWidth = road.walkWidth ?? 2.4;
  if (walkWidth > 0) {
    ribbon(width+2*walkWidth,0.023,materials.sidewalk,road.name+'人行道');
    ribbon(width+2*Math.min(walkWidth,0.19),0.031,materials.curb,road.name+'路缘');
  }
  // 沥青连成一面；较低的缘石、步道在支路口自然收口，避免铺砖延伸到车道中心。
  const marked = road.marked !== false;
  ribbon(width,0.058,marked ? materials.marked : materials.asphalt,road.name,marked);
}

function addRoads(campus,group) {
  const heights = {plaza:0.041, trail:0.045, path:0.048, stone:0.051, ring:0.055};
  const materials = {
    curb: new THREE.MeshLambertMaterial({color:'#b1a99c'}),
    asphalt: new THREE.MeshLambertMaterial({map:asphaltTexture(false)})
  };
  const endpoints = new Map(), junctions = new Map();
  for (const road of campus.roads || []) {
    const points = road.points || [];
    if (points.length < 2) continue;
    for (const [x,z] of [points[0],points[points.length-1]]) {
      const key = [road.surface || 'asphalt',x,z].join('|');
      const other = endpoints.get(key);
      if (other && other !== road) {
        const narrow = (other.width || 6) <= (road.width || 6) ? other : road;
        endpoints.set(key,narrow);
        junctions.set(key,narrow);
      } else endpoints.set(key,road);
    }
  }
  for (const road of campus.roads || []) {
    const height = heights[road.surface];
    if (!height && road.marked !== false && !materials.marked) {
      materials.marked = new THREE.MeshLambertMaterial({map:asphaltTexture(true)});
    }
    const surface = height ? road.surface : 'sidewalk';
    if (!materials[surface]) materials[surface] = new THREE.MeshLambertMaterial({map:roadPavingTexture(surface)});
    addPavedRoad(road,roadPoints(road),group,materials,junctions,height);
  }
}

/* 围墙（实例化，门口留豁口） */
function addWall(campus, group) {
  const gates = currentCampusBuildings(campus.id).filter(b => b.cat === '校门');
  const hw = campus.size[0] / 2 - 1.0, hd = campus.size[1] / 2 - 1.0;
  const segs = [];
  const step = 9;
  function nearGate(x, z) {
    return gates.some(g => {
      const dx = Math.abs(g.x - x), dz = Math.abs(g.z - z);
      if (g.detail && (g.detail.colonnade || g.detail.entryWall)) {
        const alongZ = Math.abs(g.rot) % 180 === 90;
        return (alongZ ? dx : dz) < 55 && (alongZ ? dz : dx) < g.w / 2 + step / 2;
      }
      return Math.hypot(dx, dz) < 15;
    });
  }
  const outline = campus.outline || [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  outline.forEach(function (a, i) {
    const b = outline[(i + 1) % outline.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const total = Math.hypot(dx, dz);
    const rot = -Math.atan2(dz, dx);
    for (let distance = 0; distance < total; distance += step) {
      const len = Math.min(step, total - distance);
      const t = (distance + len / 2) / total;
      const x = a[0] + t * dx, z = a[1] + t * dz;
      if (!nearGate(x, z)) segs.push({ x, z, len: len - 0.35, rot });
    }
  });
  if (!segs.length) return;
  const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
  const body = new THREE.InstancedMesh(bodyGeo, new THREE.MeshLambertMaterial({ color: 0xd6cdbb }), segs.length);
  const cap = new THREE.InstancedMesh(bodyGeo, new THREE.MeshLambertMaterial({ color: 0x9e9484 }), segs.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  segs.forEach((sg, i) => {
    e.set(0, sg.rot, 0); q.setFromEuler(e);
    p.set(sg.x, 1.25, sg.z); s.set(sg.len, 2.5, 0.55);
    m.compose(p, q, s); body.setMatrixAt(i, m);
    p.set(sg.x, 2.55, sg.z); s.set(sg.len + 0.15, 0.16, 0.85);
    m.compose(p, q, s); cap.setMatrixAt(i, m);
  });
  body.castShadow = true; body.receiveShadow = true;
  group.add(body); group.add(cap);
}

function foliageTexture() {
  const key = 'foliage';
  if (texCache.has(key)) return texCache.get(key);
  const c = makeCanvas(128, 128), ctx = c.getContext('2d'), rnd = mulberry32(63);
  ctx.fillStyle = '#eeeeee';
  ctx.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 980; i++) {
    const x = rnd() * c.width, y = rnd() * c.height;
    ctx.fillStyle = rnd() < 0.56 ? 'rgba(65,65,65,.11)' : 'rgba(255,255,255,.37)';
    ctx.beginPath();
    ctx.ellipse(x, y, 1.2 + rnd() * 2.5, 0.5 + rnd() * 1.4, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = canvasTexture(c, [1, 1]);
  texCache.set(key, texture);
  return texture;
}

function foliageGeometry(clusters, seed) {
  const rounded = new THREE.IcosahedronGeometry(1, 1);
  const simple = new THREE.IcosahedronGeometry(1, 0);
  const pos = [], norm = [], uv = [], colors = [];
  const normal = new THREE.Vector3();
  clusters.forEach(function ([cx, cy, cz, rx, ry, rz, taper = 0], n) {
    const sphere = isMobile && n > 0 ? simple : rounded;
    const points = sphere.getAttribute('position'), tex = sphere.getAttribute('uv');
    const phase = seed + n * 2.37;
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i), y = points.getY(i), z = points.getZ(i);
      const lobe = Math.sin(5.1 * x + 3.4 * z + phase) * Math.cos(4.7 * y - 2 * z);
      const irregular = 1 + lobe * 0.155 + Math.sin(7.5 * z + 2.0 * y - phase) * 0.062;
      const profile = 1 - taper * (y + 1) / 2;
      pos.push(cx + x * rx * irregular * profile, cy + y * ry * irregular, cz + z * rz * irregular * profile);
      normal.set(x / rx, y / ry, z / rz).normalize();
      norm.push(normal.x, normal.y, normal.z);
      uv.push(tex.getX(i), tex.getY(i));
      const value = clamp(0.74 + y * 0.115 + lobe * 0.11 + Math.sin(phase + 1.2) * 0.065, 0.46, 0.95);
      colors.push(value * 0.98, value, value * 0.89);
    }
  });
  rounded.dispose();
  simple.dispose();
  const mesh = new THREE.BufferGeometry();
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  mesh.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  mesh.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  mesh.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return mesh;
}

/* 树木（实例化）：行道树 + 公园/湖畔树丛 + 灌木花丛 */
function addTrees(campus, group) {
  const buildings = currentCampusBuildings(campus.id);
  // 避让热循环预计算：每栋楼的旋转 cos/sin 与外接半径、每条道路的包围盒
  const rotCos = buildings.map(b => Math.cos(deg(b.rot || 0)));
  const rotSin = buildings.map(b => Math.sin(deg(b.rot || 0)));
  const boxR = buildings.map(b => b._waterRings ? Math.max(b.w, b.d) + 60 : Math.hypot(b.w || 0, b.d || 0) / 2 + 12);
  const roads = (campus.roads || []).map(r => {
    const pts = roadPoints(r);
    let l = Infinity, rr = -Infinity, n = Infinity, s = -Infinity;
    for (const [px, pz] of pts) { if (px < l) l = px; if (px > rr) rr = px; if (pz < n) n = pz; if (pz > s) s = pz; }
    return {
      pts, box: [l, rr, n, s], w: r.width || 6, surface: r.surface,
      shoulder: r.surface ? 0 : (r.walkWidth ?? 2.4),
      treeSpacing: Number.isFinite(r.treeSpacing) && r.treeSpacing >= 4 ? r.treeSpacing : 0,
      treeSide: r.treeSide === -1 || r.treeSide === 1 ? r.treeSide : 0
    };
  });
  const halfW = campus.size[0] / 2 - 6, halfD = campus.size[1] / 2 - 6;
  const rnd = mulberry32(hashStr(campus.id) + 23);

  function distToSeg(px, pz, a, b) {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l2 = dx * dx + dz * dz;
    if (l2 < 0.001) return Math.hypot(px - a[0], pz - a[1]);
    let t = ((px - a[0]) * dx + (pz - a[1]) * dz) / l2;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
  }
  function insideEntry(b, localX, localZ) {
    const entrance = b.detail && b.detail.entrance;
    if (!entrance || FLAT_TYPES[b.cat] || b.cat === '校门') return false;
    const side = entrance.side || '+z';
    const acrossX = side.endsWith('x');
    const sign = side.startsWith('-') ? -1 : 1;
    const face = entrance.anchor ? entrance.anchor[acrossX ? 0 : 1] : sign * (acrossX ? b.w : b.d) / 2;
    const along = entrance.anchor ? entrance.anchor[acrossX ? 1 : 0] : 0;
    const ahead = sign * ((acrossX ? localX : localZ) - face);
    const across = (acrossX ? localZ : localX) - along;
    return ahead >= -2 && ahead < 9
      && Math.abs(across) < (entrance.width || 14) / 2 + 4;
  }
  function insideBuilding(x, z, pad) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const bx = x - b.x, bz = z - b.z;
      if (Math.abs(bx) > boxR[i] || Math.abs(bz) > boxR[i]) continue;
      if (b._waterRings) {
        if (shapedLakeContains(b, x, z)) return true;
        const crossing = b.detail.lake.crossing;
        if (crossing) {
          const c = rotCos[i], s = rotSin[i];
          const dx = bx, dz = bz;
          if (distToSeg(c * dx + s * dz, c * dz - s * dx, crossing.start, crossing.end) < crossing.width / 2 + 4) return true;
        }
        continue;
      }
      if (b.cat === '公园') continue;
      const p = (b.cat === '雕塑' ? 8.0 : (pad == null ? 3.0 : pad));
      const ex = b.w / 2 + p, ez = b.d / 2 + p;
      const dx = bx, dz = bz;
      const c = rotCos[i], s = rotSin[i];
      const localX = c * dx + s * dz, localZ = c * dz - s * dx;
      // 校门中部的通行带与门前斑马线留空。
      if (b.cat === '校门' && Math.abs(localX) < b.w / 2 + 2 && Math.abs(localZ) < b.d / 2 + 14) return true;
      if (Math.abs(localX) < ex && Math.abs(localZ) < ez) return true;
      const plaza = b.detail?.plaza;
      if (plaza && Math.abs(localX-(plaza.dx || 0)) < plaza.w/2+p &&
          Math.abs(localZ-(plaza.dz || 0)) < plaza.d/2+p) return true;
      if (insideEntry(b, localX, localZ)) return true;
    }
    return false;
  }
  function nearRoad(x, z, extra, exceptRoad) {
    for (let i = 0; i < roads.length; i++) {
      const rd = roads[i];
      if (rd === exceptRoad) continue;
      const clearance = rd.w / 2 + Math.max(extra ?? 1.5, rd.shoulder + 0.4);
      const b = rd.box;
      if (x < b[0] - clearance || x > b[1] + clearance || z < b[2] - clearance || z > b[3] + clearance) continue;
      for (let k = 0; k < rd.pts.length - 1; k++) {
        if (distToSeg(x, z, rd.pts[k], rd.pts[k + 1]) < clearance) return true;
      }
    }
    return false;
  }
  function insideCampus(x, z) {
    const outline = campus.outline;
    if (!outline) return Math.abs(x) <= halfW && Math.abs(z) <= halfD;
    let inside = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [ax, az] = outline[j], [bx, bz] = outline[i];
      if ((az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az)) inside = !inside;
    }
    return inside;
  }
  const trees = [];
  // 间距检查用网格哈希（等价判据，O(n²)→相邻 3×3 格）
  const TREE_CELL = 10.8;
  const treeGrid = new Map();
  function treeNear(x, z, size) {
    const gx0 = Math.floor(x / TREE_CELL), gz0 = Math.floor(z / TREE_CELL);
    for (let gx = gx0 - 1; gx <= gx0 + 1; gx++) {
      for (let gz = gz0 - 1; gz <= gz0 + 1; gz++) {
        const bucket = treeGrid.get(gx * 4096 + gz);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const t = bucket[k];
          if ((x - t.x) ** 2 + (z - t.z) ** 2 < (2.7 * (size + t.size)) ** 2) return true;
        }
      }
    }
    return false;
  }
  function addTree(x, z, size, type, bloom) {
    if (!insideCampus(x, z) || insideBuilding(x, z, 0.9) || nearRoad(x, z, 2.6)) return;
    if (treeNear(x, z, size)) return;
    const tree = {
      x, z, size, type, bloom,
      height: size * (0.84 + rnd() * 0.31),
      width: size * (0.91 + rnd() * 0.36),
      depth: size * (0.95 + rnd() * 0.28),
      yaw: rnd() * Math.PI * 2,
      tone: rnd()
    };
    trees.push(tree);
    const key = Math.floor(x / TREE_CELL) * 4096 + Math.floor(z / TREE_CELL);
    const bucket = treeGrid.get(key);
    if (bucket) bucket.push(tree); else treeGrid.set(key, [tree]);
  }
  function treeType(pineChance) {
    const choice = rnd();
    return choice < pineChance ? 2 : choice < 0.48 ? 0 : 1;
  }
  // 春花树丛按图录入范围，仍共用原有树冠实例和道路、水面避让。
  const planting = campus.planting;
  if (planting) {
    for (const { center, radii, count, color, size } of planting.flowers || []) {
      const target = trees.length + Math.round(count * (isMobile ? 0.58 : 1));
      const bloom = new THREE.Color(color);
      for (let i = 0; i < count * 7 && trees.length < target; i++) {
        const angle = rnd() * Math.PI * 2, radius = Math.sqrt(rnd());
        const x = center[0] + radii[0] * radius * Math.cos(angle);
        const z = center[1] + radii[1] * radius * Math.sin(angle);
        addTree(x, z, size * (0.88 + rnd() * 0.24), 0, bloom);
      }
    }
  }
  // 按整条中心线的累计距离布树，短折线和曲线采样点不会打断树列。
  roads.forEach(function (rd) {
    if (rd.surface && !rd.treeSpacing) return;
    const spacing = (rd.treeSpacing || (rd.w >= 8 ? 15 : 19)) * (isMobile ? 1.23 : 1);
    const sides = rd.treeSide ? [rd.treeSide] : [-1, 1];
    for (const side of sides) {
      let next = spacing * (side > 0 ? 0.74 : 0.41);
      const rowType = treeType(0);
      for (let k = 1; k < rd.pts.length; k++) {
        const [ax, az] = rd.pts[k - 1], [bx, bz] = rd.pts[k];
        const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
        if (length < 0.01) continue;
        while (next <= length) {
          const at = next / length;
          next += spacing * (0.92 + rnd() * 0.16);
          if (!rd.treeSpacing && rnd() < 0.16) continue;
          const offset = side * (rd.w / 2 + Math.max(3.15, rd.shoulder + 1.1) + rnd() * 0.8);
          const x = ax + at * dx - dz / length * offset;
          const z = az + at * dz + dx / length * offset;
          // 较大的路口视距只用于其他道路，避免在支路交会处种到转角。
          if (nearRoad(x, z, 4.8, rd)) continue;
          const size = rd.treeSpacing ? 1.06 + rnd() * 0.32 : 0.78 + rnd() * 0.42;
          addTree(x, z, size, rd.treeSpacing ? rowType : treeType(0.045));
        }
        next -= length;
      }
    }
  });

  function localToWorld(b, x, z) {
    const angle = deg(b.rot || 0), c = Math.cos(angle), s = Math.sin(angle);
    return [b.x + c * x - s * z, b.z + s * x + c * z];
  }
  buildings.forEach(function (b) {
    if (b.cat === '公园') {
      if (b.detail?.garden) return;
      // 树丛靠园地两翼布置，保留亭子、曲径和中间的草地。
      for (const [sideX, sideZ] of [[-0.31, -0.34], [0.31, -0.26], [0.31, 0.34]]) {
        for (let i = 0; i < 5; i++) {
          const [x, z] = localToWorld(b, (sideX + (rnd() - 0.5) * 0.25) * b.w,
            (sideZ + (rnd() - 0.5) * 0.18) * b.d);
          addTree(x, z, 0.76 + rnd() * 0.48, treeType(0.08));
        }
      }
    } else if (b.cat === '湖') {
      const w = b.w / 2, d = b.d / 2;
      const banks = b._waterRings
        ? b._waterRings.map(basin => basin.outer.map(p => [p.x, -p.y]))
        : [[[-w, -d], [w, -d], [w, d], [-w, d]]];
      const crossing = b.detail && b.detail.lake && b.detail.lake.crossing;
      for (const bank of banks) {
        const lengths = bank.map(([x, z], i) => {
          const [nx, nz] = bank[(i + 1) % bank.length];
          return Math.hypot(nx - x, nz - z);
        });
        const perimeter = lengths.reduce((sum, length) => sum + length, 0);
        const count = Math.max(4, Math.round(perimeter / (isMobile ? 25 : 19)));
        const signedArea = bank.reduce((sum, [x, z], i) => {
          const [nx, nz] = bank[(i + 1) % bank.length];
          return sum + x * nz - z * nx;
        }, 0);
        const outward = Math.sign(signedArea);
        for (let i = 0; i < count; i++) {
          if (rnd() < 0.34) continue;
          let distance = (i + 0.2 + rnd() * 0.65) * perimeter / count;
          let edge = 0;
          while (edge < lengths.length - 1 && distance >= lengths[edge]) {
            distance -= lengths[edge];
            edge++;
          }
          const [ax, az] = bank[edge], [bx, bz] = bank[(edge + 1) % bank.length];
          const length = lengths[edge];
          if (length < 0.01) continue;
          const gap = (3 + rnd() * 3) * outward;
          const lx = ax + (bx - ax) * distance / length + (bz - az) / length * gap;
          const lz = az + (bz - az) * distance / length - (bx - ax) / length * gap;
          if (crossing && distToSeg(lx, lz, crossing.start, crossing.end) < crossing.width / 2 + 5) continue;
          const [x, z] = localToWorld(b, lx, lz);
          addTree(x, z, 0.77 + rnd() * 0.62, rnd() < 0.74 ? 3 : 1);
        }
      }
    }
  });

  // 对照全景中能辨认的广场树列与成片林地。
  if (planting) {
    for (const { start, end, count } of planting.rows) {
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const x = lerp(start[0], end[0], t), z = lerp(start[1], end[1], t);
        addTree(x, z, 0.92 + rnd() * 0.25, 1);
      }
    }
    for (const { center, radii, count, type } of planting.groves) {
      const desired = Math.round(count * (isMobile ? 0.66 : 1));
      const target = trees.length + desired;
      for (let i = 0; i < desired * 5 && trees.length < target; i++) {
        const angle = rnd() * Math.PI * 2, radius = Math.sqrt(rnd());
        const x = center[0] + radii[0] * radius * Math.cos(angle);
        const z = center[1] + radii[1] * radius * Math.sin(angle);
        if (insideBuilding(x, z, 2)) continue;
        addTree(x, z, 0.75 + rnd() * 0.48, type ?? treeType(0.048));
      }
    }
  }

  // 围墙旁保留断续的绿带，避免形成一整圈等高树墙。
  const gates = buildings.filter(b => b.cat === '校门');
  const outline = campus.outline || [[-halfW, -halfD], [halfW, -halfD], [halfW, halfD], [-halfW, halfD]];
  outline.forEach(function ([ax, az], i) {
    const [bx, bz] = outline[(i + 1) % outline.length];
    const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
    for (let distance = 8 + rnd() * 7; distance < length - 7; distance += 11 + rnd() * (isMobile ? 17 : 12)) {
      if (rnd() < 0.28) continue;
      const inset = 5 + rnd() * 7;
      const x = ax + (dx * distance - dz * inset) / length;
      const z = az + (dz * distance + dx * inset) / length;
      if (gates.some(b => Math.hypot(x - b.x, z - b.z) < b.w / 2 + 9)) continue;
      addTree(x, z, 0.69 + rnd() * 0.50, treeType(0.045));
    }
  });

  // 散布的绿地树集中在小片草地，保留可看见的开敞地面。
  const parks = buildings.filter(b => b.cat === '公园');
  const target = clamp(Math.round(campus.size[0] * campus.size[1] / (isMobile ? 1690 : 1140)),
    isMobile ? 198 : 275, isMobile ? 365 : 560);
  for (let tries = 0; tries < 1450 && trees.length < target; tries++) {
    const x = (rnd() * 2 - 1) * (halfW - 5), z = (rnd() * 2 - 1) * (halfD - 5);
    if (parks.some(b => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2)) continue;
    if (gates.some(b => Math.hypot(x - b.x, z - b.z) < b.w / 2 + 8)) continue;
    if (insideBuilding(x, z, 2.8)) continue;
    addTree(x, z, 0.69 + rnd() * 0.53, treeType(0.11));
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  const bark = new THREE.MeshLambertMaterial({ color: '#614735' });
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.19, 0.34, 4.6, 7), bark, trees.length);
  trunk.name = 'campus-tree-trunks';
  const up = new THREE.Vector3(0, 1, 0);
  const branchAxis = new THREE.Vector3();
  const branchesPerTree = isMobile ? 1 : 3;
  const branches = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.115, 1, 5),
    bark, trees.length * branchesPerTree);
  trees.forEach(function (t, i) {
    q.identity();
    p.set(t.x, 2.29 * t.height, t.z);
    sc.set(t.size, t.height, t.size);
    m.compose(p, q, sc);
    trunk.setMatrixAt(i, m);
    for (let j = 0; j < branchesPerTree; j++) {
      const angle = t.yaw + j * 2.42;
      const reach = (0.83 + j * 0.17) * t.width;
      const start = (2.7 + j * 0.22) * t.height;
      const rise = (1.45 - j * 0.09) * t.height;
      branchAxis.set(Math.cos(angle) * reach, rise, Math.sin(angle) * reach);
      const length = branchAxis.length();
      p.set(t.x + branchAxis.x / 2, start + rise / 2, t.z + branchAxis.z / 2);
      q.setFromUnitVectors(up, branchAxis.divideScalar(length));
      sc.set(t.size, length, t.size);
      m.compose(p, q, sc);
      branches.setMatrixAt(i * branchesPerTree + j, m);
    }
  });
  trunk.castShadow = true;
  group.add(trunk, branches);

  const palette = ['#28451b', '#3c541f', '#315429', '#456135', '#334c22', '#536136'].map(v => new THREE.Color(v));
  const shade = new THREE.Color();
  const leafMaterial = new THREE.MeshLambertMaterial({ map: foliageTexture(), vertexColors: true });
  // 每种树冠由错开的叶簇组成，主叶簇与侧枝共用一份实例化网格。
  const crowns = [
    [
      [0, 5.5, 0, 2.42, 2.12, 2.16], [-1.5, 5.41, 0.18, 1.32, 1.48, 1.19],
      [1.17, 6.02, 0.2, 1.64, 1.55, 1.42], [-0.26, 7.05, -0.68, 1.63, 1.34, 1.48],
      [0.5, 4.98, 1.21, 1.37, 1.15, 1.34]
    ],
    [
      [0, 5.57, 0, 2.62, 1.7, 2.2], [-1.82, 5.45, -0.16, 1.56, 1.32, 1.41],
      [1.5, 5.82, 0.24, 1.68, 1.34, 1.6], [-0.63, 6.6, 0.73, 1.78, 1.21, 1.38],
      [0.84, 5.75, -1.47, 1.49, 1.31, 1.36]
    ],
    [
      [0, 4.14, 0, 2.2, 1.53, 1.91, 0.54], [-0.22, 5.29, 0.08, 1.7, 1.63, 1.62, 0.62],
      [0.15, 6.89, -0.04, 1.39, 1.67, 1.29, 0.64], [0.13, 8.23, 0, 0.89, 1.45, 0.82, 0.73]
    ],
    [
      [0, 5.45, 0, 2.56, 1.85, 2.46], [-1.7, 4.42, 0.24, 1.15, 2.18, 1.36],
      [1.84, 4.5, 0.16, 1.15, 2.08, 1.21], [0.05, 4.35, 1.77, 1.3, 1.83, 1.14],
      [-0.15, 4.63, -1.57, 1.49, 1.88, 1.35]
    ]
  ];
  crowns.forEach(function (clusters, type) {
    const list = trees.filter(t => t.type === type);
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(foliageGeometry(clusters, 17 + type * 9), leafMaterial, list.length);
    mesh.name = 'campus-tree-crowns';
    list.forEach(function (t, i) {
      q.setFromEuler(new THREE.Euler(0, t.yaw, 0));
      p.set(t.x, 0, t.z);
      sc.set(t.width, t.height, t.depth);
      m.compose(p, q, sc);
      mesh.setMatrixAt(i, m);
      const color = palette[Math.floor(t.tone * palette.length)];
      if (t.bloom) {
        shade.copy(t.bloom).lerp(color, 0.12 + t.tone * 0.06);
      } else {
        shade.copy(color).multiplyScalar(type === 2 ? 0.80 : type === 3 ? 0.97 : 1);
      }
      mesh.setColorAt(i, shade);
    });
    mesh.castShadow = true;
    group.add(mesh);
  });
  // 灌木
  const shrubs = [];
  roads.forEach(function (rd) {
    if (rd.surface) return;
    const pts = rd.pts;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 12) continue;
      const nx = -dz / len, nz = dx / len;
      const n = Math.max(1, Math.round(len / 21));
      for (let i = 0; i < n; i++) {
        for (let side = -1; side <= 1; side += 2) {
          if (rnd() < 0.68) continue;
          const t = (i + 0.25 + rnd() * 0.5) / n;
          const off = rd.w / 2 + 3.4 + rnd() * 1.1;
          const x = a[0] + dx * t + nx * off * side;
          const z = a[1] + dz * t + nz * off * side;
          if (insideBuilding(x, z, 0.4)) continue;
          if (!insideCampus(x, z) || nearRoad(x, z, 2.8)) continue;
          const size = 0.67 + rnd() * 0.58;
          shrubs.push([x, z, size]);
          const ox = x + (rnd() - 0.5) * 2.2, oz = z + (rnd() - 0.5) * 2.2;
          if (!insideBuilding(ox, oz, 0.4) && insideCampus(ox, oz) && !nearRoad(ox, oz, 2.8)) {
            shrubs.push([ox, oz, size * 0.8]);
          }
        }
      }
    }
  });
  if (shrubs.length) {
    const shrubGeo = foliageGeometry([[0,0.04,0,0.9,0.64,0.77],[-0.43,0,0.3,0.52,0.49,0.53],[0.34,0.11,0.22,0.55,0.56,0.48]], 9);
    const shrubMaterial = new THREE.MeshLambertMaterial({ map: foliageTexture(), vertexColors: true, color: '#4a6037' });
    const shrubMesh = new THREE.InstancedMesh(shrubGeo, shrubMaterial, shrubs.length);
    shrubs.forEach(function (it, i) {
      q.setFromEuler(new THREE.Euler(0, i, 0));
      p.set(it[0], 0.37 * it[2], it[1]);
      sc.set(it[2], it[2] * 0.75, it[2]);
      m.compose(p, q, sc); shrubMesh.setMatrixAt(i, m);
    });
    shrubMesh.castShadow = true;
    group.add(shrubMesh);
  }
  // 建筑周边灌木带
  const hedgeSpots = [];
  buildings.forEach(function (b) {
    if (FLAT_TYPES[b.cat] || b.cat === '校门' || b.cat === '雕塑') return;
    const hx = b.w / 2 + 1.5, hz = b.d / 2 + 1.5;
    const nx = Math.max(2, Math.round(b.w / 13)), nz = Math.max(1, Math.round(b.d / 13));
    const angle = deg(b.rot || 0), c = Math.cos(angle), s = Math.sin(angle);
    function addHedge(localX, localZ) {
      if (rnd() < 0.40 || insideEntry(b, localX, localZ)) return;
      const x = b.x + c * localX - s * localZ, z = b.z + s * localX + c * localZ;
      if (!insideBuilding(x, z, 0.35) && insideCampus(x, z) && !nearRoad(x, z, 2.6)) hedgeSpots.push([x, z, angle, 0.79 + rnd() * 0.44]);
    }
    for (let i = 0; i < nx; i++) {
      const t = (i + 0.5) / nx;
      addHedge(-b.w / 2 + t * b.w, hz);
      addHedge(-b.w / 2 + t * b.w, -hz);
    }
    for (let i = 0; i < nz; i++) {
      const t = (i + 0.5) / nz;
      addHedge(hx, -b.d / 2 + t * b.d);
      addHedge(-hx, -b.d / 2 + t * b.d);
    }
  });
  if (hedgeSpots.length) {
    const hedgeGeo = foliageGeometry([[0,0.03,0,1.2,0.47,0.64],[-0.73,0,0.06,0.72,0.39,0.58],[0.71,0.05,-0.03,0.67,0.43,0.55]], 33);
    const hedgeMaterial = new THREE.MeshLambertMaterial({ map: foliageTexture(), vertexColors: true, color: '#4e6539' });
    const hedge = new THREE.InstancedMesh(hedgeGeo, hedgeMaterial, hedgeSpots.length);
    hedgeSpots.forEach(function (it, i) {
      q.setFromEuler(new THREE.Euler(0, -it[2], 0)); p.set(it[0], 0.42 * it[3], it[1]); sc.set(it[3], it[3], it[3]);
      m.compose(p, q, sc); hedge.setMatrixAt(i, m);
    });
    hedge.castShadow = true;
    group.add(hedge);
  }
  // 花丛（校门与广场周边）
  const flowerSpots = [];
  buildings.forEach(function (b) {
    if (b.detail?.garden || (b.cat !== '校门' && b.cat !== '广场' && b.cat !== '公园')) return;
    const n = b.cat === '校门' ? 16 : 22;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, rr = 6 + rnd() * 9;
      const x = b.x + Math.cos(a) * rr, z = b.z + Math.sin(a) * rr;
      if (insideBuilding(x, z, 0.4) || nearRoad(x, z, 0.5)) continue;
      if (!insideCampus(x, z)) continue;
      flowerSpots.push([x, z, i % 3]);
    }
  });
  const bedGeometry = new THREE.CylinderGeometry(1,1,0.15,20);
  const bedMaterial = new THREE.MeshLambertMaterial({color:'#827760'});
  const bedList = (planting?.beds || []).filter(({center:[x,z],radii:[w,d]}) =>
    [0,Math.PI/2,Math.PI,3*Math.PI/2].every(a => {
      const px=x+Math.cos(a)*w, pz=z+Math.sin(a)*d;
      return insideCampus(px,pz) && !insideBuilding(px,pz,0.2) && !nearRoad(px,pz,0.6);
    })
  );
  if (bedList.length) {
    const beds = new THREE.InstancedMesh(bedGeometry,bedMaterial,bedList.length);
    beds.name = 'campus-flowerbeds';
    beds.receiveShadow = true;
    bedList.forEach(({center:[x,z],radii:[w,d],flower},i)=>{
      beds.setMatrixAt(i,m.makeScale(w,1,d).setPosition(x,0.095,z));
      const count = Math.max(8,Math.round(w*d*(isMobile ? 1.6 : 2.8)));
      for (let j=0;j<count;j++){
        const angle = j*2.39996, radius = Math.sqrt((j+0.5)/count)*0.86;
        flowerSpots.push([x+Math.cos(angle)*radius*w,z+Math.sin(angle)*radius*d,flower]);
      }
    });
    group.add(beds);
  } else {
    bedGeometry.dispose();
    bedMaterial.dispose();
  }
  const flowerGeo = new THREE.SphereGeometry(0.36, 6, 5);
  const flowerMats = [0xc9576a, 0xe0b04a, 0xe8e0cf].map(function (c) { return new THREE.MeshLambertMaterial({ color: c }); });
  for (let k = 0; k < 3; k++) {
    const list = flowerSpots.filter(function (it) { return it[2] === k; });
    if (!list.length) continue;
    const fm = new THREE.InstancedMesh(flowerGeo, flowerMats[k], list.length);
    list.forEach(function (it, i) {
      p.set(it[0], 0.3, it[1]); sc.set(1, 0.7, 1); q.identity();
      m.compose(p, q, sc); fm.setMatrixAt(i, m);
    });
    group.add(fm);
  }
}

/* 路灯（实例化，夜间点亮） */
function addLamps(campus, group) {
  const roads = campus.roads || [];
  const pos = [];
  roads.forEach((road, ri) => {
    if (road.surface) return;
    const pts = road.points || [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      const n = Math.floor(len / 34);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const x = a[0] + dx * t, z = a[1] + dz * t;
        const nx = -dz / (len || 1), nz = dx / (len || 1);
        const side = (ri + k) % 2 === 0 ? 1 : -1;
        const off = (road.width || 6) / 2 + 1.8;
        pos.push([x + nx * off * side, z + nz * off * side]);
      }
    }
  });
  const list = pos.slice(0, 64);
  if (!list.length) return;
  const poleGeo = new THREE.CylinderGeometry(0.1, 0.13, 6.2, 6);
  const pole = new THREE.InstancedMesh(poleGeo, MAT.pole, list.length);
  const headMat = new THREE.MeshBasicMaterial({ color: 0xc8d2cc });
  state.lampMats.push(headMat);
  const headGeo = new THREE.SphereGeometry(0.36, 10, 8);
  const head = new THREE.InstancedMesh(headGeo, headMat, list.length);
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
  list.forEach((it, i) => {
    p.set(it[0], 3.1, it[1]); m.compose(p, q, s); pole.setMatrixAt(i, m);
    p.set(it[0], 6.35, it[1]); m.compose(p, q, s); head.setMatrixAt(i, m);
  });
  pole.castShadow = true;
  group.add(pole); group.add(head);
}

/* 旗杆与旗帜 */
function addFlag(plaza, group) {
  const x = plaza.x, z = plaza.z;
  const base = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.6, 3.2), MAT.stone);
  base.position.set(x, 0.3, z);
  base.castShadow = true; base.receiveShadow = true;
  group.add(base);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 17, 10), new THREE.MeshLambertMaterial({ color: 0xdad4c4 }));
  pole.position.set(x, 8.5, z);
  pole.castShadow = true;
  group.add(pole);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), new THREE.MeshLambertMaterial({ color: 0xd8b25a }));
  knob.position.set(x, 17.1, z);
  group.add(knob);
  const fg = new THREE.PlaneGeometry(7.4, 4.9, 12, 1);
  fg.translate(3.7, 0, 0);
  const fmat = new THREE.MeshLambertMaterial({ map: flagTexture(), side: THREE.DoubleSide });
  const flagMesh = new THREE.Mesh(fg, fmat);
  flagMesh.position.set(x + 0.15, 14.3, z);
  flagMesh.castShadow = true;
  group.add(flagMesh);
  state.flags.push({ mesh: flagMesh, base: fg.attributes.position.array.slice(0) });
}

/* ===== [S5] 标签缩放、远近分级与可见性 ===== */
function labelRank(b, sel) {
  // 冲突时留谁：选中 > 主要地标 > 宿舍 > 其他
  if (sel && sel.id === b.id) return 0;
  if (['图书馆', '教学楼', '校门', '食堂', '体育馆', '礼堂', '操场', '田径场', '湖', '广场'].includes(b.cat)) return 1;
  if (b.cat === '宿舍') return 2;
  return 3;
}

function updateLabels(textureBudget, viewW, viewH) {
  const labels = state.groups[state.campusId]?.userData.labels;
  if (!labels) return false;
  const cp = camera.position;
  const pixel = new THREE.Vector3();
  const W = viewW || 390, H = viewH || 700;
  const tanHalf = Math.tan((camera.fov || 44) * Math.PI / 360) || 0.4;
  const sel = state.selected;
  const cand = [];
  let more = false;
  // 第一轮：按距离/视锥筛出候选，并算优先级
  for (const it of labels) {
    const sp = it.sprite, b = it.b;
    const d = cp.distanceTo(sp.position);
    let show = state.labelsOn;
    if (b.cat === '宿舍' || b.cat === '其他') show = show && d < 380;
    else if (b.cat === '校门') show = show && d < 1000;
    if (d < 62 && (!sel || sel.id !== b.id)) show = false;
    pixel.copy(sp.position).project(camera);
    show = show && pixel.z < 1 && pixel.z > -1 && Math.abs(pixel.x) < 1.16 && Math.abs(pixel.y) < 1.16;
    if (!show) { sp.visible = false; sp.userData.pick = null; continue; }
    cand.push({ it, sp, b, d, nx: pixel.x, ny: pixel.y, rank: labelRank(b, sel) });
  }
  // 重要的先占位，后面的撞上就让路
  cand.sort((a, b) => a.rank - b.rank || a.d - b.d);
  const placed = [];
  for (const c of cand) {
    const { sp, it, b, d } = c;
    const k = clamp(d / 170, 0.82, 2.25);
    const img = sp.material.map && sp.material.map.image;
    const aspect = img ? img.width / img.height : 2.6;
    const h = it.baseScale * k;
    // 屏幕像素尺寸：透视投影下 scale/(2 d tan(fov/2)) 即屏高占比
    const pxH = (h / (2 * d * tanHalf)) * H;
    const pxW = Math.max(pxH * aspect, 24);
    const cx = (c.nx * 0.5 + 0.5) * W, cy = (0.5 - c.ny * 0.5) * H;
    const rect = { l: cx - pxW / 2 - 3, r: cx + pxW / 2 + 3, t: cy - pxH / 2 - 2, m: cy + pxH / 2 + 2, rank: c.rank };
    const hit = placed.find(p => rect.l < p.r && rect.r > p.l && rect.t < p.m && rect.m > p.t);
    if (hit && hit.rank <= c.rank) { sp.visible = false; sp.userData.pick = null; continue; }
    if (!sp.material.map) {
      if (textureBudget <= 0) { more = true; sp.visible = false; continue; }
      textureBudget--;
      sp.material.map = labelTexture(b.name, b.cat, b.accent).texture;
      sp.material.needsUpdate = true;
    }
    sp.visible = true;
    if (Math.abs(h - sp.scale.y) > 0.015) sp.scale.set(h * aspect, h, 1);
    // 记录屏幕矩形：点名字也算点到这栋楼，手指不用抠到楼体边缘
    sp.userData.pick = rect;
    placed.push(rect);
  }
  return more;
}

function applyLabels() {
  // 贴图尚未生成的标签保持隐藏，否则会闪出白色方块。
  for (let i = 0; i < state.labels.length; i++) {
    const sp = state.labels[i].sprite;
    sp.visible = state.labelsOn && Boolean(sp.material.map);
  }
}

function currentCampusBuildings(cid) {
  return ALL_BUILDINGS.filter(b => b.campus === cid);
}

/* ===== 渲染整个校区 ===== */
function buildCampus(campus) {
  const g = new THREE.Group();
  g.name = 'campus-' + campus.id;
  g.visible = false;
  buildCampus._cache = buildCampus._cache || {};
  addGround(campus, g);
  addRoads(campus, g);
  const buildings = currentCampusBuildings(campus.id);
  const flagBuilding = buildings.find(b => b.detail?.flag) || buildings.find(b => b.cat === '广场');
  const meshOffset = state.pickMeshes.length, labelOffset = state.labels.length;
  buildings.forEach(b => {
    try {
      if (b.detail && b.detail.parts && b.detail.parts.length) addDetailBuilding(b, g);
      else if (FLAT_TYPES[b.cat] || b.detail?.courts) addFlat(b, g);
      else if (b.cat === '校门') addGate(b, g, campus);
      else if (b.cat === '雕塑') addSculpture(b, g);
      else addBoxBuilding(b, g);
    } catch (err) {
      console.warn('[campus3d] 构建失败：' + b.name, err);
    }
  });
  g.userData.pickMeshes = state.pickMeshes.slice(meshOffset);
  g.userData.labels = state.labels.slice(labelOffset);
  addWall(campus, g);
  addTrees(campus, g);
  addLamps(campus, g);
  if (flagBuilding) addFlag(flagBuilding, g);
  scene.add(g);
  state.groups[campus.id] = g;
  return g;
}
