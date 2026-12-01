/* PoE2 BD 规划器 v0.7 — 分阶段天赋 / 独立技能方案 + 武器组 + 官方 .build 导入导出 (官方字符串ID双向映射) */
'use strict';

let TREE = null, GEMS = null, IDMAP = null, IDREV = {};
/* IDMAP: 官方/Maxroll .build 字符串ID (如 spells18) → 树数字节点ID, 来自游戏内 passives_default 映射 */

/* ---------- 常量 ---------- */
const SVG_NS = 'http://www.w3.org/2000/svg';
const WS_COLOR = { 0: '#ffd257', 1: '#e0342c', 2: '#2fa53f' };  // 普通(金黄发光路径)/武器①红/武器②绿, 与游戏内一致
/* 已分配路径发光效果 (游戏内同款): 主线条 + 两层柔光 */
function glowFilter(hex) { return `drop-shadow(0 0 7px ${hex}b8) drop-shadow(0 0 2px ${hex})`; }
const WS_NAME = { 1: '武器组①', 2: '武器组②' };
const WS_POOL = 24;          // 武器组点数上限 (专精之书)
const ASC_POOL = 8;          // 升华点数
const ASC_COLOR = '#16a085';
const SIZE = { keystone: 170, notable: 132, normal: 86, mastery: 132, ascN: 132, ascNor: 100, jewel: 118, start: 60 };
const SAVE_KEY = 'poe2plan_v5';

/* 阶段默认结构 (0.5.5 战役); asc = 本阶段升华加点快照 (随阶段独立) */
function defaultStages() {
  /* 1.0 六章战役: A2 进图17 / A3 34 / A4 45 / A5(奥瑞亚) 54 / A6(阿兹莫里) 60, A6 ≤ 65 = 异界 T1; 终局 66 起 */
  return [
    { name: '第一章', min: 1, max: 16, pts: 17, nodes: [], asc: [], mc: {} },
    { name: '第二章', min: 17, max: 33, pts: 17, nodes: [], asc: [], mc: {} },
    { name: '第三章', min: 34, max: 44, pts: 12, nodes: [], asc: [], mc: {} },
    { name: '第四章', min: 45, max: 53, pts: 12, nodes: [], asc: [], mc: {} },
    { name: '第五章', min: 54, max: 59, pts: 8, nodes: [], asc: [], mc: {} },
    { name: '第六章', min: 60, max: 65, pts: 8, nodes: [], asc: [], mc: {} },
    { name: '终局', min: 66, max: 100, pts: 41, nodes: [], asc: [], mc: {} },
  ];
}
/* 技能方案与天赋阶段完全独立, 各自维护等级区间 */
function defaultSkillPlans() {
  /* 1.0 六章战役: A2 进图17 / A3 34 / A4 45 / A5(奥瑞亚) 54 / A6(阿兹莫里) 60, A6 ≤ 65 = 异界 T1; 终局 66 起 */
  return [
    { name: '第一章', min: 1, max: 16, gems: [] },
    { name: '第二章', min: 17, max: 33, gems: [] },
    { name: '第三章', min: 34, max: 44, gems: [] },
    { name: '第四章', min: 45, max: 53, gems: [] },
    { name: '第五章', min: 54, max: 59, gems: [] },
    { name: '第六章', min: 60, max: 65, gems: [] },
    { name: '终局', min: 66, max: 100, gems: [] },
  ];
}
/* 等级区间归一化 + 后续阶段自动衔接 (min = 上一阶段 max + 1) */
function normalizeRanges(list, fromIdx) {
  for (let i = Math.max(0, fromIdx); i < list.length; i++) {
    const it = list[i];
    it.min = clamp(Math.round(it.min) || 1, 1, 100);
    it.max = clamp(Math.round(it.max) || it.min, it.min, 100);
    if (i > 0) {
      const prev = list[i - 1];
      it.min = clamp(prev.max + 1, 1, 100);
      if (it.max < it.min) it.max = it.min;
    }
  }
}

/* ---------- 状态 ---------- */
let S = null;
function freshState() {
  return {
    classIdx: 6, ascId: '',
    stages: defaultStages(),
    activeStage: 0,
    skillPlans: defaultSkillPlans(),
    activeSkillPlan: 0,
    labelsOn: true,
    viewMode: 'stage',   // 'stage' = 当前阶段累计视图 | 'cum' = 全部
    allocMode: 0,        // 0=普通 1=武器① 2=武器②
    name: '我的流派', desc: '',
    skillsHidden: false,
    jewels: {},          // pid -> {t:'lost'|'muta'|'dark', s:sizeIdx} 已分配珠宝孔插入的珠宝
    fnOn: false,         // 无根之源范围圈总开关
    gearSchemes: defaultGearSchemes(),   // 装备方案: [{name,min,max,slots:{Helm1:'词条笔记…'}}]
    gearActive: 0,
    lang: 'sc',          // 'sc'=简体 | 'tc'=繁体 (技能/天赋/物品名, poe2db /tw 权威)
  };
}

/* ---------- 装备方案 (官方 BuildInventorySlot 字段) ---------- */
/* inventory_id 合法值来自游戏 Inventories 表: Weapon1/Offhand1/Weapon2/Offhand2/Helm1/BodyArmour1/Gloves1/Boots1/Amulet1/Ring1/Ring2/Belt1 */
const GEAR_SLOTS = [
  ['Weapon1', '武器 Ⅰ'], ['Offhand1', '副手 Ⅰ'], ['Weapon2', '武器 Ⅱ'], ['Offhand2', '副手 Ⅱ'],
  ['Helm1', '头盔'], ['BodyArmour1', '胸甲'], ['Gloves1', '手套'], ['Boots1', '鞋子'],
  ['Amulet1', '项链'], ['Ring1', '戒指 Ⅰ'], ['Ring2', '戒指 Ⅱ'], ['Belt1', '腰带'],
];
/* 本地附加槽位: 药剂/咒符 (仅本地笔记与词缀参考, 不参与官方 inventory_slots 导出) */
const LOCAL_SLOTS = [
  ['LifeFlask1', '生命药剂'], ['ManaFlask1', '魔力药剂'],
  ['Charm1', '咒符 Ⅰ'], ['Charm2', '咒符 Ⅱ'], ['Charm3', '咒符 Ⅲ'],
];
const ALL_SLOTS = [...GEAR_SLOTS, ...LOCAL_SLOTS];
function defaultGearSchemes() {
  return [{ name: '装备方案', min: 1, max: 100, slots: {} }];
}

/* ---------- 珠宝范围圈 (官方数值: PoB2 数据挖掘) ---------- */
const JEWEL_DISC = [1000, 1150, 1300, 1500];            // 圆盘半径: 小/中/大/超大
const JEWEL_DISC_NAMES = ['小', '中', '大', '超大'];
const MUTA_RINGS = [[650,950],[800,1100],[950,1250],[1100,1400],[1250,1550],[1400,1700],[1650,1950],[1800,2100]];
const MUTA_NAMES = ['极小', '小', '中小', '中', '中大', '大', '极大', '巨大'];
const JEWEL_TYPES = {
  lost: { label: '💛 失落珠宝', col: '#f0c060', fill: 'rgba(240,192,96,.13)', disc: true },
  muta: { label: '💜 可控变形', col: '#c26df0', fill: 'rgba(194,109,240,.14)', disc: false },
  dark: { label: '💙 力抗黑暗', col: '#6db9f0', fill: 'rgba(109,185,240,.13)', disc: true, fixed: '小盘 (半径1000)' },  // 官方 base radius 1000, 不可调
  fn:   { label: '💚 无根之源', col: '#7ee0a2', fill: 'rgba(126,224,162,.11)', disc: true, fixed: '小盘 (半径1000)', center: 'keystone' },  // 圆心=绑定核心天赋
};
const FN_R = 1000;   // 无根之源: 固定小盘, 圆心在绑定的核心天赋上

/* ---------- 更新自检 ---------- */
const APP_VERSION = '0.9.14';
/* 更新源: jsdelivr CDN 国内可达优先, raw.githubusercontent 兜底 */
const UPD_SOURCES = [
  'https://cdn.jsdelivr.net/gh/hglim-aaa/PoE2BDPlanner@main/version.json',
  'https://raw.githubusercontent.com/hglim-aaa/PoE2BDPlanner/main/version.json',
];
const UPD_REL = 'https://github.com/hglim-aaa/PoE2BDPlanner/releases/latest';
function cmpVer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x - y; }
  return 0;
}
function openExternal(url) {
  const pwApi = window.pywebview && window.pywebview.api;
  if (pwApi && pwApi.open_url) pwApi.open_url(url);
  else window.open(url, '_blank');
}
async function checkUpdate(manual) {
  const banner = $('updBanner');
  if (!banner) return;
  let info = null;
  for (const u of UPD_SOURCES) {
    try {
      const r = await fetch(u + '?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) { info = await r.json(); break; }
    } catch (e) { /* 源不可达 → 尝试下一个 */ }
  }
  if (info && info.version && cmpVer(info.version, APP_VERSION) > 0) {
    $('updText').innerHTML = `⬆ 发现新版本 <b>v${esc(info.version)}</b> <span style="color:#6b768f">(当前 v${APP_VERSION})</span>`;
    $('updGo').onclick = () => openExternal(info.url || UPD_REL);
    banner.hidden = false;
    if (manual) toast(`发现新版本 v${info.version}`);
  } else {
    banner.hidden = true;
    if (manual) toast(info ? '已是最新版本' : '无法连接 GitHub，检查更新失败');
  }
}
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {} }
function load() {
  try { const s = localStorage.getItem(SAVE_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}

/* ---------- 工具 ---------- */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function toast(msg, cls) {
  const t = $('toast');
  t.textContent = msg;
  t.className = cls || '';
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 2600);
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/* ---------- 派生 ---------- */
function CLASSES() { return TREE.classes; }
function NODES() { return TREE.nodes; }
function startPid() { return CLASSES()[S.classIdx].start; }
function ascNodes() {
  if (!S.ascId) return [];
  return Object.keys(NODES()).filter(p => NODES()[p].a === S.ascId);
}
function allocatedSet() {
  const set = new Set([startPid()]);
  for (const st of S.stages) {
    for (const p of st.nodes) set.add(p);
    for (const p of Object.keys(st.wset || {})) set.add(p);
    for (const p of (st.asc || [])) set.add(p);
    for (const h of Object.keys(st.mc || {})) if (set.has(h)) set.add(st.mc[h]);   // 二选一已选效果
  }
  const as0 = ascStartPid();
  if (as0) set.add(as0);   // 升华起点自动生效 (连线锚点)
  return set;
}
/* 升华起始节点 (as0): 自动生效, 不可点不占点数 */
function ascStartPid() {
  if (!S.ascId) return null;
  return ascNodes().find(p => NODES()[p].as0) || null;
}
/* 二选一专精节点: mc=选择中枢 (本体占1点), mco=效果选项 (不占点, 同一中枢互斥, 只算1点) */
function MC() {
  if (MC._map) return MC._map;
  const hubOf = {}, optsOf = {};
  for (const [pid, n] of Object.entries(NODES())) {
    if (n.mc) optsOf[pid] = [];
    if (n.mco && n.mcp && NODES()[n.mcp] && NODES()[n.mcp].mc) hubOf[pid] = n.mcp;
  }
  for (const [o, h] of Object.entries(hubOf)) if (optsOf[h]) optsOf[h].push(o);
  MC._map = { hubOf, optsOf };
  return MC._map;
}
function mcHubOf(pid) { return MC().hubOf[pid] || null; }
function mcChosen(st) { if (!st.mc) st.mc = {}; return st.mc; }
/* 阶段升华已分配集合 (含二选一已选效果, 用于渲染点亮) */
function ascCoreSet(st) {
  const s = new Set(st.asc || []);
  const mc = st.mc || {};
  for (const h of Object.keys(mc)) if (s.has(h)) s.add(mc[h]);
  return s;
}
/* 二选一数据清理/迁移: 旧存档把选项当普通点计入 → 转为中枢占1点+效果记录; 清理失效记录 */
function sanitizeMc() {
  for (const st of S.stages) {
    if (!st.asc) st.asc = [];
    const opts = st.asc.filter(p => NODES()[p] && NODES()[p].mco);
    if (opts.length) {
      for (const o of opts) {
        const h = mcHubOf(o);
        if (h) {
          if (!st.asc.includes(h)) st.asc.push(h);
          if (!mcChosen(st)[h]) st.mc[h] = o;
        }
      }
      st.asc = st.asc.filter(p => !NODES()[p] || !NODES()[p].mco);
    }
    if (st.mc) for (const h of Object.keys(st.mc)) {
      const c = st.mc[h];
      if (!st.asc.includes(h) || !NODES()[c] || !NODES()[c].mco || mcHubOf(c) !== h) delete st.mc[h];
    }
  }
}
/* 单个阶段的独立方案: 起点 + 本阶段普通点 + 本阶段武器点 + 本阶段升华点 (各阶段互不依赖) */
function stageAllocSet(idx) {
  const st = S.stages[idx];
  if (!st.wset) st.wset = {};
  if (!st.asc) st.asc = [];
  const set = new Set([startPid()]);
  for (const p of st.nodes) set.add(p);
  for (const p of Object.keys(st.wset)) set.add(p);
  for (const p of st.asc) set.add(p);
  for (const h of Object.keys(st.mc || {})) if (set.has(h)) set.add(st.mc[h]);   // 二选一已选效果
  return set;
}
/* 当前视图的已分配集合: 阶段模式 = 仅当前方案 (从起点独立加点) */
function viewAllocSet() {
  if (S.viewMode === 'cum') return allocatedSet();
  const set = stageAllocSet(S.activeStage);
  const as0 = ascStartPid();
  if (as0) set.add(as0);
  return set;
}
function stageOfNode(pid) {
  for (let i = 0; i < S.stages.length; i++) if (S.stages[i].nodes.includes(pid)) return i;
  return -1;
}
function stageOfWset(pid) {
  for (let i = 0; i < S.stages.length; i++) if (S.stages[i].wset && S.stages[i].wset[pid]) return i;
  return -1;
}
function wsetOf(pid) {
  for (const st of S.stages) if (st.wset && st.wset[pid]) return st.wset[pid];
  return 0;
}
function cumPointsUpTo(idx) {
  // 按去重统计 (导入的快照方案同一节点会出现在多个阶段, 直接累加会重复计数)
  const seen = new Set();
  for (let i = 0; i <= idx; i++) for (const p of S.stages[i].nodes) seen.add(p);
  return seen.size;
}
function availPoints(idx) {
  let c = 0;
  for (let i = 0; i <= idx; i++) c += S.stages[i].pts;
  return c;
}
/* 当前阶段的武器组点用量 (武器点随阶段独立) */
function wsUsed(m) {
  const w = S.stages[S.activeStage].wset || {};
  return Object.values(w).filter(x => x === m).length;
}
function ascUsed() {
  const cur = S.stages[S.activeStage];
  return (cur.asc || []).length;
}

/* 邻接表 */
const ADJ = new Map();
function buildAdj() {
  ADJ.clear();
  for (const e of TREE.edges) {
    if (!ADJ.has(e.a)) ADJ.set(e.a, new Set());
    if (!ADJ.has(e.b)) ADJ.set(e.b, new Set());
    ADJ.get(e.a).add(e.b); ADJ.get(e.b).add(e.a);
  }
}

/* 孤儿剪枝: 每个阶段方案独立保持从起点连通; 升华从升华起点连通 */
function pruneOrphans() {
  const start = startPid();
  let removed = 0;
  for (const st of S.stages) {
    if (!st.wset) st.wset = {};
    // 旧数据清理: 同一节点既是普通点又是武器组点 → 保留武器组分配
    st.nodes = st.nodes.filter(p => !st.wset[p]);
    // 武器组连接规则 (同游戏): 普通点必须相邻 起点/普通点; 武器组点必须相邻 起点/普通点/同组武器点
    // 违规节点迭代剔除 (剔除可能引发级联), 自动修复旧版寻路产生的非法连接
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = st.nodes.length - 1; i >= 0; i--) {
        const p = st.nodes[i];
        if (p === start) continue;
        const ok = [...(ADJ.get(p) || [])].some(nb => nb === start || st.nodes.includes(nb));
        if (!ok) { st.nodes.splice(i, 1); removed++; changed = true; }
      }
      for (const p of Object.keys(st.wset)) {
        const w = st.wset[p];
        const ok = [...(ADJ.get(p) || [])].some(nb => nb === start || st.nodes.includes(nb) || st.wset[nb] === w);
        if (!ok) { delete st.wset[p]; removed++; changed = true; }
      }
    }
    const keep = new Set([start, ...st.nodes, ...Object.keys(st.wset)]);
    const reach = new Set([start]);
    const q = [start];
    while (q.length) {
      const u = q.pop();
      for (const v of (ADJ.get(u) || [])) {
        if (!reach.has(v) && keep.has(v)) { reach.add(v); q.push(v); }
      }
    }
    const before = st.nodes.length + Object.keys(st.wset).length;
    st.nodes = st.nodes.filter(p => reach.has(p));
    for (const p of Object.keys(st.wset)) if (!reach.has(p)) delete st.wset[p];
    removed += before - st.nodes.length - Object.keys(st.wset).length;
  }
  const ascStart = S.ascId ? ascNodes().find(p => NODES()[p].as0) : null;
  if (ascStart) {
    for (const st of S.stages) {
      if (!st.asc || !st.asc.length) continue;
      const keep = new Set([ascStart, ...st.asc]);
      const reach = new Set([ascStart]);
      const q = [ascStart];
      while (q.length) {
        const u = q.pop();
        for (const v of (ADJ.get(u) || [])) {
          if (!reach.has(v) && keep.has(v)) { reach.add(v); q.push(v); }
        }
      }
      const before = st.asc.length;
      st.asc = st.asc.filter(p => reach.has(p));
      if (st.mc) for (const h of Object.keys(st.mc)) if (!st.asc.includes(h)) delete st.mc[h];   // 二选一: 中枢被移除 → 清理效果记录
      removed += before - st.asc.length;
    }
  }
  if (removed) toast(`已移除 ${removed} 个失联节点`);
}

/* ---------- SVG 构树 ---------- */
let view = { k: 0.02, tx: 0, ty: 0 };
const nodeEls = new Map();
const edgeEls = [];
let gWorld = null, gEdges = null, gNodes = null, gLabels = null;
let gAscEdges = null, gAscNodes = null, gAscLabels = null;
let gJewels = null;   // 珠宝范围圈图层 (位于主树节点之上, 升华层之下)
const ascLabelEls = [];
let ascOverlayOffset = null;   // 升华悬浮层当前偏移 {dx,dy}

/* ---------- 视口裁剪 (性能: 只渲染屏幕内元素) ---------- */
const CELL = 1800;
const nodeGrid = new Map();   // "cx,cy" -> [pid,...]
const edgeGrid = new Map();   // "cx,cy" -> [edgeIdx,...]
const allNodeEls = new Map(); // pid -> g 元素 (含珠宝插槽)
let visNodes = new Set(), visEdges = new Set();
let pendingFrame = null;

function gridAdd(map, x0, y0, x1, y1, val) {
  const cx0 = Math.floor(x0 / CELL), cx1 = Math.floor(x1 / CELL);
  const cy0 = Math.floor(y0 / CELL), cy1 = Math.floor(y1 / CELL);
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cy = cy0; cy <= cy1; cy++) {
      const key = cx + ',' + cy;
      let arr = map.get(key);
      if (!arr) { arr = []; map.set(key, arr); }
      arr.push(val);
    }
  }
}

function buildSpatialIndex() {
  nodeGrid.clear(); edgeGrid.clear();
  for (const [pid, n] of Object.entries(NODES())) {
    if (n.a || n.m) continue;   // 升华由悬浮层管理 / 专精点不渲染, 均不参与裁剪
    const r = (nodeEls.get(pid)?.sz || 36) / 2 + 40;
    gridAdd(nodeGrid, n.x - r, n.y - r, n.x + r, n.y + r, pid);
  }
  edgeEls.forEach((e, i) => {
    if (e.asc) return;   // 升华边同上
    const na = NODES()[e.a], nb = NODES()[e.b];
    if (!na || !nb) return;
    let x0 = Math.min(na.x, nb.x), y0 = Math.min(na.y, nb.y);
    let x1 = Math.max(na.x, nb.x), y1 = Math.max(na.y, nb.y);
    if (na.g === nb.g && na.orbit === nb.orbit && na.orbit > 0) {
      // 弧线可能外凸: 把组中心并入包围盒
      const g = TREE.groups[String(na.g)];
      if (g) {
        x0 = Math.min(x0, g.x); y0 = Math.min(y0, g.y);
        x1 = Math.max(x1, g.x); y1 = Math.max(y1, g.y);
      }
    }
    gridAdd(edgeGrid, x0, y0, x1, y1, i);
  });
}

function updateView() {
  if (!gWorld) return;
  gWorld.setAttribute('transform', `translate(${view.tx} ${view.ty}) scale(${view.k})`);
  const rect = $('treeSvg').getBoundingClientRect();
  const wx0 = (0 - view.tx) / view.k, wy0 = (0 - view.ty) / view.k;
  const wx1 = (rect.width - view.tx) / view.k, wy1 = (rect.height - view.ty) / view.k;
  const showLbl = S && S.labelsOn && view.k > 0.35;

  const newNodes = new Set(), newEdges = new Set();
  const cx0 = Math.floor(wx0 / CELL) - 1, cx1 = Math.floor(wx1 / CELL) + 1;
  const cy0 = Math.floor(wy0 / CELL) - 1, cy1 = Math.floor(wy1 / CELL) + 1;
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cy = cy0; cy <= cy1; cy++) {
      const key = cx + ',' + cy;
      const na = nodeGrid.get(key);
      if (na) for (const pid of na) newNodes.add(pid);
      const ea = edgeGrid.get(key);
      if (ea) for (const ei of ea) newEdges.add(ei);
    }
  }
  // 差量切换显示
  for (const pid of visNodes) {
    if (!newNodes.has(pid)) {
      const el = allNodeEls.get(pid);
      if (el) el.style.display = 'none';
      const lb = nodeEls.get(pid)?.label;
      if (lb) lb.style.display = 'none';
    }
  }
  for (const pid of newNodes) {
    if (!visNodes.has(pid)) {
      const el = allNodeEls.get(pid);
      if (el) el.style.display = '';
    }
    const le = nodeEls.get(pid);
    if (le && le.label) le.label.style.display = showLbl ? '' : 'none';
  }
  for (const ei of visEdges) {
    if (!newEdges.has(ei)) edgeEls[ei].el.style.display = 'none';
  }
  for (const ei of newEdges) {
    if (!visEdges.has(ei)) edgeEls[ei].el.style.display = '';
  }
  visNodes = newNodes; visEdges = newEdges;
  refreshStrokeWidths();
  updateAscLabels();
}

/* 线宽随缩放自适应: 世界单位下限 + 屏显像素下限 (游戏内细线风格) */
const EDGE_W = { off: [11, 1.4], on: [20, 2.6] };   // [世界单位下限, 屏显px下限]
const HALO_W = [9, 1.4];
function refreshStrokeWidths() {
  for (const e of edgeEls) {
    if (e.el.style.display === 'none') continue;
    const w = EDGE_W[e.on ? 'on' : 'off'];
    e.el.style.strokeWidth = Math.max(w[0], w[1] / view.k);
  }
  for (const el of nodeEls.values()) {
    if (el.g.style.display === 'none') continue;
    if (el.halo && el.halo.style.display !== 'none' && el.halo.style.fill === 'none') {
      el.halo.setAttribute('stroke-width', Math.max(HALO_W[0], HALO_W[1] / view.k));
    }
  }
}

function requestUpdate() {
  if (pendingFrame) return;
  pendingFrame = requestAnimationFrame(() => { pendingFrame = null; updateView(); });
}

function edgePath(a, b) {
  const na = NODES()[a], nb = NODES()[b];
  const g = TREE.groups['g' + na.g] || TREE.groups[String(na.g)];
  if (g && na.g === nb.g && na.orbit === nb.orbit && na.orbit > 0) {
    const cx = g.x, cy = g.y;
    const r1 = Math.hypot(na.x - cx, na.y - cy), r2 = Math.hypot(nb.x - cx, nb.y - cy);
    const r = (r1 + r2) / 2;
    const cross = (na.x - cx) * (nb.y - cy) - (na.y - cy) * (nb.x - cx);
    const sweep = cross > 0 ? 1 : 0;
    return `M ${na.x} ${na.y} A ${r} ${r} 0 0 ${sweep} ${nb.x} ${nb.y}`;
  }
  return `M ${na.x} ${na.y} L ${nb.x} ${nb.y}`;
}

function nodeSize(n) {
  if (n.cs) return SIZE.start;
  if (n.a) return n.nt ? SIZE.ascN : SIZE.ascNor;
  if (n.k) return SIZE.keystone;
  if (n.j) return SIZE.jewel;
  if (n.nt) return SIZE.notable;
  if (n.m) return SIZE.mastery;
  return SIZE.normal;
}

/* ---------- 珠宝范围圈: 交互与渲染 ---------- */
function jewelAllocated(pid) {
  // 珠宝孔在任一阶段被分配即可插珠宝 (与游戏一致: 分配孔位后才能镶)
  if (allocatedSet().has(pid)) return true;
  return false;
}

/* ---------- 珠宝孔右键菜单: 分层 (添加珠宝 → 传奇/失落/稀有 → 子级选择) ---------- */
let jmState = { pid: null, level: 'root', uq: null };   // root | uniques | lost | branches | muta
function jwEnsure(pid) { return S.jewels[pid] || (S.jewels[pid] = { t: '', s: 0 }); }
function uqInfo(slug) { return (JEWELS && JEWELS.uniques_info) ? JEWELS.uniques_info[slug] : null; }
function uqRadius(slug) { const u = uqInfo(slug); return u && u.radius ? u.radius : null; }
function uqName(slug, tc) {
  if (!JEWELS) return slug;
  if (slug === 'From_Nothing') { const fn = JEWELS.from_nothing || {}; return (tc && fn.ntw) ? fn.ntw : (fn.n || slug); }
  const u = JEWELS.uniques.find(x => x.s === slug);
  return u ? ((tc && u.ntw) ? u.ntw : u.n) : slug;
}
function uqPool(slug) {
  const u = uqInfo(slug);
  if (u && u.upools) { const k = Object.keys(u.upools)[0]; if (k) return u.upools[k]; }
  return null;
}
function fmtMod(row, tc) {
  const arr = (tc && row.d_tw) ? row.d_tw : (row.d || []);
  return arr.join(' / ');
}
function affText(a, tc) {   // a={src, i} → 词缀全文
  if (!JEWELS) return '';
  let row = null;
  if (a.src === 'mods') row = JEWELS.mods && JEWELS.mods[a.i];
  else if (a.src === 'lost_mods') row = JEWELS.lost_mods && JEWELS.lost_mods[a.i];
  else if (a.src && a.src.startsWith('lost_')) {   // 失落珠宝基底专属池
    const lb = (JEWELS.lost_bases || []).find(x => x.key === a.src.slice(5));
    row = lb && lb.rows[a.i];
  }
  else { const rows = uqPool(a.src); row = rows && rows[a.i]; }
  return row ? fmtMod(row, tc) : '';
}
function lostSizeIdx(jw) {   // 失落珠宝: 范围由所选「范围升级」词缀推导 (1000 / +150中 / +300大 / +500超大)
  let rad = 0;
  const lb = (JEWELS.lost_bases || []).find(x => x.key === jw.base);
  for (const a of (jw.affs || [])) {
    if (!lb || a.src !== 'lost_' + jw.base) continue;
    const row = lb.rows[a.i];
    if (row && row.rad > rad) rad = row.rad;
  }
  return rad >= 500 ? 3 : rad >= 300 ? 2 : rad >= 150 ? 1 : 0;   // JEWEL_DISC 下标: 小/中/大/超大
}
function branchOf(slug, key, tc) {
  const u = uqInfo(slug);
  const b = u && u.branches && u.branches.find(x => x.key === key);
  return b ? ((tc && b.ntw) ? b.ntw : b.n) : key;
}

function openJewelMenu(pid, ev) {
  if (!jewelAllocated(pid)) { toast('先给珠宝孔分配点数，才能插入珠宝', 'err'); return; }
  jmState = { pid, level: 'root', uq: null };
  renderJewelMenu();
  const menu = $('jewelMenu');
  menu.hidden = false;
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  const px = Math.min(ev.clientX, window.innerWidth - mw - 12);
  const py = Math.min(ev.clientY, window.innerHeight - mh - 12);
  menu.style.left = Math.max(8, px) + 'px';
  menu.style.top = Math.max(8, py) + 'px';
}
function renderJewelMenu() {
  const menu = $('jewelMenu');
  menu.innerHTML = '';
  const pid = jmState.pid, level = jmState.level;
  const tc = S.lang === 'tc';
  const cur = S.jewels[pid];
  const addBtn = (text, cls, fn) => {
    const b = document.createElement('button');
    b.textContent = text;
    if (cls) b.className = cls;
    b.addEventListener('click', () => { fn(); });
    menu.appendChild(b);
  };
  const addHead = t => {
    const h = document.createElement('button');
    h.className = 'jm-head';
    h.textContent = t;
    menu.appendChild(h);
  };
  const back = lv => addBtn('‹ 返回', '', () => { jmState.level = lv; renderJewelMenu(); });
  const pickAndClose = msg => { rebuildJewels(); save(); closeJewelMenu(); if (msg) toast(msg); };

  if (level === 'root') {
    addHead('珠宝孔 ' + pid + ' — 添加珠宝');
    addBtn('💎 传奇珠宝' + (cur && cur.uq ? ' ✓' : ''), cur && cur.uq ? 'jm-on' : '', async () => {
      if (!await ensureJewels()) { toast('珠宝数据加载失败 (data/jewels_cn.js 缺失)', 'err'); return; }
      jmState.level = 'uniques'; renderJewelMenu();
    });
    addBtn('🔑 失落珠宝' + (cur && cur.t === 'lost' ? ' ✓' : ''), cur && cur.t === 'lost' ? 'jm-on' : '', async () => {
      if (!await ensureJewels()) { toast('珠宝数据加载失败 (data/jewels_cn.js 缺失)', 'err'); return; }
      jmState.level = 'lost'; renderJewelMenu();
    });
    addBtn('⭐ 稀有珠宝' + (cur && !cur.t && !cur.uq && cur.affs && cur.affs.length ? ' ✓' : ''), '', async () => {
      if (!await ensureJewels()) { toast('珠宝数据加载失败 (data/jewels_cn.js 缺失)', 'err'); return; }
      const jw = jwEnsure(pid);
      delete jw.uq; delete jw.uqv; delete jw.fnk; jw.t = ''; jw.affs = [];   // 稀有珠宝: 无范围圈, 重选词缀
      closeJewelMenu();
      openJewelPool(pid, 'mods');
    });
    addBtn('✏️ 自由备注…' + (cur && cur.note ? ' ✓' : ''), cur && cur.note ? 'jm-on' : '', () => { closeJewelMenu(); openJewelNote(pid); });
    if (cur) addBtn('✕ 移除珠宝', 'jm-remove', () => {
      delete S.jewels[pid];
      pickAndClose('已移除珠宝');
    });
  }
  else if (level === 'uniques') {
    addHead('传奇珠宝 — 选择');
    back('root');
    for (const u of JEWELS.uniques) {
      const nm = (tc && u.ntw) ? u.ntw : u.n;
      const on = cur && cur.uq === u.s;
      addBtn(`${nm} · ${u.tl || ''}${on ? ' ✓' : ''}`, on ? 'jm-on' : '', () => pickUnique(pid, u));
    }
    const fn = JEWELS.from_nothing || {};
    const fnm = (tc && fn.ntw) ? fn.ntw : (fn.n || '无根之源');
    const onF = cur && cur.uq === 'From_Nothing';
    addBtn(`💚 ${fnm} · 宝钻${onF ? ' ✓' : ''}`, onF ? 'jm-on' : '', async () => {
      if (!await ensureJewels()) { toast('珠宝数据加载失败', 'err'); return; }
      const jw = jwEnsure(pid);
      jw.uq = 'From_Nothing'; jw.t = 'fn'; jw.s = 0;
      delete jw.uqv; jw.affs = [];
      closeJewelMenu();
      openJewelKs(pid);
    });
  }
  else if (level === 'branches') {
    const slug = jmState.uq;
    const info = uqInfo(slug);
    addHead(`传奇珠宝: ${uqName(slug, tc)} — 选择分支`);
    back('uniques');
    let grp = '';
    for (const b of (info && info.branches) || []) {
      if (b.grp !== grp) { grp = b.grp; addHead(grp); }
      const on = cur && cur.uq === slug && cur.uqv === b.key;
      addBtn(`${b.key}: ${(tc && b.ntw) ? b.ntw : b.n}${on ? ' ✓' : ''}`, on ? 'jm-on' : '', () => {
        const jw = jwEnsure(pid);
        jw.uq = slug; jw.uqv = b.key;
        delete jw.fnk; jw.affs = []; jw.t = ''; jw.s = 0;
        pickAndClose(`已插入: ${uqName(slug, tc)} · ${branchOf(slug, b.key, tc)} (半径${uqRadius(slug)}圈)`);
      });
    }
  }
  else if (level === 'muta') {
    addHead('可控变形 — 选择环带');
    back('uniques');
    MUTA_RINGS.forEach(([ri, ro], i) => {
      const on = cur && cur.t === 'muta' && cur.s === i;
      addBtn(`　${MUTA_NAMES[i]}环带 ${ri}–${ro}${on ? ' ✓' : ''}`, on ? 'jm-on' : '', () => {
        const jw = jwEnsure(pid);
        jw.t = 'muta'; jw.s = i; delete jw.uqv;
        pickAndClose(`已插入可控变形：${MUTA_NAMES[i]}环带 (${ri}–${ro})，内圈无效`);
      });
    });
  }
  else if (level === 'lost') {
    addHead('失落珠宝 — 选择基底');
    back('root');
    for (const lb of (JEWELS.lost_bases || [])) {
      const nm = (tc && lb.ntw) ? lb.ntw : lb.n;
      const on = cur && cur.t === 'lost' && cur.base === lb.key;
      addBtn(`${nm} · ${lb.rows.length}条词缀${on ? ' ✓' : ''}`, on ? 'jm-on' : '', () => {
        const jw = jwEnsure(pid);
        jw.t = 'lost'; jw.s = 0; jw.base = lb.key; jw.affs = [];
        delete jw.uq; delete jw.uqv; delete jw.fnk;
        closeJewelMenu();
        openJewelPool(pid, 'lost_' + lb.key);   // 该基底专属词缀池
      });
    }
  }
  menu.hidden = false;
}
async function pickUnique(pid, u) {
  if (!await ensureJewels()) { toast('珠宝数据加载失败 (data/jewels_cn.js 缺失)', 'err'); return; }
  const jw = jwEnsure(pid);
  if (jw.uq !== u.s) { jw.uq = u.s; delete jw.uqv; delete jw.fnk; jw.affs = []; jw.t = ''; jw.s = 0; }
  if (u.s === 'Heroic_Tragedy' || u.s === 'Undying_Hate') { jmState.level = 'branches'; jmState.uq = u.s; renderJewelMenu(); return; }
  if (u.s === 'Controlled_Metamorphosis') { jw.t = 'muta'; jmState.level = 'muta'; renderJewelMenu(); return; }
  if (u.s === 'Against_the_Darkness') { jw.t = 'dark'; jw.s = 0; rebuildJewels(); save(); closeJewelMenu(); openJewelPool(pid, 'Against_the_Darkness'); return; }
  if (u.s === 'Heart_of_the_Well') { rebuildJewels(); save(); closeJewelMenu(); openJewelPool(pid, 'Heart_of_the_Well'); return; }
  if (u.s === 'Flesh_Crucible') { rebuildJewels(); save(); closeJewelMenu(); openJewelPool(pid, 'Flesh_Crucible'); return; }
  rebuildJewels(); save(); closeJewelMenu();
  toast(`已插入传奇珠宝: ${uqName(u.s, S.lang === 'tc')}${uqRadius(u.s) ? ` (半径${uqRadius(u.s)}圈)` : ''}`);
}
function closeJewelMenu() { $('jewelMenu').hidden = true; }

/* ---------- 珠宝规划弹窗: 词缀池多选 / 无根之源核心选择 / 自由备注 (导出 additional_text, 游戏内悬停可见) ---------- */
let jwn = { pid: null, mode: null, src: null, gen: null };   // mode: 'note' | 'pool' | 'ks'; gen: null|'前缀'|'后缀'
async function openJewelNote(pid) {
  if (!await ensureJewels()) { toast('珠宝数据加载失败 (data/jewels_cn.js 缺失)', 'err'); return; }
  jwn = { pid, mode: 'note', src: null, gen: null };
  $('jwnTitle').textContent = `珠宝孔 ${pid} — 自由备注`;
  $('jwnSearch').value = '';
  $('jwnSearch').style.display = 'none';
  $('jwnNoteTxt').value = (S.jewels[pid] && S.jewels[pid].note) || '';
  renderJwnList('');
  $('jewelNoteDlg').hidden = false;
  $('jwnNoteTxt').focus();
}
async function openJewelPool(pid, src) {   // src: 'mods' | 'lost_<key>' | 传奇slug
  if (!await ensureJewels()) { toast('珠宝数据加载失败 (data/jewels_cn.js 缺失)', 'err'); return; }
  jwn = { pid, mode: 'pool', src, gen: null };
  const tc = S.lang === 'tc';
  let srcName;
  if (src === 'mods') srcName = '珠宝词缀';
  else if (src.startsWith('lost_')) {
    const lb = (JEWELS.lost_bases || []).find(x => x.key === src.slice(5)) || { n: src };
    srcName = (tc && lb.ntw) ? lb.ntw : lb.n;
  }
  else srcName = uqName(src, tc);
  $('jwnTitle').textContent = `珠宝孔 ${pid} — ${srcName}词缀选择`;
  $('jwnSearch').value = '';
  $('jwnSearch').style.display = '';
  $('jwnNoteTxt').value = (S.jewels[pid] && S.jewels[pid].note) || '';
  renderJwnList('');
  $('jewelNoteDlg').hidden = false;
  $('jwnSearch').focus();
}
async function openJewelKs(pid) {   // 无根之源: 选绑定的核心天赋
  jwn = { pid, mode: 'ks', src: null, gen: null };
  $('jwnTitle').textContent = `珠宝孔 ${pid} — 无根之源: 选择核心天赋`;
  $('jwnSearch').value = '';
  $('jwnSearch').style.display = '';
  $('jwnNoteTxt').value = (S.jewels[pid] && S.jewels[pid].note) || '';
  renderJwnList('');
  $('jewelNoteDlg').hidden = false;
  $('jwnSearch').focus();
}
function renderJwnList(kw) {
  const el = $('jwnUqList');
  el.innerHTML = '';
  $('jwnGens').style.display = 'none'; $('jwnGens').innerHTML = '';   // 词缀池分支再按需显示
  if (!JEWELS) return;
  const tc = S.lang === 'tc';
  const k = (kw || '').trim().toLowerCase();
  const cur = S.jewels[jwn.pid] || {};
  if (jwn.mode === 'note') { el.style.display = 'none'; return; }
  el.style.display = '';
  if (jwn.mode === 'pool') {
    let rows;
    if (jwn.src === 'mods') rows = JEWELS.mods || [];
    else if (jwn.src.startsWith('lost_')) {
      const lb = (JEWELS.lost_bases || []).find(x => x.key === jwn.src.slice(5));
      rows = (lb && lb.rows) || [];
    }
    else rows = uqPool(jwn.src) || [];
    const affs = cur.affs || [];
    const hit = (r) => {
      if (!k) return true;
      const texts = [(r.d || []).join(' '), (r.d_tw || []).join(' '), r.n || ''].join(' ').toLowerCase();
      return texts.includes(k);
    };
    // 前/后缀过滤按钮 (与装备词缀面板一致): 池内同时存在前缀和后缀时才显示
    const gensBar = $('jwnGens');
    const gensPresent = new Set();
    rows.forEach(r => { if (r.ps) gensPresent.add(r.ps); });
    if (jwn.gen && !gensPresent.has(jwn.gen)) jwn.gen = null;
    if (gensPresent.size >= 2) {
      gensBar.style.display = '';
      gensBar.innerHTML = ['全部', '前缀', '后缀']
        .filter(g => g === '全部' || gensPresent.has(g))
        .map(g => {
          const label = (tc && g === '前缀') ? '前綴' : (tc && g === '后缀') ? '後綴' : g;
          return `<span class="pm-mod-kind${(jwn.gen || null) === (g === '全部' ? null : g) ? ' on' : ''}" data-g="${g}">${label}</span>`;
        }).join('');
      gensBar.querySelectorAll('.pm-mod-kind').forEach(el => {
        el.addEventListener('click', () => {
          const g = el.dataset.g;
          jwn.gen = (g === '全部' || jwn.gen === g) ? null : g;
          renderJwnList($('jwnSearch').value);
        });
      });
    } else gensBar.style.display = 'none', gensBar.innerHTML = '';
    // 按前缀/后缀分组显示 (affs 存原数组下标 i, 分组只影响渲染)
    const psLabel = ps => {
      if (ps === '前缀') return tc ? '前綴 · Prefix' : '前缀 · Prefix';
      if (ps === '后缀') return tc ? '後綴 · Suffix' : '后缀 · Suffix';
      return ps || '';
    };
    let lastPs = null;
    rows.forEach((r, i) => {
      if (!hit(r)) return;
      if (jwn.gen && (r.ps || '') !== jwn.gen) return;
      if ((r.ps || '') !== lastPs) {
        lastPs = r.ps || '';
        if (lastPs) {
          const gh = document.createElement('div');
          gh.className = 'jwn-grp';
          gh.textContent = psLabel(lastPs);
          el.appendChild(gh);
        }
      }
      const on = affs.some(a => a.src === jwn.src && a.i === i);
      const row = document.createElement('div');
      row.className = 'jwn-uq' + (on ? ' jwn-on' : '');
      row.innerHTML = `<div class="jwn-uq-mods">${esc(fmtMod(r, tc))}</div>`;
      row.addEventListener('click', () => {
        const jw = jwEnsure(jwn.pid);
        jw.affs = jw.affs || [];
        const ai = jw.affs.findIndex(a => a.src === jwn.src && a.i === i);
        if (ai >= 0) jw.affs.splice(ai, 1);
        else jw.affs.push({ src: jwn.src, i });
        renderJwnList($('jwnSearch').value);
      });
      el.appendChild(row);
    });
  } else if (jwn.mode === 'ks') {
    for (const [kpid, n] of Object.entries(NODES())) {
      if (!n.k) continue;
      if (k && !(n.n || '').toLowerCase().includes(k)) continue;
      const on = cur.fnk === kpid;
      const row = document.createElement('div');
      row.className = 'jwn-uq' + (on ? ' jwn-on' : '');
      row.innerHTML = `<div><span class="jwn-uq-name">${esc(n.n)}</span></div>`;
      row.addEventListener('click', () => {
        const jw = jwEnsure(jwn.pid);
        if (jw.fnk === kpid) delete jw.fnk;
        else jw.fnk = kpid;
        rebuildJewels(); save();
        renderJwnList($('jwnSearch').value);
      });
      el.appendChild(row);
    }
  }
  if (!el.children.length) el.innerHTML = '<div class="pm-mod-empty">无匹配项</div>';
}
$('jwnSearch').addEventListener('input', () => renderJwnList($('jwnSearch').value));
$('jwnClose').addEventListener('click', () => { $('jewelNoteDlg').hidden = true; jwn = { pid: null, mode: null, src: null, gen: null }; });
$('jewelNoteDlg').addEventListener('click', ev => { if (ev.target === $('jewelNoteDlg')) { $('jewelNoteDlg').hidden = true; jwn = { pid: null, mode: null, src: null, gen: null }; } });
$('jwnClearUq').addEventListener('click', () => {
  if (jwn.pid && S.jewels[jwn.pid] && jwn.mode === 'pool') {
    S.jewels[jwn.pid].affs = [];
    renderJwnList($('jwnSearch').value);
  }
});
$('jwnSave').addEventListener('click', () => {
  if (!jwn.pid) return;
  const jw = S.jewels[jwn.pid] || (S.jewels[jwn.pid] = { t: '', s: 0 });
  const note = $('jwnNoteTxt').value.trim();
  if (note) jw.note = note; else delete jw.note;
  if (jw.affs && !jw.affs.length) delete jw.affs;
  const empty = !jw.t && !jw.uq && !jw.note && !(jw.affs && jw.affs.length);
  if (empty) delete S.jewels[jwn.pid];   // 全空 → 不留占位
  $('jewelNoteDlg').hidden = true; jwn = { pid: null, mode: null, src: null, gen: null };
  rebuildJewels(); save();
  toast(empty ? '已清空珠宝规划' : '珠宝规划已保存，导出后游戏内悬停可见');
});

/* 点外部关闭珠宝菜单: 用 mousedown 而非 click —— 子级按钮点击会同步重渲染 innerHTML,
   导致按钮脱离 DOM, click 冒泡到 document 时 closest('#jewelMenu') 失效误关菜单 (v0.9.13 bug) */
function outsideJewelMenu(ev) {
  if (!ev.target || ev.target.isConnected === false) return;   // 重渲染后残留的旧事件目标, 不误关
  if (!ev.target.closest || !ev.target.closest('#jewelMenu')) closeJewelMenu();
}
document.addEventListener('mousedown', outsideJewelMenu);
document.addEventListener('contextmenu', outsideJewelMenu);

function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  return el;
}

function rebuildJewels() {
  if (!gJewels) return;
  gJewels.innerHTML = '';
  const alloc = allocatedSet();
  // 无根之源: 全部核心天赋为圆心的固定小盘 (珠宝可插任意孔, 圈以所选核心天赋为中心)
  if (S.fnOn) {
    for (const [pid, n] of Object.entries(NODES())) {
      if (!n.k) continue;
      gJewels.appendChild(svgEl('circle', {
        cx: n.x, cy: n.y, r: FN_R, fill: 'rgba(53,184,164,.10)',
        stroke: '#35b8a4', 'stroke-opacity': .45,
        'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-dasharray': '10 8',
      }));
    }
  }
  for (const [pid, jw] of Object.entries(S.jewels || {})) {
    const n = NODES()[pid];
    if (!n || !alloc.has(pid)) continue;   // 孔位已退点 → 圈不显示
    if (jw.t === 'fn') {   // 无根之源: 圆心在绑定的核心天赋上
      const kn = jw.fnk && NODES()[jw.fnk];
      if (kn) gJewels.appendChild(svgEl('circle', {
        cx: kn.x, cy: kn.y, r: FN_R, fill: 'rgba(126,224,162,.11)',
        stroke: '#7ee0a2', 'stroke-opacity': .6,
        'stroke-width': 2.5, 'vector-effect': 'non-scaling-stroke',
      }));
      continue;
    }
    const def = JEWEL_TYPES[jw.t];
    if (def) {
      if (def.disc) {
        const idx = (jw.t === 'lost' && JEWELS) ? lostSizeIdx(jw) : clamp(jw.s, 0, JEWEL_DISC.length - 1);
        const r = def.fixed ? JEWEL_DISC[0] : JEWEL_DISC[idx];
        gJewels.appendChild(svgEl('circle', {
          cx: n.x, cy: n.y, r, fill: def.fill, stroke: def.col, 'stroke-opacity': .6,
          'stroke-width': 2.5, 'vector-effect': 'non-scaling-stroke',
        }));
      } else {
        const [ri, ro] = MUTA_RINGS[clamp(jw.s, 0, MUTA_RINGS.length - 1)];
        // 环带: 内外双圈 evenodd 填充 (内圈死区)
        const d = `M ${n.x - ro} ${n.y} A ${ro} ${ro} 0 1 0 ${n.x + ro} ${n.y} A ${ro} ${ro} 0 1 0 ${n.x - ro} ${n.y} Z ` +
          `M ${n.x - ri} ${n.y} A ${ri} ${ri} 0 1 1 ${n.x + ri} ${n.y} A ${ri} ${ri} 0 1 1 ${n.x - ri} ${n.y} Z`;
        gJewels.appendChild(svgEl('path', { d, 'fill-rule': 'evenodd', fill: def.fill, stroke: 'none' }));
        gJewels.appendChild(svgEl('circle', { cx: n.x, cy: n.y, r: ro, fill: 'none', stroke: def.col, 'stroke-opacity': .6, 'stroke-width': 2.5, 'vector-effect': 'non-scaling-stroke' }));
        gJewels.appendChild(svgEl('circle', { cx: n.x, cy: n.y, r: ri, fill: 'none', stroke: def.col, 'stroke-opacity': .5, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-dasharray': '8 6' }));
      }
      continue;
    }
    // 传奇珠宝自带半径 (英雄悲歌/不朽之恨 1500 等): 金圈
    const r = jw.uq ? uqRadius(jw.uq) : null;
    if (r) gJewels.appendChild(svgEl('circle', {
      cx: n.x, cy: n.y, r, fill: 'rgba(232,180,90,.12)',
      stroke: '#e8b45a', 'stroke-opacity': .6,
      'stroke-width': 2.5, 'vector-effect': 'non-scaling-stroke',
    }));
  }
}

function buildTreeDom() {
  const svg = $('treeSvg');
  svg.innerHTML = '';
  // 径向渐变: 已分配小节点 = 发光宝珠 (游戏内样式: 亮心 + 暗缘)
  const defs = document.createElementNS(SVG_NS, 'defs');
  const addGrad = (id, stops) => {
    const g = document.createElementNS(SVG_NS, 'radialGradient');
    g.id = id;
    for (const [off, col] of stops) {
      const s = document.createElementNS(SVG_NS, 'stop');
      s.setAttribute('offset', off); s.setAttribute('stop-color', col);
      g.appendChild(s);
    }
    defs.appendChild(g);
  };
  addGrad('gradN0', [['0%', '#fff6d0'], ['42%', '#ffd257'], ['100%', '#8a6414']]);   // 金
  addGrad('gradN1', [['0%', '#ffc4ae'], ['42%', '#e0342c'], ['100%', '#6e150e']]);  // 红
  addGrad('gradN2', [['0%', '#c9f2bd'], ['42%', '#2fa53f'], ['100%', '#12431a']]);  // 绿
  addGrad('gradAsc', [['0%', '#c2f2e4'], ['42%', '#16a085'], ['100%', '#0b4a3e']]); // 升华青
  // 共享圆形裁剪 (objectBoundingBox): 普通节点方形图标 → 圆形宝珠
  const clip = document.createElementNS(SVG_NS, 'clipPath');
  clip.id = 'clipCircle';
  clip.setAttribute('clipPathUnits', 'objectBoundingBox');
  const cc = document.createElementNS(SVG_NS, 'circle');
  cc.setAttribute('cx', 0.5); cc.setAttribute('cy', 0.5); cc.setAttribute('r', 0.5);
  clip.appendChild(cc);
  defs.appendChild(clip);
  svg.appendChild(defs);
  gWorld = document.createElementNS(SVG_NS, 'g');
  svg.appendChild(gWorld);
  // 职业起点背景艺术图 (游戏内同款: 圆盘固定在整棵树几何中心, 半径覆盖到职业起点环 ~1470, 置于最底层)
  const ART_R = 1455;
  const artWrap = document.createElementNS(SVG_NS, 'g');
  artWrap.id = 'classArtWrap';
  const ringOuter = document.createElementNS(SVG_NS, 'circle');
  ringOuter.setAttribute('r', ART_R);
  ringOuter.setAttribute('class', 'art-ring-outer');
  const ringMid = document.createElementNS(SVG_NS, 'circle');
  ringMid.setAttribute('r', ART_R - 8);
  ringMid.setAttribute('class', 'art-ring-mid');
  const ringInner = document.createElementNS(SVG_NS, 'circle');
  ringInner.setAttribute('r', ART_R - 18);
  ringInner.setAttribute('class', 'art-ring-inner');
  artWrap.appendChild(ringOuter); artWrap.appendChild(ringMid); artWrap.appendChild(ringInner);
  // 环上饰结: 24 个小圆均匀分布在盘缘装饰带上 (游戏内样式)
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 - Math.PI / 2;
    const knot = document.createElementNS(SVG_NS, 'circle');
    knot.setAttribute('cx', Math.cos(a) * (ART_R - 9));
    knot.setAttribute('cy', Math.sin(a) * (ART_R - 9));
    knot.setAttribute('r', 15);
    knot.setAttribute('class', 'art-rim-knot');
    artWrap.appendChild(knot);
  }
  const classBg = document.createElementNS(SVG_NS, 'image');
  classBg.id = 'classBg';
  classBg.setAttribute('width', ART_R * 2); classBg.setAttribute('height', ART_R * 2);
  classBg.setAttribute('x', -ART_R); classBg.setAttribute('y', -ART_R);
  artWrap.appendChild(classBg);
  gWorld.appendChild(artWrap);
  gEdges = document.createElementNS(SVG_NS, 'g');
  gNodes = document.createElementNS(SVG_NS, 'g');
  gLabels = document.createElementNS(SVG_NS, 'g');
  // 升华独立图层 (选定升华后平移到主树中心显示, 画在最上层)
  gAscEdges = document.createElementNS(SVG_NS, 'g');
  gAscNodes = document.createElementNS(SVG_NS, 'g');
  gAscLabels = document.createElementNS(SVG_NS, 'g');
  gJewels = document.createElementNS(SVG_NS, 'g');
  gJewels.style.pointerEvents = 'none';
  gWorld.appendChild(gEdges); gWorld.appendChild(gNodes); gWorld.appendChild(gLabels);
  gWorld.appendChild(gJewels);
  gWorld.appendChild(gAscEdges); gWorld.appendChild(gAscNodes); gWorld.appendChild(gAscLabels);
  ascLabelEls.length = 0;

  edgeEls.length = 0;
  for (const e of TREE.edges) {
    const ea = NODES()[e.a], eb = NODES()[e.b];
    if ((ea && ea.m) || (eb && eb.m)) continue;   // 专精点不显示, 相关边也不渲染
    if (!!(ea && ea.a) !== !!(eb && eb.a)) continue;   // 起点↔升华连接边: 升华层独立平移显示, 主视图不画
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', edgePath(e.a, e.b));
    p.setAttribute('class', 'edge');
    p.style.display = 'none';   // 默认隐藏, 视口裁剪/升华图层控制显示
    const isAscEdge = !!(ea && ea.a);
    (isAscEdge ? gAscEdges : gEdges).appendChild(p);
    edgeEls.push({ a: e.a, b: e.b, el: p, asc: isAscEdge });
  }

  nodeEls.clear();
  for (const [pid, n] of Object.entries(NODES())) {
    if (n.m) continue;   // 专精点无法分配, 不渲染
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'node');
    g.dataset.pid = pid;
    g.style.display = 'none';   // 默认隐藏, 视口裁剪控制显示
    allNodeEls.set(pid, g);
    const sz = nodeSize(n);
    if (n.cs || n.as0) {
      // 起点(职业/升华): 游戏内同款小圆点 (无图标/无边框/无标签); 升华起点略小, 嵌在盘缘
      const eff = n.as0 ? 72 : sz;
      const halo = document.createElementNS(SVG_NS, 'circle');
      halo.setAttribute('r', eff / 2 + 9);
      halo.setAttribute('cx', n.x); halo.setAttribute('cy', n.y);
      halo.setAttribute('class', 'halo');
      halo.style.display = 'none';
      g.appendChild(halo);
      const backing = document.createElementNS(SVG_NS, 'circle');
      backing.setAttribute('r', eff / 2 - 4);
      backing.setAttribute('cx', n.x); backing.setAttribute('cy', n.y);
      backing.setAttribute('class', 'backing');
      g.appendChild(backing);
      nodeEls.set(pid, { g, halo, backing, icon: null, frame: null, label: null, meEl: null, sz: eff });
      gNodes.appendChild(g);
      continue;
    }
    if (n.j) {  // 珠宝插槽: 可分配的小圆点 (占天赋点, 游戏内可镶珠宝)
      const halo = document.createElementNS(SVG_NS, 'circle');
      halo.setAttribute('r', 23);
      halo.setAttribute('cx', n.x); halo.setAttribute('cy', n.y);
      halo.setAttribute('class', 'halo');
      halo.style.display = 'none';
      g.appendChild(halo);
      const backing = document.createElementNS(SVG_NS, 'circle');
      backing.setAttribute('r', 14);
      backing.setAttribute('cx', n.x); backing.setAttribute('cy', n.y);
      backing.setAttribute('class', 'backing');
      g.appendChild(backing);
      g.addEventListener('click', () => onNodeClick(pid));
      g.addEventListener('contextmenu', ev => { ev.preventDefault(); ev.stopPropagation(); openJewelMenu(pid, ev); });
      nodeEls.set(pid, { g, halo, backing, icon: null, frame: null, label: null, meEl: null, sz: 36, jewel: true });
    } else {
      const halo = document.createElementNS(SVG_NS, 'circle');
      halo.setAttribute('r', sz / 2 + 9);
      halo.setAttribute('cx', n.x); halo.setAttribute('cy', n.y);
      halo.setAttribute('class', 'halo');
      halo.style.display = 'none';
      g.appendChild(halo);

      let backing = null, icon = null, frame = null;
      const fKey = frameFor(n, 0);
      // 底圆始终独立于 halo (halo 只做状态光环, 二者绝不能复用同一元素)
      backing = document.createElementNS(SVG_NS, 'circle');
      backing.setAttribute('r', fKey ? sz / 2 - 6 : sz / 2 - 4);
      backing.setAttribute('cx', n.x); backing.setAttribute('cy', n.y);
      backing.setAttribute('class', 'backing');
      g.appendChild(backing);
      if (fKey) {
        // 有边框精灵: notable / keystone / 升华
        const isz = fKey.startsWith('Keystone') ? sz * 0.58 : sz * 0.56;
        icon = document.createElementNS(SVG_NS, 'image');
        icon.setAttribute('x', n.x - isz / 2); icon.setAttribute('y', n.y - isz / 2);
        icon.setAttribute('width', isz); icon.setAttribute('height', isz);
        if (n.ic) icon.setAttribute('href', 'assets/icons/' + n.ic + '.png');
        g.appendChild(icon);
        frame = document.createElementNS(SVG_NS, 'image');
        frame.setAttribute('x', n.x - sz / 2); frame.setAttribute('y', n.y - sz / 2);
        frame.setAttribute('width', sz); frame.setAttribute('height', sz);
        g.appendChild(frame);
      } else {
        // 普通/精通式圆点节点: 图标裁成圆形 (宝珠样式), 底圆环露出
        const isz = n.m ? sz * 0.62 : sz * 0.86;
        icon = document.createElementNS(SVG_NS, 'image');
        icon.setAttribute('x', n.x - isz / 2); icon.setAttribute('y', n.y - isz / 2);
        icon.setAttribute('width', isz); icon.setAttribute('height', isz);
        icon.setAttribute('clip-path', 'url(#clipCircle)');
        if (n.ic) icon.setAttribute('href', 'assets/icons/' + n.ic + '.png');
        g.appendChild(icon);
      }
      // 精通节点分配后的特效图
      let meEl = null;
      if (n.m && n.me) {
        meEl = document.createElementNS(SVG_NS, 'image');
        meEl.setAttribute('x', n.x - sz * 0.62); meEl.setAttribute('y', n.y - sz * 0.62);
        meEl.setAttribute('width', sz * 1.24); meEl.setAttribute('height', sz * 1.24);
        meEl.setAttribute('href', 'assets/mastery/' + n.me + '.png');
        meEl.style.display = 'none';
        meEl.style.pointerEvents = 'none';
        g.appendChild(meEl);
      }
      // 名称标签
      let label = null;
      if (n.n && (n.nt || n.k)) {
        label = document.createElementNS(SVG_NS, 'text');
        label.setAttribute('x', n.x); label.setAttribute('y', n.y + sz / 2 + 30);
        label.setAttribute('class', 'nlabel');
        label.style.display = 'none';
        label.textContent = n.n;
        label._pid = pid;
        if (n.a) { gAscLabels.appendChild(label); ascLabelEls.push(label); }
        else gLabels.appendChild(label);
      }
      g.addEventListener('click', () => onNodeClick(pid));
      g.addEventListener('mouseenter', ev => onNodeHover(pid, ev));
      g.addEventListener('mousemove', ev => moveTooltip(ev));
      g.addEventListener('mouseleave', () => { $('tooltip').hidden = true; });
      nodeEls.set(pid, { g, halo, backing, icon, frame, label, meEl, sz });
    }
    (n.a ? gAscNodes : gNodes).appendChild(g);
  }
  buildSpatialIndex();
  updateView();
}

function frameFor(n, state) {
  // state: 0=未分配 1=可分配 2=已分配
  const st = ['Unallocated', 'CanAllocate', 'Allocated'][state];
  if (n.k) return 'KeystoneFrame' + st;
  if (n.a && n.nt) return 'AscendancyFrameNotable' + st;
  if (n.a) return 'AscendancyFrameNormal' + st;
  if (n.nt) return 'NotableFrame' + st;
  return '';
}

function applyTransform() {
  gWorld.setAttribute('transform', `translate(${view.tx} ${view.ty}) scale(${view.k})`);
}

/* ---------- 交互: 缩放平移 ---------- */
function svgPoint(ev) {
  const r = $('treeSvg').getBoundingClientRect();
  return { x: ev.clientX - r.left, y: ev.clientY - r.top };
}
function initPanZoom() {
  const svg = $('treeSvg');
  let drag = null;
  svg.addEventListener('mousedown', ev => {
    if (ev.button !== 0) return;
    drag = { x: ev.clientX, y: ev.clientY, tx: view.tx, ty: view.ty };
    svg.classList.add('panning');
  });
  window.addEventListener('mousemove', ev => {
    if (!drag) return;
    view.tx = drag.tx + (ev.clientX - drag.x);
    view.ty = drag.ty + (ev.clientY - drag.y);
    requestUpdate();
  });
  window.addEventListener('mouseup', () => { drag = null; svg.classList.remove('panning'); });
  svg.addEventListener('wheel', ev => {
    ev.preventDefault();
    const f = ev.deltaY < 0 ? 1.15 : 1 / 1.15;
    const p = svgPoint(ev);
    const wx = (p.x - view.tx) / view.k, wy = (p.y - view.ty) / view.k;
    view.k = clamp(view.k * f, 0.008, 1.2);
    view.tx = p.x - wx * view.k;
    view.ty = p.y - wy * view.k;
    requestUpdate();
  }, { passive: false });
}
function refreshLabels() { requestUpdate(); }

/* 职业起点背景图: 圆盘固定在树中心 (0,0); 未选升华=职业本体帧, 选定升华=对应升华变体帧 */
function placeClassArt() {
  const bg = document.getElementById('classBg');
  const wrap = document.getElementById('classArtWrap');
  if (!bg || !wrap) return;
  const cls = CLASSES()[S.classIdx];
  if (!cls) { wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  wrap.setAttribute('transform', 'translate(0 0)');
  let frame = 0;
  if (S.ascId) {
    const idx = cls.asc.findIndex(a => a.id === S.ascId);
    if (idx >= 0) frame = idx + 1;   // Class1..N 对应升华列表
  }
  bg.setAttribute('href', 'assets/bg/' + cls.name.toLowerCase() + '-Class' + frame + '.png');
}

function fitViewOf(nodes, padFactor = 0.75) {
  if (!nodes.length) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of nodes) {
    const r = nodeSize(n);
    x0 = Math.min(x0, n.x - r); y0 = Math.min(y0, n.y - r);
    x1 = Math.max(x1, n.x + r); y1 = Math.max(y1, n.y + r);
  }
  const rect = $('treeSvg').getBoundingClientRect();
  const k = clamp(Math.min(rect.width / (x1 - x0), rect.height / (y1 - y0)) * padFactor, 0.008, 0.9);
  view.k = k;
  view.tx = rect.width / 2 - (x0 + x1) / 2 * k;
  view.ty = rect.height / 2 - (y0 + y1) / 2 * k;
  updateView();
}
/* 主树实际包围盒 (排除升华远端区域, 否则整树视图会被带偏) */
let MAIN_BOUNDS = null;
function mainBounds() {
  if (MAIN_BOUNDS) return MAIN_BOUNDS;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of Object.values(NODES())) {
    if (n.m || n.a) continue;
    const r = nodeSize(n) / 2;
    x0 = Math.min(x0, n.x - r); y0 = Math.min(y0, n.y - r);
    x1 = Math.max(x1, n.x + r); y1 = Math.max(y1, n.y + r);
  }
  MAIN_BOUNDS = [x0, y0, x1, y1];
  return MAIN_BOUNDS;
}
function fitAll() {
  const b = mainBounds();
  const rect = $('treeSvg').getBoundingClientRect();
  const k = clamp(Math.min(rect.width / (b[2] - b[0]), rect.height / (b[3] - b[1])) * 0.95, 0.008, 0.9);
  view.k = k;
  view.tx = rect.width / 2 - (b[0] + b[2]) / 2 * k;
  view.ty = rect.height / 2 - (b[1] + b[3]) / 2 * k;
  updateView();
}
function focusOn(pid, k = 0.5) {
  const n = NODES()[pid];
  if (!n) return;
  focusXY(n.x, n.y, k);
}
function focusXY(x, y, k = 0.5) {
  const rect = $('treeSvg').getBoundingClientRect();
  view.k = k;
  view.tx = rect.width / 2 - x * k;
  view.ty = rect.height / 2 - y * k;
  updateView();
}
function focusAsc() {
  if (!S.ascId) return;
  refreshAscOverlay();
  const off = ascOverlayOffset || { dx: 0, dy: 0, s: 1 };
  // 聚焦到变换后的升华树包围盒 (缩放+平移, 居中位置)
  const nodes = ascNodes().map(p => {
    const n = NODES()[p];
    return { ...n, x: n.x * off.s + off.dx, y: n.y * off.s + off.dy };
  });
  fitViewOf(nodes, 0.8);
}

/* ---------- 自动寻路 ----------
   从目标节点 BFS 回溯到最近的锚点 (已分配且可作为延伸起点者),
   返回路径节点数组 (不含锚点, 含 target 本身); 找不到返回 null */
function autoPathTo(target, anchors, allowed) {
  if (anchors.has(target)) return [target];
  const prev = new Map([[target, null]]);
  const q = [target];
  while (q.length) {
    const p = q.shift();
    if (anchors.has(p)) {           // 命中最近锚点 → 回溯整条路径
      const path = [];
      let c = p;
      while (c !== null) { path.unshift(c); c = prev.get(c); }
      path.pop();                   // 移除锚点自身 (回溯顺序为 [target..anchor])
      return path;
    }
    for (const nb of (ADJ.get(p) || [])) {
      if (prev.has(nb)) continue;
      if (allowed && !allowed(p, nb)) continue;
      prev.set(nb, p);
      q.push(nb);
    }
  }
  return null;
}
/* 路径中真正需要消耗点数分配的节点 (free/专精/职业起点自动生效, 不占点) */
function pathCostNodes(path) {
  return path.filter(p => {
    const nn = NODES()[p];
    return nn && !nn.free && !nn.m && !nn.cs && !nn.as0;
  });
}

/* ---------- 加点 ---------- */
function onNodeClick(pid) {
  const n = NODES()[pid];
  if (!n) return;
  if (n.free) { toast('该节点自动生效', 'err'); return; }
  if (n.m) { toast('专精节点不支持分配', 'err'); return; }
  if (n.cs) { toast('职业起点自动生效，无需分配', 'err'); return; }
  if (pid === startPid()) { toast('职业起点自动生效，无需分配', 'err'); return; }
  const mode = S.allocMode;
  const cur = S.stages[S.activeStage];
  if (!cur.wset) cur.wset = {};
  if (n.a) {  // 升华 (按阶段独立加点: st.asc = 本阶段升华快照)
    if (n.as0) { toast('升华起始点自动生效，无需分配', 'err'); return; }
    if (!cur.asc) cur.asc = [];
    // 二选一专精: 选项点击落在中枢上 (中枢占1点, 选项只记录效果选择)
    const mHub = mcHubOf(pid);
    const target = mHub || pid;
    const mc = mHub ? mcChosen(cur) : null;
    // 取消: 点击已分配中枢, 或点击当前已选中的效果选项 (整体退点)
    if (cur.asc.includes(target) && (mHub ? mc[mHub] === pid : true)) {
      if (mHub) delete mc[mHub];
      const si = cur.asc.indexOf(target);
      if (si >= 0) cur.asc.splice(si, 1);
      pruneOrphans(); refreshAll(); save();
      return;
    }
    // 中枢已分配 + 点击未选中效果 → 切换/确定选择 (不重复扣点)
    if (mHub && cur.asc.includes(mHub)) {
      const prev = mc[mHub];
      mc[mHub] = pid;
      if (prev) toast(`已切换为「${n.n}」`);
      const gn = NODES()[pid];
      if (gn && gn.gsk) addGrantedSkill(gn.gsk);   // 授予技能的效果 (如 调制剂系列)
      refreshAll(); save();
      return;
    }
    // 升华自动寻路: 从升华起点(自动生效锚点)或本阶段已分配升华天赋, 自动铺路到目标
    const as0 = ascStartPid();
    const ascAnchors = new Set([as0, ...cur.asc].filter(Boolean));
    const ascPath = autoPathTo(target, ascAnchors, (p, nb) => NODES()[nb].a === S.ascId);
    if (!ascPath) { toast('与升华起点没有可连接的路径', 'err'); return; }
    const need = pathCostNodes(ascPath).length;
    if (ascUsed() + need > ASC_POOL) {
      toast(`升华点数不足: 需 ${need} 点, 剩余 ${ASC_POOL - ascUsed()} 点`, 'err'); return;
    }
    for (const p of pathCostNodes(ascPath)) if (!cur.asc.includes(p)) cur.asc.push(p);
    if (mHub) mc[mHub] = pid;   // 记录二选一效果
    else if (NODES()[target].mc && !mcChosen(cur)[target]) toast('已分配专精节点，请点击其中一个效果选项');
    // 升华节点授予的技能 → 自动加入当前技能方案 (选项与中枢都检查)
    const gn = NODES()[target];
    if (gn && gn.gsk) addGrantedSkill(gn.gsk);
    const go = NODES()[pid];
    if (go && go.gsk) addGrantedSkill(go.gsk);
    refreshAll(); save();
    return;
  }
  // 本方案已分配 → 从本方案移除
  const inCur = cur.nodes.includes(pid) || cur.wset[pid];
  if (inCur) {
    const si = cur.nodes.indexOf(pid);
    if (si >= 0) cur.nodes.splice(si, 1);
    else delete cur.wset[pid];
    pruneOrphans(); refreshAll(); save();
    return;
  }
  // 自动寻路加点: 直接点目标节点, 自动从本方案最近已分配锚点铺路
  // 连接规则 (同游戏): 普通点只能从 起点/普通点 延伸; 武器组点从 普通/同组武器点 延伸
  // 寻路不可借道其他组的武器点, 不穿过升华; 武器组模式整条路径新节点都分配为对应武器组点
  const wsA = cur.wset;
  const anchors = new Set([startPid(), ...cur.nodes]);
  if (mode !== 0) for (const [p, w] of Object.entries(wsA)) if (w === mode) anchors.add(p);
  const path = autoPathTo(pid, anchors, (p, nb) => !NODES()[nb].a && (!wsA[nb] || wsA[nb] === mode));
  if (!path) { toast('与当前方案没有可连接的路径', 'err'); return; }
  const toAdd = pathCostNodes(path).filter(p => !cur.nodes.includes(p) && !wsA[p]);   // 真正需要新分配的点
  if (mode === 0) {
    for (const p of toAdd) cur.nodes.push(p);
    if (cur.nodes.length > cur.pts) toast(`「${cur.name}」超过点数预算 (${cur.nodes.length}/${cur.pts})，仍可继续但导出后请自行调整`, 'err');
  } else {
    if (n.k) { toast('武器组点不能分配关键天赋', 'err'); return; }
    if (wsUsed(mode) + toAdd.length > WS_POOL) {
      toast(`${WS_NAME[mode]}点数不足: 需 ${toAdd.length} 点, 剩余 ${WS_POOL - wsUsed(mode)} 点`, 'err'); return;
    }
    for (const p of toAdd) cur.wset[p] = mode;   // 整条路径 (含目标) 都分配为武器组点
  }
  refreshAll(); save();
}

/* ---------- 渲染刷新 ---------- */
function refreshTreeVisual() {
  const alloc = allocatedSet();
  // 珠宝孔退点 → 自动移除其珠宝 (游戏规则: 孔位未分配不能镶珠宝)
  for (const pid of Object.keys(S.jewels || {})) {
    if (!alloc.has(pid)) delete S.jewels[pid];
  }
  rebuildJewels();
  const viewAlloc = viewAllocSet();
  const curStart = startPid();
  const ascStart = S.ascId ? ascNodes().find(p => NODES()[p].as0) : null;
  const color = WS_COLOR[0];
  const stageMode = S.viewMode === 'stage';
  const cur = S.stages[S.activeStage];
  if (!cur.wset) cur.wset = {};
  // 可分配预览: 锚点只取当前方案 (每阶段独立加点; 节点可同时在多个方案)
  const canAlloc = new Set();
  for (const p of stageAllocSet(S.activeStage)) {
    if (NODES()[p] && NODES()[p].a) continue;
    const wmA = cur.wset[p] || 0;
    for (const nb of (ADJ.get(p) || [])) {
      const nn = NODES()[nb];
      if (!nn || nn.free || nn.cs || nn.a) continue;
      if (cur.nodes.includes(nb) || cur.wset[nb]) continue;   // 本方案已占用
      if (S.allocMode === 0) {
        if (!wmA && !nn.k) canAlloc.add(nb);
      } else {
        if (!nn.k && (!wmA || wmA === S.allocMode)) canAlloc.add(nb);
      }
    }
  }
  // 升华候选: 与升华起点(自动生效)或本阶段已分配升华相邻的节点
  if (S.ascId) {
    const ascA = new Set(cur.asc || []);
    const as0 = ascStartPid();
    for (const p of ascNodes()) {
      const nn = NODES()[p];
      if (!nn || nn.as0 || ascA.has(p)) continue;
      for (const nb of (ADJ.get(p) || [])) {
        const nm = NODES()[nb];
        if (!nm || nm.a !== S.ascId) continue;
        if (nm.as0 || ascA.has(nb)) { canAlloc.add(p); break; }
      }
    }
  }

  // 升华已分配集合: 阶段模式=仅本阶段 (各方案升华独立显示); 累计模式=全部阶段 (含二选一已选效果)
  const ascAllocView = stageMode ? new Set(cur.asc || []) : new Set(S.stages.flatMap(st => st.asc || []));
  for (const st of (stageMode ? [cur] : S.stages)) {
    const mc = st.mc || {};
    for (const h of Object.keys(mc)) if (ascAllocView.has(h)) ascAllocView.add(mc[h]);
  }
  for (const [pid, el] of nodeEls) {
    const n = NODES()[pid];
    const inCurNodes = cur.nodes.includes(pid);
    const inCurWset = !!cur.wset[pid];
    const wm = stageMode ? (inCurWset ? cur.wset[pid] : 0) : wsetOf(pid);
    const isAscAlloc = !inCurNodes && !inCurWset && wm === 0 && n.a && ascAllocView.has(pid) && pid !== curStart && !n.as0;
    const isStart = pid === curStart || (n.as0 && n.a === S.ascId);
    const isCur = stageMode
      ? inCurNodes || inCurWset || isAscAlloc || isStart
      : alloc.has(pid) || isStart;
    const isCan = !isCur && canAlloc.has(pid);
    const stIdx = isCur ? 2 : isCan ? 1 : 0;

    // 边框精灵
    const fKey = frameFor(n, stIdx);
    if (el.frame && fKey) el.frame.setAttribute('href', 'assets/frames/' + fKey + '.png');

    // 底圆 / 光环
    const myColor = wm ? WS_COLOR[wm] : (n.a ? ASC_COLOR : color);
    // 光环开关: 阶段模式=本方案成员; 累计模式=全部已分配 (起点除外)
    const haloOn = stageMode
      ? (inCurNodes || wm || isAscAlloc)
      : (alloc.has(pid) && pid !== curStart && !n.as0) || isAscAlloc;   // 起点/升华起点只显示金点不带光环
    if (isCur && haloOn) {
      el.halo.style.display = '';
      el.halo.style.fill = 'none';
      el.halo.style.stroke = myColor;
      el.halo.style.opacity = 0.95;
      el.halo.style.filter = glowFilter(myColor);   // 节点发光
    } else {
      el.halo.style.display = 'none';
      el.halo.style.filter = '';
    }
    // 图标明暗: 已分配全亮 / 可点接近全亮 / 其余调暗 (游戏内未分配节点偏暗)
    if (el.icon) el.icon.style.opacity = isCur ? 1 : (isCan ? 0.88 : 0.7);
    if (!el.frame) {
      // 普通圆点节点: 游戏内样式 — 未分配=暗珠+浅色细环 / 可点=亮环提示 / 已分配=渐变发光宝珠
      el.backing.style.display = '';
      el.backing.setAttribute('cx', n.x); el.backing.setAttribute('cy', n.y);
      el.backing.setAttribute('r', el.sz / 2 - 4);
      if (isCur) {
        const grad = wm ? 'gradN' + wm : (n.a && !n.as0 ? 'gradAsc' : 'gradN0');
        el.backing.style.fill = `url(#${grad})`;
        el.backing.style.fillOpacity = 1;
        el.backing.style.stroke = 'none';
        el.backing.style.strokeOpacity = '';
        el.backing.style.strokeWidth = '';
      } else {
        el.backing.style.fill = isCan ? '#1b2436' : '#111828';
        el.backing.style.fillOpacity = 1;
        el.backing.style.stroke = isCan ? '#5a6890' : '#39435c';
        el.backing.style.strokeOpacity = isCan ? 0.9 : 0.45;
        el.backing.style.strokeWidth = isCan ? 5 : 3;
      }
    } else {
      el.backing.style.fill = '#0c1119';
    }
    // 精通特效
    if (el.meEl) el.meEl.style.display = (n.m && isCur) ? '' : 'none';
    el.g.classList.toggle('canclick', isCan);
  }

  // 边
  for (const e of edgeEls) {
    const na = NODES()[e.a], nb = NODES()[e.b];
    if (!na || !nb) continue;
    const mainBoth = !na.a && !nb.a;
    const ascBoth = na.a && na.a === nb.a;
    if (!mainBoth && !ascBoth) continue;
    const inView = viewAlloc.has(e.a) && viewAlloc.has(e.b);
    e.on = inView;
    if (inView) {
      const wa = wsetOf(e.a), wb = wsetOf(e.b);
      const w = wa || wb;
      const c = ascBoth ? ASC_COLOR : (w ? WS_COLOR[w] : color);
      e.el.setAttribute('class', 'edge on');
      e.el.style.stroke = c;
      e.el.style.filter = glowFilter(c);   // 发光路径
      e.el.style.opacity = '';
    } else {
      e.el.setAttribute('class', 'edge');
      e.el.style.stroke = '';
      e.el.style.filter = '';
      e.el.style.opacity = '';
    }
  }

  // 统计
  const total = cumPointsUpTo(S.stages.length - 1);
  const stCur = S.stages[S.activeStage];
  $('treeStats').textContent =
    `总点数 ${total} | 「${stCur.name}」 ${stCur.nodes.length}/${stCur.pts}` +
    ` | 武器① ${wsUsed(1)}/${WS_POOL} · 武器② ${wsUsed(2)}/${WS_POOL}` +
    (S.ascId ? ` | 升华 ${ascUsed()}/${ASC_POOL}` : '');
}

/* ---------- 升华悬浮层: 游戏内样式 — 升华起点落在盘缘职业起点上, 树保持原始大小向盘内延伸 ---------- */
function refreshAscOverlay() {
  if (!gAscNodes) return;
  const on = !!S.ascId;
  let dx = 0, dy = 0, s = 1;
  if (on) {
    const as0 = ascNodes().find(p => NODES()[p].as0);
    const sn = NODES()[startPid()];
    if (as0 && sn) {
      // 升华起点对齐职业起点 (起点在立绘圆盘边缘, 升华树由此向盘内铺开)
      const a0 = NODES()[as0];
      dx = sn.x - a0.x; dy = sn.y - a0.y;
    } else {
      // 兜底: 无升华起点数据时, 包围盒中心对齐圆盘中心
      const pts = ascNodes().map(p => NODES()[p]).filter(Boolean);
      if (pts.length) {
        const cx = (Math.min(...pts.map(n => n.x)) + Math.max(...pts.map(n => n.x))) / 2;
        const cy = (Math.min(...pts.map(n => n.y)) + Math.max(...pts.map(n => n.y))) / 2;
        dx = -cx; dy = -cy;
      }
    }
  }
  const tf = `translate(${dx} ${dy}) scale(${s})`;
  gAscEdges.setAttribute('transform', tf);
  gAscNodes.setAttribute('transform', tf);
  gAscLabels.setAttribute('transform', tf);
  ascOverlayOffset = on ? { dx, dy, s } : null;
  // 只显示选中的升华, 其余全部隐藏 (未选升华时全部隐藏)
  for (const [pid, el] of nodeEls) {
    const n = NODES()[pid];
    if (!n.a) continue;
    el.g.style.display = (on && n.a === S.ascId) ? '' : 'none';
  }
  for (const e of edgeEls) {
    if (!e.asc) continue;
    const na = NODES()[e.a];
    e.el.style.display = (on && na && na.a === S.ascId) ? '' : 'none';
  }
  updateAscLabels();
}
function updateAscLabels() {
  const show = S && S.labelsOn && view.k > 0.35 && !!S.ascId;
  for (const lb of ascLabelEls) {
    const n = NODES()[lb._pid];
    lb.style.display = (show && n && n.a === S.ascId) ? '' : 'none';
  }
}

/* ---------- Tooltip ---------- */
function onNodeHover(pid, ev) {
  const n = NODES()[pid];
  if (!n) return;
  const tt = $('tooltip');
  let html = '';
  if (n.n) html += `<div class="tt-name${wsetOf(pid) ? ' ws' + wsetOf(pid) : ''}">${esc(n.n)}</div>`;
  const typeLabel = n.k ? '关键天赋' : n.nt ? '重要天赋' : n.m ? '精通' : n.j ? '珠宝插槽' : n.a ? '升华天赋' : '天赋';
  html += `<div class="tt-type">${typeLabel}${wsetOf(pid) ? ' · ' + WS_NAME[wsetOf(pid)] : ''}</div>`;
  if (n.s && n.s.length) html += `<div class="tt-stats">${esc(n.s.join('\n'))}</div>`;
  const curSt = S.stages[S.activeStage];
  const inCurNow = curSt.nodes.includes(pid) || (curSt.wset || {})[pid];
  if (inCurNow) {
    const w = (curSt.wset || {})[pid];
    html += `<div class="tt-stage" style="color:#e2a94d">● 本方案已分配${w ? ' · ' + WS_NAME[w] : ''}</div>`;
  }
  const others = [];
  S.stages.forEach((s2, i) => {
    if (i === S.activeStage) return;
    if (s2.nodes.includes(pid) || (s2.wset || {})[pid]) others.push(s2.name);
  });
  if (others.length) html += `<div class="tt-stage" style="color:#8a93a8">○ 亦在方案: ${esc(others.join('、'))}</div>`;
  tt.innerHTML = html;
  tt.hidden = false;
  moveTooltip(ev);
}
function moveTooltip(ev) {
  const tt = $('tooltip');
  if (tt.hidden) return;
  const r = $('treeSvg').getBoundingClientRect();
  let x = ev.clientX - r.left + 16, y = ev.clientY - r.top + 16;
  if (x + tt.offsetWidth > r.width - 8) x = ev.clientX - r.left - tt.offsetWidth - 12;
  if (y + tt.offsetHeight > r.height - 8) y = ev.clientY - r.top - tt.offsetHeight - 12;
  tt.style.left = x + 'px';
  tt.style.top = y + 'px';
}

/* ---------- 阶段面板 ---------- */
/* 等级区间编辑: 点击 Lv.X-Y → 变为两个数字输入框, blur/Enter 提交
   提交后从该阶段起自动衔接: 后续阶段 min = 上一阶段 max + 1 */
function makeRangeEditable(span, item, list, onChanged) {
  span.addEventListener('click', ev => {
    ev.stopPropagation();
    if (span.querySelector('input')) return;
    const minV = item.min, maxV = item.max;
    span.innerHTML = `<input class="st-lv" type="number" min="1" max="100" value="${minV}"><span class="st-lv-sep">-</span><input class="st-lv" type="number" min="1" max="100" value="${maxV}">`;
    const mi = span.querySelector('input:nth-of-type(1)');
    const ma = span.querySelector('input:nth-of-type(2)');
    mi.focus(); mi.select();
    let done = false;
    const commit = () => {
      if (done) return; done = true;
      item.min = parseInt(mi.value) || minV;
      item.max = parseInt(ma.value) || maxV;
      normalizeRanges(list, list.indexOf(item));
      refreshAll(); save();
      if (onChanged) onChanged();
    };
    // blur 延迟提交: 焦点仍在另一个输入框 (如 min→max 切换) 时不销毁编辑态
    const maybeCommit = () => setTimeout(() => {
      if (document.activeElement === mi || document.activeElement === ma) return;
      commit();
    }, 0);
    mi.addEventListener('blur', maybeCommit);
    ma.addEventListener('blur', maybeCommit);
    [mi, ma].forEach(inp => inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') inp.blur();
      if (e.key === 'Escape') { done = true; refreshAll(); }
    }));
    [mi, ma].forEach(inp => inp.addEventListener('click', e => e.stopPropagation()));
    span.addEventListener('click', e => e.stopPropagation());
  });
}

/* ---------- 阶段/方案复制粘贴 (会话内剪贴板) ---------- */
const CLIP = { stage: null, plan: null, gear: null };
const deepClone = o => JSON.parse(JSON.stringify(o));
function stageClipSummary(st) {
  const w = st.wset || {};
  const w1 = Object.values(w).filter(x => x === 1).length;
  const w2 = Object.values(w).filter(x => x === 2).length;
  let parts = [`${st.nodes.length} 天赋`];
  if (w1) parts.push(`武器①${w1}`);
  if (w2) parts.push(`武器②${w2}`);
  if ((st.asc || []).length) parts.push(`升华${st.asc.length}`);
  return parts.join(' + ');
}
function stageClipFrom(st) {
  if (!st.wset) st.wset = {};
  if (!st.asc) st.asc = [];
  if (!st.mc) st.mc = {};
  return { name: st.name, nodes: deepClone(st.nodes), wset: deepClone(st.wset), asc: deepClone(st.asc), mc: deepClone(st.mc) };
}
function stagePasteInto(st, clip, name) {
  st.nodes = deepClone(clip.nodes);
  st.wset = deepClone(clip.wset);
  st.asc = deepClone(clip.asc);
  st.mc = deepClone(clip.mc);
  sanitizeMc(); pruneOrphans();
  const over = st.nodes.length > st.pts ? `，超出点数预算 (${st.nodes.length}/${st.pts})` : '';
  toast(`已粘贴「${name}」的天赋: ${stageClipSummary(st)}${over}`, over ? 'err' : '');
}
function planClipSummary(pl) {
  return `${(pl.gems || []).length} 技能`;
}
function planClipFrom(pl) {
  if (!pl.gems) pl.gems = [];
  return { name: pl.name, gems: deepClone(pl.gems) };
}
function planPasteInto(pl, clip, name) {
  pl.gems = deepClone(clip.gems);
  toast(`已粘贴「${name}」的技能: ${planClipSummary(pl)}`);
}
function pasteBtnsVisible() {
  const ps = $('btnPasteStage');
  if (ps) ps.style.display = CLIP.stage ? '' : 'none';
  const pp = $('pmSchemePaste');
  if (pp) pp.style.display = (PM.tab === 'skill' ? CLIP.plan : CLIP.gear) ? '' : 'none';
}
$('btnPasteStage').addEventListener('click', () => {
  if (!CLIP.stage) return;
  const last = S.stages[S.stages.length - 1];
  const min = clamp(last.max + 1, 1, 100);
  const st = { name: '新阶段', min, max: Math.min(100, min + 10), pts: 5, nodes: [], wset: {}, asc: [], mc: {} };
  S.stages.push(st);
  stagePasteInto(st, CLIP.stage, CLIP.stage.name);
  S.activeStage = S.stages.length - 1;
  refreshAll(); save();
});

function renderStages() {
  const list = $('stageList');
  list.innerHTML = '';
  S.stages.forEach((st, i) => {
    if (!st.asc) st.asc = [];
    const div = document.createElement('div');
    div.className = 'stage-item' + (i === S.activeStage ? ' on' : '');
    div.innerHTML = `
      <span class="st-name" title="点击改名">${esc(st.name)}</span>
      <span class="st-range" title="点击修改等级区间 (后续阶段自动衔接)">Lv.${st.min}-${st.max}</span>
      <input class="st-pts" type="number" min="0" max="130" value="${st.pts}" title="点数预算">
      <button class="st-cp st-copy" title="复制本阶段天赋方案">⧉</button>
      <button class="st-cp st-paste" title="粘贴剪贴板的天赋方案到本阶段 (覆盖)">📋</button>
      <button class="st-del" title="删除阶段">✕</button>`;
    div.addEventListener('click', ev => {
      if (ev.target.classList.contains('st-pts') || ev.target.classList.contains('st-del') ||
          ev.target.classList.contains('st-range') || ev.target.closest('.st-range') ||
          ev.target.classList.contains('st-cp') || ev.target.closest('.st-cp') ||
          ev.target.classList.contains('st-name') && ev.detail === 2) return;
      S.activeStage = i;
      refreshAll(); save();
    });
    makeRangeEditable(div.querySelector('.st-range'), st, S.stages);
    div.querySelector('.st-name').addEventListener('dblclick', () => {
      const span = div.querySelector('.st-name');
      const inp = document.createElement('input');
      inp.className = 'st-name-edit';
      inp.value = st.name;
      span.replaceWith(inp);
      inp.focus(); inp.select();
      const done = () => {
        st.name = inp.value.trim() || st.name;
        refreshAll(); save();
      };
      inp.addEventListener('blur', done);
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
    });
    div.querySelector('.st-pts').addEventListener('change', ev => {
      st.pts = clamp(parseInt(ev.target.value) || 0, 0, 130);
      refreshAll(); save();
    });
    div.querySelector('.st-del').addEventListener('click', () => {
      if (S.stages.length <= 1) { toast('至少保留一个阶段', 'err'); return; }
      S.stages.splice(i, 1);
      if (S.activeStage >= S.stages.length) S.activeStage = S.stages.length - 1;
      refreshAll(); save();
    });
    div.querySelector('.st-copy').addEventListener('click', () => {
      CLIP.stage = stageClipFrom(st);
      pasteBtnsVisible();
      toast(`已复制「${st.name}」的天赋: ${stageClipSummary(st)} — 可粘贴到其他阶段或"粘贴为新阶段"`);
    });
    div.querySelector('.st-paste').addEventListener('click', () => {
      if (!CLIP.stage) { toast('剪贴板为空，请先点击某个阶段的 ⧉ 复制', 'err'); return; }
      stagePasteInto(st, CLIP.stage, CLIP.stage.name);
      refreshAll(); save();
    });
    list.appendChild(div);
  });
  pasteBtnsVisible();
}
$('btnAddStage').addEventListener('click', () => {
  const last = S.stages[S.stages.length - 1];
  const min = clamp(last.max + 1, 1, 100);
  S.stages.push({ name: '新阶段', min, max: Math.min(100, min + 10), pts: 5, nodes: [], wset: {}, asc: [], mc: {} });
  if (last.max >= 100) toast('上一阶段已到 100 级，新阶段区间为 Lv.100-100，可点击区间数字修改', 'err');
  S.activeStage = S.stages.length - 1;
  refreshAll(); save();
});

/* ---------- 技能面板 (独立方案) ---------- */
function curSP() {
  if (!S.skillPlans || !S.skillPlans.length) S.skillPlans = defaultSkillPlans();
  if (S.activeSkillPlan >= S.skillPlans.length) S.activeSkillPlan = 0;
  const sp = S.skillPlans[S.activeSkillPlan];
  if (!sp.gems) sp.gems = [];
  return sp;
}
/* 技能方案列表 / 技能编辑 / 装备方案 → 统一在「装备与技能」弹窗中管理 (见 planModal 模块) */

/* ---------- 装备面板 (独立方案, 官方 inventory_slots 字段) ---------- */
function curGS() {
  sanitizeGear();
  return S.gearSchemes[S.gearActive];
}
/* 装备方案列表 / 槽位编辑 → 统一在弹窗纸娃娃视图中管理 */

/* ============================================================
   装备与技能弹窗 (游戏内背包/技能宝石窗口样式)
   PM.tab: 'skill' | 'gear'
   PM.scene: 'list' (技能管理) | 'picker' (主动宝石选择窗口)
   ============================================================ */
const ROMAN = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V', 6: 'VI', 7: 'VII', 8: 'VIII', 9: 'IX', 10: 'X', 11: 'XI', 12: 'XII', 13: 'XIII', 14: 'XIV' };
let PM = { open: false, tab: 'skill', scene: 'list', sel: -1, cat: 'all', kw: '', supTab: 'rec', cb: null };
let geSlot = null;   // 当前编辑的装备槽位 {sid,label,slotEl}

/* 宝石图标: assets/gems/<key末段>.webp; 无图标的宝石 (1.0 新增, poedb 尚未收录) 渲染暗色底托 (游戏内未解锁剪影风) */
function gemIcon(key, round) {
  const g = GEMS[key] || {};
  const f = key.split('/').pop();
  const cls = g.c === 'r' ? 'c-r' : g.c === 'g' ? 'c-g' : g.c === 'b' ? 'c-b' : 'c-w';
  const img = (!window.__POE2_GEM_ICONS || window.__POE2_GEM_ICONS.has(f + '.webp'))
    ? `<img src="assets/gems/${f}.webp" loading="lazy" alt="" onerror="this.remove()">` : '';
  return `<span class="gico ${cls}${round ? ' round' : ''}">${img}</span>`;
}

function openPlanModal(tab) {
  PM = { open: true, tab, scene: 'list', sel: -1, cat: 'all', kw: '', supTab: 'rec', cb: null };
  $('planModal').hidden = false;
  renderPlanModal();
}
function closePlanModal() {
  PM.open = false; PM.cb = null; geSlot = null;
  $('pmGearEditor').hidden = true;
  $('planModal').hidden = true;
}
function pmCurList() { return PM.tab === 'skill' ? S.skillPlans : S.gearSchemes; }
function pmCurIdx() { return PM.tab === 'skill' ? S.activeSkillPlan : S.gearActive; }
function pmSetIdx(i) { if (PM.tab === 'skill') S.activeSkillPlan = i; else S.gearActive = i; }

/* 输入中不重绘 (textarea/输入框失焦前保持 DOM) */
function renderPlanModal() {
  if (!PM.open) return;
  const ae = document.activeElement;
  if (ae && $('planModal').contains(ae) && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT') && ae.id !== 'pmSearch') return;
  document.querySelectorAll('#planModal .pm-navtab').forEach(b => b.classList.toggle('on', b.dataset.tab === PM.tab));
  $('pmTitle').textContent = PM.tab === 'skill' ? '技能方案' : '装备方案';
  $('pmSkillScene').hidden = PM.tab !== 'skill' || PM.scene !== 'list';
  $('pmPickerScene').hidden = PM.tab !== 'skill' || PM.scene !== 'picker';
  $('pmGearScene').hidden = PM.tab !== 'gear';
  renderPmSchemeBar();
  if (PM.tab === 'skill') {
    if (PM.scene === 'list') { renderPmEquipped(); renderPmSupPane(); }
    else renderPmPicker();
  } else {
    renderPmDoll();
  }
}

/* --- 方案标签栏 + 等级区间 + 操作按钮 --- */
function renderPmSchemeBar() {
  const tabs = $('pmSchemeTabs');
  const list = pmCurList();
  const idx = pmCurIdx();
  tabs.innerHTML = '';
  list.forEach((pl, i) => {
    const chip = document.createElement('span');
    chip.className = 'pm-sch' + (i === idx ? ' on' : '');
    const extra = PM.tab === 'skill'
      ? `${(pl.gems || []).length} 技能`
      : `${GEAR_SLOTS.filter(([sid]) => (pl.slots[sid] || '').trim()).length}/${GEAR_SLOTS.length} 槽`;
    chip.innerHTML = `<b class="pm-sch-name">${esc(pl.name)}</b><span class="pm-sch-lv">Lv.${pl.min}-${pl.max} · ${extra}</span>`;
    chip.addEventListener('click', ev => {
      if (chip.querySelector('input')) return;
      pmSetIdx(i); PM.sel = -1;
      renderPlanModal(); save();
    });
    chip.querySelector('.pm-sch-name').addEventListener('dblclick', () => pmRenameChip(chip, pl));
    tabs.appendChild(chip);
  });
  // 等级区间 (可点击编辑, 后续方案自动衔接)
  const cur = list[idx];
  const range = $('pmSchemeRange');
  range.innerHTML = '';
  const rspan = document.createElement('span');
  rspan.textContent = `Lv.${cur.min}-${cur.max}`;
  range.appendChild(rspan);
  makeRangeEditable(rspan, cur, list);
  pasteBtnsVisible();
}
function pmRenameChip(chip, pl) {
  const b = chip.querySelector('.pm-sch-name');
  const inp = document.createElement('input');
  inp.className = 'pm-sch-edit';
  inp.value = pl.name;
  b.replaceWith(inp);
  inp.focus(); inp.select();
  const done = () => {
    pl.name = inp.value.trim() || pl.name;
    renderPlanModal(); save();
  };
  inp.addEventListener('blur', done);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
  inp.addEventListener('click', e => e.stopPropagation());
}
$('pmSchemeAdd').addEventListener('click', () => {
  const list = pmCurList();
  const last = list[list.length - 1];
  const min = clamp(last.max + 1, 1, 100);
  if (PM.tab === 'skill') {
    S.skillPlans.push({ name: '新方案', min, max: Math.min(100, min + 10), gems: [] });
    S.activeSkillPlan = S.skillPlans.length - 1;
  } else {
    S.gearSchemes.push({ name: '新方案', min, max: Math.min(100, min + 10), slots: {} });
    S.gearActive = S.gearSchemes.length - 1;
  }
  PM.sel = -1;
  renderPlanModal(); save();
});
$('pmSchemeCopy').addEventListener('click', () => {
  const list = pmCurList();
  const pl = list[pmCurIdx()];
  if (PM.tab === 'skill') {
    CLIP.plan = planClipFrom(pl);
    toast(`已复制「${pl.name}」的技能: ${planClipSummary(pl)} — 可粘贴为其他方案`);
  } else {
    const filled = GEAR_SLOTS.filter(([sid]) => (pl.slots[sid] || '').trim()).length;
    CLIP.gear = { name: pl.name, slots: deepClone(pl.slots) };
    toast(`已复制「${pl.name}」的装备笔记 (${filled}/${GEAR_SLOTS.length} 槽) — 可粘贴为其他方案`);
  }
  pasteBtnsVisible();
});
$('pmSchemePaste').addEventListener('click', () => {
  const list = pmCurList();
  const last = list[list.length - 1];
  const min = clamp(last.max + 1, 1, 100);
  if (PM.tab === 'skill') {
    if (!CLIP.plan) { toast('剪贴板为空，请先 ⧉ 复制一个技能方案', 'err'); return; }
    const pl = { name: CLIP.plan.name + ' 副本', min, max: Math.min(100, min + 10), gems: deepClone(CLIP.plan.gems) };
    S.skillPlans.push(pl);
    S.activeSkillPlan = S.skillPlans.length - 1;
    toast(`已创建新技能方案「${pl.name}」: ${planClipSummary(pl)}`);
  } else {
    if (!CLIP.gear) { toast('剪贴板为空，请先 ⧉ 复制一个装备方案', 'err'); return; }
    const pl = { name: CLIP.gear.name + ' 副本', min, max: Math.min(100, min + 10), slots: deepClone(CLIP.gear.slots) };
    S.gearSchemes.push(pl);
    S.gearActive = S.gearSchemes.length - 1;
    toast(`已创建新装备方案「${pl.name}」`);
  }
  PM.sel = -1;
  renderPlanModal(); save();
});
$('pmSchemeDel').addEventListener('click', () => {
  const list = pmCurList();
  if (list.length <= 1) { toast('至少保留一个方案', 'err'); return; }
  const i = pmCurIdx();
  list.splice(i, 1);
  pmSetIdx(Math.min(i, list.length - 1));
  PM.sel = -1;
  renderPlanModal(); save();
});

/* --- 技能: 左侧已装备列表 (游戏内辅助宝石窗口左侧样式) --- */
function renderPmEquipped() {
  const box = $('pmEquipped');
  const sp = curSP();
  const gems = sp.gems || [];
  box.innerHTML = '';
  if (!gems.length) {
    box.innerHTML = '<div class="pm-empty">还没有技能。<br>点击下方「添加技能宝石」，<br>按武器分类挑选主动技能；<br>选中技能后在右侧挂辅助宝石。</div>';
    return;
  }
  gems.forEach((row, ri) => {
    const g = GEMS[row.id];
    const div = document.createElement('div');
    div.className = 'pm-eq' + (PM.sel === ri ? ' sel' : '');
    const sups = (row.sup || []).map((s, si) =>
      `<span class="pm-sup-chip" data-si="${si}" title="点击移除">${gemIcon(s, true)}${esc(GEMS[s] ? GEMS[s].n : s)}<span class="x">✕</span></span>`
    ).join('') || '<span style="font-size:10px;color:#6b6048">未挂辅助</span>';
    div.innerHTML = `${gemIcon(row.id)}
      <div class="pm-eq-info">
        <div class="pm-eq-name">${esc(g ? g.n : row.id)}</div>
        <div class="pm-eq-sups">${sups}</div>
      </div>
      <button class="pm-eq-del" title="删除技能">✕</button>`;
    div.addEventListener('click', ev => {
      if (ev.target.classList.contains('pm-eq-del')) {
        gems.splice(ri, 1);
        if (PM.sel >= gems.length) PM.sel = gems.length - 1;
        renderPlanModal(); save();
        return;
      }
      const chip = ev.target.closest('.pm-sup-chip');
      if (chip) {
        row.sup.splice(+chip.dataset.si, 1);
        renderPlanModal(); save();
        return;
      }
      PM.sel = ri;
      renderPlanModal(); save();
    });
    box.appendChild(div);
  });
}

/* --- 技能: 右侧辅助宝石 (游戏内 推荐/所有 + 圆形宝石网格) --- */
function renderPmSupPane() {
  const pane = $('pmSupPane');
  const sp = curSP();
  const gems = sp.gems || [];
  if (PM.sel < 0 || !gems[PM.sel]) {
    pane.innerHTML = `<div class="pm-side-head">◈ 辅助宝石</div>
      <div class="pm-empty" style="margin-top:36px">在左侧点击一个技能<br>即可为它挑选辅助宝石</div>`;
    return;
  }
  const row = gems[PM.sel];
  const g = GEMS[row.id];
  const recs = (g && g.sup || []).filter(id => GEMS[id] && GEMS[id].t === 'support' && !/\[DNT/i.test(GEMS[id].n));
  pane.innerHTML = `
    <div class="pm-side-head">◈ 辅助宝石 — ${esc(g ? g.n : row.id)}</div>
    <div class="pm-sup-tabs">
      <button class="pm-sup-tab ${PM.supTab === 'rec' ? 'on' : ''}" data-t="rec">推荐</button>
      <button class="pm-sup-tab ${PM.supTab === 'all' ? 'on' : ''}" data-t="all">所有宝石</button>
    </div>
    <div class="pm-sup-body"><div class="pm-sup-grid" id="pmSupGrid"></div></div>`;
  pane.querySelectorAll('.pm-sup-tab').forEach(b => b.addEventListener('click', () => {
    PM.supTab = b.dataset.t;
    renderPmSupPane();
  }));
  const grid = pane.querySelector('#pmSupGrid');
  let arr = PM.supTab === 'rec' ? recs.slice()
    : Object.keys(GEMS).filter(k => GEMS[k].t === 'support' && !/\[DNT/i.test(GEMS[k].n) && !/\[DNT/i.test(GEMS[k].en));
  arr = [...new Set(arr)];
  const mkSupCard = k => {
    const c = document.createElement('div');
    c.className = 'pm-supc' + ((row.sup || []).includes(k) ? ' added' : '');
    c.title = (GEMS[k].en && GEMS[k].en !== GEMS[k].n ? GEMS[k].en + '\n' : '') + '点击挂载 / 取消';
    c.innerHTML = `${gemIcon(k, true)}<span class="pm-supc-name">${esc(GEMS[k].n)}</span>${GEMS[k].gl ? `<span class="gemc-lv">等级 ${GEMS[k].gl}</span>` : ''}`;
    c.addEventListener('click', () => {
      if (!row.sup) row.sup = [];
      const at = row.sup.indexOf(k);
      if (at >= 0) row.sup.splice(at, 1);
      else {
        if (row.sup.length >= 5) { toast('最多挂 5 颗辅助宝石', 'err'); return; }
        row.sup.push(k);
      }
      renderPmEquipped(); renderPmSupPane(); save();
    });
    return c;
  };
  if (PM.supTab === 'rec') {
    arr.sort((a, b) => (GEMS[a].sl || 9) - (GEMS[b].sl || 9) || GEMS[a].n.localeCompare(GEMS[b].n, 'zh'));
    arr.forEach(k => grid.appendChild(mkSupCard(k)));
  } else {
    // 所有宝石: 按切割等级 Ⅰ-Ⅴ 分组, 无切割来源的归 血统/特殊
    const ROMAN5 = { 1: 'Ⅰ', 2: 'Ⅱ', 3: 'Ⅲ', 4: 'Ⅳ', 5: 'Ⅴ' };
    const groups = {};
    for (const k of arr) {
      const sl = GEMS[k].sl || 0;
      (groups[sl] = groups[sl] || []).push(k);
    }
    const order = [1, 2, 3, 4, 5, 0];
    let shown = 0;
    for (const sl of order) {
      const ks = groups[sl];
      if (!ks || !ks.length) continue;
      ks.sort((a, b) => GEMS[a].n.localeCompare(GEMS[b].n, 'zh'));
      const h = document.createElement('div');
      h.className = 'pm-sup-grp';
      h.textContent = sl ? `切割等级 ${ROMAN5[sl]}` : '血统 / 特殊';
      grid.appendChild(h);
      ks.forEach(k => { grid.appendChild(mkSupCard(k)); shown++; });
    }
    if (!shown) grid.innerHTML = '<div class="pm-empty">没有匹配的宝石</div>';
  }
  if (!arr.length) grid.innerHTML = '<div class="pm-empty">没有匹配的宝石</div>';
}
$('pmAddActive').addEventListener('click', () => {
  openPmPicker('active', k => {
    curSP().gems.push({ id: k, sup: [] });
    PM.scene = 'list';
    PM.sel = curSP().gems.length - 1;
    renderPlanModal(); save();
    toast(`已添加「${GEMS[k].n}」`);
  });
});

/* --- 主动宝石选择窗口 (游戏内技能宝石窗口: 左分类 / 右等阶网格 / 底部搜索) --- */
function openPmPicker(type, cb) {
  PM.scene = 'picker';
  PM.pickType = type;
  PM.cb = cb;
  PM.cat = 'all';
  PM.sub = 'active';
  PM.kw = '';
  $('pmSearch').value = '';
  renderPlanModal();
  setTimeout(() => $('pmSearch').focus(), 60);
}
/* 第一层级: 武器分类 (精魂技能同样按武器分类) + 其他 */
function pmCats() {
  if (PM.pickType === 'support') {
    return [
      { key: 'all', label: '所有宝石', color: '#b8b8b8' },
      { key: 'L1', label: '切割 Ⅰ', color: '#7fbf6f' },
      { key: 'L2', label: '切割 Ⅱ', color: '#6fae5f' },
      { key: 'L3', label: '切割 Ⅲ', color: '#5f9d4f' },
      { key: 'L4', label: '切割 Ⅳ', color: '#4f8c3f' },
      { key: 'L5', label: '切割 Ⅴ', color: '#3f7b2f' },
      { key: 'Lx', label: '血统/特殊', color: '#b88ad8' },
    ];
  }
  return [
    { key: 'all', label: '所有分类', color: '#b8b8b8' },
    ...gpCatTabs(),
    { key: 'other', label: '其他', color: '#7d8699' },
  ];
}
/* 第二层级: 当前武器分类下的子界面 (主动技能 / 精魂技能; 其他 → 装备技能 / 升华技能) */
function pmSubCats() {
  if (PM.pickType !== 'active') return [];
  if (PM.cat === 'other') {
    return [
      { key: 'equip', label: '装备技能', color: '#7d8699' },
      { key: 'ascend', label: '升华技能', color: '#b88ad8' },
    ];
  }
  const spiritHas = Object.values(GEMS).some(g =>
    g.t === 'spirit' && !/\[DNT/i.test(g.n) && (PM.cat === 'all' || (g.gc && g.gc.includes(PM.cat))));
  return [
    { key: 'active', label: '主动技能', color: '#d8c37f' },
    ...(spiritHas ? [{ key: 'spirit', label: '精魂技能', color: '#7fd0d8' }] : []),
  ];
}
function renderPmPicker() {
  // 左侧分类: 第一层级武器分类 + 第二层级子界面
  const cats = $('pmCats');
  cats.innerHTML = '';
  pmCats().forEach(t => {
    const b = document.createElement('div');
    b.className = 'pm-cat' + (PM.cat === t.key ? ' on' : '');
    b.innerHTML = `<span class="cat-dot" style="background:${t.color || '#b8b8b8'}"></span>${t.label}`;
    b.addEventListener('click', () => { PM.cat = t.key; PM.sub = (PM.pickType === 'active' && t.key === 'other') ? 'equip' : 'active'; renderPmPicker(); });
    cats.appendChild(b);
  });
  const subs = pmSubCats();
  if (subs.length) {
    const bar = document.createElement('div');
    bar.className = 'pm-subcats';
    subs.forEach(t => {
      const b = document.createElement('div');
      b.className = 'pm-subcat' + (PM.sub === t.key ? ' on' : '');
      b.innerHTML = `<span class="cat-dot" style="background:${t.color || '#b8b8b8'}"></span>${t.label}`;
      b.addEventListener('click', () => { PM.sub = t.key; renderPmPicker(); });
      bar.appendChild(b);
    });
    cats.appendChild(bar);
  }
  // 右侧等阶网格
  const grid = $('pmTierGrid');
  grid.innerHTML = '';
  const kw = PM.kw.trim().toLowerCase();
  const sp = curSP();
  const lvMax = sp.max;
  const added = new Set((sp.gems || []).map(r => r.id));
  const seen = new Set();
  const groups = {};
  const isSpiritView = PM.pickType === 'active' && PM.sub === 'spirit';
  for (const [k, g] of Object.entries(GEMS)) {
    if (PM.pickType === 'active') {
      // 子界面决定宝石类型: 主动技能界面只看 active, 精魂技能界面只看 spirit
      if (g.t !== (isSpiritView ? 'spirit' : 'active')) continue;
    } else if (g.t !== PM.pickType) continue;
    if (/\[DNT/i.test(g.n) || /\[DNT/i.test(g.en)) continue;
    if (kw && !g.n.toLowerCase().includes(kw) && !g.en.toLowerCase().includes(kw)) continue;
    let grp;
    if (g.t === 'spirit') {
      // 精魂按官方 Gemcutting 武器分组展开 (同一宝石可属多分类, 与游戏一致); 无归属 → 通用精魂
      const cats = (g.gc && g.gc.length) ? g.gc : ['spiritgen'];
      for (const c of cats) {
        if (PM.cat !== 'all' && c !== PM.cat) continue;
        (groups[c] = groups[c] || []).push([k, g]);
      }
      continue;
    }
    if (PM.pickType === 'support') grp = 'L' + (g.sl || 'x');
    else if (PM.pickType === 'active' && g.gc && g.gc.length) {
      // 主动宝石按官方 Gemcutting 武器分组展开 (同一宝石可属多武器, 与游戏一致)
      for (const c of g.gc) {
        if (PM.cat !== 'all' && c !== PM.cat) continue;
        (groups[c] = groups[c] || []).push([k, g]);
      }
      continue;
    }
    else grp = /Ascendancy/.test(k) ? 'ascend' : 'equip';
    if (PM.pickType === 'active') {
      // 第一层级过滤: 武器分类 / 其他(装备+升华) / 所有
      if (PM.cat === 'other') { if (grp !== 'equip' && grp !== 'ascend') continue; }
      else if (PM.cat !== 'all' && grp !== PM.cat) continue;
    }
    (groups[grp] = groups[grp] || []).push([k, g]);
  }
  let order;
  if (PM.pickType === 'support') order = ['L1', 'L2', 'L3', 'L4', 'L5', 'Lx'];
  else if (PM.cat === 'other') order = PM.sub === 'ascend' ? ['ascend'] : ['equip'];
  else if (isSpiritView) order = PM.cat === 'all'
    ? [...gpCatTabs().map(t => t.key), 'spiritgen']
    : [PM.cat];
  else order = PM.cat === 'all' ? gpCatTabs().map(t => t.key) : [PM.cat];
  let shown = 0;
  for (const grp of order) {
    const arr = groups[grp];
    if (!arr || !arr.length) continue;
    // 组内按名字去重 (同一宝石可属多个精魂分类, 各组独立显示)
    const gseen = new Set();
    const uniq = arr.filter(([k, g]) => { if (gseen.has(g.n)) return false; gseen.add(g.n); return true; });
    uniq.sort((a, b) => (a[1].gt || 0) - (b[1].gt || 0) || (a[1].gl || 0) - (b[1].gl || 0) || a[1].n.localeCompare(b[1].n, 'zh'));
    // 组内按等阶 (gt) 分行, 游戏内 I/III/V/VII… 罗马数字徽章
    const tiers = {};
    for (const [k, g] of uniq) {
      const t = g.gt && g.gt > 0 ? g.gt : 0;
      (tiers[t] = tiers[t] || []).push([k, g]);
    }
    const meta = GC_META[grp] || {};
    const label = PM.pickType === 'support'
      ? ({ L1: '切割 Ⅰ', L2: '切割 Ⅱ', L3: '切割 Ⅲ', L4: '切割 Ⅳ', L5: '切割 Ⅴ', Lx: '血统/特殊' })[grp]
      : ({ spiritgen: '通用精魂', equip: '装备技能', ascend: '升华技能' })[grp] || meta.label || grp;
    const tierKeys = Object.keys(tiers).map(Number).sort((a, b) => a - b);
    for (const t of tierKeys) {
      const rowEl = document.createElement('div');
      rowEl.className = 'pm-tier';
      const badge = document.createElement('span');
      badge.className = 'pm-tier-badge';
      badge.textContent = t > 0 ? (ROMAN[t] || t) : '·';
      if (t === 0) badge.style.opacity = '.45';
      badge.title = label + (t > 0 ? ` · ${t} 阶` : '');
      const cells = document.createElement('div');
      cells.className = 'pm-tier-cells';
      tiers[t].forEach(([k, g]) => { cells.appendChild(pmGemCard(k, g, added, lvMax)); shown++; });
      rowEl.appendChild(badge);
      rowEl.appendChild(cells);
      grid.appendChild(rowEl);
    }
  }
  if (!shown) grid.innerHTML = '<div class="pm-empty">没有匹配的宝石</div>';
}
function pmGemCard(k, g, added, lvMax) {
  const d = document.createElement('div');
  const locked = g.gl && g.gl > lvMax;
  d.className = 'gemc' + (locked ? ' locked' : '') + (added.has(k) ? ' added' : '');
  d.innerHTML = `${locked ? '<span class="gemc-alert">!</span>' : ''}${gemIcon(k)}
    <span class="gemc-name">${esc(g.n)}</span>${g.gl ? `<span class="gemc-lv">等级 ${g.gl}</span>` : ''}`;
  d.title = (g.en && g.en !== g.n ? g.en + '\n' : '') + (locked ? `需要等级 ${g.gl} (当前方案 Lv.${lvMax})` : '点击加入当前技能方案');
  d.addEventListener('click', () => { if (PM.cb) PM.cb(k); });
  return d;
}
$('pmSearch').addEventListener('input', () => { PM.kw = $('pmSearch').value; renderPmPicker(); });
$('pmSearchClr').addEventListener('click', () => { $('pmSearch').value = ''; PM.kw = ''; renderPmPicker(); $('pmSearch').focus(); });

/* --- 装备: 纸娃娃 (游戏内背包样式, 槽位布局与游戏一致) --- */
const SLOT_ART = {
  weapon: `<svg width="52" height="72" viewBox="0 0 52 72"><g fill="none" stroke="#a99a76" stroke-width="2.4" stroke-linecap="round"><path d="M26 6 L30 14 L30 44 L26 50 L22 44 L22 14 Z" fill="rgba(169,154,118,.25)"/><path d="M14 46 L38 46"/><path d="M26 50 L26 62"/><path d="M20 62 L32 62"/></g></svg>`,
  offhand: `<svg width="52" height="72" viewBox="0 0 52 72"><g fill="none" stroke="#a99a76" stroke-width="2.4" stroke-linecap="round"><path d="M14 10 Q26 4 38 10 L38 40 Q38 56 26 62 Q14 56 14 40 Z" fill="rgba(169,154,118,.2)"/><path d="M26 14 L26 58"/></g></svg>`,
  helm: `<svg width="66" height="52" viewBox="0 0 66 52"><g fill="none" stroke="#a99a76" stroke-width="2.4" stroke-linecap="round"><path d="M14 40 L14 22 Q14 8 33 8 Q52 8 52 22 L52 40 L40 40 L40 28 Q40 22 33 22 Q26 22 26 28 L26 40 Z" fill="rgba(169,154,118,.18)"/></g></svg>`,
  body: `<svg width="64" height="72" viewBox="0 0 64 72"><g fill="none" stroke="#a99a76" stroke-width="2.4" stroke-linecap="round"><path d="M20 8 L10 14 L6 34 L14 36 L14 64 L50 64 L50 36 L58 34 L54 14 L44 8 Q40 14 32 14 Q24 14 20 8 Z" fill="rgba(169,154,118,.18)"/></g></svg>`,
  gloves: `<svg width="56" height="60" viewBox="0 0 56 60"><g fill="none" stroke="#a99a76" stroke-width="2.4" stroke-linecap="round"><path d="M12 10 L12 34 Q12 40 18 40 L18 52 L40 52 L40 26 Q40 20 34 20 L34 10 M34 10 Q34 6 30 6 Q26 6 26 10 L26 18 M26 18 L26 8 M26 8 Q26 4 22 4 Q18 4 18 8 L18 10" fill="rgba(169,154,118,.18)"/></g></svg>`,
  boots: `<svg width="62" height="56" viewBox="0 0 62 56"><g fill="none" stroke="#a99a76" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 L18 34 Q18 40 24 42 L48 48 Q56 50 56 44 L56 38 Q56 34 50 33 L34 28 L34 6 Z" fill="rgba(169,154,118,.18)"/></g></svg>`,
  belt: `<svg width="76" height="34" viewBox="0 0 76 34"><g fill="none" stroke="#a99a76" stroke-width="2.4" stroke-linecap="round"><path d="M6 12 L70 12 L70 24 L6 24 Z" fill="rgba(169,154,118,.18)"/><rect x="32" y="9" width="12" height="18" rx="2"/></g></svg>`,
  amulet: `<svg width="48" height="52" viewBox="0 0 48 52"><g fill="none" stroke="#a99a76" stroke-width="2.4" stroke-linecap="round"><path d="M12 6 Q24 16 36 6"/><path d="M24 20 L34 30 L24 44 L14 30 Z" fill="rgba(169,154,118,.25)"/></g></svg>`,
  ring: `<svg width="44" height="44" viewBox="0 0 44 44"><g fill="none" stroke="#a99a76" stroke-width="2.6"><circle cx="22" cy="24" r="12" fill="rgba(169,154,118,.2)"/><path d="M17 12 L22 4 L27 12 Z" fill="rgba(169,154,118,.35)"/></g></svg>`,
  flaskR: `<svg width="20" height="38" viewBox="0 0 18 34"><path d="M6 4 L12 4 L12 10 Q16 16 16 24 Q16 30 9 30 Q2 30 2 24 Q2 16 6 10 Z" fill="rgba(160,40,40,.5)" stroke="#a99a76" stroke-width="1.6"/></svg>`,
  flaskB: `<svg width="20" height="38" viewBox="0 0 18 34"><path d="M6 4 L12 4 L12 10 Q16 16 16 24 Q16 30 9 30 Q2 30 2 24 Q2 16 6 10 Z" fill="rgba(60,80,160,.5)" stroke="#a99a76" stroke-width="1.6"/></svg>`,
  charm: `<svg width="30" height="30" viewBox="0 0 30 30"><g fill="none" stroke="#a99a76" stroke-width="2"><circle cx="15" cy="11" r="4" fill="rgba(169,154,118,.2)"/><path d="M15 15 L15 20"/><circle cx="15" cy="23" r="3.5" fill="rgba(169,154,118,.3)"/></g></svg>`,
};
let pmWSet = 1;   // 当前展示的武器组 Ⅰ/Ⅱ (仅影响纸娃娃展示, 数据仍存全部 12 槽)
const WS_ROMAN = { 1: 'Ⅰ', 2: 'Ⅱ' };
/* 槽位画布坐标 [left%, top%, width%, height%] — 按游戏内背包布局 (武器/副手高瘦居两侧,
   头盔在上、胸甲居中、项链戒指贴身侧, 腰带下: 血药 · 咒符×3 · 蓝药) */
const PM_DOLL_POS = {
  wpn:    [14.8, 15.3, 14.8, 38.0],
  off:    [68.4, 15.3, 13.4, 36.6],
  helm:   [42.0, 12.6, 14.0, 20.0],
  body:   [41.6, 34.0, 13.9, 28.6],
  amu:    [58.3, 31.3,  7.2, 10.0],
  ring1:  [32.0, 42.9,  6.7,  9.3],
  ring2:  [58.3, 42.9,  7.2,  9.3],
  glov:   [25.3, 54.6, 13.4, 18.6],
  belt:   [42.0, 64.6, 13.4,  9.3],
  boots:  [58.3, 54.6, 12.9, 18.6],
  flaskR: [28.2, 75.9,  7.2, 18.0],
  mana:   [61.7, 74.6,  7.2, 20.0],
  charm1: [37.9, 80.6,  5.8,  9.3],
  charm2: [45.0, 80.6,  5.8,  9.3],
  charm3: [52.1, 80.6,  6.2,  9.3],
};
function pmPos(el, key) {
  const [l, t, w, h] = PM_DOLL_POS[key];
  el.style.left = l + '%'; el.style.top = t + '%';
  el.style.width = w + '%'; el.style.height = h + '%';
}
function renderPmDoll() {
  const gs = curGS();
  const doll = $('pmDoll');
  doll.innerHTML = '';
  const defs = [
    ['Weapon' + pmWSet, '武器 ' + WS_ROMAN[pmWSet], 'wpn', 'weapon'],
    ['Offhand' + pmWSet, '副手 ' + WS_ROMAN[pmWSet], 'off', 'offhand'],
    ['Helm1', '头盔', 'helm', 'helm'], ['BodyArmour1', '胸甲', 'body', 'body'],
    ['Gloves1', '手套', 'glov', 'gloves'], ['Boots1', '鞋子', 'boots', 'boots'],
    ['Belt1', '腰带', 'belt', 'belt'], ['Amulet1', '项链', 'amu', 'amulet'],
    ['Ring1', '戒指 Ⅰ', 'ring1', 'ring'], ['Ring2', '戒指 Ⅱ', 'ring2', 'ring'],
  ];
  for (const [sid, label, area, art] of defs) {
    const filled = !!(gs.slots[sid] || '').trim();
    const s = document.createElement('div');
    s.className = 'pm-slot' + (filled ? ' filled' : '');
    pmPos(s, area);
    s.innerHTML = `<span class="pm-slot-label">${label}</span><span class="pm-slot-art">${SLOT_ART[art]}</span>${filled ? '<span class="pm-slot-has">✓ 已填</span>' : ''}`;
    s.addEventListener('click', () => openGearEditor(sid, label, s));
    doll.appendChild(s);
  }
  // 药剂 + 咒符 (与装备槽同一画布绝对定位: 血药 | 咒符 Ⅰ-Ⅲ | 蓝药)
  const row = $('pmFlaskRow');
  row.innerHTML = '';
  const fdefs = [
    ['LifeFlask1', '生命药剂', 'flaskR', 'flaskR'],
    ['Charm1', '咒符 Ⅰ', 'charm', 'charm1'], ['Charm2', '咒符 Ⅱ', 'charm', 'charm2'], ['Charm3', '咒符 Ⅲ', 'charm', 'charm3'],
    ['ManaFlask1', '魔力药剂', 'flaskB', 'mana'],
  ];
  for (const [sid, label, art, poskey] of fdefs) {
    const filled = !!(gs.slots[sid] || '').trim();
    const s = document.createElement('div');
    s.className = 'pm-flask pm-slot' + (filled ? ' filled' : '');
    pmPos(s, poskey);
    s.innerHTML = `<span class="pm-slot-label">${label}</span><span class="pm-slot-art">${SLOT_ART[art]}</span>${filled ? '<span class="pm-slot-has">✓ 已填</span>' : ''}`;
    s.addEventListener('click', () => openGearEditor(sid, label, s));
    row.appendChild(s);
  }
  // 武器组切换按钮: 高亮当前组, 已填笔记的组带 ✓ 角标
  document.querySelectorAll('#pmGearScene .pm-wset').forEach(b => {
    const ws = +b.dataset.ws;
    b.classList.toggle('on', ws === pmWSet);
    const has = (gs.slots['Weapon' + ws] || '').trim() || (gs.slots['Offhand' + ws] || '').trim();
    b.classList.toggle('has', !!has);
  });
}
document.querySelectorAll('#pmGearScene .pm-wset').forEach(b => {
  b.addEventListener('click', () => {
    if (pmWSet === +b.dataset.ws) return;
    pmWSet = +b.dataset.ws;
    $('pmGearEditor').hidden = true;
    geSlot = null;
    renderPmDoll();
  });
});
function openGearEditor(sid, label, slotEl) {
  geSlot = { sid, label, slotEl };
  const gs = curGS();
  $('pmGearEditor').hidden = false;
  hideRefPanel();
  $('pmGeTitle').textContent = `${label} · 「${gs.name}」 Lv.${gs.min}-${gs.max}`;
  $('pmGeTxt').value = gs.slots[sid] || '';
  $('pmGeTxt').focus();
}
$('pmGeTxt').addEventListener('input', () => {
  if (!geSlot) return;
  curGS().slots[geSlot.sid] = $('pmGeTxt').value;
  geSlot.slotEl.classList.toggle('filled', !!$('pmGeTxt').value.trim());
});
$('pmGeTxt').addEventListener('change', () => { save(); renderPmDoll(); });
$('pmGeClose').addEventListener('click', () => { $('pmGearEditor').hidden = true; hideRefPanel(); geSlot = null; save(); });

/* --- 词缀参考 (编年史数据 data/mods_cn.json / mods_cn.js, 点击词缀插入笔记) ---
   层级: 槽位类别 → 分类(武器类型等) → 前缀/后缀 → 具体词缀档位表 */
const PM_MOD_KINDS = [
  ['weapon1h', '单手武器'], ['weapon2h', '双手武器'], ['offhand', '副手/盾'],
  ['helm', '头盔'], ['body', '胸甲'], ['glove', '手套'], ['boot', '鞋子'],
  ['amulet', '项链'], ['ring', '戒指'], ['belt', '腰带'],
  ['charm', '咒符'], ['flask_life', '生命药剂'], ['flask_mana', '魔力药剂'],
];
const SLOT_MOD_KINDS = {
  Weapon1: ['weapon1h', 'weapon2h'], Weapon2: ['weapon1h', 'weapon2h'],
  Offhand1: ['offhand'], Offhand2: ['offhand'],
  Helm1: ['helm'], BodyArmour1: ['body'], Gloves1: ['glove'], Boots1: ['boot'],
  Amulet1: ['amulet'], Ring1: ['ring'], Ring2: ['ring'], Belt1: ['belt'],
  Charm1: ['charm'], Charm2: ['charm'], Charm3: ['charm'],
  LifeFlask1: ['flask_life'], ManaFlask1: ['flask_mana'],
};
const MOD_GEN_META = [
  [1, '前缀', 'pfx'], [2, '后缀', 'sfx'], [0, '通用', 'hyb'],
];
let MODS = null;   // null=未加载, false=加载失败, object=数据
let BASES = null;  // 基底/传奇装备数据 (poe2db Items 各分类页, fetch_bases.py 产出)
let pmMod = { mode: 'mod', kind: 'helm', cat: null, gen: null, fam: null, kw: '', tier: {} };   // tier: 词缀key → 当前选中阶索引
const pmBase = { kind: 'helm', cat: null, kw: '' };

async function ensureMods() {
  if (MODS !== null) return !!MODS;
  try {
    MODS = await fetch('data/mods_cn.json').then(r => r.json());
  } catch (e) {
    try {
      await loadScript('data/mods_cn.js');
      MODS = window.__POE2_MODS || false;
    } catch (e2) { MODS = false; }
  }
  return !!MODS;
}
async function ensureBases() {
  if (BASES !== null) return !!BASES;
  try {
    BASES = await fetch('data/bases_cn.json').then(r => r.json());
  } catch (e) {
    try {
      await loadScript('data/bases_cn.js');
      BASES = window.__POE2_BASES || false;
    } catch (e2) { BASES = false; }
  }
  if (BASES && S && S.lang === 'tc') applyLang();   // 繁体模式下补换基底/传奇名
  return !!BASES;
}

/* ---------- 珠宝数据 (poe2db /cn/Jewels: 传奇15 + 基底9 + 词缀193) ---------- */
let JEWELS = null;   // null=未加载, false=加载失败, {uniques,bases,mods}
async function ensureJewels() {
  if (JEWELS !== null) return !!JEWELS;
  try {
    JEWELS = await fetch('data/jewels_cn.json').then(r => r.json());
  } catch (e) {
    try {
      await loadScript('data/jewels_cn.js');
      JEWELS = window.__POE2_JEWELS || false;
    } catch (e2) { JEWELS = false; }
  }
  return !!JEWELS;
}
function modKindOf(sid) {
  const ks = SLOT_MOD_KINDS[sid] || ['helm'];
  return ks.filter(k => (MODS && MODS.slots[k]) || (BASES && BASES.slots[k]));
}
function hideRefPanel() {
  const panel = $('pmModPanel');
  if (!panel.hidden) panel.hidden = true;
  $('pmGeModBtn').classList.remove('on');
  $('pmGeBaseBtn').classList.remove('on');
}
/* 在装备笔记光标处插入一行文本 (词缀 / 基底 / 传奇通用) */
function pmInsertNote(txt) {
  const ta = $('pmGeTxt');
  const v = ta.value;
  const pos = ta.selectionStart === undefined ? v.length : ta.selectionStart;
  const ins = (v && !v.endsWith('\n') ? '\n' : '') + txt;
  ta.value = v.slice(0, pos) + ins + v.slice(pos);
  ta.dispatchEvent(new Event('input'));
}
/* 传奇/基底授予的技能 → 自动加入对应装备等级区间的技能方案 */
function autoAddGearGrants(it) {
  if (!it || !Array.isArray(it.grant) || !it.grant.length) return;
  const gs = curGS();
  let pi = -1;
  for (let i = 0; i < S.skillPlans.length; i++) {
    if (S.skillPlans[i].min <= gs.min && gs.min <= S.skillPlans[i].max) { pi = i; break; }
  }
  if (pi < 0) for (let i = 0; i < S.skillPlans.length; i++) if (S.skillPlans[i].min <= gs.min) pi = i;
  if (pi < 0) pi = 0;
  const sp = S.skillPlans[pi] || (S.skillPlans[pi] = { name: '技能方案', min: 1, max: 100, gems: [] });
  if (!sp.gems) sp.gems = [];
  const added = [];
  for (const k of it.grant) {
    if (!GEMS[k] || /\[DNT/i.test(GEMS[k].n)) continue;
    if (!sp.gems.some(x => x.id === k)) { sp.gems.push({ id: k, sup: [] }); added.push(GEMS[k].n); }
  }
  if (added.length) {
    toast(`「${it.n}」的授予技能 ${added.join('、')} 已加入技能方案「${sp.name}」`);
    if (PM.open) renderPlanModal();
  }
}
function renderPmMods() {
  const list = $('pmModList');
  const kindsBar = $('pmModKinds'), catsBar = $('pmModCats'), gensBar = $('pmModGens');
  // 槽位可用的词缀类别页签
  const avail = geSlot ? modKindOf(geSlot.sid) : [pmMod.kind];
  if (avail.length > 1) {
    kindsBar.innerHTML = avail.map(k => {
      const label = (PM_MOD_KINDS.find(x => x[0] === k) || [k, k])[1];
      return `<span class="pm-mod-kind${pmMod.kind === k ? ' on' : ''}" data-k="${k}">${label}</span>`;
    }).join('');
    kindsBar.querySelectorAll('.pm-mod-kind').forEach(el => {
      el.addEventListener('click', () => {
        pmMod.kind = el.dataset.k; pmMod.cat = null; pmMod.fam = null; pmMod.gen = null;
        renderPmMods();
      });
    });
  } else kindsBar.innerHTML = '';
  if (!MODS) return;
  const kw = pmMod.kw.trim().toLowerCase();
  const catsData = MODS.slots[pmMod.kind] || {};
  const catNames = Object.keys(catsData);
  const multi = catNames.length > 1;
  // 分类 chips (单手武器 → 匕首/单手剑/…; 单分类槽位不显示这行)
  if (multi) {
    catsBar.innerHTML = ['<span class="pm-mod-kind' + (pmMod.cat === null ? ' on' : '') + '" data-c="">全部</span>']
      .concat(catNames.map(c =>
        `<span class="pm-mod-kind${pmMod.cat === c ? ' on' : ''}" data-c="${esc(c)}">${esc(c)}</span>`)).join('');
    catsBar.querySelectorAll('.pm-mod-kind').forEach(el => {
      el.addEventListener('click', () => {
        pmMod.cat = el.dataset.c || null; pmMod.fam = null;
        renderPmMods();
      });
    });
  } else catsBar.innerHTML = '';
  const activeCats = multi ? (pmMod.cat ? [pmMod.cat] : catNames) : catNames.slice(0, 1);
  const blocks = activeCats.map(c => ({ cat: c, fams: catsData[c] || {} }));
  // 前缀/后缀/通用 过滤 chips
  const gensPresent = new Set();
  for (const b of blocks) for (const fd of Object.values(b.fams)) gensPresent.add(fd.g);
  if (gensPresent.size > 1) {
    gensBar.innerHTML = MOD_GEN_META.filter(([g]) => gensPresent.has(g)).map(([g, label]) =>
      `<span class="pm-mod-kind${pmMod.gen === g ? ' on' : ''}" data-g="${g}">${label}</span>`).join('');
    gensBar.querySelectorAll('.pm-mod-kind').forEach(el => {
      el.addEventListener('click', () => {
        const g = +el.dataset.g;
        pmMod.gen = pmMod.gen === g ? null : g;
        renderPmMods();
      });
    });
  } else gensBar.innerHTML = '';
  const matchKw = (fam, fd) => !kw || fam.toLowerCase().includes(kw)
    || fd.tiers.some(t => t.t.toLowerCase().includes(kw) || (t.n || '').toLowerCase().includes(kw));
  // 分组渲染: 分类 → 前缀/后缀/通用 → 词缀族 → 档位
  let html = '';
  let shown = 0;
  const famIndex = {};   // 词缀key → 词缀族数据 (供监听器闭包查询)
  for (const b of blocks) {
    for (const [g, glabel, gcls] of MOD_GEN_META) {
      if (pmMod.gen !== null && pmMod.gen !== g) continue;
      const famEntries = Object.entries(b.fams)
        .filter(([f, fd]) => fd.g === g && matchKw(f, fd))
        .sort((a, b2) => b2[1].tiers.length - a[1].tiers.length);
      if (!famEntries.length) continue;
      html += `<div class="pm-mod-sec">${multi ? `<span class="pm-mod-sec-cat">${esc(b.cat)}</span>` : ''}
        <span class="pm-mod-badge ${gcls}">${glabel}</span><span class="pm-mod-sec-line"></span></div>`;
      for (const [fam, fd] of famEntries) {
        const key = b.cat + '|' + fam;
        famIndex[key] = fd;
        // 直接展示词缀文本 (不带阶名形容词), 默认选中最高阶; T 阶 chips 跟在后面, 切换即换数值区间
        const n = fd.tiers.length;
        const ti = Math.min(pmMod.tier[key] ?? n - 1, n - 1);
        const t = fd.tiers[ti];
        const full = t.t;
        html += `<div class="pm-mod-fam" data-fam="${esc(key)}">
          <div class="pm-mod-row" data-txt="${esc(full)}" title="点击插入到笔记">
            <span class="pm-mod-txt">${esc(full)}</span>
            <span class="pm-mod-lv">Lv.${t.l}</span></div>
          <div class="pm-mod-tiers">${fd.tiers.map((tt, i) => ({ tt, i }))
            .sort((a, c) => c.i - a.i)   // T1(最高阶, 数值最好) 排最前, 阶号倒序标
            .map(({ tt, i }) =>
            `<span class="pm-mod-tchip${i === ti ? ' on' : ''}" data-i="${i}" title="T${n - i} · Lv.${tt.l} ${(tt.n || '')}${esc(tt.t)}">T${n - i}</span>`).join('')}</div>
        </div>`;
      }
      shown += famEntries.length;
    }
  }
  if (!shown) html = '<div class="pm-mod-empty">没有匹配的词缀</div>';
  list.innerHTML = html;
  list.querySelectorAll('.pm-mod-fam').forEach(famEl => {
    const key = famEl.dataset.fam;
    const fd = famIndex[key];
    famEl.querySelector('.pm-mod-row').addEventListener('click', e => {
      if (e.target.classList.contains('pm-mod-tchip')) return;
      const txt = famEl.querySelector('.pm-mod-row').dataset.txt;
      pmInsertNote(txt);
      toast(`已插入词缀: ${txt}`);
    });
    famEl.querySelectorAll('.pm-mod-tchip').forEach(chip => {
      chip.addEventListener('click', () => {
        const i = +chip.dataset.i;
        pmMod.tier[key] = i;
        const t = fd.tiers[i];
        const full = t.t;   // 不带阶名形容词
        const row = famEl.querySelector('.pm-mod-row');
        row.dataset.txt = full;
        row.querySelector('.pm-mod-txt').textContent = full;
        row.querySelector('.pm-mod-lv').textContent = 'Lv.' + t.l;
        famEl.querySelectorAll('.pm-mod-tchip').forEach(c => c.classList.toggle('on', +c.dataset.i === i));
      });
    });
  });
}
/* --- 基底/传奇参考 (poe2db Items 分类页数据 data/bases_cn.json / bases_cn.js) ---
   层级与词缀一致: 槽位类别 → 分类(武器类型等) → 传奇(点击插入+自动加授予技能) / 基底(点击插入) */
function renderPmBases() {
  const list = $('pmModList');
  const kindsBar = $('pmModKinds'), catsBar = $('pmModCats'), gensBar = $('pmModGens');
  gensBar.innerHTML = '';
  const avail = geSlot ? modKindOf(geSlot.sid) : [pmBase.kind];
  if (avail.length > 1) {
    kindsBar.innerHTML = avail.map(k => {
      const label = (PM_MOD_KINDS.find(x => x[0] === k) || [k, k])[1];
      return `<span class="pm-mod-kind${pmBase.kind === k ? ' on' : ''}" data-k="${k}">${label}</span>`;
    }).join('');
    kindsBar.querySelectorAll('.pm-mod-kind').forEach(el => {
      el.addEventListener('click', () => {
        pmBase.kind = el.dataset.k; pmBase.cat = null;
        renderPmBases();
      });
    });
  } else kindsBar.innerHTML = '';
  if (!BASES) return;
  const kw = pmBase.kw.trim().toLowerCase();
  const catsData = BASES.slots[pmBase.kind] || {};
  const catNames = Object.keys(catsData);
  const multi = catNames.length > 1;
  if (multi) {
    catsBar.innerHTML = ['<span class="pm-mod-kind' + (pmBase.cat === null ? ' on' : '') + '" data-c="">全部</span>']
      .concat(catNames.map(c =>
        `<span class="pm-mod-kind${pmBase.cat === c ? ' on' : ''}" data-c="${esc(c)}">${esc(c)}</span>`)).join('');
    catsBar.querySelectorAll('.pm-mod-kind').forEach(el => {
      el.addEventListener('click', () => {
        pmBase.cat = el.dataset.c || null;
        renderPmBases();
      });
    });
  } else catsBar.innerHTML = '';
  const activeCats = multi ? (pmBase.cat ? [pmBase.cat] : catNames) : catNames.slice(0, 1);
  const matchKw = it => !kw || it.n.toLowerCase().includes(kw)
    || (it.tl || '').toLowerCase().includes(kw)
    || (it.grant || []).some(k => GEMS[k] && (GEMS[k].n.toLowerCase().includes(kw) || (GEMS[k].en || '').toLowerCase().includes(kw)));
  let html = '';
  let shown = 0;
  const uIndex = {};   // 传奇名 → 条目数据 (供监听器闭包查询)
  for (const c of activeCats) {
    const cd = catsData[c] || {};
    const uniques = (cd.uniques || []).filter(matchKw);
    const bases = (cd.bases || []).filter(matchKw);
    if (uniques.length) {
      html += `<div class="pm-mod-sec">${multi ? `<span class="pm-mod-sec-cat">${esc(c)}</span>` : ''}
        <span class="pm-mod-badge pfx">传奇</span><span class="pm-mod-sec-line"></span></div>`;
      for (const it of uniques) {
        const gr = (it.grant || []).filter(k => GEMS[k] && !/\[DNT/i.test(GEMS[k].n)).map(k => GEMS[k].n);
        uIndex[c + '|' + it.n] = it;
        html += `<div class="pm-mod-fam" data-uk="${esc(c + '|' + it.n)}">
          <div class="pm-mod-row" title="点击插入笔记, 授予技能自动加入对应等级的技能方案">
            <span class="pm-mod-txt pm-uniq">${esc(it.n)}</span>
            ${it.tl ? `<span class="pm-mod-tl">${esc(it.tl)}</span>` : ''}
            ${gr.length ? `<span class="pm-mod-grant">⚡ ${esc(gr.join('/'))}</span>` : ''}
            <span class="pm-mod-lv">${it.lv ? 'Lv.' + it.lv : ''}</span></div>
        </div>`;
        shown++;
      }
    }
    if (bases.length) {
      html += `<div class="pm-mod-sec">${multi ? `<span class="pm-mod-sec-cat">${esc(c)}</span>` : ''}
        <span class="pm-mod-badge sfx">基底</span><span class="pm-mod-sec-line"></span></div>`;
      for (const it of bases) {
        html += `<div class="pm-mod-fam">
          <div class="pm-mod-row" data-txt="${esc(it.n)}" title="点击插入到笔记">
            <span class="pm-mod-txt">${esc(it.n)}</span>
            <span class="pm-mod-lv">${it.lv ? 'Lv.' + it.lv : ''}</span></div>
        </div>`;
        shown++;
      }
    }
  }
  if (!shown) html = '<div class="pm-mod-empty">没有匹配的装备</div>';
  list.innerHTML = html;
  list.querySelectorAll('[data-uk]').forEach(el => {
    el.querySelector('.pm-mod-row').addEventListener('click', () => {
      const it = uIndex[el.dataset.uk];
      if (!it) return;
      const txt = `传奇: ${it.n}${it.tl ? ` (${it.tl})` : ''}`;
      const ta = $('pmGeTxt');
      if (!ta.value.includes(it.n)) pmInsertNote(txt);   // 笔记里已有则不重复插
      autoAddGearGrants(it);
      save();
    });
  });
  list.querySelectorAll('.pm-mod-row[data-txt]').forEach(row => {
    row.addEventListener('click', () => {
      const txt = row.dataset.txt;
      pmInsertNote(txt);
      toast(`已插入基底: ${txt}`);
    });
  });
}
/* 词缀 / 基底 面板统一开关 */
async function openRefPanel(mode) {
  const panel = $('pmModPanel');
  if (!panel.hidden && pmMod.mode === mode) { hideRefPanel(); return; }
  pmMod.mode = mode;
  const ok = mode === 'mod' ? await ensureMods() : await ensureBases();
  if (!ok) {
    toast(mode === 'mod' ? '词缀数据加载失败 (data/mods_cn.js 缺失)' : '基底数据加载失败 (data/bases_cn.js 缺失)', 'err');
    return;
  }
  if (geSlot) {
    const ks = modKindOf(geSlot.sid);
    const st = mode === 'mod' ? pmMod : pmBase;
    if (ks.length && !ks.includes(st.kind)) {
      st.kind = ks[0]; st.cat = null;
      if (mode === 'mod') st.fam = null;
    }
    if (mode === 'mod') st.gen = null;
  }
  panel.hidden = false;
  if (mode === 'mod') { pmMod.fam = null; renderPmMods(); } else renderPmBases();
  $('pmGeModBtn').classList.toggle('on', mode === 'mod');
  $('pmGeBaseBtn').classList.toggle('on', mode === 'base');
  $('pmModSearch').focus({ preventScroll: true });
  panel.scrollIntoView({ block: 'end' });
}
$('pmGeModBtn').addEventListener('click', () => openRefPanel('mod'));
$('pmGeBaseBtn').addEventListener('click', () => openRefPanel('base'));
$('pmModSearch').addEventListener('input', () => {
  if (pmMod.mode === 'base') { pmBase.kw = $('pmModSearch').value; renderPmBases(); }
  else { pmMod.kw = $('pmModSearch').value; renderPmMods(); }
});

/* --- 弹窗开关 / 标签切换 / 快捷键 --- */
$('btnOpenSkill').addEventListener('click', () => openPlanModal('skill'));
$('btnOpenGear').addEventListener('click', () => openPlanModal('gear'));
$('pmClose').addEventListener('click', closePlanModal);
$('planModal').addEventListener('click', ev => { if (ev.target === $('planModal')) closePlanModal(); });
document.querySelectorAll('#planModal .pm-navtab').forEach(b => {
  b.addEventListener('click', () => {
    PM.tab = b.dataset.tab;
    PM.scene = 'list';
    PM.sel = -1;
    PM.cb = null;
    $('pmGearEditor').hidden = true;
    renderPlanModal();
  });
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && PM.open && !$('planModal').hidden) closePlanModal();
});

/* 侧栏摘要 */
function renderPlanSidebar() {
  const sub = $('planSub');
  if (sub) sub.textContent = `技能 ${S.skillPlans.length} 套 · 装备 ${S.gearSchemes.length} 套`;
}

/* ---------- 宝石选择器 (编年史 Gemcutting 分组: 技能/精魂按类别(锤/弓/战弩/战矛/节杖/元素/秘术/原始), 辅助按属性) ---------- */
/* 升华节点授予的技能 → 自动加入当前技能方案 (按名字匹配宝石) */
function addGrantedSkill(gsk) {
  const hit = Object.entries(GEMS).find(([k, g]) =>
    (g.t === 'active' || g.t === 'spirit') && (g.n === gsk || g.en === gsk));
  if (!hit) return;
  const sp = S.skillPlans[S.activeSkillPlan] || (S.skillPlans[S.activeSkillPlan] = { gems: [] });
  if (!sp.gems) sp.gems = [];
  if (!sp.gems.some(x => x.id === hit[0])) {
    sp.gems.push({ id: hit[0], sup: [] });
    toast(`已将授予技能「${hit[1].n}」加入技能方案「${sp.name}」`);
    if (PM.open) renderPlanModal();
  }
}
/* 宝石类别元数据: 数据驱动 (gemcat.json cats → gemcats.json / data.js), 1.0 加新武器类别零代码 */
const GC_META_DEFAULT = {
  mace: { label: '锤', color: '#c9803c', order: 1 },
  bow: { label: '弓', color: '#59b359', order: 2 },
  crossbow: { label: '战弩', color: '#b87848', order: 3 },
  spear: { label: '战矛', color: '#8fbf5a', order: 4 },
  quarterstaff: { label: '节杖', color: '#5f97dd', order: 5 },
  elemental: { label: '元素', color: '#5fa8dd', order: 6 },
  occult: { label: '秘术', color: '#9a6fd0', order: 7 },
  primal: { label: '原始', color: '#d3934a', order: 8 },
};
let GC_META = { ...GC_META_DEFAULT };
/* ---------- 简繁切换 (v0.9.11) ----------
   名称数据: 宝石 = poe2db /tw (权威) + GGG skills.po 原文; 天赋/升华 = passives.po 原文;
   基底/传奇 = poe2db /tw 分类页; 分类页签 = 静态映射。词缀文本暂仅简体。 */
const GC_CAT_TW = { mace: '錘', bow: '弓', crossbow: '戰弩', spear: '戰矛',
                    quarterstaff: '節杖', elemental: '元素', occult: '祕術', primal: '原始' };
function applyLang() {
  const tc = S.lang === 'tc';
  const swap = (o, f, tf) => {
    const tw = o[tf];
    if (!tw) return;
    if (o[f + 'sc'] === undefined) o[f + 'sc'] = o[f];
    if (o[f + 'sc'] !== tw) o[f] = tc ? tw : o[f + 'sc'];
  };
  for (const g of Object.values(GEMS)) swap(g, 'n', 'ntw');
  for (const v of Object.values(TREE.nodes)) swap(v, 'n', 'ntw');
  for (const c of TREE.classes) {
    swap(c, 'cn', 'ntw');
    for (const a of c.asc || []) swap(a, 'n', 'ntw');
  }
  if (BASES && BASES.slots) {
    for (const kd of Object.values(BASES.slots)) for (const cd of Object.values(kd)) {
      for (const it of [...(cd.bases || []), ...(cd.uniques || [])]) swap(it, 'n', 'ntw');
    }
  }
  for (const [key, m] of Object.entries(GC_META)) {
    const tw = GC_CAT_TW[key] || m.ntw;
    if (!tw) continue;
    if (m.lsc === undefined) m.lsc = m.label;
    m.label = tc ? tw : m.lsc;
  }
  updateLangBtn();
}
function updateLangBtn() {
  const b = $('langBtn');
  if (b) b.textContent = S.lang === 'tc' ? '简' : '繁';
}
function setLang(lang) {
  S.lang = lang;
  document.documentElement.lang = lang === 'tc' ? 'zh-TW' : 'zh-CN';
  applyLang();
  renderClass();
  refreshAll();
  if (PM.open) renderPlanModal();
  save();
  toast(lang === 'tc' ? '已切换到繁体名称 (poe2db /tw 权威)' : '已切换到简体名称');
}
$('langBtn').addEventListener('click', () => setLang(S.lang === 'tc' ? 'sc' : 'tc'));
function gpCatTabs() {
  return Object.entries(GC_META)
    .sort((a, b) => (a[1].order || 99) - (b[1].order || 99))
    .map(([key, m]) => ({ key, label: m.label || key, color: m.color, activeOnly: true }));
}

/* ---------- 职业面板 ---------- */
function renderClass() {
  const sel = $('classSel');
  sel.innerHTML = '';
  CLASSES().forEach((c, i) => {
    const o = document.createElement('option');
    o.value = i;
    o.textContent = `${c.cn} ${c.name}`;
    sel.appendChild(o);
  });
  sel.value = S.classIdx;
  const asc = $('ascSel');
  asc.innerHTML = '<option value="">未选择</option>';
  CLASSES()[S.classIdx].asc.forEach(a => {
    const o = document.createElement('option');
    o.value = a.id;
    o.textContent = a.n;
    asc.appendChild(o);
  });
  asc.value = CLASSES()[S.classIdx].asc.some(a => a.id === S.ascId) ? S.ascId : '';
  S.ascId = asc.value;
  placeClassArt();
}
$('classSel').addEventListener('change', () => {
  S.classIdx = +$('classSel').value;
  S.ascId = '';
  for (const st of S.stages) { st.nodes = []; st.wset = {}; st.asc = []; st.mc = {}; }
  for (const sp of S.skillPlans) { sp.gems = []; }
  S.activeStage = 0;
  renderClass();   // 立即重建升华下拉/职业立绘, 保证 UI 与状态同步
  refreshAll(); save();
  toast('已切换职业，方案已清空');
  focusXY(0, 0, 0.30);
});
$('ascSel').addEventListener('change', () => {
  S.ascId = $('ascSel').value;
  if (!S.ascId) for (const st of S.stages) { st.asc = []; st.mc = {}; }
  refreshAll(); save();
  focusAsc();
});

/* ---------- 顶栏事件 ---------- */
$('btnViewMode').addEventListener('click', () => {
  S.viewMode = S.viewMode === 'stage' ? 'cum' : 'stage';
  updateToggleBtns();
  refreshTreeVisual(); save();
  toast(S.viewMode === 'stage'
    ? '阶段视图: 只显示当前方案的加点（每个方案从职业起点独立加点）'
    : '累计视图: 叠加显示全部方案的加点');
});
$('btnResetView').addEventListener('click', () => focusXY(0, 0, 0.30));
$('btnFitAll').addEventListener('click', fitAll);
$('btnCheckUpd').addEventListener('click', () => { toast('正在检查更新...'); checkUpdate(true); });
$('fnToggle').addEventListener('change', ev => {
  S.fnOn = ev.target.checked;
  rebuildJewels(); save();
  toast(S.fnOn ? '已显示所有「无根之源」范围圈 (圆心=核心天赋)' : '已隐藏「无根之源」范围圈');
});
$('btnToggleLabel').addEventListener('click', () => {
  S.labelsOn = !S.labelsOn;
  updateToggleBtns();
  refreshLabels(); save();
});
document.querySelectorAll('#allocMode .btn').forEach(b => {
  b.addEventListener('click', () => {
    S.allocMode = +b.dataset.m;
    updateToggleBtns();
    refreshTreeVisual(); save();
  });
});
function updateToggleBtns() {
  $('btnToggleLabel').textContent = `节点名: ${S.labelsOn ? '开' : '关'}`;
  $('btnToggleLabel').classList.toggle('off', !S.labelsOn);
  $('btnViewMode').textContent = `视图: ${S.viewMode === 'stage' ? '当前阶段' : '累计'}`;
  document.querySelectorAll('#allocMode .btn').forEach(b => {
    b.classList.toggle('on', +b.dataset.m === S.allocMode);
  });
}

/* ---------- 导出 .build ---------- */
/* 输出官方字符串ID (IDREV 反查), 保证游戏内 Build Planner / Maxroll 可直接读取 */
function exportId(pid) { return IDREV[pid] || pid; }
/* 游戏内语义: level_interval = 节点持续分配的等级区间 (区间覆盖即显示引导)。
   节点在连续多个阶段出现 → 合并为单一连续区间 [首个阶段min, 末个阶段max];
   某阶段被洗掉 → 区间在该阶段前结束, 游戏内后续等级不再显示该节点 */
function collectPassiveRuns() {
  const runs = new Map();   // key: pid|ws → { pid, ws, s, e }
  S.stages.forEach(st => {
    if (!st.wset) st.wset = {};
    if (!st.asc) st.asc = [];
    const s = st.min, e = st.max;
    const touch = (pid, ws, choice) => {
      const n = NODES()[pid];
      if (!n || n.free || n.cs || n.as0 || pid === startPid()) return;
      if (ws && n.j) return;
      const key = pid + '|' + ws;
      const r = runs.get(key);
      if (r && s <= r.e + 1) { r.e = Math.max(r.e, e); if (choice && !r.choice) r.choice = choice; }   // 与上一区间相邻 → 延长
      else runs.set(key, { pid, ws, s, e, choice });
    };
    for (const pid of st.nodes) touch(pid, 0);
    for (const [pid, ws] of Object.entries(st.wset)) touch(pid, ws);
    for (const pid of st.asc) touch(pid, 0, (st.mc || {})[pid]);   // 升华点: 跟随阶段等级区间 (含二选一效果)
  });
  return [...runs.values()];
}
/* 珠宝孔 → additional_text: 机器标记 [jw t s]/[jwu slug]/[jwv 分支]/[jwf 核心]/[jxa 词缀] 供导入解析 + 游戏内悬停可见的人话说明 */
function jewelNote(jw) {
  const tc = S.lang === 'tc';
  const lines = [];
  if (jw.uq) {   // 传奇珠宝: 名称 + 分支/核心绑定 + 标记
    let l = `传奇珠宝: ${uqName(jw.uq, tc)}`;
    if (jw.uqv) l += ` · 分支: ${branchOf(jw.uq, jw.uqv, tc)}`;
    if (jw.fnk) { const kn = NODES()[jw.fnk]; l += ` · 绑定核心天赋: ${kn ? kn.n : jw.fnk}`; }
    l += ` [jwu ${jw.uq}]`;
    if (jw.uqv) l += `[jwv ${jw.uqv}]`;
    if (jw.fnk) l += `[jwf ${exportId(jw.fnk)}]`;
    lines.push(l);
  }
  const def = JEWEL_TYPES[jw.t];
  if (def) {
    let txt, sizeIdx;
    if (def.disc) {
      if (def.fixed) txt = `${def.label.replace(/^\S+\s/, '')} · 固定${def.fixed}`;
      else {
        sizeIdx = (jw.t === 'lost' && JEWELS) ? lostSizeIdx(jw) : clamp(jw.s, 0, JEWEL_DISC.length - 1);
        let prefix = def.label.replace(/^\S+\s/, '');
        if (jw.t === 'lost' && jw.base) {   // 失落珠宝带基底名
          const lb = (JEWELS.lost_bases || []).find(x => x.key === jw.base);
          if (lb) prefix += `·${(tc && lb.ntw) ? lb.ntw : lb.n}`;
        }
        txt = `${prefix} · ${JEWEL_DISC_NAMES[sizeIdx]}盘 (半径${JEWEL_DISC[sizeIdx]})`;
      }
    } else {
      const i = clamp(jw.s, 0, MUTA_RINGS.length - 1);
      const [ri, ro] = MUTA_RINGS[i];
      txt = `${def.label.replace(/^\S+\s/, '')} · ${MUTA_NAMES[i]}环带 (${ri}–${ro})，内圈无效`;
    }
    lines.push(`建议插入: ${txt} [jw ${jw.t} ${sizeIdx !== undefined ? sizeIdx : jw.s}]`);
  }
  for (const a of (jw.affs || [])) {   // 选中词缀: 每条一行 + [jxa src i] 还原标记
    const t = affText(a, tc);
    if (t) lines.push(`词缀: ${t} [jxa ${a.src} ${a.i}]`);
  }
  if (jw.note) lines.push(`词缀备注: ${jw.note}`);
  return lines.length ? lines.join('\n') : null;
}
function buildExportObj() {
  const passives = [];
  for (const r of collectPassiveRuns()) {
    const item = { id: exportId(r.pid), level_interval: [r.s, r.e] };
    if (r.ws) item.weapon_set = r.ws;
    // 二选一已选效果 → additional_text 标记 (官方 schema 无 choice 字段)
    if (r.choice) {
      const cn = NODES()[r.choice] ? (NODES()[r.choice].n || '') : '';
      item.additional_text = `二选一已选: ${cn} [mc ${exportId(r.choice)}]`;
    }
    // 珠宝孔规划 → additional_text 悬停文本 (游戏内导入后悬停珠宝孔可见)
    const jw = NODES()[r.pid] && NODES()[r.pid].j && (S.jewels || {})[r.pid];
    if (jw) {
      const note = jewelNote(jw);
      if (note) item.additional_text = note;
    }
    passives.push(item);
  }
  const skills = [];
  for (const sp of S.skillPlans) {
    const iv = [sp.min, sp.max];
    for (const row of (sp.gems || [])) {
      const item = { id: row.id, level_interval: iv };
      if (row.sup && row.sup.length) item.support_skills = row.sup.slice();
      skills.push(item);
    }
  }
  const obj = { name: S.name || '我的流派' };
  // 装备方案 → 官方 inventory_slots (游戏内背包装备栏悬停蓝色图标可见)
  const inv = [];
  for (const gs of (S.gearSchemes || [])) {
    if (!gs || !gs.slots) continue;
    const iv = [clamp(+gs.min || 1, 0, 100), clamp(+gs.max || 100, 0, 100)];
    for (const [sid] of GEAR_SLOTS) {
      const txt = (gs.slots[sid] || '').trim();
      if (!txt) continue;
      inv.push({ inventory_id: sid, level_interval: iv, additional_text: txt });
    }
  }
  if (inv.length) obj.inventory_slots = inv;
  // 无根之源开关 → description 标记 (官方 schema 无 from_nothing 字段)
  if (S.desc || S.fnOn) obj.description = (S.desc ? S.desc + '\n' : '') + (S.fnOn ? '[fn]' : '');
  if (S.ascId) obj.ascendancy = S.ascId;
  if (passives.length) obj.passives = passives;
  if (skills.length) obj.skills = skills;
  return obj;
}
function doExport(filename) {
  const obj = buildExportObj();
  const passives = obj.passives || [], skills = obj.skills || [];
  const json = JSON.stringify(obj);
  const fname = (filename || S.name || 'build').replace(/[\\/:*?"<>|]/g, '_') + '.build';
  // 桌面版 (pywebview): WebView2 不处理 JS 下载 → 走原生保存对话框
  const pwApi = window.pywebview && window.pywebview.api;
  if (pwApi && pwApi.save_build) {
    toast('请选择保存位置...');
    const b64 = btoa(unescape(encodeURIComponent(json)));
    pwApi.save_build(fname, b64).then(r => {
      if (r === 'cancelled' || !r) toast('已取消保存');
      else toast(`已导出 ${passives.length} 个天赋 / ${skills.length} 个技能 → ${r}`);
    }).catch(e => toast('导出失败: ' + e, 'err'));
    return;
  }
  // 浏览器版: Blob 下载
  const blob = new Blob([json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fname;
  a.click();
  URL.revokeObjectURL(a.href);
  toast(`已导出 ${passives.length} 个天赋 / ${skills.length} 个技能`);
}
/* 导出对话框: 自定义文件名 */
$('btnExport').addEventListener('click', () => {
  $('exName').value = S.name || '';
  $('exportDlg').hidden = false;
  $('exName').focus();
});
$('exClose').addEventListener('click', () => { $('exportDlg').hidden = true; });
$('exportDlg').addEventListener('click', ev => { if (ev.target === $('exportDlg')) $('exportDlg').hidden = true; });
$('exConfirm').addEventListener('click', () => {
  const name = $('exName').value.trim();
  $('exportDlg').hidden = true;
  if (name && name !== S.name) { S.name = name; save(); }
  doExport(name);
});
$('exName').addEventListener('keydown', ev => { if (ev.key === 'Enter') $('exConfirm').click(); });

/* ---------- 导入 .build ---------- */
$('btnImport').addEventListener('click', async () => {
  // 桌面版 (pywebview): 走原生打开对话框 (file input 在 WebView2 下可能不可用)
  const pwApi = window.pywebview && window.pywebview.api;
  if (pwApi && pwApi.read_file_b64) {
    try {
      const b64 = await pwApi.read_file_b64('build');
      if (!b64) return;   // 用户取消
      const json = decodeURIComponent(escape(atob(b64)));
      doImport(JSON.parse(json));
    } catch (e) { toast('导入失败: ' + (e.message || e), 'err'); }
    return;
  }
  $('fileInput').click();
});
$('fileInput').addEventListener('change', ev => {
  const f = ev.target.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    try { doImport(JSON.parse(rd.result)); }
    catch (e) { toast('导入失败: ' + e.message, 'err'); }
  };
  rd.readAsText(f);
  ev.target.value = '';
});
function doImport(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('不是有效的 .build 文件');
  S = freshState();
  if (obj.name) S.name = obj.name;
  if (obj.description) S.desc = obj.description;
  S.stages.forEach(st => { if (!st.wset) st.wset = {}; });  // 职业匹配: 通过 passives 找起点
  if (obj.ascendancy) {
    for (let i = 0; i < CLASSES().length; i++) {
      if (CLASSES()[i].asc.some(a => a.id === obj.ascendancy)) { S.classIdx = i; break; }
    }
    S.ascId = obj.ascendancy;
  }
  // 珠宝范围圈: 仅保留仍在树上的珠宝孔条目
  S.jewels = {};
  if (obj.jewels && typeof obj.jewels === 'object') {   // 旧版自定义字段 (v0.8.6 导出)
    for (const [pid, jw] of Object.entries(obj.jewels)) {
      if (NODES()[pid] && NODES()[pid].j && jw && JEWEL_TYPES[jw.t]) S.jewels[pid] = { t: jw.t, s: jw.t === 'dark' ? 1 : clamp(+jw.s || 0, 0, 8) };
    }
  }
  S.fnOn = !!obj.from_nothing;   // 旧版
  if (/\[fn\]/.test(S.desc || '')) S.fnOn = true;   // 新版: description 标记
  /* 阶段重建 (与游戏内一致): 以 passives 区间起点划分阶段, 每阶段=该等级区间内已分配的全部天赋 (快照) */
  const rawPassives = (obj.passives || []).map(p => typeof p === 'string' ? { id: p } : p);
  const starts = [...new Set(rawPassives.map(p => (p.level_interval || [1, 100])[0]))].sort((a, b) => a - b);
  if (starts.length) {
    S.stages = starts.map((s0, i) => {
      const e0 = i + 1 < starts.length ? starts[i + 1] - 1 : 100;
      const def = defaultStages().find(st => st.min === s0 && st.max === e0);
      return { name: def ? def.name : `Lv.${s0}-${e0}`, min: s0, max: e0, pts: 0, nodes: [], wset: {}, asc: [], mc: {} };
    });
  }
  /* 区间 → 覆盖的全部阶段 (快照语义: 区间与阶段范围有交集即分配) */
  function stagesForInterval(iv) {
    const res = [];
    for (let i = 0; i < S.stages.length; i++) {
      const st = S.stages[i];
      if (iv[0] <= st.max && iv[1] >= st.min) res.push(i);
    }
    if (!res.length) {   // 兜底: 按起点找最近阶段
      let bi = 0;
      for (let i = 0; i < S.stages.length; i++) if (S.stages[i].min <= iv[0]) bi = i;
      res.push(bi);
    }
    return res;
  }
  let unknown = 0, idMapped = 0;
  for (const p of rawPassives) {
    // 官方/Maxroll 字符串ID → 数字节点ID
    const rawId = String(p.id ?? '');
    const pid = (IDMAP && IDMAP[rawId]) || rawId;
    if (IDMAP && IDMAP[rawId]) idMapped++;
    const n = NODES()[pid];
    if (!n) { unknown++; continue; }
    // additional_text 机器标记: 珠宝规划 [jw t s]/[jwu slug]/[jwv]/[jwf]/[jxa] / 二选一已选 [mc id] (官方字段携带)
    if (p.additional_text) {
      const at = String(p.additional_text);
      const jm = at.match(/\[jw (\w+) (\d+)\]/);
      if (jm && n.j && JEWEL_TYPES[jm[1]]) S.jewels[pid] = { t: jm[1], s: jm[1] === 'dark' || jm[1] === 'fn' ? 0 : clamp(+jm[2] || 0, 0, 8) };
      const jum = at.match(/\[jwu ([\w-]+)\]/);
      if (jum && n.j) {
        if (!S.jewels[pid]) S.jewels[pid] = { t: '', s: 0 };   // 传奇珠宝: 半径从数据取
        S.jewels[pid].uq = jum[1];
      }
      const jvm = at.match(/\[jwv (\w+)\]/);
      if (jvm && n.j && S.jewels[pid]) S.jewels[pid].uqv = jvm[1];
      const jfm = at.match(/\[jwf ([\w-]+)\]/);
      if (jfm && n.j) {
        if (!S.jewels[pid]) S.jewels[pid] = { t: 'fn', s: 0 };
        const kpid = (IDMAP && IDMAP[jfm[1]]) || jfm[1];
        if (NODES()[kpid] && NODES()[kpid].k) { S.jewels[pid].fnk = kpid; S.jewels[pid].t = 'fn'; }
      }
      const jxa = [...at.matchAll(/词缀: (.+?) \[jxa ([\w_]+) (\d+)\]/g)];
      if (jxa.length && n.j) {
        if (!S.jewels[pid]) S.jewels[pid] = { t: '', s: 0 };
        S.jewels[pid].affs = jxa.map(m => ({ src: m[2], i: +m[3] }));
        const lbm = jxa.map(m => m[2]).find(s2 => s2.startsWith('lost_'));
        if (lbm && S.jewels[pid].t === 'lost') S.jewels[pid].base = lbm.slice(5);   // 失落珠宝基底归属
      }
      const nmm = at.match(/词缀备注: ?([\s\S]*)$/);
      if (nmm && n.j) {
        if (!S.jewels[pid]) S.jewels[pid] = { t: '', s: 0 };
        S.jewels[pid].note = nmm[1].trim();
      }
      const cm = at.match(/\[mc (\S+)\]/);
      if (cm && n.mc) {
        const cpid = (IDMAP && IDMAP[cm[1]]) || cm[1];
        p._choice = NODES()[cpid] && NODES()[cpid].mco && mcHubOf(cpid) === pid ? cpid : null;
      }
    }
    if (n.free || n.cs) continue;   // 珠宝插槽(j)是路径一部分, 照常分配
    if (n.a) {
      if (n.as0 || pid === startPid()) continue;
      const iv = p.level_interval || [1, 100];
      for (const si of stagesForInterval(iv)) {
        const st = S.stages[si];
        if (!st.asc) st.asc = [];
        if (n.mc) {   // 二选一中枢: 本体占1点, 已选效果来自 p.choice (旧) 或 additional_text [mc] 标记 (新)
          if (!st.asc.includes(pid)) st.asc.push(pid);
          const ch = p._choice || p.choice;
          if (ch) {
            const cpid = (IDMAP && IDMAP[ch]) || ch;
            if (NODES()[cpid] && NODES()[cpid].mco && mcHubOf(cpid) === pid) mcChosen(st)[pid] = cpid;
          }
        } else if (n.mco && mcHubOf(pid)) {   // 二选一选项条目 (旧版导出): 转为中枢占点+效果记录
          const h = mcHubOf(pid);
          if (!st.asc.includes(h)) st.asc.push(h);
          mcChosen(st)[h] = pid;
        } else if (!st.asc.includes(pid)) {
          st.asc.push(pid);
        }
      }
      continue;
    }
    if (pid === startPid()) continue;
    const iv = p.level_interval || [1, 100];
    for (const si of stagesForInterval(iv)) {
      const st = S.stages[si];
      if (p.weapon_set) {
        if (!st.wset) st.wset = {};
        st.wset[pid] = p.weapon_set;
      } else if (!st.nodes.includes(pid)) {
        st.nodes.push(pid);
      }
    }
  }
  /* 技能方案独立重建: 以 skills 区间起点划分方案, 每条技能按区间起点落入对应方案 */
  const rawSkills = (obj.skills || []).map(sk => typeof sk === 'string' ? { id: sk } : sk);
  const skStarts = [...new Set(rawSkills.map(sk => (sk.level_interval || [1, 100])[0]))].sort((a, b) => a - b);
  if (skStarts.length) {
    S.skillPlans = skStarts.map((s0, i) => {
      const e0 = i + 1 < skStarts.length ? skStarts[i + 1] - 1 : 100;
      const def = defaultSkillPlans().find(sp => sp.min === s0 && sp.max === e0);
      return { name: def ? def.name : `Lv.${s0}-${e0}`, min: s0, max: e0, gems: [] };
    });
  }
  function skillPlanForInterval(iv) {
    let bi = 0;
    for (let i = 0; i < S.skillPlans.length; i++) if (S.skillPlans[i].min <= iv[0]) bi = i;
    return bi;
  }
  for (const item of rawSkills) {
    if (!GEMS[item.id]) { unknown++; continue; }
    const iv = item.level_interval || [1, 100];
    const sups = (item.support_skills || []).map(x => typeof x === 'string' ? x : x.id).filter(id => GEMS[id]);
    const sp = S.skillPlans[skillPlanForInterval(iv)];
    if (!sp.gems) sp.gems = [];
    if (sp.gems.some(g => g.id === item.id)) continue;
    sp.gems.push({ id: item.id, sup: sups.slice() });
  }
  // 预算对齐实际点数, 避免导入后显示超额
  for (const st of S.stages) st.pts = st.nodes.length;
  /* 装备笔记 → 装备方案 (官方 inventory_slots 字段) */
  if (Array.isArray(obj.inventory_slots) && obj.inventory_slots.length) {
    const ivs = new Set();
    const slots = {};
    for (const it of obj.inventory_slots) {
      const found = GEAR_SLOTS.find(([s]) => s === (it && it.inventory_id));
      if (!found) continue;
      let txt = '';
      if (it.unique_name) txt += `传奇: ${it.unique_name}\n`;
      if (it.additional_text) txt += it.additional_text;
      txt = txt.trim();
      if (!txt) continue;
      const iv = it.level_interval;
      if (Array.isArray(iv)) { txt = `[Lv.${iv[0]}-${iv[1]}] ` + txt; ivs.add(`${+iv[0] || 0}-${+iv[1] || 0}`); }
      else if (Number.isFinite(iv)) { txt = `[Lv.${iv}] ` + txt; ivs.add(`${iv}-${iv}`); }
      slots[found[0]] = slots[found[0]] ? slots[found[0]] + '\n' + txt : txt;
    }
    if (Object.keys(slots).length) {
      let gmin = 1, gmax = 100;
      if (ivs.size === 1) { const [a, b] = [...ivs][0].split('-').map(Number); gmin = a || 1; gmax = b || 100; }
      S.gearSchemes = [{ name: '导入装备', min: clamp(gmin, 1, 100), max: clamp(gmax, 1, 100), slots }];
      S.gearActive = 0;
    }
  }
  sanitizeMc();
  $('fnToggle').checked = S.fnOn;
  if (unknown) toast(`导入完成，${unknown} 个未知条目已跳过${idMapped ? ` (识别 ${idMapped} 个官方ID)` : ''}`);
  else toast(`导入成功${idMapped ? ` (${idMapped} 个天赋ID)` : ''}`);
  renderClass();
  refreshAll();
  save();
  focusXY(0, 0, 0.30);
}

/* ---------- 总刷新 ---------- */
function refreshAll() {
  renderStages();
  renderPlanSidebar();
  placeClassArt();
  refreshTreeVisual();
  refreshAscOverlay();
  refreshLabels();
  // 珠宝孔退点后自动移除其珠宝; 重画范围圈
  const alloc = allocatedSet();
  for (const pid of Object.keys(S.jewels || {})) {
    if (!alloc.has(pid)) delete S.jewels[pid];
  }
  rebuildJewels();
  renderPlanModal();   // 弹窗打开时同步 (输入中的 textarea 由其内部守卫跳过)
}

function sanitizeGear() {
  if (!Array.isArray(S.gearSchemes) || !S.gearSchemes.length) S.gearSchemes = defaultGearSchemes();
  S.gearSchemes.forEach(gs => {
    if (!gs || typeof gs !== 'object') gs = S.gearSchemes[0];
    if (!gs.name) gs.name = '装备方案';
    gs.min = clamp(+gs.min || 1, 1, 100);
    gs.max = clamp(+gs.max || 100, gs.min, 100);
    if (!gs.slots || typeof gs.slots !== 'object') gs.slots = {};
    for (const sid of Object.keys(gs.slots)) {
      if (!ALL_SLOTS.some(([s]) => s === sid) || !gs.slots[sid]) delete gs.slots[sid];
    }
  });
  if (!Number.isInteger(S.gearActive) || S.gearActive < 0 || S.gearActive >= S.gearSchemes.length) S.gearActive = 0;
}

/* ---------- 启动 ---------- */
/* file:// 协议下 fetch 被浏览器安全策略拦截 → 注入 data/data.js 兜底 */
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => rej(new Error('加载失败: ' + src));
    document.head.appendChild(s);
  });
}
async function boot() {
  let t, g, m, cats = null;
  if (window.__POE2_DATA) {
    ({ tree: t, gems: g, ids: m, cats } = window.__POE2_DATA);
  } else {
    try {
      [t, g, m, cats] = await Promise.all([
        fetch('data/tree.json').then(r => r.json()),
        fetch('data/gems.json').then(r => r.json()),
        fetch('data/maxroll_ids.json').then(r => r.json()).catch(() => null),
        fetch('data/gemcats.json').then(r => r.json()).catch(() => null),
      ]);
    } catch (e) {
      try {
        await loadScript('data/data.js');
        ({ tree: t, gems: g, ids: m, cats } = window.__POE2_DATA || {});
      } catch (e2) {
        document.body.insertAdjacentHTML('beforeend',
          '<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:#c88;font:14px/1.7 sans-serif;text-align:center;white-space:pre-wrap">数据加载失败。\n若直接双击打开 HTML，请确保 data/data.js 与 index.html 同目录结构完整；\n或改用本地服务启动：python -m http.server 8642</div>');
        return;
      }
    }
  }
  TREE = t; GEMS = g;
  IDMAP = m;
  if (cats && cats.cats) GC_META = { ...GC_META_DEFAULT, ...cats.cats };
  if (m) IDREV = Object.fromEntries(Object.entries(m).map(([s, n]) => [n, s]));
  buildAdj();
  S = load() || freshState();
  if (!S.stages || !S.stages.length) S.stages = defaultStages();
  S.stages.forEach(st => { if (!st.wset) st.wset = {}; });
  if (!S.skillPlans || !S.skillPlans.length) S.skillPlans = defaultSkillPlans();
  if (S.activeSkillPlan === undefined) S.activeSkillPlan = 0;
  // 旧版存档迁移: 阶段内嵌 gems 拆分为独立技能方案
  for (const st of S.stages) {
    if (!st.gems || !st.gems.length) { delete st.gems; continue; }
    let sp = S.skillPlans.find(p => p.min <= st.min && st.min <= p.max);
    if (!sp) {
      sp = { name: st.name, min: st.min, max: st.max, gems: [] };
      S.skillPlans.push(sp);
    }
    for (const g of st.gems) if (!sp.gems.some(x => x.id === g.id)) sp.gems.push(g);
    delete st.gems;
  }
  // v0.8.0 迁移: 升华加点从全局 S.ascAlloc 并入各阶段 (旧方案整体归入第一阶段)
  if (S.ascAlloc && S.ascAlloc.length) {
    const a0 = S.stages[0].asc || (S.stages[0].asc = []);
    for (const p of S.ascAlloc) {
      const nn = NODES()[p];
      if (nn && !nn.as0 && !a0.includes(p)) a0.push(p);
    }
    delete S.ascAlloc;
  }
  for (const st of S.stages) if (!st.asc) st.asc = [];
  sanitizeMc();
  if (S.allocMode === undefined) S.allocMode = 0;
  if (!S.jewels || typeof S.jewels !== 'object') S.jewels = {};
  if (S.fnOn === undefined) S.fnOn = false;
  if (S.lang === undefined) S.lang = 'sc';
  applyLang();
  sanitizeGear();
  // 旧版存档迁移: 全局武器点并入当前阶段 (各阶段方案独立)
  if (S.wset && Object.keys(S.wset).length) {
    const t = S.stages[Math.min(S.activeStage || 0, S.stages.length - 1)];
    Object.assign(t.wset, S.wset);
    delete S.wset;
  }
  pruneOrphans();
  buildTreeDom();
  initPanZoom();
  renderClass();
  updateToggleBtns();
  refreshAll();
  $('fnToggle').checked = S.fnOn;
  focusXY(0, 0, 0.30);
  checkUpdate(false);   // 启动时静默自检 GitHub 新版本
  window.__poeplan = {
    focusOn, focusAsc, fitAll, focusXY,
    state: () => S,
    view: () => ({ ...view }),
    TREE, GEMS,
    refreshTreeVisual, stageOfWset, stageOfNode, wsetOf, doImport, buildExportObj, IDMAP,
    APP_VERSION, checkUpdate,
    JEWELS: () => JEWELS,
  };
}
boot();
