"""应用微信小程序专用的模型生成和渲染优化。"""

def optimize(text):
    text = text.replace(
        "  const e = makeCanvas(W, H), ex = e.getContext('2d');\n", ""
    ).replace("  ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);\n", "")
    start = text.index("  function lit(wx, wy, ww, wh)")
    end = text.index("  if (style === 'stonewall')", start)
    # 继续推进随机数，保留与网页版相同的日间纹理细节。
    text = text[:start] + "  function lit() { rnd(); rnd(); }\n" + text[end:]
    text = text.replace("  const emap = canvasTexture(e, null);\n  const out = { map: map, emissiveMap: emap };",
                        "  const out = { map };")
    text = text.replace("map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0", "map: f.map")
    text = text.replace("  const info = labelTexture(b.name, b.cat, b.accent);\n", "")
    text = text.replace("map: info.texture, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: true",
                        "transparent: true, depthTest: true, depthWrite: false, sizeAttenuation: true")
    text = text.replace("  sp.scale.set(hWorld * info.aspect, hWorld, 1);", "  sp.visible = false;")
    text = text.replace("function updateLabels() {", "function updateLabels(textureBudget) {")
    text = text.replace("  if (!labels) return;\n  const cp = camera.position;", """  if (!labels) return false;
  const cp = camera.position;
  const pixel = new THREE.Vector3();
  let more = false;""")
    text = text.replace("""    sp.visible = show;
    if (!show) continue;""", """    pixel.copy(sp.position).project(camera);
    show = show && pixel.z < 1 && pixel.z > -1 && Math.abs(pixel.x) < 1.16 && Math.abs(pixel.y) < 1.16;
    if (show && !sp.material.map) {
      if (textureBudget <= 0) {
        more = true;
        sp.visible = false;
        continue;
      }
      textureBudget--;
      sp.material.map = labelTexture(b.name, b.cat, b.accent).texture;
      sp.material.needsUpdate = true;
    }
    sp.visible = show;
    if (!show) continue;""")
    text = text.replace("\n}\n\nfunction applyLabels()", "\n  return more;\n}\n\nfunction applyLabels()", 1)
    text = text.replace("ribbon(width,0.058,marked ?", "ribbon(width,marked?0.069:0.058,marked ?")
    text = text.replace("  const endpoints = new Map(), junctions = new Map();",
                        "  const endpoints = new Map(), junctions = new Map();\n  const ribbons = new THREE.Group();")
    text = text.replace("addPavedRoad(road,roadPoints(road),group,materials,junctions,height);",
                        "addPavedRoad(road,roadPoints(road),ribbons,materials,junctions,height);")
    pos = text.index("\n/* 围墙（实例化")
    start = text.rfind("\n}", 0, pos)
    text = text[:start] + """
  // 道路材质相同且坐标已是世界坐标，按材质合并网格以减少提交次数。
  const batches = new Map();
  for (const mesh of ribbons.children) {
    const geometry = mesh.geometry;
    const batch = batches.get(mesh.material) || {positions: [], uvs: [], indices: []};
    const offset = batch.positions.length / 3;
    for (const value of geometry.attributes.position.array) batch.positions.push(value);
    for (const value of geometry.attributes.uv.array) batch.uvs.push(value);
    for (const index of geometry.index.array) batch.indices.push(offset + index);
    batches.set(mesh.material, batch);
    geometry.dispose();
  }
  for (const [material, batch] of batches) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(batch.uvs, 2));
    geometry.setIndex(batch.indices);
    geometry.computeVertexNormals();
    group.add(new THREE.Mesh(geometry, material));
  }""" + text[start:]
    a = text.index("function buildCampus(campus) {")
    return text[:a]+'''const group = new THREE.Group();
group.name = 'campus-' + campus.id;
group.userData.pickMeshes = state.pickMeshes;
group.userData.labels = state.labels;
state.groups[campus.id] = group;
scene.add(group);

function* buildCampus() {
  addGround(campus, group);
  yield;
  addRoads(campus, group);
  yield;
  const buildings = currentCampusBuildings(campus.id);
  const landmarks = new Set(['图书馆', '教学楼', '校门', '田径场', '湖']);
  const prioritized = [...buildings].sort((a,b)=>Number(landmarks.has(b.cat))-Number(landmarks.has(a.cat)));
  for (const b of prioritized) {
    try {
      if (b.detail && b.detail.parts && b.detail.parts.length) addDetailBuilding(b, group);
      else if (FLAT_TYPES[b.cat]) addFlat(b, group);
      else if (b.cat === '校门') addGate(b, group, campus);
      else if (b.cat === '雕塑') addSculpture(b, group);
      else addBoxBuilding(b, group);
    } catch (err) {
      throw new Error(b.name + '：' + err.message);
    }
    yield;
  }
  addWall(campus, group);
  yield;
  addTrees(campus, group);
  yield;
  addLamps(campus, group);
  const flagBuilding = buildings.find(b => b.cat === '广场');
  if (flagBuilding) addFlag(campus, group);
}

return {group,state,updateLabels,showWalkingRoute,build:buildCampus()};
};
'''
