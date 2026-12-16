/* ===== [S6] 交互、UI、巡览、昼夜与自适应 ===== */

const ui = {};
const raycaster = new THREE.Raycaster();

/* ---------- 摄像机飞行 ---------- */
function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
function tweenCamera(toPos, toTarget, dur, onDone) {
  state.tween = {
    t0: performance.now(), dur: dur || 900,
    fromP: camera.position.clone(), toP: toPos.clone(),
    fromT: controls.target.clone(), toT: toTarget.clone(),
    onDone: onDone || null
  };
}
function tickTween(now) {
  const tw = state.tween;
  if (!tw) return;
  let t = (now - tw.t0) / tw.dur;
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  const k = easeInOutCubic(t);
  camera.position.lerpVectors(tw.fromP, tw.toP, k);
  controls.target.lerpVectors(tw.fromT, tw.toT, k);
  camera.lookAt(controls.target);
  if (t >= 1) { state.tween = null; if (tw.onDone) tw.onDone(); }
}

function fitView(animate) {
  const c = state.campus;
  if (!c) return;
  const w = c.size[0], d = c.size[1];
  const vFov = deg(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  const fitW = (w * 0.58) / Math.tan(hFov / 2);
  const fitD = (d * 0.58) / Math.tan(vFov / 2);
  let dist;
  if (camera.aspect < 0.85) {
    // 竖屏：按面积等效取几何平均，避免把整个校区缩成一条小带
    dist = Math.sqrt(fitW * fitD) * 0.8;
  } else {
    dist = Math.max(fitW, fitD) * (c.initZoom || 0.95);
  }
  dist = clamp(dist, 120, 3400);
  const el = deg(isMobile ? 30 : 33);
  const az = deg(isMobile ? 24 : 32);
  const dir = new THREE.Vector3(
    Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)
  ).normalize();
  const target = new THREE.Vector3(0, 0, 0);
  const pos = target.clone().add(dir.multiplyScalar(dist));
  if (animate) {
    tweenCamera(pos, target, 1000);
  } else {
    camera.position.copy(pos);
    controls.target.copy(target);
    controls.update();
  }
}

function topView(animate) {
  const c = state.campus;
  if (!c) return;
  const vFov = deg(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  const fitW = (c.size[0] * 0.68) / Math.tan(hFov / 2);
  const fitD = (c.size[1] * 0.68) / Math.tan(vFov / 2);
  const dist = clamp(Math.max(fitW, fitD), 160, 3400);
  const pos = new THREE.Vector3(0.01, dist, 0.02);
  const target = new THREE.Vector3(0, 0, 0);
  if (animate === false) {
    camera.position.copy(pos); controls.target.copy(target); controls.update();
  } else tweenCamera(pos, target, 950);
}

function flyToBuilding(b) {
  if (!b) return;
  const approach = b.detail?.approachView;
  if (approach && b._obj) {
    const target = b._obj.localToWorld(new THREE.Vector3(...approach.target));
    const pos = b._obj.localToWorld(new THREE.Vector3(...approach.position));
    if (camera.aspect < 1) {
      pos.sub(target).multiplyScalar(Math.min(2.6, 1.08 / camera.aspect)).add(target);
      pos.y += 14;
    }
    tweenCamera(pos,target,980);
    return;
  }
  const flat = !!FLAT_TYPES[b.cat];
  const rotY = -deg(b.rot || 0);
  let front;
  const side = b.detail?.cameraSide || b.detail?.entrance?.side;
  if (side) {
    const sd = side;
    front = new THREE.Vector3(sd === '+x' ? 1 : sd === '-x' ? -1 : 0, 0, sd === '+z' ? 1 : sd === '-z' ? -1 : 0);
    if (Math.abs(b.rot || 0) > 0.01) front.applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
  } else {
    front = new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY));
  }
  const targetY = flat ? 0 : Math.min((b.h || 0) * 0.55, 26);
  const target = new THREE.Vector3(b.x, targetY, b.z);
  const dist = flat
    ? Math.max(b.w, b.d) * 1.15 + 34
    : clamp(Math.max(b.w, b.d) * 1.15 + 30, 46, 300);
  const camY = flat ? dist * 0.62 : Math.max(22, Math.min((b.h || 12) * 1.0, 72) + 16);
  const pos = new THREE.Vector3(b.x + front.x * dist, camY, b.z + front.z * dist);
  tweenCamera(pos, target, 980);
}

/* ---------- 选中与信息卡 ---------- */
function buildingById(id) {
  for (let i = 0; i < ALL_BUILDINGS.length; i++) {
    if (ALL_BUILDINGS[i].id === id && ALL_BUILDINGS[i].campus === state.campusId) return ALL_BUILDINGS[i];
  }
  return null;
}
/* ---------- 本地偏好 / 收藏 / 最近浏览（localStorage） ---------- */
const PREFS_KEY = 'campus3d.webPrefs';
const FAV_KEY = 'campus3d.webFavorites';
const RECENT_KEY = 'campus3d.webRecent';
let favorites = new Set();
let recentIds = [];
function loadLocal() {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    if (prefs && typeof prefs === 'object') {
      if ((prefs.campus === 'west' || prefs.campus === 'east') && CAMPUSES.some(c => c.id === prefs.campus)) state.campusId = prefs.campus;
      if (prefs.night) state.night = true;
      if (prefs.labelsOn === false) state.labelsOn = false;
    }
  } catch (e) {}
  try {
    const fav = JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
    if (Array.isArray(fav)) favorites = new Set(fav.filter(id => typeof id === 'string' && findBuildingAnywhere(id)));
  } catch (e) {}
  try {
    const rec = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    if (Array.isArray(rec)) recentIds = rec.filter(id => typeof id === 'string' && findBuildingAnywhere(id)).slice(0, 6);
  } catch (e) {}
}
function savePrefs() {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify({ campus: state.campusId, night: state.night, labelsOn: state.labelsOn })); } catch (e) {}
}
function saveFavorites() {
  try { localStorage.setItem(FAV_KEY, JSON.stringify([...favorites])); } catch (e) {}
}
function saveRecent() {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(recentIds)); } catch (e) {}
}
function recordRecent(id) {
  recentIds = [id, ...recentIds.filter(x => x !== id)].slice(0, 6);
  saveRecent();
}
function refreshFavButton() {
  const btn = $('#btnInfoFav');
  if (!btn) return;
  const on = !!(state.selected && favorites.has(state.selected.id));
  btn.textContent = on ? '已收藏' : '收藏';
  btn.setAttribute('aria-pressed', String(on));
  btn.classList.toggle('fav-on', on);
}
function toggleFavorite() {
  if (!state.selected) return;
  const id = state.selected.id;
  if (favorites.has(id)) favorites.delete(id); else favorites.add(id);
  saveFavorites();
  refreshFavButton();
  buildDrawer();
  toast(favorites.has(id) ? '已收藏' : '已取消收藏', 1400);
}

function selectBuilding(id, fly) {
  const b = buildingById(id);
  if (!b) return;
  state.selected = b;
  if (!state.tour) recordRecent(b.id);
  const ring = state.ring;
  ring.visible = true;
  ring.position.set(b.x, 0.2, b.z);
  const s = clamp(Math.sqrt((b.w || 8) * (b.d || 8)) / 13, 0.55, 8.0);
  ring.scale.set(s, s, s);
  ring.userData.baseScale = s;
  ring.userData.pulse = 0;
  showInfo(b);
  if (fly) flyToBuilding(b);
}
function clearSelection() {
  state.selected = null;
  if (state.ring) state.ring.visible = false;
  if (ui.infoPanel) {
    ui.infoPanel.classList.remove('open');
    ui.infoPanel.setAttribute('aria-hidden', 'true');
  }
  if (document.body) document.body.classList.remove('info-open');
}
function showInfo(b) {
  if (!ui.infoPanel) return;
  ui.infoTag.textContent = b.cat;
  ui.infoTag.style.background = catColor(b.cat);
  ui.infoName.textContent = b.name;
  let meta;
  if (FLAT_TYPES[b.cat]) {
    meta = b.cat + ' · 约 ' + Math.round(b.w) + ' m × ' + Math.round(b.d) + ' m';
  } else if (b.cat === '校门') {
    meta = '校园出入口';
  } else {
    meta = (b.floors ? b.floors + ' 层 · ' : '') + '楼高约 ' + Math.round(b.h || 0) + ' 米 · 占地约 ' + fmtArea(b.w * b.d);
  }
  ui.infoMeta.textContent = meta;
  ui.infoDesc.textContent = b.desc || '校园建筑。';
  ui.infoTags.innerHTML = '';
  (b.tags || []).forEach(t => {
    const sp = document.createElement('span');
    sp.textContent = t;
    ui.infoTags.appendChild(sp);
  });
  refreshFavButton();
  ui.infoPanel.classList.add('open');
  ui.infoPanel.setAttribute('aria-hidden', 'false');
  if (document.body) document.body.classList.add('info-open');
}

/* ---------- 校区切换 ---------- */
function ensureCampusBuilt(id) {
  if (state.groups[id]) return true;
  const campus = campusById(id);
  if (!campus) return false;
  buildCampus(campus);
  return true;
}
function queueRestCampuses() {
  const rest = CAMPUSES.filter(c => !state.groups[c.id]);
  if (!rest.length) return;
  const step = () => {
    const until = Date.now() + 8;
    do {
      const campus = rest.shift();
      if (!state.groups[campus.id]) buildCampus(campus);
    } while (rest.length && Date.now() < until);
    if (rest.length) setTimeout(step, 16);
  };
  (window.requestIdleCallback || (fn => setTimeout(fn, 400)))(step);
}
function switchCampus(id, opts) {
  opts = opts || {};
  if (!ensureCampusBuilt(id)) return;
  stopTour();
  clearWalkingRoute();
  setPinPicking(null);
  state.routePins = {start:null, end:null};
  state.campusId = id;
  state.campus = campusById(id);
  Object.keys(state.groups).forEach(k => { state.groups[k].visible = (k === id); });
  clearSelection();
  applyLabels();
  if (ui.campusTabs) {
    ui.campusTabs.forEach(t => t.classList.toggle('active', t.getAttribute('data-campus') === id));
  }
  if (ui.campusLine) ui.campusLine.textContent = state.campus.name + ' · ' + (state.campus.area || '') + ' · 互动校园';
  state.activeCat = '全部';
  fillRoutePlaces();
  buildDrawer();
  if (!state.tour) savePrefs();
  if (!opts.keepCamera) fitView(!!opts.animate);
  if (!opts.silent) toast(state.campus.name + ' · ' + (state.campus.area || ''));
}

/* ---------- 建筑列表与地点搜索 ---------- */
function searchKey(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/[\s、，,（）()·-]/g, '');
}

// 拼音检索表（与小程序 lib/pinyin.js 同一张 189 字表，只收楼名/标签里出现过的字）
// 用 macOS Foundation 的 toLatin 转写生成，多音字按校园用法校正（行 xing、幢 zhuang）。
const SEARCH_PINYIN = { 一:'yi', 与:'yu', 业:'ye', 东:'dong', 中:'zhong', 主:'zhu', 义:'yi', 之:'zhi', 习:'xi', 书:'shu', 二:'er', 交:'jiao', 产:'chan', 人:'ren', 代:'dai', 仪:'yi', 住:'zhu', 体:'ti', 侧:'ce', 保:'bao', 停:'ting', 像:'xiang', 儿:'er', 克:'ke', 入:'ru', 公:'gong', 内:'nei', 前:'qian', 办:'ban', 务:'wu', 动:'dong', 勤:'qin', 北:'bei', 区:'qu', 医:'yi', 升:'sheng', 南:'nan', 博:'bo', 卫:'wei', 厅:'ting', 发:'fa', 口:'kou', 台:'tai', 号:'hao', 合:'he', 后:'hou', 告:'gao', 园:'yuan', 国:'guo', 图:'tu', 圆:'yuan', 地:'de', 场:'chang', 坛:'tan', 坪:'ping', 堂:'tang', 塑:'su', 塘:'tang', 处:'chu', 大:'da', 天:'tian', 女:'nu', 学:'xue', 实:'shi', 室:'shi', 家:'jia', 宿:'su', 少:'shao', 层:'ceng', 工:'gong', 市:'shi', 幢:'zhuang', 干:'gan', 幼:'you', 广:'guang', 应:'ying', 弘:'hong', 形:'xing', 彩:'cai', 径:'jing', 待:'dai', 德:'de', 心:'xin', 思:'si', 慎:'shen', 慧:'hui', 房:'fang', 报:'bao', 排:'pai', 操:'cao', 收:'shou', 政:'zheng', 教:'jiao', 数:'shu', 文:'wen', 新:'xin', 旁:'pang', 旗:'qi', 明:'ming', 景:'jing', 服:'fu', 朗:'lang', 术:'shu', 机:'ji', 林:'lin', 架:'jia', 标:'biao', 栋:'dong', 校:'xiao', 核:'he', 梅:'mei', 棚:'peng', 楼:'lou', 毛:'mao', 水:'shui', 求:'qiu', 法:'fa', 活:'huo', 浴:'yu', 湖:'hu', 源:'yuan', 炉:'lu', 物:'wu', 现:'xian', 球:'qiu', 理:'li', 生:'sheng', 用:'yong', 田:'tian', 电:'dian', 疗:'liao', 真:'zhen', 研:'yan', 礼:'li', 社:'she', 科:'ke', 究:'jiu', 空:'kong', 笃:'du', 第:'di', 算:'suan', 篮:'lan', 系:'xi', 红:'hong', 练:'lian', 统:'tong', 综:'zong', 绿:'lu', 羽:'yu', 老:'lao', 育:'yu', 致:'zhi', 舍:'she', 艺:'yi', 花:'hua', 苑:'yuan', 荆:'jing', 荷:'he', 行:'xing', 西:'xi', 观:'guan', 计:'ji', 识:'shi', 读:'du', 课:'ke', 购:'gou', 超:'chao', 车:'che', 迎:'ying', 运:'yun', 近:'jin', 远:'yuan', 通:'tong', 邮:'you', 部:'bu', 锅:'guo', 门:'men', 附:'fu', 院:'yuan', 雅:'ya', 雕:'diao', 露:'lu', 食:'shi', 餐:'can', 饮:'yin', 馆:'guan', 马:'ma', 验:'yan', 高:'gao' };
function pinyinKey(text) {
  let full = '', abbr = '';
  for (const ch of String(text || '')) {
    const py = SEARCH_PINYIN[ch];
    if (py) { full += py; abbr += py[0]; continue; }
    const c = ch.toLowerCase();
    if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) { full += c; abbr += c; }
  }
  return { full, abbr };
}
const pinCache = new Map();
function pinyinOf(b) {
  let v = pinCache.get(b.name);
  if (v) return v;
  v = pinyinKey(b.name);
  pinCache.set(b.name, v);
  return v;
}
// 常见旧称/错写（与小程序同一张表）：只做整词替换，避免误伤别的楼名
const PLACE_ALIASES = [['通惠楼','通慧楼'],['老图书馆','图书馆老馆'],['新图书馆','图书馆新馆'],['实验楼','笃行楼'],['西2门','西门（北侧门）']];
function parsePlaceQuery(query) {
  let text = String(query || '').normalize('NFKC').trim();
  for (const [from, to] of PLACE_ALIASES) if (text.includes(from)) text = text.split(from).join(to);
  // 只输入校区名（东校区/龙湖西校区）也认：当作「列出该校区全部地点」
  const scope = text.match(/^(?:龙湖)?([东西])校区$/) || text.match(/^(?:龙湖)?([东西])校区?[、:\s·-]*(?=\S)/);
  const name = scope ? text.slice(scope[0].length) : text;
  const room = name.match(/^(.+?)[\s·:]*(?:教室\s*)?([a-z]?\d{3,4})\s*(?:教室|室)?$/i);
  // 拼音首字母+门牌（thl101）会被拆成 "th"+"l101"：再给一个「楼名带上这个字母」的备选拆法
  const alt = room && /^[a-z]\d/i.test(room[2]) ? { building: searchKey(room[1] + room[2][0]), room: room[2].slice(1) } : null;
  return {
    q: searchKey(name), campus: scope ? (scope[1] === '东' ? 'east' : 'west') : '',
    building: room ? searchKey(room[1]) : '', room: room ? room[2].toUpperCase() : '', alt
  };
}
function roomOf(b, parsed) {
  if (!parsed.room || b.cat !== '教学楼') return '';
  const name = searchKey(b.name), pin = pinyinOf(b);
  const hit = q => !!q && (name === q || name.replace(/楼$/, '') === q ||
    pin.abbr === q || pin.full === q || pin.full.replace(/lou$/, '') === q);
  if (hit(parsed.building)) return parsed.room;
  if (parsed.alt && hit(parsed.alt.building)) return parsed.alt.room;
  return '';
}
// 返回 [{ b, room }]：支持楼名/编号/标签、拼音（全拼或首字母）、门牌（通慧楼101 / thl101）和校区名
function placeMatches(query) {
  const parsed = parsePlaceQuery(query);
  if (!parsed.q) {
    if (!parsed.campus) return [];
    return ALL_BUILDINGS.filter(b => b.campus === parsed.campus)
      .sort((a, b) => a.name.localeCompare(b.name, 'zh')).map(b => ({ b, room: '' }));
  }
  const key = parsed.q, ascii = key.length > 1 && /^[a-z0-9]+$/.test(key);
  return ALL_BUILDINGS.map(b => {
    const fields = [b.name, b.id, ...(b.tags || [])].map(searchKey);
    const pin = ascii ? pinyinOf(b) : null;
    const room = roomOf(b, parsed);
    let score = fields.includes(key) ? 0 : fields.some(v => v.startsWith(key)) ? 1 :
      fields.some(v => v.includes(key)) ? 2 : 3;
    if (pin && (pin.full === key || pin.abbr === key)) score = Math.min(score, 0);
    else if (pin && (pin.full.startsWith(key) || pin.abbr.startsWith(key))) score = Math.min(score, 1);
    else if (pin && (pin.full.includes(key) || pin.abbr.includes(key))) score = Math.min(score, 2);
    if (room) score = Math.min(score, 2);
    return { b, score, room };
  }).filter(match => match.score < 3)
    .sort((a,b) => a.score - b.score ||
      Number(b.b.campus === state.campusId) - Number(a.b.campus === state.campusId) ||
      a.b.name.localeCompare(b.b.name, 'zh'))
    .map(match => ({ b: match.b, room: match.room }));
}

function setDrawerOpen(open) {
  ui.drawer.classList.toggle('open', open);
  if (document.body) document.body.classList.toggle('drawer-open', open);
  ui.drawer.inert = !open;
  ui.drawer.setAttribute('aria-hidden', String(!open));
  ui.btnList.setAttribute('aria-expanded', String(open && ui.routeForm.hidden));
  $('#btnNav').setAttribute('aria-expanded', String(open && !ui.routeForm.hidden));
}

function goToPlace(b, searching) {
  if (state.tour) stopTour();
  if (b.campus !== state.campusId) switchCampus(b.campus, { keepCamera: true });
  if (searching || isMobile || window.innerWidth < 860) setDrawerOpen(false);
  selectBuilding(b.id, true);
}

function buildDrawer() {
  if (!ui.drawerList) return;
  const bs = currentBuildings();
  const query = searchKey(ui.placeQuery.value);
  const cats = [];
  bs.forEach(b => { if (cats.indexOf(b.cat) < 0) cats.push(b.cat); });
  cats.sort((a, b) => (CAT_ORDER.indexOf(a) + 1 || 99) - (CAT_ORDER.indexOf(b) + 1 || 99));
  ui.catChips.hidden = Boolean(query) || !ui.routeForm.hidden;
  ui.catChips.innerHTML = '';
  const allChip = document.createElement('button');
  allChip.className = 'chip' + (state.activeCat === '全部' ? ' active' : '');
  allChip.textContent = '全部 ' + bs.length;
  allChip.onclick = () => { state.activeCat = '全部'; buildDrawer(); };
  ui.catChips.appendChild(allChip);
  const favChip = document.createElement('button');
  favChip.className = 'chip' + (state.activeCat === '收藏' ? ' active' : '');
  favChip.textContent = '收藏 ' + favorites.size;
  favChip.onclick = () => { state.activeCat = '收藏'; buildDrawer(); };
  ui.catChips.appendChild(favChip);
  cats.forEach(cat => {
    const chip = document.createElement('button');
    chip.className = 'chip' + (state.activeCat === cat ? ' active' : '');
    chip.textContent = cat;
    chip.onclick = () => { state.activeCat = cat; buildDrawer(); };
    ui.catChips.appendChild(chip);
  });

  const matches = query ? placeMatches(query) : null;
  const matchRooms = matches ? new Map(matches.map(m => [m.b.id, m.room])) : null;
  const favList = !matches && state.activeCat === '收藏';
  const list = matches ? matches.map(m => m.b) : favList ? ALL_BUILDINGS.filter(b => favorites.has(b.id)).sort((a, b) => a.name.localeCompare(b.name, 'zh'))
    : state.activeCat === '全部' ? bs : bs.filter(b => b.cat === state.activeCat);
  if (!matches && !favList) list.sort((a, b) => {
    const ca = CAT_ORDER.indexOf(a.cat), cb = CAT_ORDER.indexOf(b.cat);
    if (ca !== cb) return (ca + 1 || 99) - (cb + 1 || 99);
    return String(a.name).localeCompare(String(b.name), 'zh');
  });
  ui.drawerList.innerHTML = '';
  ui.drawerList.scrollTop = 0;
  if (!query && state.activeCat === '全部' && recentIds.length) {
    const row = document.createElement('div');
    row.className = 'recent-row';
    const label = document.createElement('span');
    label.className = 'recent-label'; label.textContent = '最近';
    row.appendChild(label);
    recentIds.forEach(id => {
      const rb = findBuildingAnywhere(id);
      if (!rb) return;
      const chip = document.createElement('button');
      chip.type = 'button'; chip.className = 'recent-chip'; chip.textContent = rb.name;
      chip.onclick = () => goToPlace(rb, true);
      row.appendChild(chip);
    });
    ui.drawerList.appendChild(row);
  }
  if (!list.length) {
    const empty = document.createElement('p');
    empty.className = 'drawer-empty';
    empty.setAttribute('role', 'status');
    empty.textContent = favList ? '还没有收藏。点开一栋建筑，在信息卡里点「收藏」即可添加。' : '未找到地点，试试楼名的一部分、拼音（如 thl101）或校区名。';
    ui.drawerList.appendChild(empty);
  }
  list.forEach(b => {
    const item = document.createElement('button');
    item.className = 'd-item';
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = catColor(b.cat);
    const wrap = document.createElement('span');
    const nm = document.createElement('span');
    nm.className = 'd-name'; nm.textContent = b.name;
    const sub = document.createElement('div');
    sub.className = 'd-sub';
    const room = matchRooms && matchRooms.get(b.id);
    sub.textContent = ((query || favList) ? campusById(b.campus).name + ' · ' + b.id + ' · ' : '') + (room ? room + ' 教室所在楼 · ' : '') + b.cat + (b.floors ? ' · ' + b.floors + ' 层' : '') + (b.tags && b.tags[0] && b.tags[0] !== b.cat ? ' · ' + b.tags[0] : '');
    wrap.appendChild(nm); wrap.appendChild(sub);
    const arrow = document.createElement('span');
    arrow.className = 'd-arrow'; arrow.textContent = '›';
    item.appendChild(dot); item.appendChild(wrap); item.appendChild(arrow);
    item.onclick = () => goToPlace(b, Boolean(query || favList));
    ui.drawerList.appendChild(item);
  });
}

/* ---------- 步行路线交互 ---------- */
function fillRoutePlaces() {
  const campus = campusById(state.campusId);
  const places = currentBuildings().slice().sort((a,b)=>a.name.localeCompare(b.name,'zh'));
  for (const [side,input] of Object.entries({start:ui.routeStart, end:ui.routeEnd})) {
    const selected = input.value;
    input.replaceChildren(new Option('选择' + campus.name + '地点',''));
    const pin = state.routePins[side];
    if (pin) input.add(new Option(pin.name + ' · ' + pin.mapPin.edge.name,pin.id));
    for (const b of places) input.add(new Option(b.name + ' · ' + b.id,b.id));
    input.value = selected === pin?.id || places.some(b=>b.id === selected) ? selected : '';
  }
  $('#btnSwapRoute').disabled=!ui.routeStart.value && !ui.routeEnd.value;
  ui.routeMessage.textContent = '选择地点，也可以在地图上点选起点和终点。';
}

function setPinPicking(side) {
  state.pickingRouteSide = side;
  $('#scene').classList.toggle('canvas-picking',Boolean(side));
  ui.routePickBar.hidden = !side;
  if (side) {
    clearSelection();
    stopTour();
    ui.routePickText.textContent = '点选建筑或步道，设置' + (side === 'start' ? '起点' : '终点');
    setDrawerOpen(false);
  }
}

function swapRouteEndpoints() {
  const a=ui.routeStart.value, b=ui.routeEnd.value;
  const old=state.routePins;
  const pin=(p,side)=>p ? {id:side==='start'?'pin':'end-pin',name:side==='start'?'地图起点':'地图终点',mapPin:p.mapPin} : null;
  state.routePins={start:b==='end-pin'?pin(old.end,'start'):null,end:a==='pin'?pin(old.start,'end'):null};
  fillRoutePlaces();
  ui.routeStart.value=b==='end-pin'?'pin':b;
  ui.routeEnd.value=a==='pin'?'end-pin':a;
  updateRouteEndpoints();
}

function updateRouteEndpoints() {
  $('#btnSwapRoute').disabled=!ui.routeStart.value && !ui.routeEnd.value;
  if (ui.routeStart.value && ui.routeEnd.value) {
    planWalkingRoute();
  } else {
    clearWalkingRoute();
    ui.routeMessage.textContent = ui.routeStart.value ? '接下来请选择终点。' :
      ui.routeEnd.value ? '接下来请选择起点。' : '选择起点和终点。';
  }
}

function setSceneEndpoint(side,id) {
  const input = side === 'start' ? ui.routeStart : ui.routeEnd;
  input.value = id;
  setPinPicking(null);
  clearSelection();
  setRouteMode(true);
  setDrawerOpen(true);
  updateRouteEndpoints();
}

function chooseRoutePin(x,z) {
  const side = state.pickingRouteSide;
  const hit = nearestWalkingPoint(walkingGraph(state.campus,currentBuildings()),[x,z]);
  if (!hit || hit.distance > 9) {
    toast('这里离步道较远，请点在道路或建筑上。',2800);
    return;
  }
  const start = side === 'start';
  const pin = {id:start ? 'pin' : 'end-pin',name:start ? '我的位置' : '地图终点',mapPin:hit};
  state.routePins[side] = pin;
  fillRoutePlaces();
  setSceneEndpoint(side,pin.id);
}

function setRouteMode(enabled) {
  ui.routeForm.hidden = !enabled;
  ui.placeSearch.hidden = enabled;
  ui.drawerList.hidden = enabled;
  ui.btnRoute.setAttribute('aria-pressed',String(enabled));
  ui.btnPlaces.setAttribute('aria-pressed',String(!enabled));
  buildDrawer();
}

let guideIndex = 0, guideRoute = null, guideSteps = [], guideZoom = false, guideTimer = 0, guidePlaying = false;
function showGuideStep(index) {
  const steps = ui.routeSteps.children;
  if (!steps.length) return;
  const prev = guideIndex;
  guideIndex = Math.max(0, Math.min(steps.length-1, index));
  for (let i=0; i<steps.length; i++) {
    if (i===guideIndex) steps[i].setAttribute('aria-current','step');
    else steps[i].removeAttribute('aria-current');
  }
  const leg = guideSteps[guideIndex], overlay = state.walkingRoute;
  if (leg && overlay) {
    const section=overlay.getObjectByName('guide-section'), offsets=section.userData.offsets;
    section.geometry.setDrawRange(offsets[leg.from],offsets[leg.to]-offsets[leg.from]);
    const target=guideRoute.points[leg.to];
    overlay.getObjectByName('guide-turn').position.set(target[0],0.8,target[1]);
  }
  $('#routeProgress').textContent = '第 '+(guideIndex+1)+' / '+steps.length+' 步';
  ui.routeFirstStep.textContent = steps[guideIndex].textContent;
  $('#btnStepBack').disabled = guideIndex===0;
  $('#btnStepNext').disabled = guideIndex===steps.length-1;
  // 换步轻震一下（手机浏览器支持 navigator.vibrate 时），到终点震得稍重些
  if (prev !== guideIndex) haptic(guideIndex === steps.length - 1 ? 18 : 8);
  if (guideZoom) frameGuide();
}

/* 自动导览：按每段实际长度定时自动翻步（与小程序分步导览同一节奏），再点暂停 */
function guideLegMeters(leg) {
  if (!guideRoute || !leg) return 0;
  let d = 0;
  for (let i = leg.from + 1; i <= leg.to; i++) {
    d += Math.hypot(guideRoute.points[i][0] - guideRoute.points[i-1][0], guideRoute.points[i][1] - guideRoute.points[i-1][1]);
  }
  return d;
}
function autoGuideDelay() {
  return Math.max(1200, Math.min(3600, 900 + guideLegMeters(guideSteps[guideIndex]) * 12));
}
function updateAutoGuideButton() {
  const btn = $('#btnAutoGuide');
  if (!btn) return;
  btn.textContent = guidePlaying ? '暂停导览' : '自动导览';
  btn.setAttribute('aria-pressed', String(guidePlaying));
}
function stopAutoGuide() {
  guidePlaying = false;
  clearTimeout(guideTimer); guideTimer = 0;
  updateAutoGuideButton();
}
function scheduleAutoGuide(ms) {
  clearTimeout(guideTimer);
  guideTimer = setTimeout(autoGuideTick, ms);
}
function autoGuideTick() {
  guideTimer = 0;
  if (!guidePlaying || !guideSteps.length) return;
  const next = guideIndex + 1;
  if (next >= guideSteps.length) {
    stopAutoGuide();
    toast('导览完成 · 已到终点', 2200);
    return;
  }
  showGuideStep(next);
  scheduleAutoGuide(autoGuideDelay());
}
function toggleAutoGuide() {
  if (!guideSteps.length) return;
  if (guidePlaying) { stopAutoGuide(); return; }
  if (guideIndex >= guideSteps.length - 1) showGuideStep(0);
  guidePlaying = true;
  updateAutoGuideButton();
  scheduleAutoGuide(autoGuideDelay());
}

function clearWalkingRoute() {
  stopAutoGuide();
  if (state.walkingRoute) {
    state.walkingRoute.parent.remove(state.walkingRoute);
    const materials = new Set();
    for (const mesh of state.walkingRoute.children) {
      if (!mesh.isSprite) mesh.geometry.dispose();
      if (mesh.isSprite) mesh.material.map.dispose();
      materials.add(mesh.material);
    }
    materials.forEach(material=>material.dispose());
    state.walkingRoute = null;
  }
  guideSteps=[]; guideRoute=null; guideZoom=false; guideIndex=0;
  $('#btnGuideZoom').textContent='放大这一步'; $('#btnGuideZoom').setAttribute('aria-pressed','false');
  ui.routeStatus.hidden = true;
  ui.routeSteps.hidden = true;
  ui.routeSteps.replaceChildren();
  syncWakeLock();
}

function planWalkingRoute(event) {
  event?.preventDefault();
  clearWalkingRoute();
  const from = ui.routeStart.value === 'pin' ? state.routePins.start : buildingById(ui.routeStart.value);
  const to = ui.routeEnd.value === 'end-pin' ? state.routePins.end : buildingById(ui.routeEnd.value);
  if (!from || !to || from.id === to.id) {
    ui.routeMessage.textContent = '请选择不同的起点和终点。';
    return;
  }
  const route = findWalkingRoute(walkingGraph(state.campus,currentBuildings()),from,to);
  if (!route) {
    ui.routeMessage.textContent = '已核对的道路之间没有可用路线，可换到附近已知路口再试。';
    return;
  }
  if (route.distance < 1) {
    ui.routeMessage.textContent = '起点和终点在同一个步道位置，已在目的地附近。';
    return;
  }
  stopTour();
  clearSelection();
  state.walkingRoute = showWalkingRoute(route,state.groups[state.campusId]);
  ui.routeSummary.textContent = from.name + ' → ' + to.name + ' · 约 ' +
    Math.max(1,Math.round(route.distance/5)*5) + ' 米（沿模型步道）';
  const approachName = buildingById(to.detail?.routeVia)?.name;
  const steps = walkingDirections(route,{...to,approachName});
  const departureName = buildingById(from.detail?.routeVia)?.name;
  if (departureName) steps[0].text = '从'+departureName+'入口附近出发，'+steps[0].text;
  guideRoute = route;
  guideSteps = steps;
  for (const [index,step] of steps.entries()) {
    const item = document.createElement('li'), button=document.createElement('button');
    button.type='button'; button.textContent=step.text;
    button.addEventListener('click',()=>{
      stopAutoGuide();setDrawerOpen(false);setGuideZoom(true,false);showGuideStep(index);$('#btnRouteSteps').focus({preventScroll:true});
    });
    item.appendChild(button);
    ui.routeSteps.appendChild(item);
  }
  ui.routeMessage.textContent = ui.routeSummary.textContent;
  showGuideStep(0);
  ui.routeStatus.hidden = false;
  ui.routeSteps.hidden = false;
  setDrawerOpen(false);
  frameGuide();
  syncWakeLock();
  $('#btnGuideZoom').focus({preventScroll:true});
}

/* ---------- 复制 / 深链分享 / 屏幕常亮 / 轻震 ---------- */
function copyText(text, okMsg) {
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      toast(ok ? okMsg : '复制失败，请手动选择文字复制', 2200);
      return ok;
    } catch (e) {
      toast('复制失败，请手动选择文字复制', 2200);
      return false;
    }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast(okMsg, 2200), fallback);
  } else fallback();
}
function copyRouteSteps() {
  if (!guideSteps.length) return;
  const lines = [ui.routeSummary.textContent].concat(guideSteps.map((s, i) => (i + 1) + '. ' + s.text));
  copyText(lines.join('\n'), '已复制全部步行步骤');
}
function routeShareLink() {
  const a = ui.routeStart.value, b = ui.routeEnd.value;
  if (!a || !b) return '';
  if (a === 'pin' || b === 'end-pin') return '';
  const base = location.href.split('#')[0];
  return base + '#from=' + encodeURIComponent(a) + '&to=' + encodeURIComponent(b);
}
function copyOrShare(link, title, okMsg) {
  if (navigator.share) {
    navigator.share({ title: title, url: link }).catch(err => {
      if (err && err.name === 'AbortError') return;
      copyText(link, okMsg);
    });
    return;
  }
  copyText(link, okMsg);
}
function shareRouteLink() {
  const link = routeShareLink();
  if (!link) { toast('地图选点无法写入链接，请选择具体建筑或校门', 2400); return; }
  copyOrShare(link, '路线：' + (ui.routeSummary.textContent || '校园步行路线'), '路线链接已复制');
}
function sharePlaceLink() {
  if (!state.selected) return;
  const base = location.href.split('#')[0];
  copyOrShare(base + '#id=' + encodeURIComponent(state.selected.id), state.selected.name + ' · 校园 3D 地图', '地点链接已复制');
}
// 屏幕常亮：手机浏览器看步行指引或自动巡览时用 Wake Lock 防自动锁屏，不支持就静默跳过
let wakeLock = null;
async function syncWakeLock() {
  if (!navigator.wakeLock) return;
  const want = document.visibilityState === 'visible' && ((ui.routeStatus && !ui.routeStatus.hidden) || state.tour);
  try {
    if (want && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      if (wakeLock && wakeLock.addEventListener) wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) {
      const old = wakeLock; wakeLock = null;
      await old.release();
    }
  } catch (e) { wakeLock = null; }
}
function haptic(ms) {
  try { if (navigator.vibrate) navigator.vibrate(ms || 10); } catch (e) {}
}
function findBuildingAnywhere(id) {
  for (let i = 0; i < ALL_BUILDINGS.length; i++) if (ALL_BUILDINGS[i].id === id) return ALL_BUILDINGS[i];
  return null;
}
// 深链：#id=W03 定位建筑；#from=W49&to=W03 直接还原路线（也接受 ?id= / ?from=&to=）
function applyDeepLink() {
  let params;
  try {
    params = new URLSearchParams((location.hash || '').replace(/^#/, ''));
    if (!params.toString() && location.search) {
      const q = new URLSearchParams(location.search);
      ['id', 'from', 'to'].forEach(k => { if (q.get(k)) params.set(k, q.get(k)); });
    }
  } catch (e) { return false; }
  const from = params.get('from'), to = params.get('to'), id = params.get('id');
  if (from && to) {
    const a = findBuildingAnywhere(from), b = findBuildingAnywhere(to);
    if (a && b && a.campus === b.campus && a.id !== b.id) {
      if (state.campusId !== a.campus) switchCampus(a.campus, { silent: true, keepCamera: true });
      ui.routeStart.value = a.id;
      ui.routeEnd.value = b.id;
      updateRouteEndpoints();
      return true;
    }
  }
  if (id) {
    const b = findBuildingAnywhere(id);
    if (b) {
      if (b.campus !== state.campusId) switchCampus(b.campus, { silent: true, keepCamera: true });
      selectBuilding(b.id, true);
      return true;
    }
  }
  return false;
}

function setGuideZoom(enabled, move=true) {
  guideZoom=enabled;
  $('#btnGuideZoom').textContent=enabled?'看全程':'放大这一步';
  $('#btnGuideZoom').setAttribute('aria-pressed',String(enabled));
  if (move) frameGuide();
}

function frameGuide() {
  if (!guideRoute) return;
  const leg=guideSteps[guideIndex];
  const points=guideZoom ? guideRoute.points.slice(leg.from,leg.to+1) : guideRoute.points;
  const xs=points.map(p=>p[0]), zs=points.map(p=>p[1]);
  const left = Math.min(...xs), right = Math.max(...xs), north = Math.min(...zs), south = Math.max(...zs);
  // 将路线放进顶栏、指引卡之间的可见区域，竖屏长路线的终点也能看到。
  const viewport = renderer.domElement.getBoundingClientRect();
  const top = $('.topbar').getBoundingClientRect().bottom - viewport.top + 12;
  const bottom = ui.routeStatus.getBoundingClientRect().top - viewport.top - 12;
  const freeHeight = Math.max(viewport.height * 0.32, bottom - top);
  const freeWidth = Math.max(1, viewport.width - (viewport.width > 860 ? 150 : 36));
  const scale = Math.max((right-left+16)/freeWidth, (south-north+16)/freeHeight,
    85/viewport.height);
  const height = scale * viewport.height / (2*Math.tan(deg(camera.fov)/2));
  const x = (left+right)/2;
  const z = (north+south)/2 + (viewport.height/2 - (top+freeHeight/2))*scale;
  tweenCamera(new THREE.Vector3(x,height,z+0.2),new THREE.Vector3(x,0,z),1000);
}

/* ---------- 巡览 ---------- */
function tourCandidates() {
  return currentBuildings().filter(b =>
    !FLAT_TYPES[b.cat] && b.cat !== '校门' && (b.h || 0) >= 8
  );
}
function startTour() {
  state.tour = true;
  state.tourIdx = 0;
  updateToolState();
  syncWakeLock();
  toast('自动巡览中 · 再次点击「巡览」停止', 2600);
  tourStep(1200);
}
function tourStep(delay) {
  if (!state.tour) return;
  clearTimeout(state.tourTimer);
  state.tourTimer = setTimeout(() => {
    if (!state.tour) return;
    const list = tourCandidates();
    if (!list.length) { stopTour(); return; }
    const b = list[state.tourIdx % list.length];
    state.tourIdx++;
    selectBuilding(b.id, false);
    flyToBuilding(b);
    tourStep(4600);
  }, delay || 0);
}
function stopTour() {
  state.tour = false;
  clearTimeout(state.tourTimer);
  updateToolState();
  syncWakeLock();
}

/* ---------- 昼夜 ---------- */
const DAY = {
  skyTop: new THREE.Color('#7fb8e6'), skyBottom: new THREE.Color('#e9f3f2'),
  fog: new THREE.Color('#d7e6e8'), hemiSky: new THREE.Color('#cfe4ff'), hemiGround: new THREE.Color('#5f6f47'),
  hemiInt: 0.62, dirColor: new THREE.Color('#fff1d6'), dirInt: 1.02, ambient: 0.26,
  lamp: new THREE.Color('#c8d2cc')
};
const NIGHT = {
  skyTop: new THREE.Color('#0c1c30'), skyBottom: new THREE.Color('#2c4d69'),
  fog: new THREE.Color('#223645'), hemiSky: new THREE.Color('#3a5674'), hemiGround: new THREE.Color('#111a20'),
  hemiInt: 0.78, dirColor: new THREE.Color('#a3b8e0'), dirInt: 0.55, ambient: 0.44,
  lamp: new THREE.Color('#ffdf9e')
};
function toggleNight() {
  state.night = !state.night;
  savePrefs();
  updateToolState();
  toast(state.night ? '夜景模式 · 灯光已亮起' : '白天模式', 1600);
}
function approach(v, target, step) {
  if (v < target) return Math.min(target, v + step);
  if (v > target) return Math.max(target, v - step);
  return v;
}
function applyNight(dt) {
  const target = state.night ? 1 : 0;
  if (Math.abs(state.nightT - target) < 0.001 && state.nightT === target) return;
  state.nightT = approach(state.nightT, target, dt * 1.8);
  const t = state.nightT;
  skyUniforms.topColor.value.copy(DAY.skyTop).lerp(NIGHT.skyTop, t);
  skyUniforms.bottomColor.value.copy(DAY.skyBottom).lerp(NIGHT.skyBottom, t);
  scene.fog.color.copy(DAY.fog).lerp(NIGHT.fog, t);
  scene.fog.density = lerp(0.00052, 0.00115, t);
  hemi.color.copy(DAY.hemiSky).lerp(NIGHT.hemiSky, t);
  hemi.groundColor.copy(DAY.hemiGround).lerp(NIGHT.hemiGround, t);
  hemi.intensity = lerp(DAY.hemiInt, NIGHT.hemiInt, t);
  sun.color.copy(DAY.dirColor).lerp(NIGHT.dirColor, t);
  sun.intensity = lerp(DAY.dirInt, NIGHT.dirInt, t);
  ambient.intensity = lerp(DAY.ambient, NIGHT.ambient, t);
  for (let i = 0; i < state.windowMats.length; i++) state.windowMats[i].emissiveIntensity = t * 2.6;
  for (let i = 0; i < state.lampMats.length; i++) {
    state.lampMats[i].color.copy(DAY.lamp).lerp(NIGHT.lamp, t);
  }
  stars.material.opacity = t * 0.95;
  stars.visible = t > 0.02;
  for (let i = 0; i < clouds.length; i++) {
    clouds[i].material.opacity = 0.85 * (1 - t * 0.9);
    clouds[i].visible = stars.visible === false;
  }
}

/* ---------- 动作与工具按钮 ---------- */
function doAction(act) {
  if (act === 'reset') { clearSelection(); fitView(true); }
  else if (act === 'top') { clearSelection(); topView(true); }
  else if (act === 'tour') { if (state.tour) { stopTour(); toast('已停止巡览'); } else startTour(); }
  else if (act === 'night') toggleNight();
  else if (act === 'labels') {
    state.labelsOn = !state.labelsOn;
    savePrefs();
    applyLabels();
    updateToolState();
    toast(state.labelsOn ? '已显示名称标签' : '已隐藏名称标签', 1400);
  }
}
function updateToolState() {
  $$('.tool').forEach(btn => {
    const act = btn.getAttribute('data-act');
    if (act === 'night') btn.classList.toggle('active', state.night);
    else if (act === 'tour') btn.classList.toggle('active', state.tour);
    else if (act === 'labels') btn.classList.toggle('active', state.labelsOn);
  });
}

/* ---------- 拾取 ---------- */
const ndc = new THREE.Vector2();
function pointRay(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster;
}

const campusGround = new THREE.Plane(new THREE.Vector3(0,1,0),0);
const pinPoint = new THREE.Vector3();
function pickAt(clientX, clientY) {
  const group = state.groups[state.campusId];
  if (!group) return;
  const ray = pointRay(clientX,clientY);
  const labels = state.labelsOn ? group.userData.labels.filter(it=>it.sprite.visible).map(it=>it.sprite) : [];
  const labelHit = ray.intersectObjects(labels,false)[0];
  const bodyHit = labelHit ? null : ray.intersectObjects(group.userData.pickMeshes,false)[0];
  const id = (labelHit || bodyHit)?.object.userData.bid;
  if (state.pickingRouteSide) {
    // 楼体和名称按地点选取，地面按点击处投影到步道。
    const place = id && buildingById(id);
    if (place && (labelHit || !FLAT_TYPES[place.cat])) {
      setSceneEndpoint(state.pickingRouteSide,place.id);
    } else {
      const point = ray.ray.intersectPlane(campusGround,pinPoint);
      if (point) chooseRoutePin(point.x,point.z);
    }
    return;
  }
  if (!id) {
    clearSelection();
    return;
  }
  if (state.tour) stopTour();
  selectBuilding(id,false);
}

/* ---------- 指北针 ---------- */
function updateCompass() {
  if (!ui.compassNeedle) return;
  const dx = camera.position.x - controls.target.x;
  const dz = camera.position.z - controls.target.z;
  const angle = Math.atan2(dx, dz);
  ui.compassNeedle.style.transform = 'rotate(' + (-angle * 180 / Math.PI) + 'deg)';
}

/* ---------- 动画循环 ---------- */
let lastTime = 0;
let started = 0;
let seenPos = null, seenTarget = null, settledAt = 0;
// 深度精度主要靠抬近裁剪面。远面保持 5000，收了会削掉地平线外的地景。
function tightNear(now) {
  if (!seenPos) seenPos = new THREE.Vector3(), seenTarget = new THREE.Vector3();
  const moved = camera.position.distanceToSquared(seenPos) > 0.04 ||
    controls.target.distanceToSquared(seenTarget) > 0.04;
  if (moved) { settledAt = now; seenPos.copy(camera.position); seenTarget.copy(controls.target); }
  const distance = camera.position.distanceTo(controls.target);
  const near = clamp(
    Math.min((camera.position.y - campusCeiling(state.campusId)) * 0.32, distance * 0.12), 3, 40);
  if (Math.abs(camera.near - near) > 0.4) {
    camera.near = near;
    camera.updateProjectionMatrix();
  }
  return !moved || now - settledAt > 120;
}
function animate(now) {
  requestAnimationFrame(animate);
  if (!started) started = now;
  if (!lastTime) lastTime = now;
  let dt = (now - lastTime) / 1000;
  lastTime = now;
  if (dt > 0.08) dt = 0.08;
  if (dt <= 0) return;
  if (state.tween) tickTween(now);
  controls.update();
  const settled = tightNear(now);
  updateLabels(settled ? 4 : 0);
  updateCompass();
  // 旗帜飘动
  for (let i = 0; i < state.flags.length; i++) {
    const f = state.flags[i];
    if (!f.mesh.geometry || !f.mesh.geometry.attributes.position) continue;
    const pos = f.mesh.geometry.attributes.position;
    const arr = pos.array, base = f.base;
    for (let k = 0; k < arr.length; k += 3) {
      const kk = base[k] / 7.4;
      arr[k + 2] = Math.sin(kk * 4.4 - now * 0.0033) * 0.62 * kk;
    }
    pos.needsUpdate = true;
  }
  // 云朵缓慢漂移
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    c.position.x += c.userData.speed * dt * 2.2;
    if (c.position.x > 2300) c.position.x = -2300;
  }
  // 选中光环脉冲
  if (state.ring && state.ring.visible) {
    const base = state.ring.userData.baseScale || 1;
    state.ring.userData.pulse = ((state.ring.userData.pulse || 0) + dt * 1.6) % 1;
    const k = base * (1 + Math.sin(state.ring.userData.pulse * Math.PI * 2) * 0.045);
    state.ring.scale.set(k, k, k);
    state.ring.material.opacity = 0.62 + Math.sin(state.ring.userData.pulse * Math.PI * 2) * 0.25;
  }
  applyNight(dt);
  renderer.render(scene, camera);

  // 性能统计 / 自适应降级
  state.frames++;
  state.fpsT += dt;
  if (state.fpsT >= 0.5) {
    state.fps = state.frames / state.fpsT;
    state.frames = 0; state.fpsT = 0;
    if (ui.debugEl) {
      ui.debugEl.textContent = 'FPS ' + state.fps.toFixed(0) +
        ' · draw ' + renderer.info.render.calls +
        ' · tri ' + (renderer.info.render.triangles / 1000).toFixed(0) + 'k' +
        ' · ' + state.campusId;
    }
    if (started && now - started > 5000 && !state.adapted) {
      state.adapted = true;
      if (state.fps < 34 && renderer.getPixelRatio() > 1) {
        state.pixelCap = 1;
        onResize();
      }
      if (state.fps < 24 && sun.castShadow) {
        sun.castShadow = false;
      }
    }
  }
}

/* ===== [S7] 事件绑定 / 启动 ===== */

function bindEvents() {
  // 工具按钮
  $$('.tool').forEach(btn => {
    btn.addEventListener('click', () => doAction(btn.getAttribute('data-act')));
  });
  // 校区切换
  if (ui.campusTabs) {
    ui.campusTabs.forEach(t => t.addEventListener('click', () => {
      const id = t.getAttribute('data-campus');
      if (id && id !== state.campusId) switchCampus(id, { animate: true });
    }));
  }
  let drawerTrigger = ui.btnList;
  $('#btnNav').addEventListener('click', () => {
    drawerTrigger = $('#btnNav');
    setPinPicking(null);
    clearSelection();
    setRouteMode(true);
    setDrawerOpen(true);
    if (!isMobile) ui.routeStart.focus();
  });
  // 列表抽屉
  if (ui.btnList) ui.btnList.addEventListener('click', () => {
    drawerTrigger = ui.btnList;
    setRouteMode(false);
    setPinPicking(null);
    setDrawerOpen(true);
    if (!isMobile && ui.routeForm.hidden) ui.placeQuery.focus();
  });
  ui.btnDrawerClose.addEventListener('click', () => {
    setDrawerOpen(false);
    drawerTrigger.focus();
  });
  ui.placeQuery.addEventListener('input', buildDrawer);
  ui.placeSearch.addEventListener('submit', event => {
    event.preventDefault();
    const first = searchKey(ui.placeQuery.value) && placeMatches(ui.placeQuery.value)[0];
    if (first) goToPlace(first.b, true);
  });
  ui.btnPlaces.addEventListener('click', () => setRouteMode(false));
  ui.btnRoute.addEventListener('click', () => setRouteMode(true));
  ui.routeForm.addEventListener('submit', planWalkingRoute);
  $('#btnSwapRoute').addEventListener('click',swapRouteEndpoints);
  ui.routeStart.addEventListener('change',updateRouteEndpoints);
  ui.routeEnd.addEventListener('change',updateRouteEndpoints);
  $('#btnGuideZoom').addEventListener('click',()=>setGuideZoom(!guideZoom));
  $('#btnAutoGuide').addEventListener('click',toggleAutoGuide);
  $('#btnStepBack').addEventListener('click',()=>{stopAutoGuide();showGuideStep(guideIndex-1);});
  $('#btnStepNext').addEventListener('click',()=>{stopAutoGuide();showGuideStep(guideIndex+1);});
  ui.btnClearRoute.addEventListener('click', () => {
    clearWalkingRoute();
    state.routePins={start:null,end:null};
    fillRoutePlaces(); ui.routeStart.value = ''; ui.routeEnd.value = '';
    $('#btnSwapRoute').disabled=true;
    $('#btnNav').focus({preventScroll:true});
    ui.routeMessage.textContent = '路线已清除，可重新选择地点。';
  });
  ui.btnRouteSteps.addEventListener('click', () => {
    setRouteMode(true);
    setDrawerOpen(true);
    ui.routeSteps.children[guideIndex]?.scrollIntoView({block:'nearest'});
  });
  ui.btnPinStart.addEventListener('click', () => setPinPicking('start'));
  ui.btnPinEnd.addEventListener('click', () => setPinPicking('end'));
  ui.btnCancelPin.addEventListener('click', () => {
    setPinPicking(null);
    setDrawerOpen(true);
  });
  ui.btnInfoStart.addEventListener('click', () => {
    if (state.selected) setSceneEndpoint('start',state.selected.id);
  });
  ui.btnInfoRoute.addEventListener('click', () => {
    if (state.selected) setSceneEndpoint('end',state.selected.id);
  });
  $('#btnCopySteps').addEventListener('click', copyRouteSteps);
  $('#btnShareRoute').addEventListener('click', shareRouteLink);
  $('#btnInfoLink').addEventListener('click', sharePlaceLink);
  $('#btnInfoFav').addEventListener('click', toggleFavorite);
  // 信息卡
  if (ui.btnInfoClose) ui.btnInfoClose.addEventListener('click', clearSelection);
  ui.btnInfoReset.addEventListener('click', () => { clearSelection(); fitView(true); });
  if (ui.btnGo) ui.btnGo.addEventListener('click', () => { if (state.selected) flyToBuilding(state.selected); });
  // 帮助
  if (ui.btnHelp) ui.btnHelp.addEventListener('click', () => {
    ui.modal.classList.add('open');
    ui.modal.setAttribute('aria-hidden', 'false');
  });
  if (ui.btnModalClose) ui.btnModalClose.addEventListener('click', () => closeModal());
  if (ui.modal) ui.modal.addEventListener('click', e => { if (e.target === ui.modal) closeModal(); });
  function closeModal() {
    ui.modal.classList.remove('open');
    ui.modal.setAttribute('aria-hidden', 'true');
  }
  // 提示条
  if (ui.hint) {
    const tip = ui.hint.querySelector('span');
    if (tip) tip.textContent = isMobile
      ? '单指旋转 · 双指缩放 · 点建筑看介绍'
      : '拖拽旋转 · 滚轮缩放 · 右键平移 · 点建筑看介绍';
  }
  if (ui.hintClose) ui.hintClose.addEventListener('click', () => ui.hint.classList.add('hide'));
  setTimeout(() => { if (ui.hint) ui.hint.classList.add('hide'); }, 9000);
  // 画布交互
  const canvas = renderer.domElement;
  const pressed = new Set();
  let tap = null;
  canvas.addEventListener('pointerdown', e => {
    pressed.add(e.pointerId);
    tap = pressed.size === 1 && e.button === 0 && e.isPrimary
      ? {id:e.pointerId,x:e.clientX,y:e.clientY,at:performance.now()} : null;
    state.tween = null;
  });
  canvas.addEventListener('pointermove', e => {
    if (tap?.id !== e.pointerId) return;
    const tolerance = e.pointerType === 'mouse' ? 6 : 11;
    if (Math.hypot(e.clientX-tap.x,e.clientY-tap.y) > tolerance) tap = null;
  });
  canvas.addEventListener('pointerup', e => {
    pressed.delete(e.pointerId);
    if (tap?.id !== e.pointerId) return;
    const elapsed = performance.now() - tap.at;
    tap = null;
    if (elapsed < 850) pickAt(e.clientX,e.clientY);
  });
  function cancelPointer(e) {
    pressed.delete(e.pointerId);
    if (tap?.id === e.pointerId) tap = null;
  }
  canvas.addEventListener('pointercancel',cancelPointer);
  canvas.addEventListener('lostpointercapture',cancelPointer);
  controls.addEventListener('start', () => { state.tween = null; });
  // 键盘
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (state.pickingRouteSide) { setPinPicking(null); setDrawerOpen(true); }
      else if (ui.modal.classList.contains('open')) closeModal();
      else if (ui.drawer.classList.contains('open')) { setDrawerOpen(false); ui.btnList.focus(); }
      else clearSelection();
    }
  });
  // 尺寸变化
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(onResize, 260));
  window.addEventListener('hashchange', () => { applyDeepLink(); });
  // 页面隐藏时暂停计时
  document.addEventListener('visibilitychange', () => { lastTime = 0; syncWakeLock(); });
}

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, state.pixelCap || (isMobile ? 1.15 : 2)));
  renderer.setSize(w, h);
  if (state.walkingRoute) {
    const size=60*Math.tan(deg(camera.fov)/2)/Math.max(280,h);
    for (const mesh of state.walkingRoute.children) if (mesh.isSprite) mesh.scale.setScalar(size);
    if (!ui.routeStatus.hidden) frameGuide();
  }
}

function cacheUI() {
  ui.infoPanel = $('#infoPanel');
  ui.infoTag = $('#infoTag');
  ui.infoName = $('#infoName');
  ui.infoMeta = $('#infoMeta');
  ui.infoDesc = $('#infoDesc');
  ui.infoTags = $('#infoTags');
  ui.drawer = $('#drawer');
  ui.drawerList = $('#drawerList');
  ui.catChips = $('#catChips');
  ui.placeQuery = $('#placeQuery');
  ui.placeSearch = $('#placeSearch');
  ui.btnPlaces = $('#btnPlaces');
  ui.btnRoute = $('#btnRoute');
  ui.routeForm = $('#routeForm');
  ui.routeStart = $('#routeStart');
  ui.routeEnd = $('#routeEnd');
  ui.routeMessage = $('#routeMessage');
  ui.routeStatus = $('#routeStatus');
  ui.routeSummary = $('#routeSummary');
  ui.btnClearRoute = $('#btnClearRoute');
  ui.btnRouteSteps = $('#btnRouteSteps');
  ui.btnPinStart = $('#btnPinStart');
  ui.btnPinEnd = $('#btnPinEnd');
  ui.btnCancelPin = $('#btnCancelPin');
  ui.routePickBar = $('#routePickBar');
  ui.routePickText = $('#routePickText');
  ui.btnInfoRoute = $('#btnInfoRoute');
  ui.routeSteps = $('#routeSteps');
  ui.routeFirstStep = $('#routeFirstStep');
  ui.hint = $('#hint');
  ui.hintClose = $('#btnHintClose');
  ui.modal = $('#modal');
  ui.btnList = $('#btnList');
  ui.btnHelp = $('#btnHelp');
  ui.btnDrawerClose = $('#btnDrawerClose');
  ui.btnInfoClose = $('#btnInfoClose');
  ui.btnInfoStart = $('#btnInfoStart');
  ui.btnInfoReset = $('#btnInfoReset');
  ui.btnGo = $('#btnGo');
  ui.btnModalClose = $('#btnModalClose');
  ui.campusTabs = $$('.campus-tabs .tab');
  ui.campusLine = $('#campusLine');
  ui.compassNeedle = $('#compassNeedle');
  ui.loading = $('#loading');
  ui.loadingTitle = $('#loadingTitle');
  ui.loadingSub = $('#loadingSub');
  ui.loadingLogo = $('#loadingLogo');
  ui.schoolName = $('#schoolName');
  if (state.debug) {
    ui.debugEl = document.createElement('div');
    ui.debugEl.style.cssText = 'position:fixed;left:12px;top:12px;z-index:99;padding:6px 10px;border-radius:8px;' +
      'background:rgba(0,0,0,.65);color:#8ff;font:12px/1.4 monospace;pointer-events:none';
    document.body.appendChild(ui.debugEl);
  }
}

function init() {
  cacheUI();
  loadLocal();
  state.buildingObjs = {};
  state.flags = [];
  state.lampMats = [];
  state.adapted = false;

  // 标题与加载文案
  if (ui.schoolName) ui.schoolName.textContent = SCHOOL.name || '校园';
  if (ui.loadingTitle) ui.loadingTitle.textContent = SCHOOL.name || '校园';
  if (ui.loadingLogo) ui.loadingLogo.textContent = (SCHOOL.shortName || '校').slice(-1);
  if (ui.loadingSub) ui.loadingSub.textContent = '正在搭建 3D 校园模型…';
  document.title = (SCHOOL.name || '校园') + ' · 可交互 3D 校园';

  // 选中光环
  state.ring = createSelectionRing();
  // 地面与校区
  addBaseGround();
  buildCampus(campusById(state.campusId));
  applyLabels();
  switchCampus(state.campusId, { silent: true, keepCamera: true });
  fitView(false);
  bindEvents();
  updateToolState();
  fillRoutePlaces();
  buildDrawer();
  const deepLinked = applyDeepLink();
  queueRestCampuses();

  // 隐藏加载层
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (ui.loading) ui.loading.classList.add('hide');
    if (!deepLinked) toast('欢迎来到' + (SCHOOL.shortName || '校园') + ' · 点击建筑查看介绍', 3200);
  }));

  // 动画开始
  requestAnimationFrame(animate);
  window.__campus.ready = true;
  window.__campus.selectBuilding = selectBuilding;
  window.__campus.switchCampus = switchCampus;
  window.__campus.fitView = fitView;
  window.__campus.doAction = doAction;
  window.__campus.toggleNight = toggleNight;
  window.__campus.buildings = ALL_BUILDINGS;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

})();
