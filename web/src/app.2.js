/* ===== [S3] 建筑与场地生成 ===== */
const MAT = {
  plinth: new THREE.MeshLambertMaterial({ color: 0xbfb8a8 }),
  trim: new THREE.MeshLambertMaterial({ color: 0xe7e0d1 }),
  dark: new THREE.MeshLambertMaterial({ color: 0x3f4a4d }),
  glass: new THREE.MeshLambertMaterial({ color: 0x88b0c0, transparent: true, opacity: 0.82 }),
  pole: new THREE.MeshLambertMaterial({ color: 0x8d9494 }),
  stone: new THREE.MeshLambertMaterial({ color: 0x9a9488 })
};
const roofMatCache = new Map();
function roofMat(accent) {
  const key = String(accent);
  if (!roofMatCache.has(key)) {
    const c = new THREE.Color(accent || '#8c7d6c').multiplyScalar(0.62).lerp(new THREE.Color('#5c5a52'), 0.45);
    roofMatCache.set(key, new THREE.MeshLambertMaterial({ color: c }));
  }
  return roofMatCache.get(key);
}
const boardCache = new Map();
function gateBoard(title, sub) {
  const key = title + '|' + sub;
  if (!boardCache.has(key)) boardCache.set(key, gateBoardTexture(title, sub));
  return boardCache.get(key);
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/* 添加文字标签 */
function addLabel(b, parent, yOverride) {
  // 贴图留到相机稳定后逐帧生成，避免首屏为上百个楼名同时开画布。
  const mat = new THREE.SpriteMaterial({
    transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: true
  });
  const sp = new THREE.Sprite(mat);
  const hWorld = (b.cat === '湖' || b.cat === '广场') ? 4.4 : 5.0;
  sp.scale.set(hWorld * 2.6, hWorld, 1);
  sp.visible = false;
  sp.position.set(b.x, yOverride != null ? yOverride : ((b.h || 0) + 5.0), b.z);
  sp.userData.bid = b.id;
  sp.renderOrder = 5;
  parent.add(sp);
  state.labels.push({ sprite: sp, b: b, baseScale: hWorld });
  return sp;
}

/* 普通楼体 */
function addBoxBuilding(b, parent) {
  const w = Math.max(2, b.w), d = Math.max(2, b.d);
  const h = Math.max(3, b.h || (b.floors ? b.floors * 3.7 : 9));
  const g = new THREE.Group();
  g.position.set(b.x, 0, b.z);
  g.rotation.y = -deg(b.rot || 0);
  const appearance = b.detail && b.detail.appearance || {};

  // 楼体
  const f = facade(w, h, b.floors, b.color, b.accent, appearance.facade);
  const mat = new THREE.MeshLambertMaterial({
    map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0
  });
  state.windowMats.push(mat);
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  body.position.y = h / 2 + 0.42;
  body.castShadow = true; body.receiveShadow = true;
  body.userData.bid = b.id;
  g.add(body);
  state.pickMeshes.push(body);

  // 屋顶板
  const roofGeometry = appearance.hipHeight
    ? hipRoofGeometry(w + 1.0, d + 1.0, appearance.hipHeight)
    : new THREE.PlaneGeometry(w + 1.0, d + 1.0).rotateX(-Math.PI / 2);
  const roof = new THREE.Mesh(roofGeometry, appearance.roofColor
    ? new THREE.MeshLambertMaterial({ color: appearance.roofColor, side: THREE.DoubleSide })
    : roofMat(b.accent));
  roof.position.y = h + 0.44;
  roof.receiveShadow = true;
  g.add(roof);

  const rnd = mulberry32(hashStr(b.id || b.name));
  // 屋顶设备
  if (h >= 15 && !appearance.hipHeight) {
    const n = h >= 26 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const bw = clamp(w * 0.12, 2, 6), bd = clamp(d * 0.16, 2, 5.5), bh = 1.4 + rnd() * 1.3;
      const box = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), MAT.trim);
      box.position.set((rnd() - 0.5) * (w - bw - 2), h + 0.44 + bh / 2, (rnd() - 0.5) * (d - bd - 2));
      box.castShadow = true;
      g.add(box);
    }
  }

  // 门廊（主要建筑）
  if (FLAT_MAJOR[b.cat] && w >= 18 && h >= 9) {
    const cw = clamp(w * 0.34, 7, 15), cd = 3.4;
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(cw, 0.36, cd), MAT.trim);
    canopy.position.set(0, 4.1, d / 2 + cd / 2);
    canopy.castShadow = true;
    g.add(canopy);
  }

  // 体育馆：拱形屋面
  if (b.cat === '体育馆') {
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(d * 0.5, d * 0.5, w + 1.2, 22, 1, false, 0, Math.PI),
      roofMat(b.accent)
    );
    barrel.rotation.z = Math.PI / 2;
    barrel.position.y = h + 0.4;
    barrel.castShadow = true;
    g.add(barrel);
  }

  // 图书馆/礼堂：屋顶玻璃体块点缀
  if ((b.cat === '图书馆' || b.cat === '礼堂') && h >= 12) {
    const sk = new THREE.Mesh(new THREE.BoxGeometry(clamp(w * 0.3, 5, 12), 2.4, clamp(d * 0.24, 4, 8)), MAT.glass);
    sk.position.set(0, h + 1.6, 0);
    sk.castShadow = true;
    g.add(sk);
  }

  parent.add(g);
  b._obj = g;
  state.buildingObjs[b.id] = g;
  addLabel(b, parent);
  return g;
}

/* 校门：院墙、门柱、牌匾、校名石、值岗亭、道闸与门前斑马线 */
function addColonnadeGate(b, group, outward) {
  const { opening, columns, arc } = b.detail.colonnade;
  const width = b.w, height = b.h;
  const span = width * 0.67;
  const shaftGlow = makeCanvas(8, 64);
  const light = shaftGlow.getContext('2d');
  const beam = light.createLinearGradient(0, 0, 0, 64);
  beam.addColorStop(0, '#505050');
  beam.addColorStop(0.48, '#959595');
  beam.addColorStop(1, '#ffffff');
  light.fillStyle = beam;
  light.fillRect(0, 0, 8, 64);
  const stone = new THREE.MeshLambertMaterial({
    color: b.color, emissive: '#e96d03', emissiveMap: canvasTexture(shaftGlow, [1, 1]), emissiveIntensity: 0,
  });
  const lintel = new THREE.MeshLambertMaterial({ color: '#d3bc98', emissive: '#d56c00', emissiveIntensity: 0 });
  const trim = new THREE.MeshLambertMaterial({ color: '#decaa5', emissive: '#e16b02', emissiveIntensity: 0 });
  const lightStrip = new THREE.MeshLambertMaterial({ color: '#907758', emissive: '#ff7300', emissiveIntensity: 0 });
  state.windowMats.push(stone, lintel, trim, lightStrip);
  const soil = new THREE.MeshLambertMaterial({ color: '#73724b' });
  const foliage = new THREE.MeshLambertMaterial({ color: '#426738' });
  function box(w, h, d, x, y, z, material) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  function centralAxis(x) {
    return outward * arc * (1 - (x / (span / 2)) ** 2);
  }
  function column(x, z, h) {
    box(1.95, 0.32, 1.95, x, 0.16, z, trim);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.78, h, 14), stone);
    shaft.position.set(x, h / 2 + 0.32, z);
    shaft.castShadow = shaft.receiveShadow = true;
    group.add(shaft);
    box(1.65, 0.32, 1.65, x, h + 0.48, z, trim);
  }
  function cornice(y, h, depth, material) {
    const outline = new THREE.Shape();
    for (let i = 0; i <= 24; i++) {
      const x = span * (i / 24 - 0.5);
      if (i === 0) outline.moveTo(x, -centralAxis(x) - depth / 2);
      else outline.lineTo(x, -centralAxis(x) - depth / 2);
    }
    for (let i = 24; i >= 0; i--) {
      const x = span * (i / 24 - 0.5);
      outline.lineTo(x, -centralAxis(x) + depth / 2);
    }
    outline.closePath();
    const geometry = new THREE.ExtrudeGeometry(outline, { depth: h, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  const beamBase = height - 2.65;
  for (const side of [-1, 1]) {
    for (let i = 0; i < columns; i++) {
      const x = side * (opening / 2 + (span / 2 - opening / 2 - 2) * i / (columns - 1));
      column(x, centralAxis(x), beamBase - 0.64);
    }
    for (const [center, h, z] of [[0.31, height * 0.63, -outward * 0.3], [0.395, height * 0.42, -outward * 2.9]]) {
      const x = side * width * center;
      for (const offset of [-5, -1.7, 1.7, 5]) column(x + offset, z, h);
      box(width * 0.205, 1.14, 2.2, x, h + 1.13, z, lintel);
      box(width * 0.21, 0.24, 2.5, x, h + 1.82, z, trim);
      box(width * 0.205, 0.12, 2.25, x, h + 0.63, z, lightStrip);
    }
    box(15, 0.46, 2.8, side * 16.5, 0.23, outward * 10, stone);
    box(14.5, 0.14, 2.4, side * 16.5, 0.52, outward * 10, soil);
    box(14.1, 0.4, 1.55, side * 16.5, 0.75, outward * 10, foliage);
    box(11.4, 0.42, 2.8, side * 14, 0.21, outward * 17.5, stone);
    box(10.8, 0.18, 2.42, side * 14, 0.5, outward * 17.5, soil);
  }
  const flowerShades = [0xac5636, 0xcfa253, 0x557b42];
  const plant = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff }), 36);
  const transform = new THREE.Matrix4(), rotation = new THREE.Quaternion();
  const center = new THREE.Vector3(), size = new THREE.Vector3(), tint = new THREE.Color();
  let shrubIndex = 0;
  for (const side of [-1, 1]) {
    for (const [bedX, bedZ, base, count] of [[16.5, 10, 0.89, 10], [14, 17.5, 0.61, 8]]) {
      for (let i = 0; i < count; i++) {
        const x = side * bedX + (i - (count - 1) / 2) * 1.3;
        center.set(x, base, outward * (bedZ + 0.25 * (i % 2 ? -1 : 1)));
        size.set(0.9, 0.43 + (i % 3) * 0.1, 0.78);
        transform.compose(center, rotation, size);
        plant.setMatrixAt(shrubIndex, transform);
        plant.setColorAt(shrubIndex++, tint.setHex(flowerShades[Math.floor(i / 2) % flowerShades.length]));
      }
    }
  }
  plant.castShadow = plant.receiveShadow = true;
  group.add(plant);
  cornice(beamBase, 0.28, 3.35, trim);
  cornice(beamBase + 0.19, 0.12, 3.40, lightStrip);
  cornice(beamBase + 0.28, 2.0, 3.05, lintel);
  cornice(height - 0.37, 0.37, 3.55, trim);
  const sign = new THREE.PlaneGeometry(span * 0.61, 1.82, 20);
  const positions = sign.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    positions.setX(i, x * outward);
    positions.setZ(i, centralAxis(x) + outward * 1.55);
  }
  const lettering = new THREE.Mesh(sign, new THREE.MeshBasicMaterial({
    map: signTexture(Array.from(SCHOOL.name || '安徽财经大学').join(' '), b.accent),
    transparent: true, depthWrite: false,
  }));
  lettering.position.y = beamBase + 1.29;
  group.add(lettering);
  const paving = plazaTexture('#d8d3c5').clone();
  paving.needsUpdate = true;
  paving.wrapS = paving.wrapT = THREE.RepeatWrapping;
  paving.repeat.set(5, 3);
  const court = new THREE.Mesh(new THREE.PlaneGeometry(width + 4, 32),
    new THREE.MeshLambertMaterial({ map: paving }));
  court.rotation.x = -Math.PI / 2;
  court.position.set(0, 0.06, outward * 4);
  court.receiveShadow = true;
  group.add(court);
  const pick = new THREE.Mesh(new THREE.BoxGeometry(width, height, b.d),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  pick.position.y = height / 2;
  pick.userData.bid = b.id;
  group.add(pick);
  state.pickMeshes.push(pick);
}

function addEntryWallGate(b, group, outward) {
  const width = b.w, height = b.h;
  const granite = new THREE.MeshLambertMaterial({ color: b.color });
  const metal = new THREE.MeshLambertMaterial({ color: '#465258' });
  const glass = new THREE.MeshLambertMaterial({ color: '#83afb4', transparent: true, opacity: 0.84 });
  function block(w, h, d, x, y, z, material) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  const wallWidth = width * 0.45;
  block(wallWidth + 1.5, 0.68, 2.2, 0, 0.34, 0, granite);
  block(wallWidth + 1.5, 0.48, 1.7, 0, 3.32, 0, MAT.trim);
  const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 2.42, 0.35), metal, 36);
  const bar = new THREE.Matrix4();
  for (let i = 0; i < bars.count; i++) {
    bar.makeTranslation(wallWidth * (i / (bars.count - 1) - 0.5), 1.94, 0);
    bars.setMatrixAt(i, bar);
  }
  group.add(bars);
  for (const side of [-1, 1]) {
    const x = side * width * 0.38, z = -outward * 0.8;
    for (const edge of [-1, 1]) {
      block(1.3, height, 3.4, x + edge * 4.4, height / 2, z, granite);
    }
    block(10.2, 0.75, 4.1, x, height - 0.38, z, MAT.trim);
    block(10.2, 0.62, 3.7, x, height * 0.68, z, granite);
    block(2.3, 2.7, 3.0, x + side * 2.8, 1.35, z - outward, glass);
    const laneX = side * width * 0.35;
    block(8.3, 0.08, 17, laneX, 0.045, 0, metal);
    block(0.22, 0.17, 7.2, laneX, 0.1, outward * 4.2, MAT.trim);
  }
  block(wallWidth * 0.86, 0.42, 2.2, 0, 0.21, outward * 4.7, granite);
  block(wallWidth * 0.78, 1.26, 0.45, 0, 1.04, outward * 4.7, granite);
  const lettering = new THREE.Mesh(new THREE.PlaneGeometry(wallWidth * 0.77, 1.65),
    new THREE.MeshBasicMaterial({ map: signTexture(SCHOOL.name || '安徽财经大学', '#fffcf0'), transparent: true }));
  lettering.position.set(0, 1.19, outward * 4.96);
  if (outward < 0) lettering.rotation.y = Math.PI;
  group.add(lettering);
  const pick = new THREE.Mesh(new THREE.BoxGeometry(width, height, b.d),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  pick.position.y = height / 2;
  pick.userData.bid = b.id;
  group.add(pick);
  state.pickMeshes.push(pick);
}

function addSideGate(b, group, outward) {
  const entrance = new THREE.Mesh(new THREE.PlaneGeometry(8, 43),
    new THREE.MeshLambertMaterial({ map: asphaltTexture() }));
  entrance.rotation.x = -Math.PI / 2;
  entrance.position.set(0, 0.025, outward * 17);
  entrance.receiveShadow = true;
  group.add(entrance);
  const booth = new THREE.Mesh(new THREE.BoxGeometry(3.5, 2.8, 3.1), MAT.trim);
  booth.position.set(6, 1.4, -outward * 0.8);
  booth.castShadow = true;
  booth.userData.bid = b.id;
  group.add(booth);
  state.pickMeshes.push(booth);
  const window = new THREE.Mesh(new THREE.BoxGeometry(3.53, 1.05, 2.6), MAT.glass);
  window.position.set(6, 1.84, -outward * 0.8);
  group.add(window);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(4, 0.12, 0.16),
    new THREE.MeshLambertMaterial({ color: '#b84c3b' }));
  arm.position.set(1.6, 1.06, 0);
  group.add(arm);
}

function addWestEastGate(b, group, outward) {
  const paving = new THREE.Mesh(new THREE.PlaneGeometry(28,25),
    new THREE.MeshLambertMaterial({map:plazaTexture('#aaa59b')}));
  paving.rotation.x = -Math.PI/2;
  paving.position.set(0,0.042,outward*3.2);
  paving.receiveShadow = true;
  group.add(paving);

  const concrete = new THREE.MeshLambertMaterial({color:'#c3c7c4'});
  const polished = new THREE.MeshLambertMaterial({color:'#4c302b'});
  const railPaint = new THREE.MeshLambertMaterial({color:'#dce8e7'});
  const railBlue = new THREE.MeshLambertMaterial({color:'#315b80'});
  const gold = new THREE.MeshLambertMaterial({color:'#be985c'});
  const white = new THREE.MeshLambertMaterial({color:'#d8ddd9'});
  function block(w,h,d,x,y,z,material) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
    mesh.position.set(x,y,z);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.bid = b.id;
    state.pickMeshes.push(mesh);
    group.add(mesh);
    return mesh;
  }

  // 入校视线的左手侧为灰色碑塔及深褐色校名墙。
  const steleX = -outward * 13.2;
  const geometry = new THREE.BoxGeometry(7.2,b.h,0.66,24,8,1);
  const v = geometry.attributes.position;
  for (let i=0;i<v.count;i++) {
    const t=v.getX(i)/3.6, ratio=(v.getY(i)+b.h/2)/b.h;
    const height=b.h-1.35*(1-t*t)+0.32*t;
    v.setY(i,ratio*height);
    v.setZ(i,v.getZ(i)+outward*(0.84*t*t));
  }
  geometry.computeVertexNormals();
  const stele = new THREE.Mesh(geometry,concrete);
  stele.position.set(steleX,0,outward*1.1);
  stele.castShadow = stele.receiveShadow = true;
  stele.userData.bid = b.id;
  state.pickMeshes.push(stele);
  group.add(stele);
  block(8,0.5,2.0,steleX,0.25,outward*1.12,polished);

  const badge=new THREE.Mesh(new THREE.TorusGeometry(0.56,0.08,8,30),gold);
  badge.position.set(steleX,8.3,outward*1.68);
  group.add(badge);
  const insignia=new THREE.Mesh(new THREE.PlaneGeometry(0.62,0.62),
    new THREE.MeshBasicMaterial({map:signTexture('财','#c49d61'),transparent:true}));
  insignia.position.copy(badge.position);
  insignia.position.z+=outward*0.02;
  if (outward<0) insignia.rotation.y=Math.PI;
  group.add(insignia);

  const signX=-outward*8.8, signZ=outward*2.2;
  block(10.6,2.45,0.85,signX,1.225,signZ,polished);
  const lettering=new THREE.Mesh(new THREE.PlaneGeometry(9.5,1.3),
    new THREE.MeshBasicMaterial({map:signTexture(SCHOOL.name,'#c59a57'),transparent:true}));
  lettering.position.set(signX,1.39,signZ+outward*0.435);
  if (outward<0) lettering.rotation.y=Math.PI;
  group.add(lettering);

  const boothX=outward*10.7, boothZ=-outward*2.1;
  block(7.4,2.9,4.05,boothX,1.45,boothZ,polished);
  block(6.95,1.12,3.75,boothX,2.17,boothZ+outward*0.24,MAT.glass);
  const canopy=new THREE.Mesh(new THREE.CylinderGeometry(1,1,0.72,30),white);
  canopy.scale.set(5.08,1,2.6);
  canopy.position.set(boothX,3.24,boothZ+outward*0.2);
  canopy.castShadow = true;
  group.add(canopy);
  block(1.4,2.15,1.35,outward*3.7,1.075,-outward*1.85,railBlue);

  // 重复栏杆合批，保留车辆和行人通行开口。
  const rails=[], blueFeet=[];
  for (const x of [-2.45,2.45]) {
    const center=outward*5.6, length=8.4;
    rails.push([x,0.83,center,0.10,0.10,length],[x,0.28,center,0.10,0.08,length]);
    for (let i=0;i<=7;i++) {
      const z=center-length/2+length*i/7;
      rails.push([x,0.41,z,0.105,0.80,0.105]);
      blueFeet.push([x,0.19,z,0.115,0.25,0.115]);
    }
  }
  const frame=new THREE.Matrix4();
  for (const [material,values] of [[railPaint,rails],[railBlue,blueFeet]]) {
    const bars=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),material,values.length);
    values.forEach(([x,y,z,w,h,d],i)=>bars.setMatrixAt(i,frame.makeScale(w,h,d).setPosition(x,y,z)));
    bars.castShadow=true;
    group.add(bars);
  }
}

function addMarkerGate(b, group, outward) {
  if (b.detail.markerGate === 'west-east') {
    addWestEastGate(b,group,outward);
    return;
  }
  addSideGate(b, group, outward);
  const tall = b.detail.markerGate === 'tower';
  const stone = new THREE.MeshLambertMaterial({ color: b.color });
  const dark = new THREE.MeshLambertMaterial({ color: tall ? '#433b31' : '#c0ab82' });
  const x = -b.w * 0.40, h = tall ? 2.1 : 3.2;
  const wall = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.54, h, 1.25), dark);
  wall.position.set(x, h / 2, outward * 2.2);
  wall.castShadow = true;
  wall.userData.bid = b.id;
  state.pickMeshes.push(wall);
  group.add(wall);
  if (tall) {
    const marker = new THREE.BoxGeometry(6.6, b.h, 1.4);
    const vertices = marker.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      if (vertices.getY(i) > 0) vertices.setX(i, vertices.getX(i) - 1.1);
    }
    marker.computeVertexNormals();
    const stele = new THREE.Mesh(marker, stone);
    stele.position.set(x - 1.2, b.h / 2, outward);
    stele.castShadow = true;
    group.add(stele);
  }
  const lettering = new THREE.Mesh(new THREE.PlaneGeometry(b.w * 0.48, h * 0.65),
    new THREE.MeshBasicMaterial({ map: signTexture(SCHOOL.name, b.accent), transparent: true }));
  lettering.position.set(x, h * 0.55, outward * 2.84);
  if (outward < 0) lettering.rotation.y = Math.PI;
  group.add(lettering);
}

function addGate(b, parent, campus) {
  const style = b.detail || {};
  const w = Math.max(20, b.w || 28);
  const g = new THREE.Group();
  g.position.set(b.x, 0, b.z);
  g.rotation.y = -deg(b.rot || 0);
  const main = /南门|北门/.test(b.name);
  const stone = new THREE.MeshLambertMaterial({ color: 0xcfc6b3 });
  const capMat = roofMat(b.accent);
  const outward = (Math.abs(b.z) > Math.abs(b.x)) ? Math.sign(b.z) : (b.rot === 90 ? -Math.sign(b.x) : Math.sign(b.x));
  if (style.colonnade || style.entryWall || style.sideGate || style.markerGate) {
    if (style.colonnade) addColonnadeGate(b, g, outward);
    else if (style.entryWall) addEntryWallGate(b, g, outward);
    else if (style.markerGate) addMarkerGate(b, g, outward);
    else addSideGate(b, g, outward);
    parent.add(g);
    b._obj = g;
    state.buildingObjs[b.id] = g;
    addLabel(b, parent, b.h + 2.4);
    return g;
  }
  // 两侧院墙
  for (let s = -1; s <= 1; s += 2) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(13, 2.9, 0.9), stone);
    wing.position.set(s * (w / 2 + 6.5), 1.45, 0);
    wing.castShadow = true; wing.receiveShadow = true; g.add(wing);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(13.4, 0.22, 1.15), capMat);
    cap.position.set(s * (w / 2 + 6.5), 2.98, 0); g.add(cap);
  }
  // 门柱、柱头与红灯笼
  for (let s = -1; s <= 1; s += 2) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.7, 3.4), stone);
    base.position.set(s * (w / 2), 0.35, 0); g.add(base);
    const p = new THREE.Mesh(new THREE.BoxGeometry(2.2, 8.4, 2.5), MAT.trim);
    p.position.set(s * (w / 2), 4.6, 0); p.castShadow = true; p.receiveShadow = true; g.add(p);
    const pc = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.38, 3.1), capMat);
    pc.position.set(s * (w / 2), 8.95, 0); g.add(pc);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.44, 10, 8), new THREE.MeshLambertMaterial({ color: 0xc0342c, emissive: 0x5b0f0a }));
    lamp.position.set(s * (w / 2 - 1.9), 7.35, 1.45); g.add(lamp);
    const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 5), new THREE.MeshLambertMaterial({ color: 0xd9b25a }));
    tassel.position.set(s * (w / 2 - 1.9), 6.75, 1.45); g.add(tassel);
  }
  // 横梁与两面牌匾
  const beam = new THREE.Mesh(new THREE.BoxGeometry(w + 3.6, 1.5, 2.5), capMat);
  beam.position.set(0, 7.6, 0); beam.castShadow = true; g.add(beam);
  const boardTex = gateBoard(SCHOOL.name || '校园', (campus && campus.name) || '');
  const bw = Math.min(w * 0.62, 16.5);
  for (let dir = 1; dir >= -1; dir -= 2) {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(bw, bw * 0.226), new THREE.MeshBasicMaterial({ map: boardTex }));
    board.position.set(0, 7.55, dir * 1.27);
    if (dir < 0) board.rotation.y = Math.PI;
    g.add(board);
  }
  // 值岗亭
  const booth = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3.1, 3.6), MAT.trim);
  booth.position.set(w / 2 + 4.6, 1.55, 2.6); booth.castShadow = true; g.add(booth);
  const boothGlass = new THREE.Mesh(new THREE.BoxGeometry(3.05, 1.25, 3.05), MAT.glass);
  boothGlass.position.set(w / 2 + 4.6, 2.05, 2.6); g.add(boothGlass);
  const boothRoof = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.32, 4.6), capMat);
  boothRoof.position.set(w / 2 + 4.6, 3.28, 2.6); g.add(boothRoof);
  // 道闸
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 1.9, 8), MAT.pole);
  post.position.set(-w / 2 + 3.2, 0.95, 2.5); g.add(post);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 0.14, 0.16), new THREE.MeshLambertMaterial({ color: 0xc23a32 }));
  arm.position.set(-w / 2 + 3.2 + w * 0.28, 1.72, 2.5); g.add(arm);
  // 门前铺装与门内台阶
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(w + 12, 12), new THREE.MeshLambertMaterial({ color: 0xb9b3a4 }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = 0.055; apron.receiveShadow = true; g.add(apron);
  const st = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, 0.18, 1.4), MAT.trim);
  st.position.set(0, 0.09, -4.8); g.add(st);
  // 门外道路（沥青纹理 + 两侧人行道）
  const gateRoadTex = asphaltTexture().clone();
  gateRoadTex.wrapS = gateRoadTex.wrapT = THREE.RepeatWrapping;
  gateRoadTex.repeat.set(1, 7);
  gateRoadTex.needsUpdate = true;
  const roadMat = new THREE.MeshLambertMaterial({ map: gateRoadTex });
  const roadW = Math.min(w * 0.6, 20);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(roadW, 54), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.026, outward * 27);
  road.receiveShadow = true;
  g.add(road);
  const gwMat = new THREE.MeshLambertMaterial({ color: 0xc2bcac });
  for (let side = -1; side <= 1; side += 2) {
    const wlk = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 54), gwMat);
    wlk.rotation.x = -Math.PI / 2;
    wlk.position.set(side * (roadW / 2 + 1.1), 0.021, outward * 27);
    wlk.receiveShadow = true;
    g.add(wlk);
  }
  // 校名石（主门）
  if (main) {
    const sx = -w / 2 - 12.5;
    const base = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.5, 3.4), stone);
    base.position.set(sx, 0.25, outward * 5.2); g.add(base);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(4.8, 3.6, 0.55), new THREE.MeshLambertMaterial({ color: 0x3c3831 }));
    slab.position.set(sx, 2.1, outward * 5.2); slab.castShadow = true; g.add(slab);
    const tex = steleTexture(SCHOOL.name || '安徽财经大学');
    for (let dir = 1; dir >= -1; dir -= 2) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 3.15), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
      pl.position.set(sx, 2.15, outward * 5.2 + dir * 0.31);
      pl.rotation.y = dir > 0 ? 0 : Math.PI;
      g.add(pl);
    }
    const bed = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.45, 12), stone);
    bed.position.set(sx, 0.22, outward * 5.2); g.add(bed);
  }
  // 门前斑马线（实例化）
  const zebraGeo = new THREE.PlaneGeometry(1, 1); zebraGeo.rotateX(-Math.PI / 2);
  const zebra = new THREE.InstancedMesh(zebraGeo, new THREE.MeshBasicMaterial({ color: 0xe8e2d2 }), 6);
  const zm = new THREE.Matrix4(), zq = new THREE.Quaternion(), zp = new THREE.Vector3(), zs = new THREE.Vector3(w * 0.55, 1, 0.55);
  for (let i = 0; i < 6; i++) {
    zp.set(0, 0.07, outward * (7 + i * 1.15));
    zm.compose(zp, zq, zs); zebra.setMatrixAt(i, zm);
  }
  g.add(zebra);
  parent.add(g);
  b._obj = g;
  state.buildingObjs[b.id] = g;
  addLabel(b, parent, 11.5);
  return g;
}

function addShapedLake(b, group) {
  const lake = b.detail.lake;
  const material = new THREE.MeshLambertMaterial({ map: waterTexture(), color: '#b7c9b1' });
  function contour(points) {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), true);
    return curve.getPoints(points.length * 5).slice(0, -1).map(p => new THREE.Vector2(p.x, -p.z));
  }
  b._waterRings = lake.basins.map(basin => {
    const outer = contour(basin.outline);
    const holes = (basin.islands || []).map(contour);
    const shape = new THREE.Shape(outer);
    shape.holes = holes.map(ring => new THREE.Path(ring));
    const geometry = new THREE.ShapeGeometry(shape);
    const uv = geometry.attributes.uv;
    const positions = geometry.attributes.position;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, positions.getX(i) / b.w + 0.5, positions.getY(i) / b.d + 0.5);
    }
    geometry.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(geometry, material);
    water.position.y = 0.12;
    water.receiveShadow = true;
    water.userData.bid = b.id;
    state.pickMeshes.push(water);
    group.add(water);
    return { outer: outer, holes: holes };
  });
  if (lake.crossing) {
    const { start, end, width } = lake.crossing;
    const dx = end[0] - start[0], dz = end[1] - start[1];
    const length = Math.hypot(dx, dz);
    const bridge = new THREE.Group();
    bridge.position.set((start[0] + end[0]) / 2, 0, (start[1] + end[1]) / 2);
    bridge.rotation.y = Math.atan2(dx, dz);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.36, length), MAT.trim);
    deck.position.y = 0.16;
    deck.receiveShadow = true;
    bridge.add(deck);
    for (const side of [-1, 1]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.45, length), MAT.plinth);
      edge.position.set(side * (width / 2 - 0.35), 0.4, 0);
      edge.receiveShadow = true;
      bridge.add(edge);
    }
    group.add(bridge);
  }
}

function shapedLakeContains(b, x, z) {
  const angle = deg(b.rot || 0);
  const dx = x - b.x, dz = z - b.z;
  const px = Math.cos(angle) * dx + Math.sin(angle) * dz;
  const py = Math.sin(angle) * dx - Math.cos(angle) * dz;
  if (Math.abs(px) > b.w / 2 || Math.abs(py) > b.d / 2) return false;
  function inside(ring) {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], c = ring[j];
      if ((a.y > py) !== (c.y > py) && px < (c.x - a.x) * (py - a.y) / (c.y - a.y) + a.x) {
        hit = !hit;
      }
    }
    return hit;
  }
  return b._waterRings.some(basin => inside(basin.outer) && !basin.holes.some(inside));
}

function pavilionRoofGeometry(radius, height) {
  const vertices = [];
  const sides = 6, divisions = 8;
  for (let side = 0; side < sides; side++) {
    const from = side * Math.PI * 2 / sides;
    const to = (side + 1) * Math.PI * 2 / sides;
    function point(t, r) {
      const x = lerp(Math.cos(from), Math.cos(to), t);
      const z = lerp(Math.sin(from), Math.sin(to), t);
      const rise = 0.7 * ((2 * t - 1) ** 4) * r ** 4;
      return [x * radius * r, height * (1 - r) ** 2 + rise, z * radius * r];
    }
    for (let i = 0; i < divisions; i++) {
      for (let j = 0; j < divisions; j++) {
        const a = point(i / divisions, j / divisions);
        const b = point((i + 1) / divisions, j / divisions);
        const c = point((i + 1) / divisions, (j + 1) / divisions);
        const d = point(i / divisions, (j + 1) / divisions);
        vertices.push(...a, ...b, ...c, ...a, ...c, ...d);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function courtSlots(layout, width, depth, scale = 1, fixtures = false, spacing) {
  const cellWidth = width / Math.max(...layout.map(row => row.length));
  const cellDepth = depth / layout.length;
  const rowSpacing = spacing > 0 ? spacing * scale : cellDepth;
  return layout.flatMap((row, rowIndex) => row.flatMap((kind, columnIndex) => {
    if (!kind) return [];
    const basketball = kind === 'basketball';
    const availableWidth = cellWidth * (basketball ? 0.87 : 0.71);
    const availableDepth = cellDepth * (fixtures && basketball ? 0.93 : 0.86);
    let w = Math.min(availableWidth, ({badminton: 6.1, volleyball: 9}[kind] || Infinity) * scale);
    let d = Math.min(availableDepth, ({badminton: 13.4, volleyball: 18}[kind] || Infinity) * scale);
    if (fixtures && basketball) {
      const courtScale = Math.min(w / 15, d / 28, scale);
      w = 15 * courtScale;
      d = 28 * courtScale;
    }
    return [{kind, x: (columnIndex + 0.5) * cellWidth - width / 2,
      z: (rowIndex - (layout.length - 1) / 2) * rowSpacing, w, d}];
  }));
}

/* 按球场的宽和长缩放标准标线，保留校园场地的实际建模尺寸。 */
function paintBasketballMarkings(ctx, x, z, w, d) {
  ctx.save();
  ctx.translate(x + w / 2, z);
  ctx.scale(w / 15, d / 28);
  ctx.lineWidth = 0.065;
  ctx.beginPath();
  ctx.arc(0, 14, 1.8, 0, 2 * Math.PI);
  ctx.stroke();
  for (const direction of [1, -1]) {
    ctx.save();
    if (direction < 0) ctx.translate(0, 28);
    ctx.scale(1, direction);
    ctx.fillStyle = '#697b74';
    ctx.fillRect(-2.45, 0, 4.9, 5.8);
    ctx.strokeRect(-2.45, 0, 4.9, 5.8);
    ctx.beginPath();
    ctx.arc(0, 5.8, 1.8, 0, Math.PI);
    ctx.stroke();

    const basketZ = 1.575, radius = 6.75, cornerX = 6.6;
    const angle = Math.acos(cornerX / radius);
    const cornerZ = basketZ + radius * Math.sin(angle);
    ctx.beginPath();
    ctx.moveTo(cornerX, 0);
    ctx.lineTo(cornerX, cornerZ);
    ctx.arc(0, basketZ, radius, angle, Math.PI - angle);
    ctx.lineTo(-cornerX, 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/* 按实地场地逐排绘制标线，留空的格子只保留场地铺面。 */
function markedCourtsTexture(layout, width, depth, fixtures, spacing) {
  const scale = 1024 / Math.max(width, depth);
  const canvas = makeCanvas(Math.round(width * scale), Math.round(depth * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = fixtures ? '#93968d' : '#b8867e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const surfaceColors = fixtures
    ? {basketball: '#506f63', volleyball: '#60756c', badminton: '#526d79'}
    : {basketball: '#5c8e6e', volleyball: '#4e8b86', badminton: '#547d98'};
  for (const slot of courtSlots(layout, canvas.width, canvas.height, scale, fixtures, spacing)) {
    const {kind, w, d: h} = slot;
    const basketball = kind === 'basketball';
    const x = slot.x + canvas.width / 2 - w / 2;
    const z = slot.z + canvas.height / 2 - h / 2;
    if (fixtures) {
      const margin = scale * (basketball ? 0.5 : 0.6);
      ctx.fillStyle = '#68756d';
      ctx.fillRect(x - margin, z - margin, w + 2 * margin, h + 2 * margin);
    }
    ctx.fillStyle = surfaceColors[kind] || '#719a72';
    ctx.strokeStyle = '#f4efdf';
    ctx.lineWidth = Math.max(1, scale * 0.085);
    ctx.fillRect(x, z, w, h);
    ctx.strokeRect(x, z, w, h);
    ctx.beginPath();
    ctx.moveTo(x, z + h / 2);
    ctx.lineTo(x + w, z + h / 2);
    ctx.stroke();
    if (basketball && fixtures) {
      paintBasketballMarkings(ctx, x, z, w, h);
    } else if (basketball) {
      ctx.beginPath();
      ctx.arc(x + w / 2, z + h / 2, Math.min(w, h) * 0.13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeRect(x + w * 0.34, z, w * 0.32, h * 0.21);
      ctx.strokeRect(x + w * 0.34, z + h * 0.79, w * 0.32, h * 0.21);
      for (const end of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(x + w / 2, z + (end > 0 ? 0.96 : 0.04) * h, w * 0.42, h * 0.30,
          0, end > 0 ? Math.PI : 0, end > 0 ? 2 * Math.PI : Math.PI);
        ctx.stroke();
      }
    } else if (kind === 'volleyball') {
      ctx.fillStyle = ctx.strokeStyle;
      for (const offset of [1 / 3, 2 / 3]) ctx.fillRect(x, z + h * offset, w, ctx.lineWidth);
    } else if (kind === 'badminton') {
      ctx.fillStyle = ctx.strokeStyle;
      const singles = 5.18 / 6.1;
      const longService = 0.76 / 13.4, shortService = 0.5 - 1.98 / 13.4;
      ctx.strokeRect(x + w * (1 - singles) / 2, z, w * singles, h);
      for (const offset of [longService, shortService, 1 - shortService, 1 - longService]) {
        ctx.fillRect(x, z + h * offset, w, ctx.lineWidth);
      }
      ctx.fillRect(x + w / 2, z, ctx.lineWidth, h * shortService);
      ctx.fillRect(x + w / 2, z + h * (1 - shortService), ctx.lineWidth, h * shortService);
    } else {
      ctx.strokeRect(x + w * 0.13, z + h * 0.21, w * 0.74, h * 0.58);
      ctx.beginPath();
      ctx.moveTo(x + w / 2, z + h * 0.21);
      ctx.lineTo(x + w / 2, z + h * 0.79);
      ctx.stroke();
    }
  }
  if (fixtures) {
    const random = mulberry32(71);
    for (let i = 0; i < 4800; i++) {
      ctx.fillStyle = random() < 0.55 ? 'rgba(0,0,0,.045)' : 'rgba(255,255,255,.055)';
      ctx.fillRect(random() * canvas.width, random() * canvas.height, 2, 2);
    }
  }
  return canvasTexture(canvas, [1, 1]);
}

function addCourtFixtures(group, layout, width, depth, spacing) {
  const frame = new THREE.MeshLambertMaterial({color: '#52606a'});
  const rim = new THREE.MeshLambertMaterial({color: '#cd6638'});
  const poleGeometry = new THREE.BoxGeometry(0.15, 3.3, 0.15);
  const armGeometry = new THREE.BoxGeometry(0.12, 0.12, 1);
  const boardGeometry = new THREE.PlaneGeometry(1.8, 1.05);
  const rimGeometry = new THREE.TorusGeometry(0.24, 0.035, 6, 14);
  function addMesh(parent, geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  function addLines(name, vertices, color) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({color}));
    lines.name = name;
    group.add(lines);
  }
  const courts = courtSlots(layout, width, depth, 1, true, spacing);
  const netLine = new THREE.LineBasicMaterial({color: '#ddd8c8'});
  const basketNet = [];
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    for (const offset of [-Math.PI / 12, Math.PI / 12]) {
      basketNet.push(Math.cos(angle) * 0.22, 0, Math.sin(angle) * 0.22,
        Math.cos(angle + offset) * 0.135, -0.39, Math.sin(angle + offset) * 0.135);
    }
  }
  const basketNetGeometry = new THREE.BufferGeometry();
  basketNetGeometry.setAttribute('position', new THREE.Float32BufferAttribute(basketNet, 3));
  let board;
  const netPostGeometry = new THREE.CylinderGeometry(0.055, 0.055, 1, 6);
  for (const {kind, x, z, w, d} of courts) {
    if (kind === 'basketball') {
      if (!board) {
        const canvas = makeCanvas(128, 76);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#e6e8e3';
        ctx.fillRect(0, 0, 128, 76);
        ctx.strokeStyle = '#476062';
        ctx.lineWidth = 3;
        ctx.strokeRect(1.5, 1.5, 125, 73);
        ctx.strokeRect(43, 35, 42, 31);
        board = new THREE.MeshLambertMaterial({map: canvasTexture(canvas, [1, 1]), side: THREE.DoubleSide});
      }
      for (const end of [-1, 1]) {
        const basket = new THREE.Group();
        basket.name = '篮筐';
        const baseline = z + end * d / 2;
        const poleZ = baseline + end * 0.55;
        const rimZ = baseline - end * 1.575 * d / 28;
        const boardZ = rimZ + end * 0.38;
        addMesh(basket, poleGeometry, frame, x, 1.65, poleZ);
        addMesh(basket, armGeometry, frame, x, 3.24, (poleZ + boardZ) / 2).scale.z = Math.abs(poleZ - boardZ);
        addMesh(basket, boardGeometry, board, x, 3.52, boardZ);
        addMesh(basket, rimGeometry, rim, x, 3.05, rimZ).rotation.x = Math.PI / 2;
        const net = new THREE.LineSegments(basketNetGeometry, netLine);
        net.position.set(x, 3.05, rimZ);
        basket.add(net);
        group.add(basket);
      }
      continue;
    }
    const volleyball = kind === 'volleyball';
    if (!volleyball && kind !== 'badminton') continue;
    const top = volleyball ? 2.43 : 1.55;
    const bottom = top - (volleyball ? 0.95 : 0.72);
    const left = x - w / 2, right = x + w / 2;
    for (const postX of [left, right]) addMesh(group, netPostGeometry, frame, postX, top / 2, z).scale.y = top;
    const net = [];
    for (const y of [bottom, (top + bottom) / 2, top]) net.push(left, y, z, right, y, z);
    for (let nx = left + 0.32; nx < right; nx += 0.32) net.push(nx, bottom, z, nx, top, z);
    addLines(volleyball ? '排球网' : '羽毛球网', net, '#eee9d5');
  }

  const volleyballCourts = courts.filter(slot => slot.kind === 'volleyball');
  if (!volleyballCourts.length) return;
  // 围栏沿排球场组的外边界布置，场地之间留空，从西侧步道进入。
  const fence = [];
  const posts = new Map();
  const clearance = 3;
  const x0 = Math.min(...volleyballCourts.map(slot => slot.x - slot.w / 2)) - clearance;
  const x1 = Math.max(...volleyballCourts.map(slot => slot.x + slot.w / 2)) + clearance;
  const z0 = Math.min(...volleyballCourts.map(slot => slot.z - slot.d / 2)) - clearance;
  const z1 = Math.max(...volleyballCourts.map(slot => slot.z + slot.d / 2)) + clearance;
  const gateZ = (z0 + z1) / 2;
  function fencePanel(ax, az, bx, bz) {
    for (const y of [0.2, 0.9, 1.6, 2.3, 3]) fence.push(ax, y, az, bx, y, bz);
    const divisions = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.55);
    for (let i = 0; i <= divisions; i++) {
      const px = ax + (bx - ax) * i / divisions, pz = az + (bz - az) * i / divisions;
      fence.push(px, 0.2, pz, px, 3, pz);
    }
    const bays = Math.ceil(Math.hypot(bx - ax, bz - az) / 3);
    for (let i = 0; i <= bays; i++) {
      const x = ax + (bx - ax) * i / bays, z = az + (bz - az) * i / bays;
      posts.set(`${x}:${z}`, [x, z]);
    }
  }
  fencePanel(x0, z0, x1, z0);
  fencePanel(x0, z1, x1, z1);
  fencePanel(x1, z0, x1, z1);
  fencePanel(x0, z0, x0, gateZ - 0.9);
  fencePanel(x0, gateZ + 0.9, x0, z1);
  addLines('排球场围栏', fence, '#354e49');
  const fencePostGeometry = new THREE.BoxGeometry(0.105, 3, 0.105);
  const fencePostMaterial = new THREE.MeshLambertMaterial({color: '#375348'});
  const fencePosts = new THREE.InstancedMesh(fencePostGeometry, fencePostMaterial, posts.size);
  const matrix = new THREE.Matrix4();
  let i = 0;
  for (const [x, z] of posts.values()) fencePosts.setMatrixAt(i++, matrix.makeTranslation(x, 1.5, z));
  group.add(fencePosts);
}

/* 校园雕塑：白色石雕读书坐像 + 红褐砖基座 + 圆形花坛（对照图书馆南广场雪景近景） */
function addSculpture(b, parent) {
  const g = new THREE.Group();
  g.position.set(b.x, 0, b.z);
  g.rotation.y = -deg(b.rot || 0);
  g.scale.set(0.86, 0.86, 0.86);
  const brick = new THREE.MeshLambertMaterial({ color: 0x5a241c });
  const brickTop = new THREE.MeshLambertMaterial({ color: 0x6b2e24 });
  const stoneTrim = new THREE.MeshLambertMaterial({ color: 0x8d8779 });
  const stoneFigure = new THREE.MeshLambertMaterial({ color: 0xcfc7b4 });
  const gold = new THREE.MeshLambertMaterial({ color: 0x8c6a35 });
  const soil = new THREE.MeshLambertMaterial({ color: 0x2e251d });
  // 圆形花坛：低矮石缘 + 种植土
  const apron = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 0.06, 32), new THREE.MeshLambertMaterial({ color: 0x9a9386 }));
  apron.position.y = 0.03; apron.receiveShadow = true; g.add(apron);
  const bedRing = new THREE.Mesh(new THREE.TorusGeometry(3.75, 0.32, 8, 40), stoneTrim);
  bedRing.rotation.x = Math.PI / 2; bedRing.position.y = 0.22; bedRing.receiveShadow = true; g.add(bedRing);
  const soilDisc = new THREE.Mesh(new THREE.CylinderGeometry(3.55, 3.55, 0.16, 32), soil);
  soilDisc.position.y = 0.11; soilDisc.receiveShadow = true; g.add(soilDisc);
  // 红褐砖基座 + 石台 + 金色铭牌带
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.55, 1.4), brick);
  pedestal.position.y = 0.965; pedestal.castShadow = true; pedestal.receiveShadow = true; g.add(pedestal);
  const band = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.12, 1.48), gold);
  band.position.y = 1.72; g.add(band);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.16, 1.58), brickTop);
  cap.position.y = 1.83; cap.castShadow = true; g.add(cap);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.22, 1.15), stoneTrim);
  plinth.position.y = 2.02; plinth.castShadow = true; g.add(plinth);
  // 石雕坐像：面向 +z，低头读书
  const fig = new THREE.Group();
  fig.position.set(0, 2.16, 0);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.35, 0.72), stoneFigure);
  seat.position.set(0, 0.2, -0.08); seat.castShadow = true; fig.add(seat);
  // 大腿
  for (const sx of [-0.22, 0.22]) {
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.78), stoneFigure);
    thigh.position.set(sx, 0.42, 0.32); thigh.castShadow = true; fig.add(thigh);
  }
  // 小腿
  for (const sx of [-0.22, 0.22]) {
    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.72, 0.24), stoneFigure);
    shin.position.set(sx, 0.08, 0.68); shin.castShadow = true; fig.add(shin);
  }
  for (const sx of [-0.22, 0.22]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.38), stoneFigure);
    foot.position.set(sx, -0.24, 0.78); fig.add(foot);
  }
  // 躯干（略前倾）
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.0, 0.42), stoneFigure);
  torso.position.set(0, 0.98, 0.10); torso.rotation.x = -0.28; torso.castShadow = true; fig.add(torso);
  // 肩与手臂，抱书
  const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 0.4), stoneFigure);
  shoulder.position.set(0, 1.38, 0.20); shoulder.castShadow = true; fig.add(shoulder);
  for (const sx of [-0.42, 0.42]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.11, 0.78, 8), stoneFigure);
    arm.position.set(sx * 0.88, 1.10, 0.42); arm.rotation.x = -0.55; arm.rotation.z = sx > 0 ? -0.12 : 0.12;
    arm.castShadow = true; fig.add(arm);
  }
  // 头（低头）
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.18, 8), stoneFigure);
  neck.position.set(0, 1.55, 0.28); fig.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.30, 14, 10), stoneFigure);
  head.position.set(0, 1.88, 0.34); head.scale.set(1, 1.08, 1.02); head.castShadow = true; fig.add(head);
  // 打开的书
  for (const side of [-1, 1]) {
    const page = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.58), stoneFigure);
    page.position.set(side * 0.22, 0.94, 0.62);
    page.rotation.x = -0.25; page.rotation.z = side * 0.12;
    page.castShadow = true; fig.add(page);
  }
  g.add(fig);
  // 西校馆前花坛的内外两圈矮篱，给基座四周留出空隙。
  const hedge = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshLambertMaterial({color: 0xffffff}), 80);
  const matrix = new THREE.Matrix4(), leaf = new THREE.Color();
  for (let i = 0; i < hedge.count; i++) {
    const outer = i >= 36, count = outer ? 44 : 36;
    const a = (outer ? i - 36 : i) * 2 * Math.PI / count;
    const radius = outer ? 3.22 : 2.46;
    matrix.makeScale(0.53, outer ? 0.48 : 0.6, 0.53);
    matrix.setPosition(Math.cos(a) * radius, 0.46, Math.sin(a) * radius);
    hedge.setMatrixAt(i, matrix);
    leaf.set(outer ? '#974c35' : '#59733a').multiplyScalar(0.88 + (i % 7) * 0.035);
    hedge.setColorAt(i, leaf);
  }
  hedge.receiveShadow = true;
  g.add(hedge);
  // 拾取体
  const pick = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 6.4, 10), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  pick.position.y = 3.2; pick.userData.bid = b.id; g.add(pick); state.pickMeshes.push(pick);
  parent.add(g);
  b._obj = g;
  state.buildingObjs[b.id] = g;
  addLabel(b, parent, 7.8);
  return g;
}

/* 场地（跑道/球场/广场/水面） */
function addFlat(b, parent) {
  const g = new THREE.Group();
  g.position.set(b.x, 0, b.z);
  g.rotation.y = -deg(b.rot || 0);
  const w = Math.max(2, b.w), d = Math.max(2, b.d);
  let tex = null, y = 0.05, matColor = '#ffffff';
  const rnd = mulberry32(hashStr(b.id || b.name));
  const cat = b.cat;
  const shapedLake = cat === '湖' && b.detail && b.detail.lake;
  const garden = cat === '公园' && b.detail?.garden;
  const circular = cat === '广场' && b.detail?.shape === 'circle';
  if (b.detail?.courts) {
    tex = markedCourtsTexture(b.detail.courts, w, d, b.detail.courtFixtures, b.detail.courtRowSpacing);
    y = 0.063;
  }
  else if (cat === '田径场') { tex = trackTexture(); y = 0.05; }
  else if (cat === '足球场') { tex = pitchTexture(); y = 0.05; }
  else if (cat === '草坪') {
    // 纯草坪：割草条纹平铺，不放任何场地划线与球门。
    const base = lawnTexture();
    tex = base.clone();
    tex.needsUpdate = true;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, w / 16), Math.max(1, d / 16));
    y = 0.038;
  }
  else if (cat === '篮球场') { tex = courtTexture('basketball'); y = 0.05; }
  else if (cat === '排球场') { tex = courtTexture('volleyball'); y = 0.05; }
  else if (cat === '网球场') { tex = courtTexture('tennis'); y = 0.05; }
  else if (cat === '公园') {
    tex = garden ? grassTexture(b.color) : b.detail?.surveyedPaths ? grassTexture('#71984f') : parkTexture();
    y = 0.036;
  }
  else if (cat === '广场') {
    tex = plazaTexture(b.color).clone();
    tex.needsUpdate = true;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, w / 14), Math.max(1, d / 14));
    y = 0.035;
  } else if (cat === '湖') {
    tex = null; y = 0.1;
  }
  let mesh;
  if (shapedLake) {
    addShapedLake(b, g);
  } else if (tex || cat === '湖') {
    let geo;
    if (garden) {
      const shape = new THREE.Shape(garden.outline.map(([x,z]) => new THREE.Vector2(x, -z)));
      geo = new THREE.ShapeGeometry(shape);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i)/w + 0.5, uv.getY(i)/d + 0.5);
    } else if (circular) {
      geo = new THREE.CircleGeometry(Math.min(w, d) / 2, 48);
    } else {
      geo = new THREE.PlaneGeometry(w, d);
    }
    geo.rotateX(-Math.PI / 2);
    const mat = tex ? new THREE.MeshLambertMaterial({ map: tex, color: matColor }) : new THREE.MeshLambertMaterial({ color: 0x4f93a8 });
    mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = y;
    mesh.receiveShadow = true;
    g.add(mesh);
    if (garden) {
      mesh.userData.bid = b.id;
      state.pickMeshes.push(mesh);
    }
  }
  if (b.detail?.courts && b.detail.courtFixtures) addCourtFixtures(g, b.detail.courts, w, d, b.detail.courtRowSpacing);
  if (cat === '湖' && !shapedLake) {
    // 荷叶与岸边景石
    const lotusGeo = new THREE.CircleGeometry(0.95, 7);
    lotusGeo.rotateX(-Math.PI / 2);
    const lotusMat = new THREE.MeshLambertMaterial({ color: 0x4f7a37, side: THREE.DoubleSide });
    const lotusN = clamp(Math.round(w * d / 42), 36, 110);
    const lotus = new THREE.InstancedMesh(lotusGeo, lotusMat, lotusN);
    const lm = new THREE.Matrix4(), lq = new THREE.Quaternion(), lp = new THREE.Vector3(), ls = new THREE.Vector3();
    for (let i = 0; i < lotusN; i++) {
      const a = rnd() * Math.PI * 2, rr = 0.25 + rnd() * 0.62;
      lp.set(Math.cos(a) * w * 0.5 * rr, 0.125, Math.sin(a) * d * 0.5 * rr);
      const sc = 0.6 + rnd() * 1.1;
      lq.setFromEuler(new THREE.Euler(0, rnd() * 6.28, 0));
      ls.set(sc, 1, sc);
      lm.compose(lp, lq, ls); lotus.setMatrixAt(i, lm);
    }
    g.add(lotus);
    const rockGeo = new THREE.IcosahedronGeometry(0.8, 0);
    const rock = new THREE.InstancedMesh(rockGeo, new THREE.MeshLambertMaterial({ color: 0x8e8b80 }), 14);
    for (let i = 0; i < 14; i++) {
      const a = rnd() * Math.PI * 2;
      lp.set(Math.cos(a) * (w / 2 + 1.2), 0.25, Math.sin(a) * (d / 2 + 1.2));
      ls.set(0.7 + rnd() * 0.8, 0.5 + rnd() * 0.4, 0.7 + rnd() * 0.8);
      lq.setFromEuler(new THREE.Euler(rnd(), rnd() * 6.28, 0));
      lm.compose(lp, lq, ls); rock.setMatrixAt(i, lm);
    }
    g.add(rock);
    const bank = new THREE.Mesh(
      new THREE.PlaneGeometry(w + 2.4, d + 2.4),
      new THREE.MeshLambertMaterial({ color: 0x7e9468 })
    );
    bank.rotation.x = -Math.PI / 2;
    bank.position.y = 0.015;
    bank.receiveShadow = true;
    g.add(bank);
  }
  if (cat === '公园' && !garden) {
    // 景观亭 + 长椅 + 花坛
    const paz = -d * 0.18;
    for (let i = 0; i < 4; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(7.8 - i * 0.45, 0.16, 8.4 - i * 0.62), MAT.stone);
      step.position.set(0, 0.08 + i * 0.16, paz - i * 0.13);
      step.receiveShadow = true;
      g.add(step);
    }
    const colMat = new THREE.MeshLambertMaterial({ color: '#743e32' });
    const colGeo = new THREE.CylinderGeometry(0.17, 0.22, 3.0, 10);
    for (let i = 0; i < 6; i++) {
      const angle = i * Math.PI / 3;
      const col = new THREE.Mesh(colGeo, colMat);
      col.position.set(Math.cos(angle) * 2.6, 2.14, paz + Math.sin(angle) * 2.6);
      col.castShadow = true;
      g.add(col);
    }
    const pavRoof = new THREE.Mesh(pavilionRoofGeometry(4.3, 2.05),
      new THREE.MeshLambertMaterial({ color: '#39383d', side: THREE.DoubleSide }));
    pavRoof.position.set(0, 3.64, paz); pavRoof.castShadow = true; g.add(pavRoof);
    const benchMat = new THREE.MeshLambertMaterial({ color: 0x7a5a3a });
    for (let i = 0; i < 3; i++) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.16, 0.55), benchMat);
      bench.position.set(-w * 0.3 + i * w * 0.3, 0.62, d * 0.28);
      g.add(bench);
      const legs = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.55, 0.12), benchMat);
      legs.position.set(-w * 0.3 + i * w * 0.3, 0.3, d * 0.28); g.add(legs);
    }
    const flowerMats = [0xc9576a, 0xe2b249, 0xe8e2d4].map(function (cl) { return new THREE.MeshLambertMaterial({ color: cl }); });
    for (let i = 0; i < 26; i++) {
      const px = (rnd() * 2 - 1) * (w * 0.42), pz = (rnd() * 2 - 1) * (d * 0.36);
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.42, 6, 5), flowerMats[i % 3]);
      f.position.set(px, 0.35, pz); f.scale.y = 0.7; g.add(f);
    }
  }
  if (cat === '田径场') {
    // 看台
    const standW = Math.min(w * 0.5, 64);
    for (let i = 0; i < 4; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(standW, 0.6, 2.0), new THREE.MeshLambertMaterial({ color: 0xc3bcab }));
      st.position.set(-w * 0.1, 0.3 + i * 0.6, d / 2 + 3.4 + i * 2.0);
      st.castShadow = true; st.receiveShadow = true; g.add(st);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(standW, 0.12, 0.12), new THREE.MeshLambertMaterial({ color: 0x7d8a8c }));
    rail.position.set(-w * 0.1, 3.1, d / 2 + 3.4); g.add(rail);
    const curb = new THREE.Mesh(
      new THREE.PlaneGeometry(w + 4, d + 4),
      new THREE.MeshLambertMaterial({ color: 0x9a5a45 })
    );
    curb.rotation.x = -Math.PI / 2;
    curb.position.y = 0.02;
    curb.receiveShadow = true;
    g.add(curb);
  }
  // 拾取透明平面
  if (!shapedLake && !garden) {
    const pickGeo = circular ? new THREE.CircleGeometry(Math.min(w, d) / 2, 48) : new THREE.PlaneGeometry(w, d);
    pickGeo.rotateX(-Math.PI / 2);
    const pick = new THREE.Mesh(pickGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    pick.position.y = 0.12;
    pick.userData.bid = b.id;
    g.add(pick);
    state.pickMeshes.push(pick);
  }

  parent.add(g);
  b._obj = g;
  state.buildingObjs[b.id] = g;
  addLabel(b, parent, garden ? 8.5 : cat === '湖' ? 3.2 : 3.6);
  return g;
}

/* 选中光环 */
function createSelectionRing() {
  const geo = new THREE.RingGeometry(5.4, 6.6, 56);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xff7a5c, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false
  });
  const ring = new THREE.Mesh(geo, mat);
  ring.visible = false;
  ring.renderOrder = 3;
  scene.add(ring);
  return ring;
}

/* ===== [S3b] 细部建筑：多体块 / 四坡屋顶 / 穹顶 / 门厅 / 招牌 ===== */
function hipRoofGeometry(w, d, h) {
  const hw = w / 2, hd = d / 2;
  const ridge = Math.max(0.2, (Math.max(w, d) - Math.min(w, d)) / 2);
  const A = [-hw, 0, -hd], B = [hw, 0, -hd], C = [hw, 0, hd], D = [-hw, 0, hd];
  let P, Q;
  if (w >= d) { P = [-ridge, h, 0]; Q = [ridge, h, 0]; }
  else { P = [0, h, -ridge]; Q = [0, h, ridge]; }
  const verts = [];
  function tri(a, b, c) { verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); }
  if (w >= d) {
    tri(D, C, Q); tri(D, Q, P);
    tri(B, A, P); tri(B, P, Q);
    tri(A, D, P); tri(C, B, Q);
  } else {
    tri(C, B, Q); tri(C, Q, P);
    tri(A, D, P); tri(A, P, Q);
    tri(B, A, Q); tri(D, C, P);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.computeVertexNormals();
  return g;
}

function signTexture(text, color, vertical) {
  const m = makeCanvas(64, 64).getContext('2d');
  const fs = 96;
  m.font = '800 ' + fs + 'px "PingFang SC","Microsoft YaHei",sans-serif';
  const lines = vertical ? Array.from(text) : [text];
  const tw = Math.max(...lines.map(line => m.measureText(line).width));
  const W = Math.ceil(tw + 64), H = 160 + (lines.length - 1) * 105;
  const c = makeCanvas(W, H), x = c.getContext('2d');
  x.clearRect(0, 0, W, H);
  x.font = '800 ' + fs + 'px "PingFang SC","Microsoft YaHei",sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = 'rgba(255,255,255,.35)'; x.shadowBlur = 10;
  x.fillStyle = color || '#3a3a3a';
  lines.forEach((line, i) => x.fillText(line, W / 2, 80 + i * 105));
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/* 东校图书馆西立面，局部 +Z 朝博学广场，零高为室外铺地。 */
function addLibraryStaircase(b, group, entry) {
  const stairs = new THREE.Group();
  stairs.name = 'library-west-stairs';
  group.add(stairs);
  const stone = new THREE.MeshLambertMaterial({vertexColors:true});
  const terrace = new THREE.MeshLambertMaterial({color:new THREE.Color('#b6a18b').convertSRGBToLinear()});
  const concrete = new THREE.MeshLambertMaterial({color:new THREE.Color('#948675').convertSRGBToLinear()});
  const stepColor = new THREE.Color('#b7a18b').convertSRGBToLinear();
  const riserColor = new THREE.Color('#a79077').convertSRGBToLinear();
  const slabGeometry = new THREE.BoxGeometry(1,1,1);
  const posts = [], glass = [];

  function addMesh(geometry, material, name) {
    const mesh = new THREE.Mesh(geometry,material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.bid = b.id;
    state.pickMeshes.push(mesh);
    stairs.add(mesh);
    return mesh;
  }
  function slab(x, top, z, width, thickness, depth) {
    const mesh = addMesh(slabGeometry, terrace, '入口平台');
    mesh.scale.set(width,thickness,depth);
    mesh.position.set(x,top-thickness/2,z);
  }
  // 以侧面折线挤出整段楼梯，包含真实的踏面、踢面以及梯段下侧。
  function flight(name, x, y, z, yaw, width, run, rise, count, grounded) {
    const profile = new THREE.Shape();
    profile.moveTo(0,0);
    for (let i=1;i<=count;i++) {
      profile.lineTo((i-1)*run/count,i*rise/count);
      profile.lineTo(i*run/count,i*rise/count);
    }
    profile.lineTo(run,grounded ? 0 : rise-0.34);
    if (!grounded) profile.lineTo(0,-0.34);
    profile.closePath();
    const geo = new THREE.ExtrudeGeometry(profile,{depth:width,bevelEnabled:false});
    geo.translate(0,0,-width/2);
    const normals = geo.attributes.normal, colors = [];
    for (let i=0;i<normals.count;i++) {
      const color = normals.getY(i)>0.88 ? stepColor : riserColor;
      colors.push(color.r,color.g,color.b);
    }
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    const mesh = addMesh(geo,stone,name);
    mesh.position.set(x,y,z);
    mesh.rotation.y = yaw;
  }
  function rail(a,b,withGlass) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const up = new THREE.Vector3(0,1,0);
    const topStart = start.clone().add(up), topEnd = end.clone().add(up);
    posts.push([topStart,topEnd,0.065]);
    const panels = Math.max(1,Math.ceil(start.distanceTo(end)/2));
    for (let i=0;i<=panels;i++) {
      const foot = start.clone().lerp(end,i/panels);
      posts.push([foot,foot.clone().add(up),0.046]);
      if (!withGlass || i===panels) continue;
      const next = start.clone().lerp(end,(i+1)/panels);
      const lo = foot.clone().lerp(next,0.025), hi = foot.clone().lerp(next,0.975);
      for (const [point,height] of [[lo,0.14],[hi,0.14],[hi,0.92],[lo,0.14],[hi,0.92],[lo,0.92]]) {
        glass.push(point.x,point.y+height,point.z);
      }
    }
  }

  const foot = entry.anchor[1], front = foot-entry.run, landing = entry.rise+0.08;
  flight('广场大台阶',0,0.08,foot,Math.PI/2,entry.width,entry.run,entry.rise,entry.steps,true);
  slab(0,landing,(front+28)/2,entry.width,landing,front-28);
  const mid = landing+1.65, gallery = mid+1.65;
  const lowZ = front-2.1, highZ=lowZ-3.35;
  for (const sign of [-1,1]) {
    const inner = sign*9, outer = sign*19;
    flight('下折返梯',inner,landing,lowZ,sign===1 ? 0 : Math.PI,3.3,10,1.65,11,false);
    flight('上折返梯',outer,mid,highZ,sign===1 ? Math.PI : 0,3.3,10,1.65,11,false);
    slab(sign*20.6,mid,(lowZ+highZ)/2,3.2,0.45,6.65);
    for (const edge of [-1,1]) {
      rail([inner,landing,lowZ+edge*1.60],[outer,mid,lowZ+edge*1.60],true);
      rail([outer,mid,highZ+edge*1.60],[inner,gallery,highZ+edge*1.60],true);
    }
    rail([outer,mid,lowZ+1.60],[sign*22.2,mid,lowZ+1.60],true);
    rail([sign*22.2,mid,lowZ+1.60],[sign*22.2,mid,highZ-1.60],true);
    rail([sign*22.2,mid,highZ-1.60],[outer,mid,highZ-1.60],true);
    rail([sign*(entry.width/2-0.25),0.16,foot],[sign*(entry.width/2-0.25),landing,front],false);
    const pillar = addMesh(new THREE.CylinderGeometry(.64,.7,gallery-landing-.45,12),concrete,'平台下立柱');
    pillar.position.set(sign*6.8,(gallery+landing-.45)/2,highZ-.05);
  }
  slab(0,gallery,(highZ+1.65+28)/2,18,.45,highZ+1.65-28);
  rail([-9,gallery,highZ+1.65],[9,gallery,highZ+1.65],true);
  const glazing = new THREE.BufferGeometry();
  glazing.setAttribute('position',new THREE.Float32BufferAttribute(glass,3));
  glazing.computeVertexNormals();
  const panels = new THREE.Mesh(glazing,new THREE.MeshLambertMaterial({
    color:'#578579', transparent:true,opacity:.53,depthWrite:false,side:THREE.DoubleSide
  }));
  stairs.add(panels);
  const rails = new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,7),
    new THREE.MeshLambertMaterial({color:'#5d6360'}),posts.length);
  const up = new THREE.Vector3(0,1,0), frame = new THREE.Object3D();
  posts.forEach(([a,b,r],i)=>{
    const direction = b.clone().sub(a);
    frame.position.copy(a).lerp(b,.5);
    frame.scale.set(r,direction.length(),r);
    frame.quaternion.setFromUnitVectors(up,direction.normalize());
    frame.updateMatrix();
    rails.setMatrixAt(i,frame.matrix);
  });
  stairs.add(rails);
}

function addDetailBuilding(b, parent) {
  const det = b.detail || {};
  const parts = det.parts || [];
  if (!parts.length) return addBoxBuilding(b, parent);
  const g = new THREE.Group();
  g.position.set(b.x, 0, b.z);
  g.rotation.y = -deg(b.rot || 0);
  const roofColor = (det.roof && det.roof.color) || '#6f726e';
  const roofMat = new THREE.MeshLambertMaterial({ color: roofColor, side: THREE.DoubleSide });
  let maxH = 0, maxZ = -Infinity, minZ = Infinity, maxX = -Infinity, minX = Infinity;
  parts.forEach(function (p) {
    const floors = p.floors || Math.max(1, Math.round(p.h / 3.7));
    const bottom = p.base || 0;
    const round = p.shape === 'round';
    let mat;
    if (p.style === 'solid') {
      mat = new THREE.MeshLambertMaterial({ color: p.color });
    } else {
      const f = facade(p.w, p.h, floors, p.color, p.accent, p.style);
      mat = new THREE.MeshLambertMaterial({
        map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0
      });
      state.windowMats.push(mat);
    }
    const geometry = round
      ? new THREE.CylinderGeometry(p.w / 2, p.w / 2, p.h, 24)
      : new THREE.BoxGeometry(p.w, p.h, p.d);
    const body = new THREE.Mesh(geometry, mat);
    if (round) body.scale.z = p.d / p.w;
    body.position.set(p.dx || 0, bottom + p.h / 2 + 0.42, p.dz || 0);
    body.castShadow = true; body.receiveShadow = true;
    body.userData.bid = b.id;
    g.add(body);
    state.pickMeshes.push(body);
    if (p.roof !== false) {
      const cover = round
        ? new THREE.CircleGeometry(1, 24).scale(p.w / 2 + 0.4, p.d / 2 + 0.4, 1)
        : new THREE.PlaneGeometry(p.w + 0.8, p.d + 0.8);
      const roof = new THREE.Mesh(cover, roofMat);
      roof.rotation.x = -Math.PI / 2;
      roof.position.set(p.dx || 0, bottom + p.h + 0.44, p.dz || 0);
      roof.receiveShadow = true;
      g.add(roof);
    }
    maxH = Math.max(maxH, bottom + p.h);
    maxZ = Math.max(maxZ, (p.dz || 0) + p.d / 2);
    minZ = Math.min(minZ, (p.dz || 0) - p.d / 2);
    maxX = Math.max(maxX, (p.dx || 0) + p.w / 2);
    minX = Math.min(minX, (p.dx || 0) - p.w / 2);
  });

  // 四坡屋顶
  if (det.roof && det.roof.type === 'hip') {
    const p = parts[det.roof.on || 0];
    const hip = new THREE.Mesh(hipRoofGeometry(p.w + 1.4, p.d + 1.4, det.roof.height || 4.5), roofMat);
    hip.position.set(p.dx || 0, (p.base || 0) + p.h + 0.46, p.dz || 0);
    hip.castShadow = true;
    g.add(hip);
  }

  // 筒拱屋顶（礼堂/食堂等）
  if (det.roof && det.roof.type === 'barrel') {
    const roofParts = Array.isArray(det.roof.on) ? det.roof.on : [det.roof.on || 0];
    for (const index of roofParts) {
      const p = parts[index];
      const r = (p.d + 1.6) / 2;
      const len = p.w + 1.6;
      const shape = new THREE.Shape();
      shape.absarc(0, 0, r, 0, Math.PI, false);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false, curveSegments: 20 });
      geo.translate(0, 0, -len / 2);
      geo.rotateY(Math.PI / 2);
      const bar = new THREE.Mesh(geo, roofMat);
      bar.scale.y = (det.roof.rise || 0.55);
      bar.position.set(p.dx || 0, (p.base || 0) + p.h + 0.44, p.dz || 0);
      bar.castShadow = true;
      g.add(bar);
      const lights=det.roof.skylights;
      if (lights) {
        const vertices=[], indices=[];
        for (const offset of lights.offsets) {
          const begin=vertices.length/3;
          for (let i=0;i<=16;i++) {
            const a=Math.PI*(0.22+0.56*i/16);
            for (const side of [-1,1]) {
              vertices.push(bar.position.x+offset+side*lights.width/2,
                bar.position.y+r*Math.sin(a)*bar.scale.y+0.095,bar.position.z+r*Math.cos(a));
            }
            if (i>0) {
              const n=begin+(i-1)*2;
              indices.push(n,n+1,n+2,n+1,n+3,n+2);
            }
          }
        }
        const glass=new THREE.BufferGeometry();
        glass.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
        glass.setIndex(indices);
        glass.computeVertexNormals();
        g.add(new THREE.Mesh(glass,new THREE.MeshLambertMaterial({color:lights.color,side:THREE.DoubleSide})));
      }
    }
  }

  // 门前广场铺装
  if (det.plaza) {
    const pz = det.plaza;
    const pw = pz.w || 20, pd = pz.d || 10;
    const tex = plazaTexture(pz.color || '#d8d3c5').clone();
    tex.needsUpdate = true; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, pw / 12), Math.max(1, pd / 12));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(pw, pd), new THREE.MeshLambertMaterial({ map: tex }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(pz.dx || 0, pz.level ?? 0.055, pz.dz || 0);
    floor.receiveShadow = true;
    g.add(floor);
    if (pz.insets?.length) {
      const insetGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      const insets = new THREE.InstancedMesh(insetGeo, new THREE.MeshLambertMaterial({ color: '#929068' }), pz.insets.length);
      const matrix = new THREE.Matrix4();
      pz.insets.forEach(([x,z,w,d], i) => {
        matrix.makeScale(w, 1, d).setPosition(floor.position.x+x, floor.position.y+0.013, floor.position.z+z);
        insets.setMatrixAt(i, matrix);
      });
      insets.receiveShadow = true;
      g.add(insets);
    }
  }

  // 中庭地面 + 玻璃穹顶
  if (det.courtyard) {
    const cw = det.courtyard.w, cd = det.courtyard.d;
    const tex = plazaTexture('#cfc9bb').clone();
    tex.needsUpdate = true; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, cw / 12), Math.max(1, cd / 12));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(cw, cd), new THREE.MeshLambertMaterial({ map: tex }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.06;
    floor.receiveShadow = true;
    g.add(floor);
  }
  if (det.dome) {
    const dm = det.dome;
    const r = dm.radius || 16;
    const drumH = dm.drum || 4;
    const baseY = dm.baseY || maxH;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.6, r + 0.6, drumH, 28), MAT.trim);
    drum.position.y = baseY + drumH / 2;
    drum.castShadow = true;
    g.add(drum);
    const glassMat = new THREE.MeshLambertMaterial({
      color: dm.color || '#8fbfae', transparent: true, opacity: 0.82, side: THREE.DoubleSide
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), glassMat);
    dome.position.y = baseY + drumH;
    dome.castShadow = true;
    g.add(dome);
    // 穹顶肋
    const ribMat = new THREE.MeshBasicMaterial({ color: 0xdfe8e2, transparent: true, opacity: 0.5 });
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const rib = new THREE.Mesh(new THREE.TorusGeometry(r, 0.18, 4, 18, Math.PI / 2), ribMat);
      rib.position.y = baseY + drumH;
      rib.rotation.y = a;
      g.add(rib);
    }
  }

  // 入口、台阶、门廊、招牌
  function sideDef(side) {
    if (side === '-z') return { axis: 'z', sign: -1, face: minZ };
    if (side === '+x') return { axis: 'x', sign: 1, face: maxX };
    if (side === '-x') return { axis: 'x', sign: -1, face: minX };
    return { axis: 'z', sign: 1, face: maxZ };
  }
  const ent = det.entrance;
  if (ent?.design === 'librarySwitchback') {
    addLibraryStaircase(b,g,ent);
  } else if (ent) {
    const sd = sideDef(ent.side);
    const acrossX = sd.axis === 'x';
    const along = ent.anchor ? ent.anchor[acrossX ? 1 : 0] : 0;
    if (ent.anchor) sd.face = ent.anchor[acrossX ? 0 : 1];
    const entryGroup = new THREE.Group();
    if (acrossX) entryGroup.position.z = along;
    else entryGroup.position.x = along;
    g.add(entryGroup);
    const w = ent.width || 14, steps = ent.steps || 2;
    for (let i = 0; i < steps; i++) {
      const hgt = 0.16 * (i + 1);
      const sw = Math.max(4, w - i * 0.7);
      const geo = sd.axis === 'z' ? new THREE.BoxGeometry(sw, hgt, 0.95) : new THREE.BoxGeometry(0.95, hgt, sw);
      const step = new THREE.Mesh(geo, MAT.trim);
      const off = sd.face + sd.sign * ((steps - i) * 0.95 - 0.475);
      if (sd.axis === 'z') step.position.set(0, 0.02 + hgt / 2, off);
      else step.position.set(off, 0.02 + hgt / 2, 0);
      step.receiveShadow = true;
      entryGroup.add(step);
    }
    if (ent.canopy) {
      const geo = sd.axis === 'z' ? new THREE.BoxGeometry(w + 4, 0.4, 5) : new THREE.BoxGeometry(5, 0.4, w + 4);
      const canopy = new THREE.Mesh(geo, MAT.trim);
      const off = sd.face + sd.sign * 2.4;
      if (sd.axis === 'z') canopy.position.set(0, ent.canopyHeight || 5.7, off);
      else canopy.position.set(off, ent.canopyHeight || 5.7, 0);
      canopy.castShadow = true;
      entryGroup.add(canopy);
      if (ent.canopyRise) {
        const hood=new THREE.Mesh(hipRoofGeometry(w+4.1,5.2,ent.canopyRise),roofMat);
        hood.position.copy(canopy.position);
        hood.position.y+=0.23;
        if (sd.axis==='x') hood.rotation.y=Math.PI/2;
        hood.castShadow=true;
        entryGroup.add(hood);
      }
    }
    if (ent.columns > 0) {
      const n = ent.columns;
      const colMat = new THREE.MeshLambertMaterial({ color: ent.columnColor || '#d9cfb8' });
      const colGeo = new THREE.CylinderGeometry(0.42, 0.42, 5.2, 10);
      for (let i = 0; i < n; i++) {
        const along = n === 1 ? 0 : -w / 2 + (i + 0.5) * (w / n);
        const col = new THREE.Mesh(colGeo, colMat);
        const off = sd.face + sd.sign * 4.2;
        if (sd.axis === 'z') col.position.set(along, 2.8, off);
        else col.position.set(off, 2.8, along);
        col.castShadow = true;
        entryGroup.add(col);
      }
      const sgeo = sd.axis === 'z' ? new THREE.BoxGeometry(w + 2, 0.5, 5.4) : new THREE.BoxGeometry(5.4, 0.5, w + 2);
      const slab = new THREE.Mesh(sgeo, MAT.trim);
      const soff = sd.face + sd.sign * 2.7;
      if (sd.axis === 'z') slab.position.set(0, 5.5, soff);
      else slab.position.set(soff, 5.5, 0);
      slab.castShadow = true;
      entryGroup.add(slab);
    }
  }
  if (det.sign) {
    const s = det.sign;
    const sd = sideDef(s.side);
    const tex = signTexture(s.text, s.color, s.vertical);
    const img = tex.image;
    const ratio = img.width / img.height;
    const hgt = s.height || 2.6;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(hgt * ratio, hgt), mat);
    const off = (s.face ?? sd.face) + sd.sign * 0.12;
    if (sd.axis === 'z') {
      plane.position.set(s.shift || 0, s.y || 6, off);
      if (sd.sign < 0) plane.rotation.y = Math.PI;
    } else {
      plane.position.set(off, s.y || 6, s.shift || 0);
      plane.rotation.y = sd.sign > 0 ? Math.PI / 2 : -Math.PI / 2;
    }
    plane.renderOrder = 4;
    g.add(plane);
  }

  parent.add(g);
  b._obj = g;
  state.buildingObjs[b.id] = g;
  addLabel(b, parent);
  return g;
}
