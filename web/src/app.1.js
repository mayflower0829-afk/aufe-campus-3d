/* ============================================================
   安徽财经大学 · 可交互 3D 校园（单文件离线版）
   ------------------------------------------------------------
   代码按“六步实施方案”分段，便于 AI 分段生成与替换：
     [S0] 数据/工具/状态      [S1] 场景/相机/灯光/天空
     [S2] 程序化纹理          [S3] 建筑与场地
     [S4] 环境（道路/树木…）  [S5] 标签与选中
     [S6] 交互/UI/巡览/昼夜   [S7] 启动与自适应
   ------------------------------------------------------------
   换学校：只改 data/建筑表.csv 和 data/学校参数.json，
           再运行 python3 src/build.py 重新生成 HTML 即可。
   ============================================================ */
(function () {
'use strict';

/* ===== [S0] 数据、工具与全局状态 ===== */
const DATA = window.CAMPUS_DATA || { school: {}, campuses: [], buildings: [] };
const SCHOOL = DATA.school || {};
const CAMPUSES = SCHOOL.campuses || [];
const ALL_BUILDINGS = (DATA.buildings || []).filter(b => b && b.name);
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const deg = d => d * Math.PI / 180;
const isMobile = window.matchMedia('(max-width: 860px)').matches ||
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
const CAT_ORDER = ['图书馆', '教学楼', '行政楼', '体育馆', '田径场', '足球场', '篮球场', '排球场', '网球场',
  '食堂', '宿舍', '校门', '广场', '雕塑', '公园', '停车场', '湖', '礼堂', '其他'];
const CAT_COLORS = {
  '图书馆': '#b6503c', '教学楼': '#c07a4e', '行政楼': '#8d6e5c', '体育馆': '#3f7f8f',
  '田径场': '#b9543f', '足球场': '#5f9a45', '篮球场': '#4f8f8c', '排球场': '#5d9c8e', '网球场': '#4f7f78',
  '食堂': '#d08a4b', '宿舍': '#a8775c', '校门': '#8a3f34', '广场': '#9b9486', '雕塑': '#8a6a45', '公园': '#7f9a5f', '停车场': '#6f7477', '湖': '#4d8fa8',
  '礼堂': '#9c6b4a', '其他': '#7c8a8f'
};
const FLAT_TYPES = { '田径场': 1, '足球场': 1, '草坪': 1, '篮球场': 1, '排球场': 1, '网球场': 1, '广场': 1, '公园': 1, '停车场': 1, '湖': 1 };
const FLAT_MAJOR = { '教学楼': 1, '图书馆': 1, '行政楼': 1, '体育馆': 1, '食堂': 1, '宿舍': 1, '礼堂': 1 };

const state = {
  campusId: SCHOOL.defaultCampus || (CAMPUSES[0] && CAMPUSES[0].id) || 'west',
  campus: null,
  groups: {},
  labels: [],
  pickMeshes: [],
  windowMats: [],
  ring: null,
  selected: null,
  night: false,
  nightT: 0,
  labelsOn: true,
  tour: false,
  tourTimer: 0,
  tween: null,
  cameraReady: false,
  overUI: false,
  activeCat: '全部',
  fps: 0,
  frames: 0,
  fpsT: 0,
  debug: /(?:^|[?&])debug(?:=1|&|$)/.test(location.search)
};

function campusById(id) { return CAMPUSES.filter(c => c.id === id)[0] || CAMPUSES[0]; }
function currentBuildings() { return ALL_BUILDINGS.filter(b => b.campus === state.campusId); }
const campusCeilings = {};
function campusCeiling(id) {
  if (campusCeilings[id] == null) {
    campusCeilings[id] = ALL_BUILDINGS.filter(b => b.campus === id).reduce((max, b) => Math.max(
      max, b.h || 0,
      ...((b.detail && b.detail.parts) || []).map(p => (p.base || 0) + (p.h || 0))
    ), 0);
  }
  return campusCeilings[id];
}
function activeCampusObj() { return campusById(state.campusId); }
function fmtArea(v) { return v >= 10000 ? (v / 10000).toFixed(1) + ' 万㎡' : Math.round(v) + ' ㎡'; }
function catColor(cat) { return CAT_COLORS[cat] || '#7c8a8f'; }

function toast(msg, ms) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), ms || 2200);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* ===== [S1] 场景 / 相机 / 灯光 / 天空 ===== */
function showWebGLError() {
  const box = document.getElementById('loading');
  if (!box) return;
  box.innerHTML = '<div class="loading-inner"><div class="loading-title">暂时无法启动 3D</div>' +
    '<div class="loading-sub" style="max-width:300px;line-height:1.8;margin:12px auto 0">' +
    '当前浏览器或设备不支持 WebGL。请换用最新版 Chrome / Edge / Safari，' +
    '或在手机浏览器设置中开启「硬件加速 / JavaScript」后重试。</div></div>';
}
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    antialias: !isMobile,
    powerPreference: 'high-performance',
    depth: true
  });
} catch (err) {
  showWebGLError();
  console.warn('[campus3d] WebGL 不可用：', err);
  return;
}
// 对数深度缓冲在手机 GPU 上会加剧屋顶与场地的闪面，改用逐帧收紧的近远裁剪面来保住深度精度。
// 手机端不再压到 1.15：像素比过低会让楼体、贴地和楼名都发糊。先按设备原值（上限 2）出图，
// 帧率掉下去时由自适应降级退回 1.35，兼顾清晰度与流畅度。
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = !isMobile;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('#scene').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 3, 5000);
camera.position.set(420, 520, 620);

const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.rotateSpeed = 0.62;
controls.zoomSpeed = 1.02;
controls.panSpeed = 0.85;
controls.minDistance = 14;
controls.maxDistance = 3200;
controls.minPolarAngle = 0.02;
controls.maxPolarAngle = Math.PI * 0.495;
controls.target.set(0, 0, 0);

const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x5f6f47, 0.52);
scene.add(hemi);
const ambient = new THREE.AmbientLight(0xffffff, 0.18);
scene.add(ambient);
const sun = new THREE.DirectionalLight(0xfff0d4, 1.18);
sun.position.set(240, 330, 270);
sun.castShadow = true;
const shadowSize = isMobile ? 1024 : 2048;
sun.shadow.mapSize.set(shadowSize, shadowSize);
sun.shadow.camera.left = -520; sun.shadow.camera.right = 520;
sun.shadow.camera.top = 620; sun.shadow.camera.bottom = -620;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 1600;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.35;
scene.add(sun);
scene.add(sun.target);

/* 天空穹顶（渐变，随昼夜插值） */
const skyUniforms = {
  topColor: { value: new THREE.Color('#7fb8e6') },
  bottomColor: { value: new THREE.Color('#e9f3f2') },
  offset: { value: 0.05 }
};
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyUniforms,
  vertexShader: [
    'varying vec3 vWorld;',
    'void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz;',
    'gl_Position = projectionMatrix * viewMatrix * w; }'
  ].join('\n'),
  fragmentShader: [
    'uniform vec3 topColor; uniform vec3 bottomColor; uniform float offset;',
    'varying vec3 vWorld;',
    'void main(){ float h = normalize(vWorld + vec3(0.0, offset, 0.0)).y;',
    'float t = max(pow(max(h,0.0), 0.65), 0.0);',
    'gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0); }'
  ].join('\n'),
  side: THREE.BackSide, depthWrite: false, fog: false
});
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 20), skyMat);
scene.add(skyDome);

scene.fog = new THREE.FogExp2(0xd7e6e8, 0.00042);

/* 星空（夜景显示） */
const stars = (function () {
  const N = 520, pos = new Float32Array(N * 3);
  const rnd = mulberry32(2024);
  for (let i = 0; i < N; i++) {
    const th = rnd() * Math.PI * 2;
    const ph = Math.acos(rnd() * 0.92);
    const r = 2350;
    pos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
    pos[i * 3 + 1] = Math.cos(ph) * r * 0.9 + 120;
    pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: 0xffffff, size: 2.6, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true, fog: false });
  const p = new THREE.Points(g, m);
  p.visible = false;
  scene.add(p);
  return p;
})();

const clouds = (function () {
  const list = [];
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(128, 128, 12, 128, 128, 120);
  g.addColorStop(0, 'rgba(255,255,255,.92)');
  g.addColorStop(0.45, 'rgba(255,255,255,.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  const rnd = mulberry32(77);
  for (let i = 0; i < 7; i++) {
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
    const s = new THREE.Sprite(mat);
    const ang = rnd() * Math.PI * 2, rad = 900 + rnd() * 1200;
    s.position.set(Math.cos(ang) * rad, 420 + rnd() * 260, Math.sin(ang) * rad);
    s.scale.set(320 + rnd() * 380, 150 + rnd() * 130, 1);
    s.userData.speed = 1.2 + rnd() * 2.2;
    scene.add(s); list.push(s);
  }
  return list;
})();

/* ===== [S2] 程序化纹理（不依赖任何外部图片，离线可用） ===== */
const texCache = new Map();
function makeCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return c;
}
function canvasTexture(c, repeat) {
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  // 贴地和路面多为斜视大面积平铺，各向异性过滤给足，远处地面才不会糊成一片。
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.needsUpdate = true;
  return t;
}
function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function grassTexture(base) {
  const key = 'grass|' + base;
  if (texCache.has(key)) return texCache.get(key);
  const c = makeCanvas(512, 512), x = c.getContext('2d');
  x.fillStyle = base || '#6f9a4e'; x.fillRect(0, 0, 512, 512);
  const rnd = mulberry32(11);
  for (let i = 0; i < 2200; i++) {
    const px = rnd() * 512, py = rnd() * 512, s = 1 + rnd() * 3.2;
    const v = rnd();
    x.fillStyle = v < 0.45 ? 'rgba(46,82,36,.20)' : (v < 0.8 ? 'rgba(138,178,96,.22)' : 'rgba(210,222,150,.12)');
    x.fillRect(px, py, s, s);
  }
  for (let i = 0; i < 90; i++) {
    x.fillStyle = 'rgba(88,122,60,.10)';
    x.beginPath(); x.ellipse(rnd() * 512, rnd() * 512, 20 + rnd() * 60, 14 + rnd() * 40, rnd() * 3, 0, 7); x.fill();
  }
  const t = canvasTexture(c, [1, 1]);
  texCache.set(key, t);
  return t;
}

/* 修剪过的开阔草坪：只有割草条纹和杂草斑，不带任何场地白线 */
function lawnTexture(base) {
  const key = 'lawn|' + base;
  if (texCache.has(key)) return texCache.get(key);
  const c = makeCanvas(512, 512), x = c.getContext('2d');
  const green = base || '#74a052';
  x.fillStyle = green; x.fillRect(0, 0, 512, 512);
  const rnd = mulberry32(23);
  // 割草条纹
  for (let i = 0; i < 8; i++) {
    x.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,.06)' : 'rgba(20,48,20,.06)';
    x.fillRect(i * 64, 0, 64, 512);
  }
  for (let i = 0; i < 2600; i++) {
    const px = rnd() * 512, py = rnd() * 512, s = 1 + rnd() * 2.6, v = rnd();
    x.fillStyle = v < 0.42 ? 'rgba(44,76,34,.18)' : (v < 0.78 ? 'rgba(146,186,104,.18)' : 'rgba(206,220,148,.10)');
    x.fillRect(px, py, s, s);
  }
  for (let i = 0; i < 26; i++) {
    x.fillStyle = 'rgba(86,120,58,.09)';
    x.beginPath(); x.ellipse(rnd() * 512, rnd() * 512, 26 + rnd() * 70, 20 + rnd() * 50, rnd() * 3, 0, 7); x.fill();
  }
  const t = canvasTexture(c, [1, 1]);
  texCache.set(key, t);
  return t;
}

/* 校园外圈的远景地景：由校园色向外淡出到天色，避免轮廓外一片空白 */
function surroundTexture(base) {
  const key = 'surround|' + base;
  if (texCache.has(key)) return texCache.get(key);
  const c = makeCanvas(512, 512), x = c.getContext('2d');
  const grad = x.createRadialGradient(256, 256, 30, 256, 256, 258);
  grad.addColorStop(0, base || '#71984f');
  grad.addColorStop(0.28, '#93a880');
  grad.addColorStop(0.55, '#c3cdb8');
  grad.addColorStop(0.8, '#dfe7dc');
  grad.addColorStop(1, '#e9f3f2');
  x.fillStyle = grad; x.fillRect(0, 0, 512, 512);
  const rnd = mulberry32(41);
  // 田块与树丛的极低对比噪点，远处看是地貌，不是纯色
  for (let i = 0; i < 420; i++) {
    const px = rnd() * 512, py = rnd() * 512, r = 8 + rnd() * 26;
    x.fillStyle = rnd() < 0.5 ? 'rgba(96,124,74,.10)' : 'rgba(210,220,196,.12)';
    x.beginPath(); x.ellipse(px, py, r, r * (0.4 + rnd() * 0.7), rnd() * 3, 0, 7); x.fill();
  }
  const t = canvasTexture(c, [1, 1]);
  texCache.set(key, t);
  return t;
}

function plazaTexture(color) {
  const c = makeCanvas(256, 256), x = c.getContext('2d');
  x.fillStyle = color || '#cfc9bb'; x.fillRect(0, 0, 256, 256);
  const rnd = mulberry32(31);
  const n = 8, s = 256 / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const v = 0.9 + rnd() * 0.14;
    x.fillStyle = 'rgba(255,255,255,' + ((v - 0.9) * 0.7).toFixed(3) + ')';
    x.fillRect(i * s + 1, j * s + 1, s - 2, s - 2);
    x.strokeStyle = 'rgba(90,86,76,.16)'; x.lineWidth = 1.4;
    x.strokeRect(i * s + 0.5, j * s + 0.5, s - 1, s - 1);
  }
  return canvasTexture(c, [1, 1]);
}

function asphaltTexture(marked = true) {
  const c = makeCanvas(128, 256), x = c.getContext('2d');
  x.fillStyle = '#4c5154'; x.fillRect(0, 0, 128, 256);
  const rnd = mulberry32(5);
  for (let i = 0; i < 1400; i++) {
    x.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.10)';
    x.fillRect(rnd() * 128, rnd() * 256, 1.6, 1.6);
  }
  if (marked) {
    x.strokeStyle = 'rgba(240,232,190,.85)'; x.lineWidth = 3; x.setLineDash([16, 20]);
    x.beginPath(); x.moveTo(64, 0); x.lineTo(64, 256); x.stroke();
  }
  const t = canvasTexture(c, [1, 1]);
  return t;
}

// 每幅纹理覆盖 4×4 米。园路表现细砂，步道错缝铺砖，较宽的石铺路使用长板。
function roadPavingTexture(surface) {
  const key = 'road|' + surface;
  if (texCache.has(key)) return texCache.get(key);
  const ground = {sidewalk:'#bdb5a5',path:'#bbb3a2',stone:'#9e9c90',plaza:'#cac1b0',ring:'#828482',trail:'#a49b80'};
  const c = makeCanvas(256,256), ctx = c.getContext('2d');
  const random = mulberry32(1701 + surface.length);
  ctx.fillStyle = ground[surface] || ground.path;
  ctx.fillRect(0,0,256,256);
  if (surface !== 'trail' && surface !== 'ring') {
    const unitW = surface === 'stone' || surface === 'plaza' ? 64 : 32;
    const unitH = surface === 'plaza' ? unitW : unitW/2;
    for (let row = 0; row < 256/unitH; row++) {
      const shift = surface !== 'plaza' && row % 2 ? unitW/2 : 0;
      for (let x = -shift; x < 256; x += unitW) {
        const y = row*unitH;
        ctx.fillStyle = random() < 0.5 ? 'rgba(255,249,226,.08)' : 'rgba(62,57,46,.055)';
        ctx.fillRect(x,y,unitW,unitH);
        ctx.fillStyle = 'rgba(70,64,50,.28)';
        ctx.fillRect(x,y,unitW,0.9);
        ctx.fillRect(x,y,0.9,unitH);
      }
    }
  }
  for (let i = 0; i < 2800; i++) {
    ctx.fillStyle = random() < 0.5 ? 'rgba(239,232,207,.14)' : 'rgba(65,61,51,.13)';
    ctx.fillRect(random()*256,random()*256,1.2,1.2);
  }
  const tex = canvasTexture(c,[1,1]);
  texCache.set(key,tex);
  return tex;
}

function trackTexture() {
  const c = makeCanvas(1024, 640), x = c.getContext('2d');
  x.fillStyle = '#6e9a4c'; x.fillRect(0, 0, 1024, 640);
  // 外圈跑道
  const ox = 60, oy = 44, ow = 904, oh = 552, r = oh / 2;
  x.fillStyle = '#b8543c';
  roundRect(x, ox, oy, ow, oh, r); x.fill();
  // 内圈草坪
  const ix = 60 + 58, iy = 44 + 58, iw = 904 - 116, ih = 552 - 116;
  x.fillStyle = '#5f8f42';
  roundRect(x, ix, iy, iw, ih, ih / 2); x.fill();
  // 跑道分道线（省略细节，绘 6 条白线）
  x.strokeStyle = 'rgba(245,242,232,.75)'; x.lineWidth = 2;
  for (let i = 0; i <= 6; i++) {
    const k = i / 6, w2 = (iw + (ow - iw) * k) / 2, h2 = (ih + (oh - ih) * k) / 2;
    roundRect(x, 512 - w2, 320 - h2, w2 * 2, h2 * 2, h2); x.stroke();
  }
  // 内场足球场白线
  x.strokeStyle = 'rgba(248,246,238,.85)'; x.lineWidth = 3;
  const fx = ix + 26, fy = iy + 46, fw = iw - 52, fh = ih - 92;
  x.strokeRect(fx, fy, fw, fh);
  x.beginPath(); x.moveTo(fx + fw / 2, fy); x.lineTo(fx + fw / 2, fy + fh); x.stroke();
  x.beginPath(); x.arc(fx + fw / 2, fy + fh / 2, Math.min(fw, fh) * 0.16, 0, Math.PI * 2); x.stroke();
  x.strokeRect(fx, fy + fh / 2 - fh * 0.16, fw * 0.12, fh * 0.32);
  x.strokeRect(fx + fw - fw * 0.12, fy + fh / 2 - fh * 0.16, fw * 0.12, fh * 0.32);
  const t = canvasTexture(c, [1, 1]);
  t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  return t;
}

function courtTexture(kind) {
  const c = makeCanvas(1024, 512), x = c.getContext('2d');
  const base = kind === 'basketball' ? '#3f7f80' : (kind === 'volleyball' ? '#5d9c8e' : '#4f7f78');
  x.fillStyle = base; x.fillRect(0, 0, 1024, 512);
  const rnd = mulberry32(17);
  for (let i = 0; i < 1200; i++) {
    x.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.05)';
    x.fillRect(rnd() * 1024, rnd() * 512, 2, 2);
  }
  const line = 'rgba(250,247,238,.9)';
  const border = 'rgba(255,255,255,.5)';
  if (kind === 'basketball') {
    const cw = 236, ch = 420, gap = 18;
    const x0 = (1024 - cw * 4 - gap * 3) / 2, y0 = (512 - ch) / 2;
    for (let i = 0; i < 4; i++) {
      const cx = x0 + i * (cw + gap);
      x.strokeStyle = border; x.lineWidth = 4; x.strokeRect(cx, y0, cw, ch);
      x.strokeStyle = line; x.lineWidth = 3;
      x.beginPath(); x.moveTo(cx, y0 + ch / 2); x.lineTo(cx + cw, y0 + ch / 2); x.stroke();
      x.beginPath(); x.arc(cx + cw / 2, y0 + ch / 2, 46, 0, Math.PI * 2); x.stroke();
      x.strokeRect(cx + cw / 2 - 26, y0, 52, 92);
      x.strokeRect(cx + cw / 2 - 26, y0 + ch - 92, 52, 92);
      x.beginPath(); x.arc(cx + cw / 2, y0 + 92, 26, Math.PI, 0); x.stroke();
      x.beginPath(); x.arc(cx + cw / 2, y0 + ch - 92, 26, 0, Math.PI); x.stroke();
    }
  } else if (kind === 'volleyball') {
    const cw = 300, ch = 400, gap = 40;
    const x0 = (1024 - cw * 2 - gap) / 2, y0 = (512 - ch) / 2;
    for (let i = 0; i < 2; i++) {
      const cx = x0 + i * (cw + gap);
      x.strokeStyle = border; x.lineWidth = 4; x.strokeRect(cx, y0, cw, ch);
      x.strokeStyle = line; x.lineWidth = 3;
      x.beginPath(); x.moveTo(cx, y0 + ch / 2); x.lineTo(cx + cw, y0 + ch / 2); x.stroke();
      x.strokeRect(cx + cw * 0.12, y0 + ch * 0.08, cw * 0.76, ch * 0.28);
      x.strokeRect(cx + cw * 0.12, y0 + ch * 0.64, cw * 0.76, ch * 0.28);
    }
  } else {
    const cw = 330, ch = 430, gap = 36;
    const x0 = (1024 - cw * 2 - gap) / 2, y0 = (512 - ch) / 2;
    for (let i = 0; i < 2; i++) {
      const cx = x0 + i * (cw + gap);
      x.strokeStyle = border; x.lineWidth = 4; x.strokeRect(cx, y0, cw, ch);
      x.strokeStyle = line; x.lineWidth = 2;
      x.beginPath(); x.moveTo(cx, y0 + ch / 2); x.lineTo(cx + cw, y0 + ch / 2); x.stroke();
      x.strokeRect(cx + cw * 0.2, y0 + ch * 0.2, cw * 0.6, ch * 0.6);
    }
  }
  const t = canvasTexture(c, [1, 1]);
  t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  return t;
}

function pitchTexture() {
  const c = makeCanvas(1024, 640), x = c.getContext('2d');
  x.fillStyle = '#5f9a45'; x.fillRect(0, 0, 1024, 640);
  for (let i = 0; i < 12; i++) {
    x.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.035)';
    x.fillRect(i * 1024 / 12, 0, 1024 / 12, 640);
  }
  x.strokeStyle = 'rgba(248,246,238,.9)'; x.lineWidth = 4;
  x.strokeRect(54, 54, 916, 532);
  x.beginPath(); x.moveTo(512, 54); x.lineTo(512, 586); x.stroke();
  x.beginPath(); x.arc(512, 320, 74, 0, Math.PI * 2); x.stroke();
  x.beginPath(); x.arc(512, 320, 5, 0, Math.PI * 2); x.fillStyle = 'rgba(248,246,238,.9)'; x.fill();
  x.strokeRect(54, 190, 132, 260); x.strokeRect(838, 190, 132, 260);
  x.strokeRect(54, 262, 52, 116); x.strokeRect(918, 262, 52, 116);
  x.beginPath(); x.arc(186, 320, 40, -Math.PI / 2, Math.PI / 2); x.stroke();
  x.beginPath(); x.arc(838, 320, 40, Math.PI / 2, Math.PI * 1.5); x.stroke();
  return canvasTexture(c, [1, 1]);
}

function waterTexture() {
  const c = makeCanvas(256, 256), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, '#5b9fb6'); g.addColorStop(0.55, '#4b8ba3'); g.addColorStop(1, '#3f7d95');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const rnd = mulberry32(23);
  for (let i = 0; i < 900; i++) {
    x.fillStyle = rnd() < 0.5 ? 'rgba(230,246,250,0.05)' : 'rgba(20,56,70,0.05)';
    x.fillRect(rnd() * 256, rnd() * 256, 1.6, 1.6);
  }
  return canvasTexture(c, [1, 1]);
}

/* 向上取到 2 的幂：WebGL1（微信小程序）对非 2 次幂贴图不做 mipmap，远景楼体会糊。 */
function potSize(v) {
  let p = 64;
  while (p < v) p *= 2;
  return p;
}

/* 立面纹理：墙面 + 窗户 + 夜景自发光窗户 */
const facadeCache = new Map();
function facade(wm, hm, floors, color, accent, style) {
  style = style || 'punch';
  const rw = Math.max(2, Math.round(wm / 2) * 2);
  const rh = Math.max(4, Math.round(hm));
  const rf = clamp(floors || Math.max(1, Math.round(hm / 3.6)), 1, 20);
  const key = rw + '|' + rh + '|' + rf + '|' + color + '|' + accent + '|' + style;
  if (facadeCache.has(key)) return facadeCache.get(key);
  // 立面贴图按楼体实际尺寸给足像素：固定 256×256 铺满整面时，几十米长的大楼近景会糊成色块。
  // 立面贴图按楼体尺寸给足像素，并吸附到 2 的幂：微信小程序的 WebGL1 只有 2 次幂贴图才能生成 mipmap，
  // 非 2 次幂会退回线性过滤，远景楼体会糊成一片。
  const perM = 6;
  const W = potSize(clamp(Math.round(wm * perM), 256, 512));
  const H = potSize(clamp(Math.max(Math.round(hm * perM), Math.round(rf) * 20), 128, 256));
  const S = H / 256;
  const c = makeCanvas(W, H), x = c.getContext('2d');
  const e = makeCanvas(W, H), ex = e.getContext('2d');
  x.fillStyle = color; x.fillRect(0, 0, W, H);
  const grad = x.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(255,255,255,.12)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0)');
  grad.addColorStop(1, 'rgba(0,0,0,.12)');
  x.fillStyle = grad; x.fillRect(0, 0, W, H);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);
  x.fillStyle = accent; x.fillRect(0, 0, W, 7 * S);
  x.fillStyle = 'rgba(0,0,0,.16)'; x.fillRect(0, 7 * S, W, 3 * S);
  x.fillStyle = accent; x.globalAlpha = 0.85; x.fillRect(0, H - 11 * S, W, 11 * S); x.globalAlpha = 1;
  const rnd = mulberry32(rw * 131 + rh * 17 + rf * 7 + style.length * 13);
  const cols = Math.max(2, Math.round(wm / 4.2));
  const rows = Math.max(1, Math.round(rf));
  const mx = W * 0.075, mt = H * 0.11, mb = H * 0.085;
  const cellW = (W - mx * 2) / cols, cellH = (H - mt - mb) / rows;
  function lit(wx, wy, ww, wh) {
    ex.fillStyle = ['#ffcf93', '#ffd9a6', '#ffe3b8'][Math.floor(rnd() * 3)];
    ex.globalAlpha = 0.5 + rnd() * 0.45;
    ex.fillRect(wx, wy, ww, wh);
    ex.globalAlpha = 1;
  }
  if (style === 'stonewall') {
    x.fillStyle = color; x.fillRect(0, 0, W, H);
    const gr = x.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, 'rgba(255,255,255,.20)');
    gr.addColorStop(0.5, 'rgba(255,255,255,.03)');
    gr.addColorStop(1, 'rgba(70,58,44,.13)');
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(105,92,74,.30)'; x.lineWidth = 1.2;
    for (let gx = 0; gx <= W; gx += 64) { x.beginPath(); x.moveTo(gx, 0); x.lineTo(gx, H); x.stroke(); }
    for (let gy = 0; gy <= H; gy += 52) { x.beginPath(); x.moveTo(0, gy); x.lineTo(W, gy); x.stroke(); }
    x.strokeStyle = 'rgba(255,255,255,.24)'; x.lineWidth = 1;
    for (let gx = 0; gx <= W; gx += 64) { x.beginPath(); x.moveTo(gx + 1.5, 0); x.lineTo(gx + 1.5, H); x.stroke(); }
  } else if (style === 'libgrid') {
    // 西校新馆庭院立面有连续暖色窗下墙、细竖框和横向遮阳条。
    const bays = Math.max(3, Math.round(wm / 2.7)), bay = W / bays;
    x.fillStyle = '#e7e1d4'; x.fillRect(0, 0, W, H);
    for (let r = 0; r < rows; r++) {
      const y = mt + r * cellH;
      x.fillStyle = r === rows - 1 ? '#d9d3c4' : '#b49a81';
      x.fillRect(0, y, W, cellH - 1);
      for (let k = 0; k < bays; k++) {
        const wx = k * bay;
        x.fillStyle = rnd() < 0.5 ? '#809094' : '#728286';
        x.fillRect(wx + 0.8, y + 1.5, bay - 1.6, cellH * 0.64);
        if (rnd() < 0.3) lit(wx + 1, y + 2, bay - 2, cellH * 0.59);
      }
      if (r < rows - 2) {
        x.fillStyle = '#d6d6cb';
        for (const level of [0.18, 0.39, 0.61]) x.fillRect(0, y + cellH * level, W, 1.25);
      }
    }
    x.fillStyle = '#e4dfd1';
    for (let k = 0; k <= bays; k += 2) x.fillRect(k * bay, mt, 1.5, H - mt - mb);
  } else if (style === 'fins') {
    const g2 = x.createLinearGradient(0, 0, 0, H);
    g2.addColorStop(0, 'rgba(92,118,126,.96)');
    g2.addColorStop(0.5, 'rgba(64,88,96,.97)');
    g2.addColorStop(1, 'rgba(82,104,104,.96)');
    x.fillStyle = g2; x.fillRect(0, 0, W, H);
    // 每层白色楼板边
    for (let r = 0; r <= rows; r++) {
      const y = mt + r * cellH;
      x.fillStyle = 'rgba(232,226,210,.96)'; x.fillRect(0, y - 3, W, 5.5);
      x.fillStyle = 'rgba(0,0,0,.16)'; x.fillRect(0, y + 2.5, W, 1.2);
    }
    // 密集米色竖挺
    const finN = Math.max(22, Math.round(wm / 1.15));
    for (let k = 0; k < finN; k++) {
      const fx = k * W / finN;
      x.fillStyle = 'rgba(216,201,174,.97)'; x.fillRect(fx, mt - 2, Math.max(2.6, W / finN * 0.58), H - mt - mb + 4);
      x.fillStyle = 'rgba(255,255,255,.24)'; x.fillRect(fx, mt - 2, 1.2, H - mt - mb + 4);
    }
    // 少量亮窗
    for (let r = 0; r < rows; r++) for (let k = 0; k < 8; k++) if (rnd() < 0.3) {
      const wx = mx + (W - mx * 2) * k / 8 + 4, wy = mt + r * cellH + cellH * 0.35;
      ex.fillStyle = '#ffd9a6'; ex.globalAlpha = 0.35; ex.fillRect(wx, wy, (W - mx * 2) / 8 - 8, cellH * 0.4); ex.globalAlpha = 1;
    }
  } else if (style === 'band') {
    for (let r = 0; r < rows; r++) {
      const by = mt + r * cellH + cellH * 0.2, bh = Math.max(4, cellH * 0.46);
      const g2 = x.createLinearGradient(0, by, 0, by + bh);
      g2.addColorStop(0, 'rgba(96,116,126,.96)');
      g2.addColorStop(0.5, 'rgba(58,76,86,.96)');
      g2.addColorStop(1, 'rgba(38,52,60,.96)');
      x.fillStyle = g2; x.fillRect(mx, by, W - mx * 2, bh);
      x.fillStyle = 'rgba(255,255,255,.10)'; x.fillRect(mx, by, W - mx * 2, 2);
      for (let k = 0; k < 22; k++) {
        x.fillStyle = 'rgba(25,35,40,.4)';
        x.fillRect(mx + (W - mx * 2) * k / 22, by, 1.6, bh);
      }
      for (let k = 0; k < 7; k++) if (rnd() < 0.62) lit(mx + (W - mx * 2) * k / 7 + 3, by + 2, (W - mx * 2) / 7 - 6, bh - 4);
    }
    x.fillStyle = 'rgba(255,255,255,.32)';
    for (let r = 0; r <= rows; r++) x.fillRect(mx, mt + r * cellH - 1, W - mx * 2, 1.4);
  } else if (style === 'glass' || style === 'curtainWall') {
    const curtain = style === 'curtainWall';
    const g2 = x.createLinearGradient(0, 0, W, H);
    g2.addColorStop(0, curtain ? '#c6d2d5' : 'rgba(124,164,176,.96)');
    g2.addColorStop(0.45, curtain ? color : 'rgba(84,128,146,.96)');
    g2.addColorStop(1, curtain ? '#a2aaae' : 'rgba(118,148,148,.96)');
    x.fillStyle = g2; x.fillRect(0, 0, W, H);
    const gx = curtain ? Math.max(4, Math.round(wm/2.4)) : 14;
    const gy = curtain && rows === 1 ? 3 : rows * 2;
    if (curtain) {
      x.fillStyle = accent;
      for (let r=1; r<gy; r+=2) x.fillRect(0,r*H/gy,W,3.2);
    }
    for (let r = 0; r < gy; r++) for (let k = 0; k < gx; k++) {
      if (rnd() < 0.22) { x.fillStyle = 'rgba(235,245,245,' + (0.08 + rnd() * 0.12).toFixed(2) + ')'; x.fillRect(k * W / gx, r * H / gy, W / gx, H / gy); }
      if (rnd() < 0.16) lit(k * W / gx, r * H / gy, W / gx, H / gy);
    }
    x.strokeStyle = curtain ? 'rgba(47,68,83,.40)' : 'rgba(30,44,52,.65)';
    x.lineWidth = curtain ? 1.25 : 2;
    for (let k = 0; k <= gx; k++) { x.beginPath(); x.moveTo(k * W / gx, 0); x.lineTo(k * W / gx, H); x.stroke(); }
    for (let r = 0; r <= gy; r++) { x.beginPath(); x.moveTo(0, r * H / gy); x.lineTo(W, r * H / gy); x.stroke(); }
  } else if (style === 'stone') {
    for (let r = 0; r < rows * 3; r++) {
      x.strokeStyle = 'rgba(90,75,60,.14)'; x.lineWidth = 1;
      x.beginPath(); x.moveTo(0, mt + r * (H - mt - mb) / (rows * 3)); x.lineTo(W, mt + r * (H - mt - mb) / (rows * 3)); x.stroke();
    }
    for (let k = 0; k < 10; k++) {
      x.strokeStyle = 'rgba(90,75,60,.10)';
      x.beginPath(); x.moveTo(mx + k * (W - mx * 2) / 10, mt); x.lineTo(mx + k * (W - mx * 2) / 10, H - mb); x.stroke();
    }
    const ww = Math.max(3, cellW * 0.34), wh = Math.max(3, cellH * 0.5);
    for (let r = 0; r < rows; r++) for (let ci = 0; ci < cols; ci++) {
      const wx = mx + ci * cellW + (cellW - ww) / 2, wy = mt + r * cellH + (cellH - wh) / 2;
      x.fillStyle = 'rgba(42,56,64,.9)'; x.fillRect(wx, wy, ww, wh);
      x.fillStyle = 'rgba(210,225,232,.22)'; x.fillRect(wx, wy, ww, wh * 0.3);
      if (rnd() < 0.45) lit(wx, wy, ww, wh);
    }
  } else if (style === 'greenband') {
    const ww = Math.max(3, cellW * 0.54), wh = Math.max(2.6, cellH * 0.48);
    for (let r = 0; r < rows; r++) for (let ci = 0; ci < cols; ci++) {
      const wx = mx + ci * cellW + (cellW - ww) / 2, wy = mt + r * cellH + (cellH - wh) / 2;
      x.fillStyle = 'rgba(48,64,70,.92)'; x.fillRect(wx, wy, ww, wh);
      x.fillStyle = 'rgba(200,220,226,.20)'; x.fillRect(wx, wy, ww, wh * 0.32);
      if (rnd() < 0.5) lit(wx, wy, ww, wh);
    }
    const gx2 = W * 0.74, gw = W * 0.24;
    const g2 = x.createLinearGradient(gx2, 0, gx2 + gw, 0);
    g2.addColorStop(0, '#2c7a68'); g2.addColorStop(0.5, '#4fb396'); g2.addColorStop(1, '#2f8f78');
    x.fillStyle = g2; x.fillRect(gx2, 0, gw, H);
    x.strokeStyle = 'rgba(235,250,245,.35)'; x.lineWidth = 1.4;
    for (let r = 0; r <= rows * 2; r++) { x.beginPath(); x.moveTo(gx2, r * H / (rows * 2)); x.lineTo(gx2 + gw, r * H / (rows * 2)); x.stroke(); }
    x.beginPath(); x.moveTo(gx2 + gw / 2, 0); x.lineTo(gx2 + gw / 2, H); x.stroke();
  } else {
    const winW = Math.max(3, cellW * 0.56), winH = Math.max(2.4, cellH * 0.5);
    for (let r = 0; r < rows; r++) for (let ci = 0; ci < cols; ci++) {
      const wx = mx + ci * cellW + (cellW - winW) / 2, wy = mt + r * cellH + (cellH - winH) / 2;
      const shine = 0.72 + rnd() * 0.5;
      x.fillStyle = 'rgb(' + Math.round(42 * shine) + ',' + Math.round(58 * shine) + ',' + Math.round(70 * shine) + ')';
      x.fillRect(wx, wy, winW, winH);
      x.fillStyle = 'rgba(190,215,225,.28)'; x.fillRect(wx, wy, winW, winH * 0.34);
      x.fillStyle = 'rgba(20,28,34,.5)'; x.fillRect(wx + winW * 0.44, wy, Math.max(1, winW * 0.08), winH);
      if (rnd() < 0.5) lit(wx, wy, winW, winH);
    }
  }
  x.fillStyle = 'rgba(24,34,40,.55)';
  x.fillRect(W / 2 - W * 0.09, H - mb - 2, W * 0.18, mb + 2);
  x.fillStyle = 'rgba(255,255,255,.18)';
  x.fillRect(W / 2 - W * 0.09, H - mb - 2, W * 0.18, 3);
  const map = canvasTexture(c, null);
  const emap = canvasTexture(e, null);
  const out = { map: map, emissiveMap: emap };
  facadeCache.set(key, out);
  return out;
}

/* 文字标签贴图 */
function labelTexture(text, cat, accent) {
  // 楼名贴图给足像素：世界高度固定 5 米，画布越大屏幕上越锐利，放大看楼名也不发虚。
  const pad = 40, fs = 68, subFs = 32, H = 176;
  const c = makeCanvas(64, 64), m = c.getContext('2d');
  m.font = '700 ' + fs + 'px "PingFang SC","Microsoft YaHei",sans-serif';
  const tw = m.measureText(text).width;
  const W = Math.ceil(tw + pad * 2 + 42);
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.clearRect(0, 0, W, H);
  x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 15; x.shadowOffsetY = 5;
  x.fillStyle = 'rgba(252,249,242,.95)';
  roundRect(x, 6, 6, W - 12, H - 15, 38); x.fill();
  x.shadowColor = 'transparent';
  x.strokeStyle = 'rgba(20,35,42,.16)'; x.lineWidth = 3;
  roundRect(x, 6, 6, W - 12, H - 15, 38); x.stroke();
  x.fillStyle = accent || '#b6503c';
  x.beginPath(); x.arc(44, H / 2 - 4, 12, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#16262d';
  x.font = '700 ' + fs + 'px "PingFang SC","Microsoft YaHei",sans-serif';
  x.textBaseline = 'middle';
  x.fillText(text, 70, H / 2 - 7);
  x.fillStyle = 'rgba(22,38,45,.5)';
  x.font = '500 ' + subFs + 'px "PingFang SC","Microsoft YaHei",sans-serif';
  x.fillText(cat || '', 71, H / 2 + 50);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return { texture: t, aspect: W / H };
}

function parkTexture() {
  const c = makeCanvas(512, 512), x = c.getContext('2d');
  x.fillStyle = '#6f9548'; x.fillRect(0, 0, 512, 512);
  const rnd = mulberry32(77);
  for (let i = 0; i < 1600; i++) {
    x.fillStyle = rnd() < 0.5 ? 'rgba(58,92,40,.20)' : 'rgba(170,196,118,.16)';
    x.fillRect(rnd() * 512, rnd() * 512, 2 + rnd() * 4, 2 + rnd() * 4);
  }
  // 蜿蜒步道
  x.strokeStyle = '#cfc6b0'; x.lineWidth = 26; x.lineCap = 'round';
  x.beginPath(); x.moveTo(-20, 400);
  x.bezierCurveTo(110, 340, 120, 210, 250, 190);
  x.bezierCurveTo(380, 170, 420, 300, 540, 260); x.stroke();
  x.strokeStyle = '#e2dbc8'; x.lineWidth = 18; x.stroke();
  // 支路
  x.strokeStyle = '#cfc6b0'; x.lineWidth = 15;
  x.beginPath(); x.moveTo(250, 190); x.bezierCurveTo(250, 250, 230, 300, 150, 340); x.stroke();
  x.strokeStyle = '#e2dbc8'; x.lineWidth = 9; x.stroke();
  // 花坛 / 花丛
  for (let k = 0; k < 7; k++) {
    const px = 40 + rnd() * 440, py = 40 + rnd() * 430;
    x.fillStyle = k % 2 ? '#8fae64' : '#7fa257';
    x.beginPath(); x.ellipse(px, py, 14 + rnd() * 18, 9 + rnd() * 12, rnd() * 3, 0, 7); x.fill();
    for (let j = 0; j < 26; j++) {
      x.fillStyle = ['#d95f6b', '#e8b84c', '#e6e0d2', '#c45f9a'][Math.floor(rnd() * 4)];
      x.fillRect(px - 10 + rnd() * 20, py - 8 + rnd() * 16, 2.2, 2.2);
    }
  }
  // 长椅
  x.fillStyle = '#8a6a4a';
  for (let k = 0; k < 6; k++) { x.fillRect(30 + rnd() * 450, 30 + rnd() * 450, 16, 4); }
  return canvasTexture(c, [1, 1]);
}

function steleTexture(text) {
  const c = makeCanvas(256, 768), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 768);
  g.addColorStop(0, '#4a463f'); g.addColorStop(1, '#332f29');
  x.fillStyle = g; x.fillRect(0, 0, 256, 768);
  const rnd = mulberry32(9);
  for (let i = 0; i < 900; i++) {
    x.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.10)';
    x.fillRect(rnd() * 256, rnd() * 768, 2, 2);
  }
  x.strokeStyle = 'rgba(214,196,150,.35)'; x.lineWidth = 6;
  x.strokeRect(16, 16, 224, 736);
  x.fillStyle = '#e8dfc4'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '700 108px "Clash Display","STKaiti","KaiTi","PingFang SC",serif';
  const chars = String(text || '安徽财经大学').split('');
  const n = chars.length, step = Math.min(120, 680 / n), start = 384 - step * (n - 1) / 2;
  chars.forEach((ch, i) => x.fillText(ch, 128, start + i * step));
  x.fillStyle = '#b03a32'; x.fillRect(196, 690, 34, 34);
  x.fillStyle = 'rgba(255,240,220,.8)'; x.font = '600 20px sans-serif';
  x.fillText('财', 213, 708);
  const t = canvasTexture(c, null);
  t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  return t;
}

function parkingTexture() {
  const c = makeCanvas(512, 512), x = c.getContext('2d');
  x.fillStyle = '#4d5154'; x.fillRect(0, 0, 512, 512);
  const rnd = mulberry32(43);
  for (let i = 0; i < 2200; i++) {
    x.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.10)';
    x.fillRect(rnd() * 512, rnd() * 512, 1.6, 1.6);
  }
  x.strokeStyle = 'rgba(235,230,215,.85)'; x.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    x.beginPath(); x.moveTo(i * 128, 60); x.lineTo(i * 128, 452); x.stroke();
  }
  x.beginPath(); x.moveTo(0, 60); x.lineTo(512, 60); x.moveTo(0, 452); x.lineTo(512, 452); x.stroke();
  x.fillStyle = 'rgba(235,230,215,.55)';
  x.fillRect(0, 250, 512, 3);
  return canvasTexture(c, [1, 1]);
}

/* 校名牌匾 */
function gateBoardTexture(title, sub) {
  const c = makeCanvas(1024, 232), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 232);
  g.addColorStop(0, '#27343a'); g.addColorStop(1, '#141f24');
  x.fillStyle = g; roundRect(x, 6, 6, 1012, 214, 18); x.fill();
  x.strokeStyle = 'rgba(214,178,120,.8)'; x.lineWidth = 5;
  roundRect(x, 12, 12, 1000, 202, 14); x.stroke();
  x.fillStyle = '#f2e6cf';
  x.font = '700 96px "PingFang SC","Microsoft YaHei",serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(title, 512, 96);
  x.font = '500 38px "PingFang SC","Microsoft YaHei",sans-serif';
  x.fillStyle = 'rgba(232,214,180,.78)';
  x.fillText(sub, 512, 176);
  const t = canvasTexture(c, null);
  t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  return t;
}

/* 旗帜贴图 */
function flagTexture() {
  const c = makeCanvas(384, 256), x = c.getContext('2d');
  x.fillStyle = '#d3372f'; x.fillRect(0, 0, 384, 256);
  x.fillStyle = '#ffd94a';
  function star(cx, cy, R, rot) {
    x.beginPath();
    for (let i = 0; i < 5; i++) {
      const a1 = rot + i * Math.PI * 2 / 5;
      const a2 = a1 + Math.PI / 5;
      x.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R);
      x.lineTo(cx + Math.cos(a2) * R * 0.382, cy + Math.sin(a2) * R * 0.382);
    }
    x.closePath(); x.fill();
  }
  star(70, 64, 34, -Math.PI / 2);
  star(132, 32, 13, -Math.PI / 2);
  star(158, 62, 13, -Math.PI / 2);
  star(158, 100, 13, -Math.PI / 2);
  star(132, 128, 13, -Math.PI / 2);
  return canvasTexture(c, null);
}

/* 云/材质小工具 */
function lambert(color) { return new THREE.MeshLambertMaterial({ color: new THREE.Color(color) }); }
function basic(color) { return new THREE.MeshBasicMaterial({ color: new THREE.Color(color) }); }

/* ===== 对外暴露调试接口 ===== */
window.__campus = {
  THREE: THREE, scene: scene, camera: camera, renderer: renderer, controls: controls,
  state: state, data: DATA, ready: false
};
