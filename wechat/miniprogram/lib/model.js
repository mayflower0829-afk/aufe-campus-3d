const THREE=require('./three');
const {roadPoints}=require('./routes');
const DATA=require('./data');
const SCHOOL=DATA.school, CAMPUSES=SCHOOL.campuses;
const {makeCanvas,canvasTexture}=require('./textures');
module.exports=function buildScene(campus, renderer, scene, camera){
const isMobile=true;
const ALL_BUILDINGS=DATA.buildings.filter(b=>b.campus===campus.id).map(b=>({...b}));
const state={campusId:campus.id, groups:{}, buildingObjs:{}, labels:[], pickMeshes:[], flags:[], windowMats:[],lampMats:[],labelsOn:true};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const deg = d => d * Math.PI / 180;
const CAT_ORDER = ['图书馆', '教学楼', '行政楼', '体育馆', '田径场', '足球场', '篮球场', '排球场', '网球场',
  '食堂', '宿舍', '校门', '广场', '雕塑', '公园', '停车场', '湖', '礼堂', '其他'];
const CAT_COLORS = {
  '图书馆': '#b6503c', '教学楼': '#c07a4e', '行政楼': '#8d6e5c', '体育馆': '#3f7f8f',
  '田径场': '#b9543f', '足球场': '#5f9a45', '篮球场': '#4f8f8c', '排球场': '#5d9c8e', '网球场': '#4f7f78',
  '食堂': '#d08a4b', '宿舍': '#a8775c', '校门': '#8a3f34', '广场': '#9b9486', '雕塑': '#8a6a45', '公园': '#7f9a5f', '停车场': '#6f7477', '湖': '#4d8fa8',
  '礼堂': '#9c6b4a', '其他': '#7c8a8f'
};
const FLAT_TYPES = { '田径场': 1, '足球场': 1, '篮球场': 1, '排球场': 1, '网球场': 1, '广场': 1, '公园': 1, '停车场': 1, '湖': 1 };
const FLAT_MAJOR = { '教学楼': 1, '图书馆': 1, '行政楼': 1, '体育馆': 1, '食堂': 1, '宿舍': 1, '礼堂': 1 };

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const texCache = new Map();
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

/* 立面纹理：墙面 + 窗户 + 夜景自发光窗户 */
const facadeCache = new Map();
function facade(wm, hm, floors, color, accent, style) {
  style = style || 'punch';
  const rw = Math.max(2, Math.round(wm / 2) * 2);
  const rh = Math.max(4, Math.round(hm));
  const rf = clamp(floors || Math.max(1, Math.round(hm / 3.6)), 1, 20);
  const key = rw + '|' + rh + '|' + rf + '|' + color + '|' + accent + '|' + style;
  if (facadeCache.has(key)) return facadeCache.get(key);
  const W = 256, H = 256;
  const c = makeCanvas(W, H), x = c.getContext('2d');
  // 夜景自发光图：只用半分辨率记录亮窗，白天不显示，切夜景时由 emissiveIntensity 点亮
  const EW = 128, ec = makeCanvas(EW, EW), ex = ec.getContext('2d');
  ex.fillStyle = '#000'; ex.fillRect(0, 0, EW, EW);
  x.fillStyle = color; x.fillRect(0, 0, W, H);
  const grad = x.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(255,255,255,.12)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0)');
  grad.addColorStop(1, 'rgba(0,0,0,.12)');
  x.fillStyle = grad; x.fillRect(0, 0, W, H);
  x.fillStyle = accent; x.fillRect(0, 0, W, 7);
  x.fillStyle = 'rgba(0,0,0,.16)'; x.fillRect(0, 7, W, 3);
  x.fillStyle = accent; x.globalAlpha = 0.85; x.fillRect(0, H - 11, W, 11); x.globalAlpha = 1;
  const rnd = mulberry32(rw * 131 + rh * 17 + rf * 7 + style.length * 13);
  const cols = Math.max(2, Math.round(wm / 4.2));
  const rows = Math.max(1, Math.round(rf));
  const mx = W * 0.075, mt = H * 0.11, mb = H * 0.085;
  const cellW = (W - mx * 2) / cols, cellH = (H - mt - mb) / rows;
  // 保持原有两次随机数消耗，窗位排布不变；同时在发光图上标出这扇窗
  function lit(wx, wy, ww, wh) {
    rnd(); rnd();
    ex.fillStyle = '#ffd9a6';
    ex.fillRect(wx / 2, wy / 2, ww / 2, wh / 2);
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
      lit(wx, wy, (W - mx * 2) / 8 - 8, cellH * 0.4);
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
  // 夜景发光图只保存画布，等首次切夜景时才转成纹理：建园阶段省掉一半 getImageData。
  const map = canvasTexture(c, null);
  const out = { map, glow: ec };
  facadeCache.set(key, out);
  return out;
}

/* 文字标签贴图 */
function labelTexture(text, cat, accent, scale) {
  // scale > 1：按倍数放大画布再用矢量文字绘制，近距离时标签不糊（默认 1 与原来逐像素一致）
  const s = clamp(scale || 1, 1, 2);
  const pad = 26, fs = 46, subFs = 22;
  const c = makeCanvas(64, 64), m = c.getContext('2d');
  m.font = '700 ' + fs + 'px "PingFang SC","Microsoft YaHei",sans-serif';
  const tw = m.measureText(text).width;
  const W = Math.ceil(tw + pad * 2 + 28), H = 118;
  c.width = Math.round(W * s); c.height = Math.round(H * s);
  const x = c.getContext('2d');
  x.scale(s, s);
  x.clearRect(0, 0, W, H);
  x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 10; x.shadowOffsetY = 3;
  x.fillStyle = 'rgba(252,249,242,.95)';
  roundRect(x, 4, 4, W - 8, H - 10, 26); x.fill();
  x.shadowColor = 'transparent';
  x.strokeStyle = 'rgba(20,35,42,.16)'; x.lineWidth = 2;
  roundRect(x, 4, 4, W - 8, H - 10, 26); x.stroke();
  x.fillStyle = accent || '#b6503c';
  x.beginPath(); x.arc(30, H / 2 - 2, 8, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#16262d';
  x.font = '700 ' + fs + 'px "PingFang SC","Microsoft YaHei",sans-serif';
  x.textBaseline = 'middle';
  x.fillText(text, 48, H / 2 - 4);
  x.fillStyle = 'rgba(22,38,45,.5)';
  x.font = '500 ' + subFs + 'px "PingFang SC","Microsoft YaHei",sans-serif';
  x.fillText(cat || '', 49, H / 2 + 34);
  const t = canvasTexture(c,null, s > 1 ? 576 : 384);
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
    transparent: true, depthTest: true, depthWrite: false, sizeAttenuation: true
  });
  const sp = new THREE.Sprite(mat);
  const hWorld = (b.cat === '湖' || b.cat === '广场') ? 5.7 : 6.5;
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
    map: f.map,
    emissive: 0xffd9a6, emissiveIntensity: 0
  });
  mat.userData.glowCanvas=f.glow;state.windowMats.push(mat);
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
  const t = canvasTexture(c,null);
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
        map: f.map,
        emissive: 0xffd9a6, emissiveIntensity: 0
      });
      mat.userData.glowCanvas=f.glow;state.windowMats.push(mat);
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

function showWalkingRoute(route, group) {
  const overlay = new THREE.Group();
  overlay.name = 'walking-route';
  overlay.renderOrder = 1;
  // 导航标线在树冠上仍可辨认，按正常透明物件顺序在建筑标签下绘制。
  const overlayMaterial = color => new THREE.MeshBasicMaterial({
    color:new THREE.Color(color).convertSRGBToLinear(),toneMapped:false,fog:false, transparent:true, depthTest:false, depthWrite:false, side:THREE.DoubleSide
  });
  const material = overlayMaterial('#143fc4');
  const radius = 2.1, height = 0.65;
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
  const section = new THREE.Mesh(geometry.clone(),overlayMaterial('#d94b00'));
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
    const size = 60 * Math.tan(deg(camera.fov)/2) / Math.max(280,renderer.domElement.height/renderer.getPixelRatio());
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
  ribbon(width,marked?0.069:0.058,marked ? materials.marked : materials.asphalt,road.name,marked);
}

function addRoads(campus,group) {
  const heights = {plaza:0.041, trail:0.045, path:0.048, stone:0.051, ring:0.055};
  const materials = {
    curb: new THREE.MeshLambertMaterial({color:'#b1a99c'}),
    asphalt: new THREE.MeshLambertMaterial({map:asphaltTexture(false)})
  };
  const endpoints = new Map(), junctions = new Map();
  const ribbons = new THREE.Group();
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
    addPavedRoad(road,roadPoints(road),ribbons,materials,junctions,height);
  }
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
  // 每个候选点都要和全部楼做避让，旋转量预先算好，热循环里不再反复 trig
  const rotCos = buildings.map(b => Math.cos(deg(b.rot || 0)));
  const rotSin = buildings.map(b => Math.sin(deg(b.rot || 0)));
  // 外接半径粗筛：旋转后的楼体 + 各类 pad/入口带都在这个半径内，远处楼不用算三角和投影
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
      const parts = b.detail && b.detail.parts;
      if (parts && parts.length) {
        // L 形/折角楼的包围盒会把内院也框进去（如明理楼 F3/F4），按实际墙线判断，内院才种得了树。
        for (let k = 0; k < parts.length; k++) {
          const pt = parts[k];
          if (Math.abs(localX - (pt.dx || 0)) < pt.w / 2 + p &&
              Math.abs(localZ - (pt.dz || 0)) < pt.d / 2 + p) return true;
        }
      } else if (Math.abs(localX) < ex && Math.abs(localZ) < ez) return true;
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
  // 间距检查用网格哈希：原来每棵候选都要扫一遍全部已种树（O(n²)），千棵树时这是建园最慢的一步。
  // 格子边长 >= 2 * 2.7 * 最大树尺寸，只需查相邻 3×3 格，判据与逐个比较完全等价。
  const TREE_CELL = 10.8;
  const treeGrid = new Map();
  const treeKey = (x, z) => Math.floor(x / TREE_CELL) * 4096 + Math.floor(z / TREE_CELL);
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
    const key = treeKey(x, z);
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
function updateLabels(textureBudget, w, h, freeze) {
  const labels = state.groups[state.campusId]?.userData.labels;
  if (!labels) return false;
  // 手势进行中直接沿用上一帧的标签状态：省掉逐个 project 的开销，画面也不会有跳变
  if (freeze) return false;
  const cp = camera.position;
  const pixel = new THREE.Vector3();
  const sel = state.selected;
  const vw = w || 390, vh = h || 844;
  const fovK = 2 * Math.tan(camera.fov * Math.PI / 360);
  const cands = [];
  let more = false;

  // 第一遍：只做可见性筛选与投影，把屏幕矩形算出来，不决定最终显示
  for (const it of labels) {
    const sp = it.sprite;
    const b = it.b;
    const d = cp.distanceTo(sp.position);
    // 远近分级：远景只保留主要建筑名称，避免标签拥挤
    let show = state.labelsOn;
    if (b.cat === '宿舍' || b.cat === '其他') show = show && d < 380;
    else if (b.cat === '校门') show = show && d < 1000;
    if (d < 62 && (!sel || sel.id !== b.id)) show = false;
    pixel.copy(sp.position).project(camera);
    show = show && pixel.z < 1 && pixel.z > -1 && Math.abs(pixel.x) < 1.16 && Math.abs(pixel.y) < 1.16;
    if (!show) { sp.visible = false; continue; }
    const k = clamp(d / 170, 0.82, 2.6);
    const img = sp.material.map && sp.material.map.image;
    const aspect = img ? img.width / img.height : 2.6;
    const worldH = it.baseScale * k;
    // 世界尺寸按透视投影换算成屏幕像素：px = world / (2*d*tan(fov/2)) * 视口高度
    const pxH = (worldH / (d * fovK)) * vh;
    const pxW = pxH * aspect;
    cands.push({
      sp, it, d, aspect, worldH,
      cx: (pixel.x * 0.5 + 0.5) * vw,
      cy: (-pixel.y * 0.5 + 0.5) * vh,
      pw: pxW, ph: pxH,
      pri: (sel && sel.id === b.id) ? -1 : 0   // 选中建筑永远优先
    });
  }

  // 第二遍：选中的最优先，其次近的（近处看得清、信息更相关），做屏幕避让
  cands.sort((a, b) => (a.pri - b.pri) || (a.d - b.d));
  const placed = [];
  for (const c of cands) {
    // 与已放置标签相交（留 2px 呼吸间隙）就暂不显示，避免叠字糊成一团
    let hit = false;
    for (const p of placed) {
      if (Math.abs(c.cx - p.cx) * 2 < c.pw + p.pw + 4 &&
          Math.abs(c.cy - p.cy) * 2 < c.ph + p.ph + 4) { hit = true; break; }
    }
    if (hit) { c.sp.visible = false; continue; }
    placed.push(c);
    // 近处标签升级到更高分辨率贴图（只升不降；d>=165 用原分辨率 1，105–165 用 1.25，<105 用 1.5）
    const have = c.sp.material.map ? (c.it.hiScale || 1) : 0;
    const want = c.d < 105 ? 1.5 : c.d < 165 ? 1.25 : 1;
    if (!c.sp.material.map || want > have + 0.01) {
      if (textureBudget <= 0) { more = true; c.sp.visible = false; continue; }
      textureBudget--;
      const b = c.it.b;
      if (c.sp.material.map) c.sp.material.map.dispose();
      c.sp.material.map = labelTexture(b.name, b.cat, b.accent, want).texture;
      c.sp.material.needsUpdate = true;
      c.it.hiScale = want;
    }
    c.sp.visible = true;
    // 写回屏幕矩形供 view.pick() 命中：点建筑名字也能选中，不必点在楼体上。
    // 避让重写时曾漏掉这一步，导致"点名字选中"失效。
    // 拾取矩形各向外扩 6px：真机手指粗，点名字边缘也算命中
    const pad = 6;
    c.sp.userData.pick = {
      l: c.cx - c.pw / 2 - pad, r: c.cx + c.pw / 2 + pad,
      t: c.cy - c.ph / 2 - pad, m: c.cy + c.ph / 2 + pad
    };
    if (Math.abs(c.worldH - c.sp.scale.y) > 0.015) c.sp.scale.set(c.worldH * c.aspect, c.worldH, 1);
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
const group = new THREE.Group();
group.name = 'campus-' + campus.id;
group.userData.pickMeshes = state.pickMeshes;
group.userData.labels = state.labels;
state.groups[campus.id] = group;
scene.add(group);

/* 选中建筑的贴地高亮环：点楼后在地面圈出该楼，给出明确的视觉落点 */
const selRing = new THREE.Mesh(
  new THREE.RingGeometry(0.88, 1, 64),
  new THREE.MeshBasicMaterial({ color:0x1e63ff, transparent:true, opacity:.92, side:THREE.DoubleSide, depthWrite:false })
);
selRing.rotation.x = -Math.PI / 2;
selRing.position.y = 0.6;
selRing.renderOrder = 4;
selRing.visible = false;
const selOuterRing = new THREE.Mesh(
  new THREE.RingGeometry(1.06, 1.13, 64),
  new THREE.MeshBasicMaterial({ color:0x4da3ff, transparent:true, opacity:.48, side:THREE.DoubleSide, depthWrite:false })
);
selOuterRing.renderOrder = 4;
selRing.add(selOuterRing);
group.add(selRing);
function setSelected(b) {
  if (!b) { selRing.visible = false; return; }
  const w = b.w || 20, d = b.d || 20;
  const r = Math.max(w, d) * 0.68 + 2.5;
  selRing.scale.set(r, r, 1);
  selRing.position.set(b.x, 0.6, b.z);
  selRing.visible = true;
}

function* buildCampus() {
  addBaseGround();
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
      else if (FLAT_TYPES[b.cat] || b.detail?.courts) addFlat(b, group);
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
  const flagBuilding = buildings.find(b => b.detail?.flag) || buildings.find(b => b.cat === '广场');
  if (flagBuilding) addFlag(flagBuilding, group);
}

return {group,state,updateLabels,showWalkingRoute,setSelected,build:buildCampus()};
};
