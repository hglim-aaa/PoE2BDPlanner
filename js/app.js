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
  return [
    { name: '第一章', min: 1, max: 14, pts: 15, nodes: [], asc: [], mc: {} },
    { name: '第二章', min: 15, max: 29, pts: 17, nodes: [], asc: [], mc: {} },
    { name: '第三章', min: 30, max: 42, pts: 15, nodes: [], asc: [], mc: {} },
    { name: '第四章', min: 43, max: 52, pts: 12, nodes: [], asc: [], mc: {} },
    { name: '间章·终局前夕', min: 53, max: 59, pts: 15, nodes: [], asc: [], mc: {} },
    { name: '终局', min: 60, max: 100, pts: 41, nodes: [], asc: [], mc: {} },
  ];
}
/* 技能方案与天赋阶段完全独立, 各自维护等级区间 */
function defaultSkillPlans() {
  return [
    { name: '第一章', min: 1, max: 14, gems: [] },
    { name: '第二章', min: 15, max: 29, gems: [] },
    { name: '第三章', min: 30, max: 42, gems: [] },
    { name: '终局', min: 60, max: 100, gems: [] },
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
  };
}

/* ---------- 珠宝范围圈 (官方数值: PoB2 数据挖掘) ---------- */
const JEWEL_DISC = [1000, 1150, 1300, 1500];            // 圆盘半径: 小/中/大/超大
const JEWEL_DISC_NAMES = ['小', '中', '大', '超大'];
const MUTA_RINGS = [[650,950],[800,1100],[950,1250],[1100,1400],[1250,1550],[1400,1700],[1650,1950],[1800,2100]];
const MUTA_NAMES = ['极小', '小', '中小', '中', '中大', '大', '极大', '巨大'];
const JEWEL_TYPES = {
  lost: { label: '💛 失落珠宝', col: '#f0c060', fill: 'rgba(240,192,96,.13)', disc: true },
  muta: { label: '💜 可控变形', col: '#c26df0', fill: 'rgba(194,109,240,.14)', disc: false },
  dark: { label: '💙 力抗黑暗', col: '#6db9f0', fill: 'rgba(109,185,240,.13)', disc: true, fixed: '中盘 (半径1150)' },  // 游戏内固定中盘, 不可调
};
const FN_R = 1000;   // 无根之源: 固定小盘, 圆心在绑定的核心天赋上

/* ---------- 更新自检 ---------- */
const APP_VERSION = '0.8.8';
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

function openJewelMenu(pid, ev) {
  const menu = $('jewelMenu');
  if (!jewelAllocated(pid)) { toast('先给珠宝孔分配点数，才能插入珠宝', 'err'); return; }
  menu.innerHTML = '';
  const title = document.createElement('div');
  title.className = 'jm-title';
  title.textContent = '珠宝孔 ' + pid + ' — 选择插入的珠宝';
  menu.appendChild(title);
  const cur = S.jewels[pid];
  const addBtn = (text, cls, fn) => {
    const b = document.createElement('button');
    b.textContent = text;
    if (cls) b.className = cls;
    b.addEventListener('click', () => { fn(); });
    menu.appendChild(b);
  };
  for (const [tk, def] of Object.entries(JEWEL_TYPES)) {
    const head = document.createElement('button');
    head.className = 'jm-head';
    head.textContent = def.label;
    menu.appendChild(head);
    if (def.disc) {
      if (def.fixed) {   // 固定范围珠宝 (力抗黑暗): 只有一个插入选项
        const on = cur && cur.t === tk;
        addBtn(`　固定${def.fixed}${on ? ' ✓' : ''}`, on ? 'jm-on' : '', () => {
          S.jewels[pid] = { t: tk, s: 1 };
          closeJewelMenu(); rebuildJewels(); save();
          toast(`已插入${def.label.replace(/^\S+\s/, '')}：${def.fixed}`);
        });
      } else JEWEL_DISC.forEach((r, i) => {
        const on = cur && cur.t === tk && cur.s === i;
        addBtn(`　半径 ${r}（${JEWEL_DISC_NAMES[i]}盘）${on ? ' ✓' : ''}`, on ? 'jm-on' : '', () => {
          S.jewels[pid] = { t: tk, s: i };
          closeJewelMenu(); rebuildJewels(); save();
          toast(`已插入${def.label.replace(/^\S+\s/, '')}：${JEWEL_DISC_NAMES[i]}盘 (半径${r})`);
        });
      });
    } else {
      MUTA_RINGS.forEach(([ri, ro], i) => {
        const on = cur && cur.t === tk && cur.s === i;
        addBtn(`　${MUTA_NAMES[i]}环带 ${ri}–${ro}${on ? ' ✓' : ''}`, on ? 'jm-on' : '', () => {
          S.jewels[pid] = { t: tk, s: i };
          closeJewelMenu(); rebuildJewels(); save();
          toast(`已插入可控变形：${MUTA_NAMES[i]}环带 (${ri}–${ro})，内圈无效`);
        });
      });
    }
  }
  if (cur) {
    addBtn('✕ 移除珠宝', 'jm-remove', () => {
      delete S.jewels[pid];
      closeJewelMenu(); rebuildJewels(); save();
      toast('已移除珠宝');
    });
  }
  menu.hidden = false;
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  const px = Math.min(ev.clientX, window.innerWidth - mw - 12);
  const py = Math.min(ev.clientY, window.innerHeight - mh - 12);
  menu.style.left = Math.max(8, px) + 'px';
  menu.style.top = Math.max(8, py) + 'px';
}
function closeJewelMenu() { $('jewelMenu').hidden = true; }
document.addEventListener('click', ev => {
  if (!ev.target.closest || !ev.target.closest('#jewelMenu')) closeJewelMenu();
});
document.addEventListener('contextmenu', ev => { if (!ev.target.closest || !ev.target.closest('#jewelMenu')) closeJewelMenu(); });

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
    const def = JEWEL_TYPES[jw.t];
    if (!def) continue;
    if (def.disc) {
      const r = def.fixed ? JEWEL_DISC[1] : JEWEL_DISC[clamp(jw.s, 0, JEWEL_DISC.length - 1)];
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
const CLIP = { stage: null, plan: null };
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
  $('btnPasteStage').style.display = CLIP.stage ? '' : 'none';
  $('btnPastePlan').style.display = CLIP.plan ? '' : 'none';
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
$('btnPastePlan').addEventListener('click', () => {
  if (!CLIP.plan) return;
  const last = S.skillPlans[S.skillPlans.length - 1];
  const min = clamp(last.max + 1, 1, 100);
  const pl = { name: '新方案', min, max: Math.min(100, min + 10), gems: [] };
  S.skillPlans.push(pl);
  planPasteInto(pl, CLIP.plan, CLIP.plan.name);
  S.activeSkillPlan = S.skillPlans.length - 1;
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
function renderSkillPlans() {
  const list = $('skillPlanList');
  list.innerHTML = '';
  const sp = curSP();
  $('skillPlanSub').textContent = `${sp.name} · Lv.${sp.min}-${sp.max}`;
  S.skillPlans.forEach((pl, i) => {
    const div = document.createElement('div');
    div.className = 'stage-item' + (i === S.activeSkillPlan ? ' on' : '');
    div.innerHTML = `
      <span class="st-name" title="点击改名">${esc(pl.name)}</span>
      <span class="st-range" title="点击修改等级区间 (后续方案自动衔接)">Lv.${pl.min}-${pl.max}</span>
      <span class="st-range">${(pl.gems || []).length} 技能</span>
      <button class="st-cp st-copy" title="复制本方案技能">⧉</button>
      <button class="st-cp st-paste" title="粘贴剪贴板的技能到本方案 (覆盖)">📋</button>
      <button class="st-del" title="删除方案">✕</button>`;
    div.addEventListener('click', ev => {
      if (ev.target.classList.contains('st-del') || ev.target.classList.contains('st-cp') ||
          ev.target.closest('.st-cp') || ev.target.closest('.st-range') ||
          ev.target.classList.contains('st-name') && ev.detail === 2) return;
      S.activeSkillPlan = i;
      refreshAll(); save();
    });
    makeRangeEditable(div.querySelector('.st-range'), pl, S.skillPlans);
    div.querySelector('.st-name').addEventListener('dblclick', () => {
      const span = div.querySelector('.st-name');
      const inp = document.createElement('input');
      inp.className = 'st-name-edit';
      inp.value = pl.name;
      span.replaceWith(inp);
      inp.focus(); inp.select();
      const done = () => {
        pl.name = inp.value.trim() || pl.name;
        refreshAll(); save();
      };
      inp.addEventListener('blur', done);
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
    });
    div.querySelector('.st-del').addEventListener('click', () => {
      if (S.skillPlans.length <= 1) { toast('至少保留一个技能方案', 'err'); return; }
      S.skillPlans.splice(i, 1);
      if (S.activeSkillPlan >= S.skillPlans.length) S.activeSkillPlan = S.skillPlans.length - 1;
      refreshAll(); save();
    });
    div.querySelector('.st-copy').addEventListener('click', () => {
      CLIP.plan = planClipFrom(pl);
      pasteBtnsVisible();
      toast(`已复制「${pl.name}」的技能: ${planClipSummary(pl)} — 可粘贴到其他方案或"粘贴为新方案"`);
    });
    div.querySelector('.st-paste').addEventListener('click', () => {
      if (!CLIP.plan) { toast('剪贴板为空，请先点击某个方案的 ⧉ 复制', 'err'); return; }
      planPasteInto(pl, CLIP.plan, CLIP.plan.name);
      refreshAll(); save();
    });
    list.appendChild(div);
  });
  pasteBtnsVisible();
}
$('btnAddSkillPlan').addEventListener('click', () => {
  const last = S.skillPlans[S.skillPlans.length - 1];
  const min = clamp(last.max + 1, 1, 100);
  S.skillPlans.push({ name: '新方案', min, max: Math.min(100, min + 10), gems: [] });
  if (last.max >= 100) toast('上一方案已到 100 级，新方案区间为 Lv.100-100，可点击区间数字修改', 'err');
  S.activeSkillPlan = S.skillPlans.length - 1;
  refreshAll(); save();
});
function renderSkills() {
  const list = $('skillList');
  list.innerHTML = '';
  const sp = curSP();
  const gems = sp.gems;
  if (!gems.length) {
    list.innerHTML = '<div class="panel-note">当前技能方案还没有技能。点击下方按钮添加主动技能，再挂辅助宝石。</div>';
  }
  gems.forEach((row, ri) => {
    const g = GEMS[row.id];
    const div = document.createElement('div');
    div.className = 'gem-row';
    let html = `<div class="gr-main">
      <span class="gr-tag active">主动</span>
      <span class="gr-name" title="${esc(row.id)}">${esc(g ? g.n : row.id)}</span>
      <button class="gr-del" title="删除">✕</button></div>`;
    const sups = row.sup || [];
    if (sups.length) {
      html += `<div class="gr-sups">`;
      sups.forEach((sp, si2) => {
        const sg = GEMS[sp];
        html += `<span class="gem-chip" data-si="${si2}" title="点击移除">${esc(sg ? sg.n : sp)}<span class="x">✕</span></span>`;
      });
      html += `</div>`;
    }
    html += `<div style="margin-top:5px"><button class="gem-add-sup">＋ 辅助宝石</button></div>`;
    div.innerHTML = html;
    div.querySelector('.gr-del').addEventListener('click', () => {
      gems.splice(ri, 1); renderSkills(); save();
    });
    div.querySelectorAll('.gem-chip').forEach(ch => {
      ch.addEventListener('click', () => {
        row.sup.splice(+ch.dataset.si, 1); renderSkills(); save();
      });
    });
    div.querySelector('.gem-add-sup').addEventListener('click', () => {
      openGemPicker('选择辅助宝石', 'support', sp => {
        if (!row.sup) row.sup = [];
        if (row.sup.includes(sp)) { toast('该辅助宝石已添加', 'err'); return; }
        row.sup.push(sp); renderSkills(); save();
      }, row);
    });
    list.appendChild(div);
  });
}
$('btnAddSkill').addEventListener('click', () => {
  openGemPicker('选择主动技能宝石', 'active', id => {
    curSP().gems.push({ id, sup: [] });
    renderSkills(); save();
  });
});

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
  }
}
let gpCb = null;
let gpState = { type: 'active', forRow: null, tab: 'all' };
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
function gpCatTabs() {
  return Object.entries(GC_META)
    .sort((a, b) => (a[1].order || 99) - (b[1].order || 99))
    .map(([key, m]) => ({ key, label: m.label || key, color: m.color, activeOnly: true }));
}
function GP_TABS() {
  return [
    { key: 'all', label: '全部' },
    ...gpCatTabs(),
    { key: 'str', label: '力量', color: '#e05243' },
    { key: 'dex', label: '敏捷', color: '#59b359' },
    { key: 'int', label: '智慧', color: '#5f97dd' },
    { key: 'gen', label: '通用', color: '#b8b8b8' },
    { key: 'other', label: '其他', color: '#7d8699' },
  ];
}
/* 主动/精魂: 按编年史类别 (可属多组); 无分类→other。辅助: 按属性 */
function gemGroupOf(g) {
  if (gpState.type === 'support') {
    if (g.c === 'r') return 'str';
    if (g.c === 'g') return 'dex';
    if (g.c === 'b') return 'int';
    return 'gen';
  }
  return (g.gc && g.gc[0]) ? 'gc' : 'other';
}
function openGemPicker(title, type, cb, forRow) {
  $('gpTitle').textContent = title;
  gpCb = cb;
  gpState = { type, forRow: forRow || null, tab: 'all' };
  $('gpSearch').value = '';
  renderGemList();
  $('gemPicker').hidden = false;
  $('gpSearch').focus();
}
function renderGemList() {
  const list = $('gpList');
  list.innerHTML = '';
  // 顶部标签页
  const tabs = $('gpTabs');
  tabs.innerHTML = '';
  const visTabs = GP_TABS().filter(t => t.key === 'all' || t.key === 'other' ||
    (gpState.type === 'active' ? t.activeOnly : !t.activeOnly && ['str', 'dex', 'int', 'gen'].includes(t.key)));
  visTabs.forEach(t => {
    const btn = document.createElement('button');
    btn.className = 'gp-tab' + (gpState.tab === t.key ? ' on' : '');
    btn.textContent = t.label;
    if (t.color) btn.style.setProperty('--tab-c', t.color);
    btn.addEventListener('click', () => { gpState.tab = t.key; renderGemList(); });
    tabs.appendChild(btn);
  });
  const kw = $('gpSearch').value.trim().toLowerCase();
  const rec = (gpState.type === 'support' && gpState.forRow && GEMS[gpState.forRow.id]) ? (GEMS[gpState.forRow.id].sup || []) : [];
  // 收集去重 + 分组 (主动技能按编年史类别可入多组; 组内按等阶/等级排序)
  const seen = new Set();
  const groups = {};
  const orderTabs = gpState.tab === 'all' ? visTabs.map(t => t.key) : [gpState.tab];
  for (const [k, g] of Object.entries(GEMS)) {
    if (g.t !== gpState.type && !(gpState.type === 'active' && g.t === 'spirit')) continue;
    if (/\[DNT/i.test(g.n) || /\[DNT/i.test(g.en)) continue;   // 未实装占位宝石
    if (seen.has(g.n)) continue; seen.add(g.n);
    if (kw && !g.n.toLowerCase().includes(kw) && !g.en.toLowerCase().includes(kw)) continue;
    if (gpState.type === 'active') {
      const cats = (g.gc && g.gc.length) ? g.gc : ['other'];
      for (const cat of cats) {
        if (gpState.tab !== 'all' && gpState.tab !== cat) continue;
        (groups[cat] = groups[cat] || []).push([k, g]);
      }
    } else {
      const grp = gemGroupOf(g);
      if (gpState.tab !== 'all' && gpState.tab !== grp) continue;
      (groups[grp] = groups[grp] || []).push([k, g]);
    }
  }
  let shown = 0;
  for (const grp of orderTabs) {
    const arr = groups[grp];
    if (!arr || !arr.length) continue;
    // 组内排序: 先等阶/等级, 后名称
    arr.sort((a, b) => (a[1].gl || 0) - (b[1].gl || 0) || a[1].n.localeCompare(b[1].n, 'zh'));
    let def = GP_TABS().find(t => t.key === grp);
    let label, color;
    if (gpState.type === 'active' && grp !== 'other') { label = (GC_META[grp] || {}).label || grp; color = (GC_META[grp] || {}).color; }
    else { label = def ? def.label : grp; color = def ? def.color : '#b8b8b8'; }
    const h = document.createElement('div');
    h.className = 'gp-group';
    h.innerHTML = `<span class="gp-group-dot" style="background:${color || '#b8b8b8'}"></span>${label} · ${arr.length}`;
    list.appendChild(h);
    for (const [k, g] of arr) {
      const div = document.createElement('div');
      div.innerHTML = `<span>${esc(g.n)}</span>` +
        (g.gt ? `<span class="gp-sub">${gpState.type === 'active' ? 'T' + g.gt + ' Lv.' + g.gl : 'Lv.' + g.gl}</span>` : '') +
        (g.en !== g.n ? `<span class="gp-sub">${esc(g.en)}</span>` : '') +
        (rec.includes(k) ? '<span class="gp-sub">★推荐</span>' : '');
      div.className = 'gp-item';
      div.addEventListener('click', () => {
        $('gemPicker').hidden = true;
        gpCb(k);
      });
      list.appendChild(div);
      shown++;
    }
  }
  if (!shown) list.innerHTML = '<div class="panel-note">没有匹配的宝石</div>';
}
$('gpSearch').addEventListener('input', () => renderGemList());
$('gpClose').addEventListener('click', () => { $('gemPicker').hidden = true; });
$('gemPicker').addEventListener('click', ev => {
  if (ev.target === $('gemPicker')) $('gemPicker').hidden = true;
});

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
/* 珠宝孔 → additional_text: 机器标记 [jw t s] 供导入解析 + 游戏内悬停可见的人话说明 */
function jewelNote(jw) {
  const def = JEWEL_TYPES[jw.t];
  if (!def) return null;
  const nm = def.label.replace(/^\S+\s/, '');
  let txt;
  if (def.disc) {
    if (def.fixed) txt = `${nm} · 固定${def.fixed}`;
    else {
      const i = clamp(jw.s, 0, JEWEL_DISC.length - 1);
      txt = `${nm} · ${JEWEL_DISC_NAMES[i]}盘 (半径${JEWEL_DISC[i]})`;
    }
  } else {
    const i = clamp(jw.s, 0, MUTA_RINGS.length - 1);
    const [ri, ro] = MUTA_RINGS[i];
    txt = `${nm} · ${MUTA_NAMES[i]}环带 (${ri}–${ro})，内圈无效`;
  }
  return `建议插入: ${txt} [jw ${jw.t} ${jw.s}]`;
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
    // additional_text 机器标记: 珠宝规划 [jw t s] / 二选一已选 [mc id] (官方字段携带)
    if (p.additional_text) {
      const at = String(p.additional_text);
      const jm = at.match(/\[jw (\w+) (\d+)\]/);
      if (jm && n.j && JEWEL_TYPES[jm[1]]) S.jewels[pid] = { t: jm[1], s: jm[1] === 'dark' ? 1 : clamp(+jm[2] || 0, 0, 8) };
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
  renderSkillPlans();
  renderSkills();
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
  };
}
boot();
