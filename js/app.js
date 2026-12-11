/* PoE2 BD 规划器 v0.7 — 分阶段天赋 / 独立技能方案 + 武器组 + 官方 .build 导入导出 (官方字符串ID双向映射) */
'use strict';

let TREE = null, GEMS = null, IDMAP = null, IDREV = {};
let SEASON = null;   // 当前赛季数据源 (v0.9.24): null=内置根数据 / {id,name,pack?,assets?}
let GEM_DESC = null;   // 辅助宝石效果描述 (v0.9.25): {metadataId: {d:简体, dtw:繁体}} 惰性加载, 无数据时 tooltip 降级显示名称/等级/标签
/* IDMAP: 官方/Maxroll .build 字符串ID (如 spells18) → 树数字节点ID, 来自游戏内 passives_default 映射 */

/* ---------- 常量 ---------- */
const SVG_NS = 'http://www.w3.org/2000/svg';
const WS_COLOR = { 0: '#ffd257', 1: '#e0342c', 2: '#2fa53f', 3: '#3d8bff' };  // 普通(金黄发光路径)/武器①红/武器②绿/武器③蓝, 与游戏内一致
/* 已分配路径发光效果 (游戏内同款): 主线条 + 两层柔光 */
function glowFilter(hex) { return `drop-shadow(0 0 7px ${hex}b8) drop-shadow(0 0 2px ${hex})`; }
const WS_NAME = { 1: '武器组①', 2: '武器组②', 3: '武器组③' };
const WS_POOL = 24;          // 武器组点数上限 (专精之书)
const ASC_POOL = 8;          // 升华点数
const ASC_COLOR = '#16a085';
const SIZE = { keystone: 170, notable: 132, normal: 86, mastery: 132, ascN: 132, ascNor: 100, jewel: 118, start: 60 };
/* 属性小点 (借鉴 doryani: 分配后显示力/敏/智彩色字标); 主属性来自 GGG data.json classes */
const ATTR_EN = { Attribute: 'gen', Strength: 'str', Dexterity: 'dex', Intelligence: 'int' };
const CLASS_PRIMARY = { Marauder: 'str', Warrior: 'str', Witch: 'int', Sorceress: 'int', Ranger: 'dex', Huntress: 'dex',
                        Duelist: 'str', Mercenary: 'str', Shadow: 'dex', Monk: 'dex', Templar: 'str', Druid: 'str' };
const ATTR_LABEL = { str: '力', dex: '敏', int: '智', gen: '属' };
const ATTR_COLOR = { str: '#e66a5c', dex: '#5cd68d', int: '#69a8ff', gen: '#e9be5f' };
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
    lang: 'sc',          // 'sc'=简体 | 'tc'=繁体 | 'en'=英文 (技能/天赋/物品/词缀名, poe2db /tw /us 权威)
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

/* ---------- 珠宝范围圈 (1.0 官方补丁: 所有范围珠宝半径统一 -30%) ---------- */
/* 游戏半径单位 → data.json 世界坐标: ×1.2 (GGG constants: PassiveTreeJewelDistanceMultiplier, PoB2/doryani 同款换算) */
const JEWEL_WORLD = 1.2;
/* 圆盘半径 (游戏单位): 小/中/大/超大 — 1.0 补丁新值 (旧值 1000/1150/1300/1500 × 0.7) */
const JEWEL_DISC_G = [700, 805, 910, 1050];
const JEWEL_DISC = JEWEL_DISC_G.map(r => Math.round(r * JEWEL_WORLD));   // 树图坐标: 840/966/1092/1260
const JEWEL_DISC_NAMES = ['小', '中', '大', '超大'];
/* 可控变形环带 (游戏单位, 1.0): 旧值 650-950…×0.7 */
const MUTA_RINGS_G = [[455,665],[560,770],[665,875],[770,980],[875,1085],[980,1190],[1155,1365],[1260,1470]];
const MUTA_RINGS = MUTA_RINGS_G.map(([a, b]) => [Math.round(a * JEWEL_WORLD), Math.round(b * JEWEL_WORLD)]);
const MUTA_NAMES = ['极小', '小', '中小', '中', '中大', '大', '极大', '巨大'];
/* 巴雅地脉 (瓦沙之门徒): 非独特失落(时空)珠宝圆盘 +40% — 不影响环带与从无到有 (1.0) */
const BAR_DISC = idx => Math.round(JEWEL_DISC_G[idx] * 1.4 * JEWEL_WORLD);   // 1176/1352/1529/1764
const JEWEL_TYPES = {
  lost: { label: '💛 失落珠宝', col: '#f0c060', fill: 'rgba(240,192,96,.13)', disc: true },
  muta: { label: '💜 可控变形', col: '#c26df0', fill: 'rgba(194,109,240,.14)', disc: false },
  dark: { label: '💙 力抗黑暗', col: '#6db9f0', fill: 'rgba(109,185,240,.13)', disc: true, fixed: '小盘 (1.0 半径700)' },  // 官方 1.0 base radius 700, 不可调
  fn:   { label: '💚 无根之源', col: '#e9be5f', fill: 'rgba(233,190,95,.10)', disc: true, fixed: '半径700 · 圈画在核心天赋 (1.0)' },
};
const FN_R = Math.round(700 * JEWEL_WORLD);   // 从无到有 (1.0): 游戏 700 → 树图 840; 圆心=绑定的核心天赋, 圈内节点可隔空分配
/* 已镶「无根之源」且已分配的珠宝孔 → 其绑定的核心天赋 (1.0: 范围圈出现在核心天赋上) */
function fnKeystonePids() {
  const alloc = allocatedSet();
  const out = [];
  for (const [pid, jw] of Object.entries(S.jewels || {})) {
    if (jw.t !== 'fn' || !alloc.has(pid) || !jw.fnk) continue;
    if (NODES()[jw.fnk]) out.push(jw.fnk);
  }
  return out;
}
/* 节点是否在某个从无到有隔空范围内 (圆心=核心天赋; 核心天赋本身需正常连线分配) */
function isFnCovered(pid) {
  const n = NODES()[pid];
  if (!n) return false;
  for (const kp of fnKeystonePids()) {
    if (kp === pid) continue;
    const kn = NODES()[kp];
    if ((n.x - kn.x) ** 2 + (n.y - kn.y) ** 2 <= FN_R * FN_R) return true;
  }
  return false;
}

/* ---------- 更新自检 ---------- */
const APP_VERSION = '0.9.39';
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
/* 赛季素材路径 (v0.9.24): 数据包赛季可用 data/seasons/<id>/assets/ 覆盖根 assets (新节点图标等) */
function ABASE() { return (SEASON && SEASON.assets) || 'assets/'; }
function NODES() { return TREE.nodes; }
function startPid() { return CLASSES()[S.classIdx].start; }
/* 职业出门节点替换 (v0.9.27, 1.0): 成对职业共用出门位置, 但出门一片节点各有专属版本.
   数据源: TREE.classes[].ov / 升华 .ov (源skill->目标skill) + TREE.ovn (目标节点数据).
   在 refreshAll 里应用: 先还原所有被替换节点的原始字段, 再按当前职业+升华覆写. */
let OV_BASE = null;
function applyClassOv() {
  if (!TREE || !TREE.ovn) return;
  if (!OV_BASE) {
    OV_BASE = {};
    for (const c of TREE.classes) for (const a of Object.keys(c.ov || {})) {
      const n = TREE.nodes[a];
      if (n && !OV_BASE[a]) OV_BASE[a] = { n: n.n, s: n.s, ic: n.ic };
    }
  }
  for (const a of Object.keys(OV_BASE)) {
    const n = TREE.nodes[a], b = OV_BASE[a];
    if (n) { n.n = b.n; n.s = b.s; n.ic = b.ic; }
  }
  const cls = TREE.classes[S.classIdx] || {};
  const asc = (cls.asc || []).find(a => a.id === S.ascId);
  const ov = Object.assign({}, cls.ov || {}, (asc && asc.ov) || {});
  for (const a of Object.keys(ov)) {
    const src = TREE.nodes[a], tgt = TREE.ovn[ov[a]];
    if (!src || !tgt) continue;
    if (tgt.n) src.n = tgt.n;
    if (tgt.s && tgt.s.length) src.s = tgt.s;
    if (tgt.ic) src.ic = tgt.ic;
  }
}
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
    for (const arr of Object.values(st.ascW || {})) for (const p of arr) set.add(p);   // 武器组升华方案 (千面大师)
    for (const p of Object.values(st.fm || {})) set.add(p);   // 免费武器专精绑定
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
    if (n.mco && n.mcp && NODES()[n.mcp] && NODES()[n.mcp].mc) hubOf[pid] = String(n.mcp);   // mcp 在 JSON 里可能是数字, 统一字符串 (节点 id 全为字符串)
  }
  for (const [o, h] of Object.entries(hubOf)) if (optsOf[h]) optsOf[h].push(o);
  MC._map = { hubOf, optsOf };
  return MC._map;
}
function mcHubOf(pid) { const h = MC().hubOf[pid]; return h != null ? String(h) : null; }
function mcChosen(st) { if (!st.mc) st.mc = {}; return st.mc; }
/* 1.0 多选一变体节点 (isMultipleChoiceVariant): 单节点多效果变体, 分配后选其一生效;
   与 mc/mco 不同, 变体没有独立节点 → st.mcv = {pid: 变体下标}; 新增四升华 (大师of Arms/骑士/刺客/渗透者) 大多为此类 */
function mcvLabel(v) { return v.g ? `授予技能「${v.g}」` : (v.s || []).join(' ') || '(无词条)'; }
function mcvChosen(st) { if (!st.mcv) st.mcv = {}; return st.mcv; }
/* ---------- 千面大师 (Manifold Master, 1.0 Duelist1) ----------
   分配后: 武器组 2→3 (天赋树加点模式 + 装备方案), 武器组点池 +6 (6 天赋点变武器组点),
   武器专精 (ism 节点): 每个武器组可激活 1 项 (不占升华点), 默认不亮, 在对应盘点击激活并显示连线;
   升华盘变为 3 个可切换盘 (S.ascBoard = 1/2/3, 每盘对应一个武器组):
   各盘独立分配 (st.ascW = {组:[pid]}, 每组 6 点);
   基础盘 (st.asc, 分配千面大师前点的升华) 在三盘中始终点亮作为公共骨干;
   退掉千面大师 → 恢复单盘 (st.asc) 并清空 ascW/fm */
const MOA_PID = '50042';       // 千面大师
const ASC_WS_POOL = 6;         // 每个武器组盘可用点数 (千面大师后剩余的 6 点)
function manifoldOn(st) {
  const cur = st || S.stages[S.activeStage];
  return !!(cur.asc || []).includes(MOA_PID);
}
function wsCount() { return manifoldOn() ? 3 : 2; }
function wsPool() { return manifoldOn() ? WS_POOL + 6 : WS_POOL; }
function fmOf(st) { if (!st.fm) st.fm = {}; return st.fm; }   // {武器组: 专精pid}
function fmPidOf(pid) {   // 该专精节点在当前阶段绑定的武器组 (0=未绑定)
  const fm = S.stages[S.activeStage].fm || {};
  for (const [w, p] of Object.entries(fm)) if (p === pid) return +w;
  return 0;
}
/* 当前升华盘 (千面大师分配后 1-3; 未分配/基础盘 = 0) */
function curAscBoard(st) { return manifoldOn(st) ? clamp(S.ascBoard || 1, 1, 3) : 0; }
/* 千面大师簇: 本体 + 相邻小点 (天赋点数/7项武器专精) — 三盘自动激活 */
function moaCluster() {
  return [MOA_PID, ...(ADJ.get(MOA_PID) || [])];
}
/* 当前盘视角: 升华节点所属武器组 (0=基础盘/未分组) — 仅统计当前阶段当前盘 + 免费专精绑定 */
function ascWsViewOf(pid, st) {
  const cur = st || S.stages[S.activeStage];
  if (cur.fm) for (const [w, p] of Object.entries(cur.fm)) if (p === pid) return +w;
  const arr = (cur.ascW || {})[curAscBoard()] || [];
  if (arr.includes(pid)) return curAscBoard();
  return 0;
}
function ascWUsed(w) {
  const cur = S.stages[S.activeStage];
  return ((cur.ascW || {})[w] || []).length;
}
/* 盘内孤儿剪枝: ascW[w] 中与 升华起点/基础盘/本盘剩余 已断连的节点级联剔除 */
function pruneAscW(st, w) {
  if (!st.ascW || !st.ascW[w] || !st.ascW[w].length) return;
  const ascStart = S.ascId ? ascNodes().find(p => NODES()[p].as0) : null;
  const anchors = new Set([ascStart, ...(st.asc || [])].filter(Boolean));
  const keep = new Set([...anchors, ...st.ascW[w]]);
  const reach = new Set(anchors);
  const q = [...anchors];
  while (q.length) {
    const u = q.pop();
    for (const v of (ADJ.get(u) || [])) {
      if (!reach.has(v) && keep.has(v)) { reach.add(v); q.push(v); }
    }
  }
  st.ascW[w] = st.ascW[w].filter(p => reach.has(p));
  if (!st.ascW[w].length) delete st.ascW[w];
}
/* 当前阶段已选战团效果 id 集合 (多选一变体节点已选变体的 e 字段) */
function chosenWarbandEffects(st) {
  const cur = st || S.stages[S.activeStage];
  const out = new Set();
  for (const [pid, vi] of Object.entries(cur.mcv || {})) {
    const n = NODES()[pid];
    if (n && n.vs && n.vs[vi] && n.vs[vi].e != null) out.add(n.vs[vi].e);
  }
  return out;
}
/* 变体效果 id → {pid, v} 反查表 (战团解锁约束 uc 用) */
function warbandEffectMap() {
  if (warbandEffectMap._m) return warbandEffectMap._m;
  const m = {};
  for (const [pid, n] of Object.entries(NODES())) {
    for (const v of (n.vs || [])) if (v.e != null) m[v.e] = { pid, v };
  }
  warbandEffectMap._m = m;
  return m;
}
/* 当前视图的已选变体: 阶段模式=当前方案, 累计模式=各方案中首个出现 */
function mcvView(pid) {
  if (S.viewMode === 'stage') return (S.stages[S.activeStage].mcv || {})[pid];
  for (const st of S.stages) { const v = (st.mcv || {})[pid]; if (v != null) return v; }
  return null;
}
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
    if (st.mcv) for (const h of Object.keys(st.mcv)) {   // 多选一变体: 分配被移除/下标越界 → 清理 (直接方案或武器组方案均可)
      const nn = NODES()[h];
      const vi = st.mcv[h];
      const alloced = st.asc.includes(h) || Object.values(st.ascW || {}).some(a => a.includes(h));
      if (!alloced || !nn || !nn.vs || !Number.isInteger(vi) || vi < 0 || vi >= nn.vs.length) delete st.mcv[h];
    }
    if (!st.asc.includes(MOA_PID)) {   // 千面大师未分配: 武器组升华盘/免费专精绑定无效
      delete st.ascW; delete st.fm;
    } else {
      if (st.fm) for (const [w, p] of Object.entries(st.fm)) {
        const nn = NODES()[p];
        if (!nn || !nn.ism || !(+w >= 1 && +w <= 3)) delete st.fm[w];
      }
      if (st.ascW) for (const w of Object.keys(st.ascW)) {
        st.ascW[w] = (st.ascW[w] || []).filter(p => NODES()[p] && NODES()[p].a && !NODES()[p].ism && !(st.asc || []).includes(p));
        pruneAscW(st, +w);   // 盘内连通性剪枝 (从升华起点/基础盘出发)
        if (!st.ascW[w] || !st.ascW[w].length) delete st.ascW[w];
      }
    }
  }
}
/* 单个阶段的独立方案: 起点 + 本阶段普通点 + 本阶段武器点 + 本阶段升华点 (各阶段互不依赖)
   武器组盘模式 (千面大师): 升华只含 基础盘(st.asc) + 当前盘(ascW[盘]) + 免费专精绑定 */
function stageAllocSet(idx) {
  const st = S.stages[idx];
  if (!st.wset) st.wset = {};
  if (!st.asc) st.asc = [];
  const set = new Set([startPid()]);
  for (const p of st.nodes) set.add(p);
  for (const p of Object.keys(st.wset)) set.add(p);
  for (const p of st.asc) set.add(p);
  const bw = curAscBoard(st);
  if (bw) {
    for (const p of ((st.ascW || {})[bw] || [])) set.add(p);   // 当前武器组盘 (千面大师)
  } else {
    for (const arr of Object.values(st.ascW || {})) for (const p of arr) set.add(p);   // 兜底: 未启用盘模式时全收
  }
  for (const p of Object.values(st.fm || {})) set.add(p);   // 免费武器专精绑定
  for (const h of Object.keys(st.mc || {})) if (set.has(h)) set.add(st.mc[h]);   // 二选一已选效果
  return set;
}
/* 当前视图的已分配集合: 阶段模式 = 仅当前方案 (从起点独立加点) */
function viewAllocSet() {
  if (S.viewMode === 'cum') return allocatedSet();
  // 武器专精绑定 (fm) 盘感知: 阶段模式只显示当前盘绑定的专精, 其他盘绑定的不亮/无连线
  const set = stageAllocSet(S.activeStage);
  const vb = curAscBoard();
  if (S.stages[S.activeStage].fm) for (const [w, p] of Object.entries(S.stages[S.activeStage].fm)) {
    if (+w !== vb) set.delete(p);
  }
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
function ascWsOf(pid) {   // 升华点所属武器组 (0=直接/通用; 千面大师按组升华方案/免费专精绑定)
  for (const st of S.stages) {
    if (st.fm) for (const [w, p] of Object.entries(st.fm)) if (p === pid) return +w;
    if (st.ascW) for (const [w, arr] of Object.entries(st.ascW)) if (arr.includes(pid)) return +w;
  }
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
  const hasFn = fnKeystonePids().length > 0;   // 从无到有 (1.0): 隔空分配节点无连线, 免连通校验 (退掉珠宝后自动恢复剪枝)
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
        if (hasFn && isFnCovered(p)) continue;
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
    st.nodes = st.nodes.filter(p => reach.has(p) || (hasFn && isFnCovered(p)));   // 从无到有: 隔空点不可达但合法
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
      if (st.mcv) for (const h of Object.keys(st.mcv)) if (!st.asc.includes(h)) delete st.mcv[h];   // 多选一变体: 同上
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
  // 搜索命中: 视口外也强制揭示 (金圈高亮可见)
  if (searchHits.size) for (const pid of searchHits) newNodes.add(pid);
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
    if (FAR) { const fe = nodeEls.get(pid); if (fe) farStyleNode(fe); }   // 远景: 新揭示节点直接套星座点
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
  updateHud();
}

/* ---------- 缩放控制条 / 小地图 HUD (借鉴 doryani 模拟器) ---------- */
function zoomBy(f) {
  const rect = $('treeSvg').getBoundingClientRect();
  const cx = rect.width / 2, cy = rect.height / 2;
  const wx = (cx - view.tx) / view.k, wy = (cy - view.ty) / view.k;
  view.k = clamp(view.k * f, 0.008, 1.2);
  view.tx = cx - wx * view.k;
  view.ty = cy - wy * view.k;
  requestUpdate();
}
let _lastPct = '';
function updateHud() {
  const far = view.k < LOD_K;
  if (far !== FAR) { FAR = far; applyLOD(); }
  const pct = Math.max(1, Math.round(view.k * 100)) + '%';
  if (pct !== _lastPct) { _lastPct = pct; const zp = document.getElementById('zoomPct'); if (zp) zp.textContent = pct; }
}

/* ---------- 远景 LOD 星座渲染 (借鉴 doryani 模拟器 draw() 的双档节点绘制) ----------
   缩小到阈值以下: 图标/边框精灵全部让位, 节点渲染为他家配色圆点:
   已分配=金 #e9be5f(描边 #ffe094) / 基石=暗金 #8c6b2e(#d9a745) / 珠宝孔=深青 #173644(#58d5e8)
   / 传奇=灰蓝 #2c3747 / 普通小点=#1b232e; 属性小点分配后显示力/敏/智字标 */
const LOD_K = 0.06;
let FAR = false;
function farStyleNode(el) {
  const alloc = (el.st || 0) === 2;
  const kind = el.kind || 'small';
  const r = el.r0 || 10;
  const fac = kind === 'small' ? 0.78 : kind === 'socket' ? 0.55 : 0.92;
  el.backing.setAttribute('r', Math.max(3, r * fac));
  el.backing.style.fill = alloc ? '#e9be5f'
    : kind === 'keystone' ? '#8c6b2e'
    : kind === 'socket' ? '#173644'
    : kind === 'notable' ? '#2c3747' : '#1b232e';
  el.backing.style.fillOpacity = 1;
  if (kind !== 'small' || alloc) {
    el.backing.style.stroke = alloc ? '#ffe094'
      : kind === 'socket' ? '#58d5e8'
      : kind === 'keystone' ? '#d9a745' : '#536275';
    el.backing.style.strokeOpacity = 1;
    el.backing.style.strokeWidth = kind === 'small' ? 5 : 7;
  } else {
    el.backing.style.stroke = 'none';
  }
  if (el.icon) el.icon.style.display = 'none';
  if (el.frame) el.frame.style.display = 'none';
  if (el.meEl) el.meEl.style.display = 'none';
  if (el.label) el.label.style.display = 'none';
  if (el.halo) el.halo.style.display = 'none';
  if (el.badge) el.badge.style.display = alloc ? '' : 'none';
}
function nearRestoreNode(el) {
  el.backing.setAttribute('r', el.r0);
  if (el.icon) el.icon.style.display = '';
  if (el.frame) el.frame.style.display = '';
  if (el.badge) el.badge.style.display = 'none';
}
function applyLOD() {
  if (FAR) {
    for (const el of nodeEls.values()) farStyleNode(el);
  } else {
    for (const el of nodeEls.values()) nearRestoreNode(el);
    refreshTreeVisual();   // 恢复近景内联样式 (渐变/光环/图标明暗/珠宝青环)
  }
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
    if (el.fhl && el.fhl.style.display !== 'none') {
      el.fhl.setAttribute('stroke-width', Math.max(14, 2.2 / view.k));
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
  if (S.lang === 'en' && row.de && row.de.length) return row.de.join(' / ');   // 英文对照 (/us 爬取后填充)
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
/* 导入珠宝 (ia=1) 的备注重建: 头部 + 当前语言词缀全文 + 未匹配的 PoB 原文 */
function jewelImportNote(e) {
  let name = e.jn || '';
  if (S.lang !== 'en') {
    if (e.uq) name = uqName(e.uq, S.lang === 'tc');
    else if (JEWELS) {
      const bb = (JEWELS.bases || []).find(x => (x.s || '').toLowerCase() === nameNorm(e.jn).replace(/ /g, '_'));
      if (bb && bb.n) name = bb.n;
    }
  }
  const out = [(S.lang === 'en' ? 'PoB imported: ' : 'PoB导入: ') + `${name}${e.jb ? ` (${e.jb})` : ''}`];
  for (const a of (e.affs || [])) {
    let t = affText(a);
    // 半径升级行: 词缀全文含技术行 (local jewel effect base radius), 备注只取人话首行
    let row = null;
    if (a.src === 'mods') row = JEWELS.mods && JEWELS.mods[a.i];
    else if (a.src.startsWith('lost_')) { const lb = (JEWELS.lost_bases || []).find(x => x.key === a.src.slice(5)); row = lb && lb.rows[a.i]; }
    else if (a.src === 'lost_mods') row = JEWELS.lost_mods && JEWELS.lost_mods[a.i];
    if (row && row.rad) t = ((S.lang === 'en' && row.de && row.de[0]) ? row.de[0] : (row.d && row.d[0])) || t;
    if (t) out.push(t);
  }
  if (e.nu && e.nu.length) out.push(...e.nu);
  return out.filter(Boolean).join('\n');
}
function lostSizeIdx(jw) {   // 失落珠宝: 范围由所选「范围升级」词缀推导 (1.0: 小700 / +105中 / +210大 / +350超大)
  let rad = 0;
  const lb = (JEWELS.lost_bases || []).find(x => x.key === jw.base);
  for (const a of (jw.affs || [])) {
    if (!lb || a.src !== 'lost_' + jw.base) continue;
    const row = lb.rows[a.i];
    if (row && row.rad > rad) rad = row.rad;
  }
  return rad >= 350 ? 3 : rad >= 210 ? 2 : rad >= 105 ? 1 : 0;   // JEWEL_DISC 下标: 小/中/大/超大 (1.0 差值)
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
    addHead('可控变形 — 选择环带 (1.0)');
    back('uniques');
    MUTA_RINGS_G.forEach(([gi, go], i) => {   // 显示游戏单位数值 (绘制时×1.2 世界坐标)
      const on = cur && cur.t === 'muta' && cur.s === i;
      addBtn(`　${MUTA_NAMES[i]}环带 ${gi}–${go}${on ? ' ✓' : ''}`, on ? 'jm-on' : '', () => {
        const jw = jwEnsure(pid);
        jw.t = 'muta'; jw.s = i; delete jw.uqv;
        pickAndClose(`已插入可控变形：${MUTA_NAMES[i]}环带 (${gi}–${go})，内圈无效`);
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
/* 多选一变体选择菜单 (1.0, 复用 jewelMenu 容器): 切换变体 / 退掉升华点 */
function openMcvMenu(pid, ev) {
  const n = NODES()[pid];
  if (!n || !n.vs || !n.vs.length) return;
  const menu = $('jewelMenu');
  menu.innerHTML = '';
  const cur = S.stages[S.activeStage];
  const mcv = mcvChosen(cur);
  const addHead = t => {
    const h = document.createElement('button');
    h.className = 'jm-head';
    h.textContent = t;
    menu.appendChild(h);
  };
  addHead(`「${n.n}」多选一 — 选择其一生效`);
  n.vs.forEach((v, i) => {
    const on = mcv[pid] === i;
    const b = document.createElement('button');
    b.textContent = `${i + 1}. ${mcvLabel(v)}${on ? ' ✓' : ''}`;
    if (on) b.className = 'jm-on';
    b.addEventListener('click', () => {
      mcv[pid] = i;
      save(); refreshAll(); closeJewelMenu();
      toast(`已选择变体 ${i + 1}: ${mcvLabel(v)}`);
    });
    menu.appendChild(b);
  });
  const rm = document.createElement('button');
  rm.textContent = '✕ 退掉该升华点';
  rm.className = 'jm-remove';
  rm.addEventListener('click', () => {
    delete mcv[pid];
    const si = cur.asc.indexOf(pid);
    if (si >= 0) cur.asc.splice(si, 1);
    pruneOrphans(); refreshAll(); save(); closeJewelMenu();
  });
  menu.appendChild(rm);
  menu.hidden = false;
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  const px = Math.min((ev && ev.clientX) || window.innerWidth / 2, window.innerWidth - mw - 12);
  const py = Math.min((ev && ev.clientY) || window.innerHeight / 2, window.innerHeight - mh - 12);
  menu.style.left = Math.max(8, px) + 'px';
  menu.style.top = Math.max(8, py) + 'px';
}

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
      const texts = [(r.d || []).join(' '), (r.d_tw || []).join(' '), (r.de || []).join(' '), r.n || '', r.ne || ''].join(' ').toLowerCase();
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
    // 无根之源 (1.0): 圈画在绑定的核心天赋上 — 优先展示孔位半径内的核心, 标注已分配状态
    const sn = NODES()[jwn.pid];
    const alloc = allocatedSet();
    const ksList = [];
    for (const [kpid, n] of Object.entries(NODES())) {
      if (!n.k) continue;
      if (k && !(n.n || '').toLowerCase().includes(k)) continue;
      const d = sn ? Math.hypot(n.x - sn.x, n.y - sn.y) : Infinity;
      ksList.push({ kpid, n, near: d <= FN_R, d });
    }
    ksList.sort((a, b) => (b.near - a.near) || (a.d - b.d) || a.n.n.localeCompare(b.n.n));
    for (const { kpid, n, near } of ksList) {
      const on = cur.fnk === kpid;
      const ksAlloc = alloc.has(kpid);
      const row = document.createElement('div');
      row.className = 'jwn-uq' + (on ? ' jwn-on' : '');
      row.innerHTML = `<div><span class="jwn-uq-name">${esc(n.n)}</span>` +
        ` <span class="jwn-uq-sub">${near ? '📍孔位旁' : ''}${ksAlloc ? ' · ✓已分配' : ' · 未分配(圈不显示)'}</span></div>`;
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
  delete jw.ia;   // 手工编辑过备注 → 不再随语言自动重建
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
  // 从无到有预览 (1.0): 全树全部核心天赋直接画隔空范围圈 (无需分配/无需镶珠宝, 金色虚线, 圆心=核心天赋)
  if (S.fnOn) {
    for (const [pid, n] of Object.entries(NODES())) {
      if (!n.k) continue;   // 全部核心天赋
      gJewels.appendChild(svgEl('circle', {
        cx: n.x, cy: n.y, r: FN_R, fill: 'rgba(233,190,95,.06)',
        stroke: '#e9be5f', 'stroke-opacity': .35,
        'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-dasharray': '14 10',
      }));
    }
  }
  for (const [pid, jw] of Object.entries(S.jewels || {})) {
    const n = NODES()[pid];
    if (!n || !alloc.has(pid)) continue;   // 孔位已退点 → 圈不显示
    if (jw.t === 'fn') {   // 从无到有 (1.0): 圆心=绑定的核心天赋 (圈内节点隔空加点, 虚线金圈)
      const kn = jw.fnk ? NODES()[jw.fnk] : null;
      if (kn) gJewels.appendChild(svgEl('circle', {
        cx: kn.x, cy: kn.y, r: FN_R, fill: 'rgba(233,190,95,.10)',
        stroke: '#e9be5f', 'stroke-opacity': .75,
        'stroke-width': 2.5, 'vector-effect': 'non-scaling-stroke', 'stroke-dasharray': '14 10',
      }));
      continue;
    }
    const def = JEWEL_TYPES[jw.t];
    if (def) {
      if (def.disc) {
        const idx = (jw.t === 'lost' && JEWELS) ? lostSizeIdx(jw) : clamp(jw.s, 0, JEWEL_DISC.length - 1);
        const r = def.fixed ? JEWEL_DISC[0] : (jw.t === 'lost' && S.baryanic ? BAR_DISC(idx) : JEWEL_DISC[idx]);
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
    // 传奇珠宝自带半径 (英雄悲歌/不朽之恨 超大1050 等, 游戏单位): ×1.2 → 树图坐标, 金圈
    const r = jw.uq ? uqRadius(jw.uq) : null;
    if (r) gJewels.appendChild(svgEl('circle', {
      cx: n.x, cy: n.y, r: Math.round(r * JEWEL_WORLD), fill: 'rgba(232,180,90,.12)',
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
      const f0 = mkFhl(n.x, n.y, eff / 2 + 14);
      g.appendChild(f0);
      nodeEls.set(pid, { g, halo, backing, icon: null, frame: null, label: null, meEl: null, fhl: f0, r0: eff / 2 - 4, kind: 'start', st: 0, sz: eff });
      gNodes.appendChild(g);
      continue;
    }
    if (n.j) {  // 珠宝插槽: 官方 JewelSocketAlt 三态框 (GGG 1.0.0 导出素材, 未分配=暗框/可分配=亮框/已分配=金框)
      const halo = document.createElementNS(SVG_NS, 'circle');
      halo.setAttribute('r', 23);
      halo.setAttribute('cx', n.x); halo.setAttribute('cy', n.y);
      halo.setAttribute('class', 'halo');
      halo.style.display = 'none';
      g.appendChild(halo);
      const backing = document.createElementNS(SVG_NS, 'circle');
      backing.setAttribute('r', 30);
      backing.setAttribute('cx', n.x); backing.setAttribute('cy', n.y);
      backing.setAttribute('class', 'backing');
      g.appendChild(backing);
      const fsz = SIZE.jewel * 1.48;   // 174: 官方帧100px × 我们精灵缩放系数
      const frame = document.createElementNS(SVG_NS, 'image');
      frame.setAttribute('x', n.x - fsz / 2); frame.setAttribute('y', n.y - fsz / 2);
      frame.setAttribute('width', fsz); frame.setAttribute('height', fsz);
      g.appendChild(frame);
      const fhl = mkFhl(n.x, n.y, 42);
      g.appendChild(fhl);
      g.addEventListener('click', ev => onNodeClick(pid, ev));
      g.addEventListener('contextmenu', ev => { ev.preventDefault(); ev.stopPropagation(); openJewelMenu(pid, ev); });
      nodeEls.set(pid, { g, halo, backing, icon: null, frame, label: null, meEl: null, fhl, r0: 30, kind: 'socket', st: 0, sz: 36, jewel: true });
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
        if (n.ic) icon.setAttribute('href', ABASE() + 'icons/' + n.ic + '.png');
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
        if (n.ic) icon.setAttribute('href', ABASE() + 'icons/' + n.ic + '.png');
        g.appendChild(icon);
      }
      // 精通节点分配后的特效图
      let meEl = null;
      if (n.m && n.me) {
        meEl = document.createElementNS(SVG_NS, 'image');
        meEl.setAttribute('x', n.x - sz * 0.62); meEl.setAttribute('y', n.y - sz * 0.62);
        meEl.setAttribute('width', sz * 1.24); meEl.setAttribute('height', sz * 1.24);
        meEl.setAttribute('href', ABASE() + 'mastery/' + n.me + '.png');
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
      g.addEventListener('click', ev => onNodeClick(pid, ev));
      g.addEventListener('mouseenter', ev => onNodeHover(pid, ev));
      g.addEventListener('mousemove', ev => moveTooltip(ev));
      g.addEventListener('mouseleave', () => { $('tooltip').hidden = true; });
      const f1 = mkFhl(n.x, n.y, sz / 2 + 14);
      g.appendChild(f1);
      const ucr = mkFhl(n.x, n.y, sz / 2 + 14);   // 战团解锁金圈 (战火历练 uc 节点)
      g.appendChild(ucr);
      const kind = n.k ? 'keystone' : (n.nt ? 'notable' : 'small');
      // 属性小点字标 (远景 LOD 分配后显示, 借鉴 doryani)
      let badge = null, attrKind = null;
      const ak = ATTR_EN[n.en || ''];
      if (kind === 'small' && ak) {
        attrKind = ak;
        badge = document.createElementNS(SVG_NS, 'text');
        badge.setAttribute('x', n.x); badge.setAttribute('y', n.y + sz * 0.62);
        badge.setAttribute('class', 'abadge');
        badge.setAttribute('text-anchor', 'middle');
        badge.setAttribute('data-a', ak);
        badge.textContent = ATTR_LABEL[ak];
        badge.style.display = 'none';
        badge.style.pointerEvents = 'none';
        g.appendChild(badge);
      }
      nodeEls.set(pid, { g, halo, backing, icon, frame, label, meEl, fhl: f1, ucr, badge, attrKind, r0: fKey ? sz / 2 - 6 : sz / 2 - 4, kind, st: 0, sz });
    }
    (n.a ? gAscNodes : gNodes).appendChild(g);
  }
  buildSpatialIndex();
  updateView();
}

function frameFor(n, state) {
  // state: 0=未分配 1=可分配 2=已分配
  const st = ['Unallocated', 'CanAllocate', 'Allocated'][state];
  if (n.j) return 'JewelSocketAlt' + ['Normal', 'CanAllocate', 'Active'][state];
  if (n.k) return 'KeystoneFrame' + st;
  if (n.a && n.nt) return 'AscendancyFrameNotable' + st;
  if (n.a) return 'AscendancyFrameNormal' + st;
  if (n.nt) return 'NotableFrame' + st;
  return '';
}

/* 筛选高亮环 (借鉴 doryani 模拟器筛选条): 金色圆环套住匹配节点 */
function mkFhl(x, y, r) {
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', x); c.setAttribute('cy', y);
  c.setAttribute('r', r);
  c.setAttribute('fill', 'none');
  c.setAttribute('stroke', '#f2c14e');
  c.setAttribute('stroke-width', 14);
  c.style.display = 'none';
  c.style.pointerEvents = 'none';
  return c;
}
/* ---------- 天赋搜索框: 名称/关键词 → 金圈高亮 + 视口外强制揭示, 回车跳转, Esc 清空 ---------- */
let searchQ = '';
let searchHits = new Set();
function rebuildSearchHits() {
  searchHits.clear();
  if (!searchQ) return;
  for (const [pid, n] of Object.entries(NODES())) {
    if (n.a || n.m) continue;   // 升华由悬浮层管理 / 专精不渲染, 不参与搜索
    const s = ((n.n || '') + ' ' + (n.en || '')).toLowerCase();
    if (s.includes(searchQ)) searchHits.add(pid);
  }
}
function hlMatch(n) {
  const hl = S.hl || {};
  return (hl.k && n.k) || (hl.nt && n.nt) || (hl.j && n.j) || (hl.a && n.a);
}
function applyHlFilters() {
  const any = Object.values(S.hl || {}).some(Boolean) || !!searchQ;
  for (const [pid, el] of nodeEls) {
    const n = NODES()[pid];
    const on = any && n && (hlMatch(n) || (searchQ && searchHits.has(pid)));
    if (el.fhl) el.fhl.style.display = on ? '' : 'none';
  }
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
  bg.setAttribute('href', ABASE() + 'bg/' + cls.name.toLowerCase() + '-Class' + frame + '.png');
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
function onNodeClick(pid, ev) {
  const n = NODES()[pid];
  if (!n) return;
  if (n.free) { toast('该节点自动生效', 'err'); return; }
  if (n.m) { toast('专精节点不支持分配', 'err'); return; }
  if (n.cs) { toast('职业起点自动生效，无需分配', 'err'); return; }
  if (pid === startPid()) { toast('职业起点自动生效，无需分配', 'err'); return; }
  const mode = S.allocMode;
  const cur = S.stages[S.activeStage];
  if (!cur.wset) cur.wset = {};
  if (n.a) {  // 升华 (按阶段独立加点: st.asc = 基础盘, st.ascW = 武器组盘 {组:[pid]})
    if (n.as0) { toast('升华起始点自动生效，无需分配', 'err'); return; }
    if (!cur.asc) cur.asc = [];
    const moaOn = manifoldOn(cur);
    // 武器专精 (千面大师 ism 节点): 在当前盘点击激活 (每组限 1 项), 不占升华点, 无需寻路; 点击已激活的取消
    if (n.ism) {
      if (!moaOn) { toast('需先分配「千面大师」才能激活武器专精', 'err'); return; }
      const w = curAscBoard();
      const fm = fmOf(cur);
      if (fm[w] === pid) {
        delete fm[w];
        toast(`已取消「${n.n}」的${WS_NAME[w]}激活`);
      } else {
        const prev = fm[w];
        fm[w] = pid;
        toast(prev
          ? `${WS_NAME[w]}已换绑: 「${NODES()[prev].n || prev}」→「${n.n}」 (每个武器组只能激活 1 项)`
          : `「${n.n}」已激活 → ${WS_NAME[w]} (不消耗升华点, 每个武器组限 1 项)`);
      }
      refreshAll(); save();
      return;
    }
    // 千面大师本体: 分配 = 解锁三盘; 再点 = 退掉 → 恢复单盘并清空武器组盘与免费专精
    if (pid === MOA_PID) {
      if (cur.asc.includes(pid)) {
        const si = cur.asc.indexOf(pid);
        if (si >= 0) cur.asc.splice(si, 1);
        delete cur.ascW; delete cur.fm;
        S.ascBoard = 0;
        pruneOrphans(); refreshAll(); save();
        toast('已退掉千面大师: 升华盘恢复单盘, 武器组升华方案与免费专精绑定已清空');
        return;
      }
      const as0 = ascStartPid();
      const ascAnchors = new Set([as0, ...cur.asc].filter(Boolean));
      const ascPath = autoPathTo(pid, ascAnchors, (p, nb) => NODES()[nb].a === S.ascId && !NODES()[nb].ism);
      if (!ascPath) { toast('与升华起点没有可连接的路径', 'err'); return; }
      const need = pathCostNodes(ascPath).length;
      if (ascUsed() + need > ASC_POOL) {
        toast(`升华点数不足: 需 ${need} 点, 剩余 ${ASC_POOL - ascUsed()} 点`, 'err'); return;
      }
      for (const p of pathCostNodes(ascPath)) if (!cur.asc.includes(p)) cur.asc.push(p);
      S.ascBoard = 1;   // 分配后自动切到组①盘
      toast('千面大师已分配: 升华盘变为 组①/组②/组③ 三个可切换盘 (各6点), 点击武器专精可为当前盘激活 1 项');
      const gn = NODES()[pid];
      if (gn && gn.gsk) addGrantedSkill(gn.gsk);
      refreshAll(); save();
      return;
    }
    // 武器组盘模式 (千面大师已分配): 当前盘 = S.ascBoard (1-3), 各盘独立分配/退点 (每组 6 点)
    if (moaOn) {
      const w = curAscBoard();
      if (cur.asc.includes(pid)) { toast('基础升华点 (千面大师之前的公共加点) 在三盘中自动激活, 如需修改请先退掉「千面大师」', 'err'); return; }
      if (!cur.ascW) cur.ascW = {};
      if (!cur.ascW[w]) cur.ascW[w] = [];
      const arr = cur.ascW[w];
      if (arr.includes(pid)) {   // 本盘已分配 → 退点 + 盘内孤儿剪枝
        cur.ascW[w] = arr.filter(p => p !== pid);
        pruneAscW(cur, w); refreshAll(); save();
        return;
      }
      // 分配: 锚点 = 升华起点 + 基础盘 + 本盘已分配 (同游戏: 武器组升华点在同一棵升华树上延伸)
      const as0 = ascStartPid();
      const ascAnchors = new Set([as0, ...cur.asc, ...arr].filter(Boolean));
      const ascPath = autoPathTo(pid, ascAnchors, (p, nb) => NODES()[nb].a === S.ascId && !NODES()[nb].ism);   // ism 免费专精不作路径点
      if (!ascPath) { toast(`与升华起点/${WS_NAME[w]}盘已分配节点没有可连接的路径`, 'err'); return; }
      const need = pathCostNodes(ascPath).filter(p => !arr.includes(p) && !cur.asc.includes(p)).length;
      if (ascWUsed(w) + need > ASC_WS_POOL) {
        toast(`${WS_NAME[w]}盘升华点数不足: 需 ${need} 点, 剩余 ${ASC_WS_POOL - ascWUsed(w)} 点`, 'err'); return;
      }
      for (const p of pathCostNodes(ascPath)) if (!arr.includes(p) && !cur.asc.includes(p)) arr.push(p);
      const gn = NODES()[pid];
      if (gn && gn.gsk) addGrantedSkill(gn.gsk);
      refreshAll(); save();
      return;
    }
    // 多选一变体 (1.0): 已分配 (基础盘或武器组盘) → 打开变体选择菜单 (切换选择/退点); 未分配走正常寻路 (节点本体占1点)
    if (n.vs && n.vs.length && (cur.asc.includes(pid) || Object.values(cur.ascW || {}).some(a => a.includes(pid)))) {
      openMcvMenu(pid, ev);
      return;
    }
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
    const ascPath = autoPathTo(target, ascAnchors, (p, nb) => NODES()[nb].a === S.ascId && !NODES()[nb].ism);   // ism 免费专精不作路径点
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
  // 从无到有 (1.0): 圈内节点直接隔空点亮 — 只分配该节点本身, 不铺路 (有路径也不走, 同游戏行为); 仅普通模式
  if (mode === 0 && !n.j && isFnCovered(pid)) {
    cur.nodes.push(pid);
    toast('「从无到有」隔空分配成功');
    refreshAll(); save();
    return;
  }
  // 自动寻路加点: 直接点目标节点, 自动从本方案最近已分配锚点铺路
  // 连接规则 (同游戏): 普通点只能从 起点/普通点 延伸; 武器组点从 普通/同组武器点 延伸
  // 寻路不可借道其他组的武器点, 不穿过升华; 武器组模式整条路径新节点都分配为对应武器组点
  const wsA = cur.wset;
  const anchors = new Set([startPid(), ...cur.nodes]);
  if (mode !== 0) for (const [p, w] of Object.entries(wsA)) if (w === mode) anchors.add(p);
  const path = autoPathTo(pid, anchors, (p, nb) => !NODES()[nb].a && (!wsA[nb] || wsA[nb] === mode));
  if (!path) {
    toast('与当前方案没有可连接的路径', 'err'); return;
  }
  const toAdd = pathCostNodes(path).filter(p => !cur.nodes.includes(p) && !wsA[p]);   // 真正需要新分配的点
  if (mode === 0) {
    for (const p of toAdd) cur.nodes.push(p);
    if (cur.nodes.length > cur.pts) toast(`「${cur.name}」超过点数预算 (${cur.nodes.length}/${cur.pts})，仍可继续但导出后请自行调整`, 'err');
  } else {
    if (n.k) { toast('武器组点不能分配关键天赋', 'err'); return; }
  if (wsUsed(mode) + toAdd.length > wsPool()) {
    toast(`${WS_NAME[mode]}点数不足: 需 ${toAdd.length} 点, 剩余 ${wsPool() - wsUsed(mode)} 点`, 'err'); return;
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
  // 武器组盘模式 (千面大师): 锚点 = 升华起点 + 基础盘 + 千面簇 + 当前盘已分配
  const boardW = curAscBoard();
  const moaOn = manifoldOn(cur);
  const boardArr = moaOn ? ((cur.ascW || {})[boardW] || []) : [];
  if (S.ascId) {
    const ascA = new Set([...(cur.asc || []), ...boardArr]);
    const as0 = ascStartPid();
    for (const p of ascNodes()) {
      const nn = NODES()[p];
      if (!nn || nn.as0 || ascA.has(p) || nn.ism) continue;   // ism 专精走免费绑定, 不作分配候选
      for (const nb of (ADJ.get(p) || [])) {
        const nm = NODES()[nb];
        if (!nm || nm.a !== S.ascId) continue;
        if (nm.as0 || ascA.has(nb)) { canAlloc.add(p); break; }
      }
    }
    // 武器专精 (ism): 千面大师分配后可在当前盘点击激活 (每组限 1 项); 未激活时不点亮, 仅显示可选态
    if (moaOn && stageMode) for (const p of ascNodes()) {
      const nn = NODES()[p];
      if (nn && nn.ism && nn.a === S.ascId) canAlloc.add(p);
    }
  }
  // 从无到有: 隔空范围内未分配节点也可分配 (金色提示, 普通模式)
  if (S.allocMode === 0 && fnKeystonePids().length) {
    for (const [pid, nn] of Object.entries(NODES())) {
      if (canAlloc.has(pid) || nn.a || nn.cs || nn.free || nn.j || nn.m) continue;
      if (cur.nodes.includes(pid) || cur.wset[pid]) continue;
      if (isFnCovered(pid)) canAlloc.add(pid);
    }
  }

  // 升华已分配集合: 阶段模式=仅本阶段; 累计模式=全部阶段
  // 武器组盘模式 (千面大师): 阶段模式下只亮 基础盘 + 当前盘 (boardW) 的分配 + 当前盘绑定的专精 — 各盘互不混色
  const fmBoard = Object.entries(cur.fm || {}).filter(([w]) => +w === boardW).map(([, p]) => p);
  const ascAllocView = stageMode
    ? new Set([...(cur.asc || []), ...boardArr, ...fmBoard])
    : new Set(S.stages.flatMap(st => [...(st.asc || []), ...Object.values(st.ascW || {}).flat(), ...Object.values(st.fm || {})]));
  for (const st of (stageMode ? [cur] : S.stages)) {
    const mc = st.mc || {};
    for (const h of Object.keys(mc)) if (ascAllocView.has(h)) ascAllocView.add(mc[h]);
  }
  // 已选战团效果 (战火历练): 阶段模式=当前方案, 累计模式=全部方案并集
  const wbChosen = new Set();
  if (stageMode) chosenWarbandEffects(cur).forEach(e => wbChosen.add(e));
  else for (const st of S.stages) chosenWarbandEffects(st).forEach(e => wbChosen.add(e));
  for (const [pid, el] of nodeEls) {
    const n = NODES()[pid];
    const inCurNodes = cur.nodes.includes(pid);
    const inCurWset = !!cur.wset[pid];
    const wm = stageMode ? (inCurWset ? cur.wset[pid] : 0) : wsetOf(pid);
    // 武器专精 (ism) 不自动点亮: 只有被当前盘绑定 (fm[盘]) 的才作为已分配显示 (isAscAlloc 覆盖)
    const isAscAlloc = !inCurNodes && !inCurWset && wm === 0 && n.a && ascAllocView.has(pid) && pid !== curStart && !n.as0;
    const isStart = pid === curStart || (n.as0 && n.a === S.ascId);
    const isCur = stageMode
      ? inCurNodes || inCurWset || isAscAlloc || isStart
      : alloc.has(pid) || isStart;
    const isCan = !isCur && canAlloc.has(pid);
    const stIdx = isCur ? 2 : isCan ? 1 : 0;
    el.st = stIdx;   // LOD 远景重绘用

    // 边框精灵
    const fKey = frameFor(n, stIdx);
    if (el.frame && fKey) el.frame.setAttribute('href', ABASE() + 'frames/' + fKey + '.png');

    // 底圆 / 光环
    // 升华武器组归属 (千面大师): 武器组盘分配/免费专精绑定按组配色; 基础盘=升华青色
    // 阶段模式按当前盘取色 (ascWsViewOf); 累计模式全局取色 (ascWsOf)
    const aw = n.a ? (stageMode ? ascWsViewOf(pid, cur) : ascWsOf(pid)) : 0;
    const myColor = wm ? WS_COLOR[wm] : (n.a ? (aw ? WS_COLOR[aw] : ASC_COLOR) : color);
    // 光环开关: 阶段模式=本方案成员 (含当前盘绑定的武器专精); 累计模式=全部已分配 (起点除外)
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
    // 战团解锁约束 (战火历练): 未选对应战团技能 → 图标大幅调暗; 已解锁 → 金圈提示
    if (n.uc) {
      const unlocked = n.uc.some(e => wbChosen.has(e));
      if (el.icon) el.icon.style.opacity = unlocked ? (isCur ? 1 : (isCan ? 0.88 : 0.82)) : 0.35;
      if (el.ucr) el.ucr.style.display = unlocked ? '' : 'none';
    }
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
    // 属性小点字标: 仅远景 LOD 且已分配时显示 (近景由渐变+光环表达)
    if (el.badge) {
      if (el.attrKind === 'gen') {
        const cls = TREE.classes[S.classIdx];
        el.badge.textContent = ATTR_LABEL[CLASS_PRIMARY[cls && cls.name] || 'gen'];
        el.badge.dataset.a = CLASS_PRIMARY[cls && cls.name] || 'gen';
      }
      el.badge.style.display = (isCur && FAR) ? '' : 'none';
    }
  }

  // 边
  for (const e of edgeEls) {
    const na = NODES()[e.a], nb = NODES()[e.b];
    if (!na || !nb) continue;
    const mainBoth = !na.a && !nb.a;
    const ascBoth = na.a && na.a === nb.a;
    if (!mainBoth && !ascBoth) continue;
    // 武器专精 (ism) 连线: 仅被当前盘绑定的专精才显示连线 (fm 值在 viewAlloc 中), 按绑定组色着色
    const inView = viewAlloc.has(e.a) && viewAlloc.has(e.b);
    e.on = inView;
    if (inView) {
      const wa = wsetOf(e.a), wb = wsetOf(e.b);
      const w = wa || wb;
      // 升华连线按武器组盘着色 (千面大师): 端点属于当前盘分配/专精绑定 → 组色, 否则基础盘青色
      const awA = ascWsViewOf(e.a, cur), awB = ascWsViewOf(e.b, cur);
      const c = ascBoth ? (stageMode && (awA || awB) ? WS_COLOR[awA || awB] : ASC_COLOR) : (w ? WS_COLOR[w] : color);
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
  const wp = wsPool();
  const wparts = [];
  for (let w = 1; w <= wsCount(); w++) wparts.push(`武器${'①②③'[w - 1]} ${wsUsed(w)}/${wp}`);
  $('treeStats').textContent =
    `总点数 ${total} | 「${stCur.name}」 ${stCur.nodes.length}/${stCur.pts}` +
    ` | ${wparts.join(' · ')}` +
    (S.ascId ? ` | 升华 ${ascUsed()}/${ASC_POOL}` + (manifoldOn() ? ` · 组①${ascWUsed(1)}/${ASC_WS_POOL} 组②${ascWUsed(2)}/${ASC_WS_POOL} 组③${ascWUsed(3)}/${ASC_WS_POOL}` : '') : '');
  if (FAR) for (const el of nodeEls.values()) farStyleNode(el);   // 远景 LOD: 内联样式让位星座点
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
  html += `<div class="tt-type">${typeLabel}${wsetOf(pid) ? ' · ' + WS_NAME[wsetOf(pid)] : ''}${n.a && ascWsOf(pid) ? ' · ' + WS_NAME[ascWsOf(pid)] : ''}</div>`;
  if (n.ism) {   // 免费武器专精 (千面大师): 绑定状态
    const bw = fmPidOf(pid);
    html += `<div class="tt-stats" style="color:#6fd6c2">${bw ? `✓ 已激活 · ${WS_NAME[bw]} (不消耗升华点, 点击取消)` : '武器专精: 分配「千面大师」后, 在对应武器组盘点击激活 (不消耗升华点, 每个武器组限 1 项)'}</div>`;
  }
  if (n.s && n.s.length) html += `<div class="tt-stats">${esc(n.s.join('\n'))}</div>`;
  if (n.uc) {   // 战团解锁约束 (战火历练): 显示锁定/已解锁与所需战团技能
    const wem = warbandEffectMap();
    const curChosen = chosenWarbandEffects();
    const unlocked = n.uc.some(e => curChosen.has(e));
    const needNames = n.uc.map(e => wem[e] ? `「${wem[e].v.g || (wem[e].v.s || [])[0] || ''}」` : '').filter(Boolean).join(' / ');
    html += unlocked
      ? `<div class="tt-stats" style="color:#6fd6c2">✓ 已由「战火历练」所选战团技能解锁</div>`
      : `<div class="tt-stats" style="color:#8a93a8">🔒 需在「战火历练」选择战团技能 ${esc(needNames)} 后生效</div>`;
  }
  if ((n.s || []).join().includes('选择一个战团')) {   // 战帮节点: 显示已选战团与其解锁的天赋组
    const wem = warbandEffectMap();
    const curChosen = chosenWarbandEffects();
    if (curChosen.size) {
      const groups = {};
      for (const [p2, m2] of Object.entries(NODES())) {
        if (!m2.uc) continue;
        for (const e of m2.uc) (groups[e] = groups[e] || []).push(m2.n);
      }
      for (const e of curChosen) {
        const src = wem[e];
        if (!src) continue;
        html += `<div class="tt-stats" style="color:#6fd6c2">已选战团技能「${esc(src.v.g || '')}」→ 解锁: ${esc((groups[e] || []).join('、'))}</div>`;
      }
    } else {
      html += `<div class="tt-stats" style="color:#8a93a8">分配并点击「战火历练」选择战团技能后，揭示对应天赋组</div>`;
    }
  }
  if (n.vs && n.vs.length) {   // 1.0 多选一变体: 列出全部变体, 标记当前选中 (点击已分配节点可切换)
    const vi = mcvView(pid);
    html += `<div class="tt-stats">多选一 (分配后点击节点可切换, 游戏中选择其一生效):</div>`;
    html += `<div class="tt-stats tt-mcv">${n.vs.map((v, i) => `${i + 1}. ${esc(mcvLabel(v))}${i === vi ? ' ✓已选' : ''}`).join('\n')}</div>`;
  }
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
let PM = { open: false, tab: 'skill', scene: 'list', sel: -1, cat: 'all', kw: '', supTab: 'rec', supCat: 'all', cb: null };
let geSlot = null;   // 当前编辑的装备槽位 {sid,label,slotEl}

/* 宝石图标: assets/gems/<key末段>.webp; 无图标的宝石 (1.0 新增, poedb 尚未收录) 渲染暗色底托 (游戏内未解锁剪影风) */
function gemIcon(key, round) {
  const g = GEMS[key] || {};
  const f = key.split('/').pop();
  const cls = g.c === 'r' ? 'c-r' : g.c === 'g' ? 'c-g' : g.c === 'b' ? 'c-b' : 'c-w';
  const img = (!window.__POE2_GEM_ICONS || window.__POE2_GEM_ICONS.has(f + '.webp'))
    ? `<img src="${ABASE()}gems/${f}.webp" loading="lazy" alt="" onerror="this.remove()">` : '';
  return `<span class="gico ${cls}${round ? ' round' : ''}">${img}</span>`;
}

function openPlanModal(tab) {
  PM = { open: true, tab, scene: 'list', sel: -1, cat: 'all', kw: '', supTab: 'rec', supCat: 'all', cb: null };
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
    CLIP.gear = { name: pl.name, slots: deepClone(pl.slots), iref: deepClone(pl.iref || {}) };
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
    const pl = { name: CLIP.gear.name + ' 副本', min, max: Math.min(100, min + 10), slots: deepClone(CLIP.gear.slots), iref: deepClone(CLIP.gear.iref || {}) };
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
/* meta 宝石判定 (格挡时施放/法术图腾/凶蛮咆哮等: tags 含 meta, 可插入主动技能) */
const isMetaGem = g => !!g && Array.isArray(g.tags) && g.tags.includes('meta');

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
    const meta = isMetaGem(g);
    const sups = (row.sup || []).map((s, si) =>
      `<span class="pm-sup-chip" data-si="${si}" title="点击移除">${gemIcon(s, true)}${esc(GEMS[s] ? GEMS[s].n : s)}<span class="x">✕</span></span>`
    ).join('') || '<span style="font-size:10px;color:#6b6048">未挂辅助</span>';
    // meta 宝石: 插入的主动技能 chip (无 → ➕ 插入按钮)
    const insChip = meta
      ? (row.ins
        ? `<span class="pm-sup-chip" data-ins="1" title="点击移除插入的主动技能">${gemIcon(row.ins.id, true)}${esc(GEMS[row.ins.id] ? GEMS[row.ins.id].n : row.ins.id)}<span class="x">✕</span></span>`
        : `<span class="pm-sup-chip" data-insadd="1" title="选择要插入的主动技能">➕ 插入主动技能</span>`)
      : '';
    const div = document.createElement('div');
    div.className = 'pm-eq' + (PM.sel === ri ? ' sel' : '');
    div.innerHTML = `${gemIcon(row.id)}
      <div class="pm-eq-info">
        <div class="pm-eq-name">${esc(g ? g.n : row.id)}${meta ? ' <span style="font-size:9px;color:#8a7a55">◆META</span>' : ''}</div>
        <div class="pm-eq-sups">${insChip}${sups}</div>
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
      if (chip && chip.dataset.ins !== undefined) {
        delete row.ins;   // 移除插入的主动技能
        renderPlanModal(); save();
        return;
      }
      if (chip && chip.dataset.insadd !== undefined) {
        openPmPicker('active', k => {
          row.ins = { id: k, sup: [] };   // meta 宝石插入主动技能 (导出拆为独立扁平条目)
          PM.scene = 'list'; PM.supTarget = 'ins';
          renderPlanModal(); save();
          toast(`已插入「${GEMS[k].n}」`);
        });
        return;
      }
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
  // meta 宝石已插入主动技能 → 辅助宝石可分别挂到元宝石本体或插入技能上
  const hasIns = isMetaGem(g) && row.ins && GEMS[row.ins.id];
  if (hasIns && PM.supTarget !== 'ins' && PM.supTarget !== 'meta') PM.supTarget = 'ins';
  if (!hasIns) PM.supTarget = 'meta';
  const targetSup = PM.supTarget === 'ins' ? (row.ins.sup = row.ins.sup || []) : (row.sup = row.sup || []);
  const recs = (g && g.sup || []).filter(id => GEMS[id] && GEMS[id].t === 'support' && !GEMS[id].lg && !/\[DNT/i.test(GEMS[id].n));
  pane.innerHTML = `
    <div class="pm-side-head">◈ 辅助宝石 — ${esc(g ? g.n : row.id)}</div>
    <div class="pm-sup-tabs">
      <button class="pm-sup-tab ${PM.supTab === 'rec' ? 'on' : ''}" data-t="rec">推荐</button>
      <button class="pm-sup-tab ${PM.supTab === 'all' ? 'on' : ''}" data-t="all">所有宝石</button>
    </div>
    ${hasIns ? `<div class="pm-sup-tabs" id="pmInsTgt">
      <button class="pm-sup-tab ${PM.supTarget === 'meta' ? 'on' : ''}" data-g="meta">辅助 → ${esc(g.n)}</button>
      <button class="pm-sup-tab ${PM.supTarget === 'ins' ? 'on' : ''}" data-g="ins">辅助 → 插入技能: ${esc(GEMS[row.ins.id].n)}</button>
    </div>` : ''}
    <div class="pm-searchbar" style="margin:8px 14px 0">
      <span class="pm-search-ico">⌕</span>
      <input id="pmSupSearch" type="text" placeholder="搜索辅助宝石 (名称简/繁/英文)…">
      ${PM.supKw ? '<button class="pm-search-x" data-x="1" title="清空">✕</button>' : ''}
    </div>
    ${PM.supTab === 'all' ? (() => {
      // 官方分类过滤条 (1.0): 官方 sc 分组 + 通用
      const has = new Set(); let gen = false;
      for (const gg of Object.values(GEMS)) {
        if (gg.t !== 'support' || gg.lg || /\[DNT/i.test(gg.n)) continue;
        if (gg.sc && gg.sc.length) for (const c of gg.sc) has.add(c);
        else gen = true;
      }
      const tabs = Object.entries(GC_META)
        .sort((a, b) => (a[1].order || 99) - (b[1].order || 99))
        .filter(([key]) => has.has(key))
        .map(([key, m]) => ({ key, label: m.label || key, color: m.color }));
      if (gen) tabs.push({ key: 'general', label: '通用', color: '#7d8699' });
      return `<div class="pm-sup-tabs" id="pmSupCatBar">` +
        [`<button class="pm-sup-tab ${!PM.supCat || PM.supCat === 'all' ? 'on' : ''}" data-c="all">全部分类</button>`,
          ...tabs.map(t => `<button class="pm-sup-tab ${PM.supCat === t.key ? 'on' : ''}" data-c="${t.key}"><span class="cat-dot" style="background:${t.color}"></span>${esc(t.label)}</button>`)]
          .join('') + `</div>`;
    })() : ''}
    <div class="pm-sup-body"><div class="pm-sup-grid" id="pmSupGrid"></div></div>`;
  pane.querySelectorAll('.pm-sup-tab').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.t) PM.supTab = b.dataset.t;
    if (b.dataset.g) PM.supTarget = b.dataset.g;
    if (b.dataset.c !== undefined && b.dataset.c) PM.supCat = b.dataset.c;
    renderPmSupPane();
  }));
  const searchInput = pane.querySelector('#pmSupSearch');
  const drawGrid = () => {
  const grid = pane.querySelector('#pmSupGrid');
  grid.innerHTML = '';   // 重绘前清空 (搜索输入反复调用)
  let arr = PM.supTab === 'rec' ? recs.slice()
    : Object.keys(GEMS).filter(k => GEMS[k].t === 'support' && !GEMS[k].lg && !/\[DNT/i.test(GEMS[k].n) && !/\[DNT/i.test(GEMS[k].en));
  arr = [...new Set(arr)];
  // 官方分类过滤 (1.0: 武器组+元素/秘术/原始/连枷/变形, sc 字段; PM.supCat='all'/'general'/分类key)
  if (PM.supTab === 'all' && PM.supCat && PM.supCat !== 'all') {
    if (PM.supCat === 'general') arr = arr.filter(k => !(GEMS[k].sc || []).length);
    else arr = arr.filter(k => (GEMS[k].sc || []).includes(PM.supCat));
  }
  // 关键词过滤 (v0.9.25): 匹配当前语言名/简体/繁体/英文名, 不区分大小写
  const kw = (PM.supKw || '').trim().toLowerCase();
  if (kw) arr = arr.filter(k => {
    const gg = GEMS[k];
    return [gg.n, gg.nsc, gg.ntw, gg.en, k].some(v => v && String(v).toLowerCase().includes(kw));
  });
  const mkSupCard = k => {
    const c = document.createElement('div');
    c.className = 'pm-supc' + (targetSup.includes(k) ? ' added' : '');
    c.title = (GEMS[k].en && GEMS[k].en !== GEMS[k].n ? GEMS[k].en + '\n' : '') + '点击挂载 / 取消';
    // hover 显示宝石效果 (v0.9.25): fixed tooltip, 描述来自 data/gem_desc (未生成则降级显示名称/等级)
    c.addEventListener('mouseenter', ev => gemTipShow(c, k, ev));
    c.addEventListener('mousemove', ev => gemTipShow(c, k, ev));
    c.addEventListener('mouseleave', gemTipHide);
    c.innerHTML = `${gemIcon(k, true)}<span class="pm-supc-name">${esc(GEMS[k].n)}</span>${GEMS[k].gl ? `<span class="gemc-lv">等级 ${GEMS[k].gl}</span>` : ''}`;
    c.addEventListener('click', () => {
      gemTipHide();   // 卡片重建后 mouseleave 不触发, 手动隐藏 tooltip
      const at = targetSup.indexOf(k);
      if (at >= 0) targetSup.splice(at, 1);
      else {
        if (targetSup.length >= 5) { toast('最多挂 5 颗辅助宝石', 'err'); return; }
        targetSup.push(k);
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
  if (!arr.length) grid.innerHTML = `<div class="pm-empty">${kw ? '没有匹配的宝石' : '暂无可选宝石'}</div>`;
  };
  drawGrid();   // 首次渲染网格
  // 搜索框: 输入只重绘网格 (不重建面板, 保持焦点/光标); ✕ 清空
  searchInput.addEventListener('input', () => {
    PM.supKw = searchInput.value;
    const x = pane.querySelector('.pm-search-x');
    if (PM.supKw && !x) searchInput.insertAdjacentHTML('afterend', '<button class="pm-search-x" data-x="1" title="清空">✕</button>');
    else if (!PM.supKw && x) x.remove();
    drawGrid();
  });
  // ✕ 清空 (动态插入按钮 → 用搜索栏容器做事件委托)
  pane.querySelector('.pm-searchbar').addEventListener('click', ev => {
    if (!ev.target.classList.contains('pm-search-x')) return;
    PM.supKw = '';
    renderPmSupPane();
    const ni = document.getElementById('pmSupSearch');   // 面板已重建, 重新取新输入框
    if (ni) ni.focus();
  });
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
  PM.sub = type === 'support' ? 'all' : 'active';   // 辅助: 官方分类过滤 (all=全部); 主动: 主动/精魂子界面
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
    ...gpCatTabs().filter(t => Object.values(GEMS).some(g =>
      (g.t === 'active' || g.t === 'spirit') && !/\[DNT/i.test(g.n || '') && !/\[DNT/i.test(g.en || '')
      && (g.gc || []).includes(t.key))),
    { key: 'other', label: '其他', color: '#7d8699' },
  ];
}
/* 第二层级: 当前武器分类下的子界面 (主动技能 / 精魂技能; 其他 → 装备技能 / 升华技能; 辅助 → 官方分类) */
function pmSubCats() {
  if (PM.pickType === 'support') {
    // 辅助宝石官方分类 (1.0 poe2db data-filters 分组: 武器组+元素/秘术/原始/连枷/变形), sc 字段
    const has = new Set();
    let gen = false;
    for (const g of Object.values(GEMS)) {
      if (g.t !== 'support' || g.lg || /\[DNT/i.test(g.n)) continue;
      if (g.sc && g.sc.length) for (const c of g.sc) has.add(c);
      else gen = true;
    }
    return [
      { key: 'all', label: '全部分类', color: '#b8b8b8' },
      ...gpCatTabs().filter(t => has.has(t.key)),
      ...(gen ? [{ key: 'general', label: '通用', color: '#7d8699' }] : []),
    ];
  }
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
    b.addEventListener('click', () => {
      PM.cat = t.key;
      if (PM.pickType === 'active') PM.sub = t.key === 'other' ? 'equip' : 'active';
      else if (PM.pickType !== 'support') PM.sub = 'active';   // 辅助: PM.sub 为官方分类过滤, 不随第一层级重置
      renderPmPicker();
    });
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
    if (g.lg) continue;   // 1.0 已移除宝石: 保留数据 (旧导入兼容) 但不在选择器显示
    if (kw && !g.n.toLowerCase().includes(kw) && !g.en.toLowerCase().includes(kw)) continue;
    if (PM.pickType === 'support' && PM.sub && PM.sub !== 'all') {
      if (PM.sub === 'general') { if ((g.sc || []).length) continue; }   // 通用 = 无官方分组
      else if (!(g.sc || []).includes(PM.sub)) continue;                 // 辅助官方分类过滤
    }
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
const WS_ROMAN = { 1: 'Ⅰ', 2: 'Ⅱ', 3: 'Ⅲ' };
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
    s.dataset.sid = sid;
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
    s.dataset.sid = sid;
    pmPos(s, poskey);
    s.innerHTML = `<span class="pm-slot-label">${label}</span><span class="pm-slot-art">${SLOT_ART[art]}</span>${filled ? '<span class="pm-slot-has">✓ 已填</span>' : ''}`;
    s.addEventListener('click', () => openGearEditor(sid, label, s));
    row.appendChild(s);
  }
  // 武器组切换按钮: 高亮当前组, 已填笔记的组带 ✓ 角标 (场景顶部 + 编辑器标题栏两处同步)
  // 武器组Ⅲ (千面大师): 未分配时隐藏
  if (pmWSet === 3 && !manifoldOn()) pmWSet = 1;
  const wbtns = [...document.querySelectorAll('#pmGearScene .pm-wset-btns .pm-wset'),
    ...document.querySelectorAll('#pmGeWset .pm-wset')];
  wbtns.forEach(b => {
    const ws = +b.dataset.ws;
    b.hidden = ws === 3 && !manifoldOn();
    b.classList.toggle('on', ws === pmWSet);
    const has = (gs.slots['Weapon' + ws] || '').trim() || (gs.slots['Offhand' + ws] || '').trim();
    b.classList.toggle('has', !!has);
  });
  $('pmGeWset').hidden = !(geSlot && /^(Weapon|Offhand)[123]$/.test(geSlot.sid));
}
document.querySelectorAll('#pmGearScene .pm-wset-btns .pm-wset').forEach(b => {
  b.addEventListener('click', () => {
    if (pmWSet === +b.dataset.ws) return;
    pmWSet = +b.dataset.ws;
    $('pmGearEditor').hidden = true;
    geSlot = null;
    renderPmDoll();
  });
});
/* 编辑器标题栏内的 Ⅰ/Ⅱ 切换: 编辑武器/副手时保持编辑器打开, 直接跳到对组同位置槽 */
document.querySelectorAll('#pmGeWset .pm-wset').forEach(b => {
  b.addEventListener('click', () => {
    const ws = +b.dataset.ws;
    if (pmWSet === ws || !geSlot) return;
    pmWSet = ws;
    const sid = geSlot.sid.replace(/[12]$/, '') + ws;   // Weapon1↔Weapon2 / Offhand1↔Offhand2
    renderPmDoll();
    const el = document.querySelector(`#pmDoll [data-sid="${sid}"], #pmFlaskRow [data-sid="${sid}"]`);
    const label = (GEAR_SLOTS.find(([s2]) => s2 === sid) || ['', sid])[1];
    if (el) openGearEditor(sid, label, el);
    save();
  });
});
function openGearEditor(sid, label, slotEl) {
  geSlot = { sid, label, slotEl };
  const gs = curGS();
  $('pmGearEditor').hidden = false;
  hideRefPanel();
  $('pmGeTitle').textContent = `${label} · 「${gs.name}」 Lv.${gs.min}-${gs.max}`;
  // 编辑器标题栏武器组切换: 武器/副手槽显示, 状态与顶部按钮同步
  const isW = /^(Weapon|Offhand)[12]$/.test(sid);
  $('pmGeWset').hidden = !isW;
  if (isW) document.querySelectorAll('#pmGeWset .pm-wset').forEach(b =>
    b.classList.toggle('on', +b.dataset.ws === pmWSet));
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
  ['rune', '符文'],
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
let RUNES = null;  // 符文/灵魂核心/雕像插槽件 (poe2db Runes + Bonded_Modifiers 页, parse_runes.py 产出)

async function ensureRunes() {
  if (RUNES !== null) return !!RUNES;
  try {
    RUNES = await fetch('data/runes_cn.json').then(r => r.json());
  } catch (e) {
    try {
      await loadScript('data/runes_cn.js');
      RUNES = window.__POE2_RUNES || false;
    } catch (e2) { RUNES = false; }
  }
  return !!RUNES;
}

/* 卡古兰 (Kalguuran) 符文铸造技能 (0.3/0.5 由卡尔葛之痕+符文石铸造) → 独立分类, 与武器类型并列 */
const KALGUUR_SKILL_EN = ['remnants of kalguur', 'runic reprieve', 'runic tempering', 'conductive runes',
  'animus exchange', 'animus splinters', 'bitter dead', 'detonate living', 'eternal march',
  'explosive transmutation', 'fragments of the past', 'frostflame nova', 'grim pillars', 'hollow shell',
  'leylines', 'powered by verisium', 'refutation', 'repulsion', 'skyfall', 'triskelion cascade',
  'verisium manifestations', 'voltaic barrier', 'rain of blades', 'wardbound minions'];
function applyKalguurCats() {
  if (!GEMS) return;
  const want = new Set(KALGUUR_SKILL_EN.map(s => s.toLowerCase()));
  for (const g of Object.values(GEMS)) {
    const en = String(g.en || '').toLowerCase();
    const isKg = want.has(en) || /^(Concussive Runes|Healing Runes|Runic Extraction|Runic Infusion|Runeforged Blades|Fist of Kalguur)$/i.test(String(g.en || ''));
    if (isKg && !(g.gc || []).includes('kalguur')) g.gc = [...(g.gc || []), 'kalguur'];
  }
}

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
  if (BASES && S && S.lang !== 'sc') applyLang();   // 繁/英模式下补换基底/传奇名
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
  if (JEWELS && S && S.lang !== 'sc') applyLang();   // 繁/英模式下补换珠宝名
  return !!JEWELS;
}
function modKindOf(sid) {
  const ks = (SLOT_MOD_KINDS[sid] || ['helm']).slice();
  // 符文/灵魂核心插槽件: 武器/副手/护甲类槽位可用 (咒符/药剂/首饰除外), 数据按需加载
  if (!ks.some(k => k === 'charm' || k === 'flask_life' || k === 'flask_mana' || k === 'amulet' || k === 'ring' || k === 'belt')) ks.push('rune');
  return ks.filter(k => k === 'rune' || (MODS && MODS.slots[k]) || (BASES && BASES.slots[k]));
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
  const en = S.lang === 'en';
  const catLabel = c => en && MODS.cats_en && MODS.cats_en[c] ? MODS.cats_en[c] : c;
  const kw = pmMod.kw.trim().toLowerCase();
  const catsData = MODS.slots[pmMod.kind] || {};
  const catNames = Object.keys(catsData);
  const multi = catNames.length > 1;
  // 分类 chips (单手武器 → 匕首/单手剑/…; 单分类槽位不显示这行)
  if (multi) {
    catsBar.innerHTML = ['<span class="pm-mod-kind' + (pmMod.cat === null ? ' on' : '') + '" data-c="">全部</span>']
      .concat(catNames.map(c =>
        `<span class="pm-mod-kind${pmMod.cat === c ? ' on' : ''}" data-c="${esc(c)}">${esc(catLabel(c))}</span>`)).join('');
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
    || fd.tiers.some(t => t.t.toLowerCase().includes(kw) || (t.te || '').toLowerCase().includes(kw)
      || (t.n || '').toLowerCase().includes(kw) || (t.ne || '').toLowerCase().includes(kw));
  const GEN_EN = { 1: 'Prefix', 2: 'Suffix', 0: 'Hybrid' };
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
      html += `<div class="pm-mod-sec">${multi ? `<span class="pm-mod-sec-cat">${esc(catLabel(b.cat))}</span>` : ''}
        <span class="pm-mod-badge ${gcls}">${en ? GEN_EN[g] : glabel}</span><span class="pm-mod-sec-line"></span></div>`;
      for (const [fam, fd] of famEntries) {
        const key = b.cat + '|' + fam;
        famIndex[key] = fd;
        // 直接展示词缀文本 (不带阶名形容词), 默认选中最高阶; T 阶 chips 跟在后面, 切换即换数值区间
        const n = fd.tiers.length;
        const ti = Math.min(pmMod.tier[key] ?? n - 1, n - 1);
        const t = fd.tiers[ti];
        const full = en && t.te ? t.te : t.t;
        html += `<div class="pm-mod-fam" data-fam="${esc(key)}">
          <div class="pm-mod-row" data-txt="${esc(full)}" title="点击插入到笔记">
            <span class="pm-mod-txt">${esc(full)}</span>
            <span class="pm-mod-lv">Lv.${t.l}</span></div>
          <div class="pm-mod-tiers">${fd.tiers.map((tt, i) => ({ tt, i }))
            .sort((a, c) => c.i - a.i)   // T1(最高阶, 数值最好) 排最前, 阶号倒序标
            .map(({ tt, i }) =>
            `<span class="pm-mod-tchip${i === ti ? ' on' : ''}" data-i="${i}" title="T${n - i} · Lv.${tt.l} ${(en && tt.ne) || tt.n || ''}${esc(en && tt.te ? tt.te : tt.t)}">T${n - i}</span>`).join('')}</div>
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
      // 记录结构化引用: 语言切换时原位重写 (v0.9.17)
      const ki = key.indexOf('|');
      recGearRef({ k: 'mod', kind: pmMod.kind, cat: key.slice(0, ki), fam: key.slice(ki + 1), i: pmMod.tier[key] ?? fd.tiers.length - 1, txt });
      toast(`已插入词缀: ${txt}`);
    });
    famEl.querySelectorAll('.pm-mod-tchip').forEach(chip => {
      chip.addEventListener('click', () => {
        const i = +chip.dataset.i;
        pmMod.tier[key] = i;
        const t = fd.tiers[i];
        const full = en && t.te ? t.te : t.t;   // 不带阶名形容词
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
        pmBase.kind = el.dataset.k; pmBase.cat = null; pmBase.rcat = null;
        renderPmBases();
      });
    });
  } else kindsBar.innerHTML = '';
  if (pmBase.kind === 'rune') { renderPmRuneList(); return; }   // 符文/灵魂核心/雕像 (RUNES 数据, 非 BASES)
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
  const kind0 = pmBase.kind;   // 渲染时的槽位类别 (点击闭包用, 语言无关)
  const matchKw = it => !kw || it.n.toLowerCase().includes(kw)
    || (it.tl || '').toLowerCase().includes(kw)
    || (it.grant || []).some(k => GEMS[k] && (GEMS[k].n.toLowerCase().includes(kw) || (GEMS[k].en || '').toLowerCase().includes(kw)));
  let html = '';
  let shown = 0;
  for (const c of activeCats) {
    const cd = catsData[c] || {};
    const uniques = (cd.uniques || []).map((it, ui) => [it, ui]).filter(([it]) => matchKw(it));
    const bases = (cd.bases || []).map((it, bi) => [it, bi]).filter(([it]) => matchKw(it));
    if (uniques.length) {
      html += `<div class="pm-mod-sec">${multi ? `<span class="pm-mod-sec-cat">${esc(c)}</span>` : ''}
        <span class="pm-mod-badge pfx">传奇</span><span class="pm-mod-sec-line"></span></div>`;
      for (const [it, ui] of uniques) {
        const gr = (it.grant || []).filter(k => GEMS[k] && !/\[DNT/i.test(GEMS[k].n)).map(k => GEMS[k].n);
        html += `<div class="pm-mod-fam" data-uk="${esc(c + '|' + ui)}">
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
      for (const [it, bi] of bases) {
        html += `<div class="pm-mod-fam" data-bk="${esc(c + '|' + bi)}">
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
      const ki = el.dataset.uk.indexOf('|');
      const cd = (BASES.slots[kind0] || {})[el.dataset.uk.slice(0, ki)] || {};
      const it = (cd.uniques || [])[+el.dataset.uk.slice(ki + 1)];
      if (!it) return;
      const txt = (S.lang === 'en' ? 'Unique: ' : '传奇: ') + it.n + (it.tl ? ` (${it.tl})` : '');
      const ta = $('pmGeTxt');
      if (!ta.value.includes(txt) && !ta.value.includes(it.n)) {   // 笔记里已有则不重复插
        pmInsertNote(txt);
        recGearRef({ k: 'uq', kind: kind0, cat: el.dataset.uk.slice(0, ki), i: +el.dataset.uk.slice(ki + 1), txt });   // 语言切换时原位重写
      }
      autoAddGearGrants(it);
      save();
    });
  });
  list.querySelectorAll('.pm-mod-row[data-txt]').forEach(row => {
    row.addEventListener('click', () => {
      const txt = row.dataset.txt;
      pmInsertNote(txt);
      const fam = row.closest('[data-bk]');
      if (fam) {   // 记录结构化引用: 语言切换时原位重写 (v0.9.17)
        const ki = fam.dataset.bk.indexOf('|');
        recGearRef({ k: 'base', kind: kind0, cat: fam.dataset.bk.slice(0, ki), i: +fam.dataset.bk.slice(ki + 1), txt });
      }
      toast(`已插入基底: ${txt}`);
    });
  });
}
/* 符文/灵魂核心/雕像面板 (pmBase.kind==='rune'): RUNES 数据 → 名行 + 词缀行插入笔记 (v0.9.20) */
function runeCatOf(r) {
  const n = r.n || '';
  if (/灵魂核心|Soul\s*Core/i.test(n + ' ' + (r.s || ''))) return '灵魂核心';
  if (/符文$/.test(n) || /Rune$/i.test(r.s || '')) return '符文';
  return '雕像';
}
const RUNE_CATS = ['符文', '灵魂核心', '雕像'];
function renderPmRuneList() {
  const list = $('pmModList'), catsBar = $('pmModCats'), gensBar = $('pmModGens');
  gensBar.innerHTML = '';
  if (!RUNES) { list.innerHTML = '<div class="pm-mod-empty">符文数据加载失败 (data/runes_cn.js 缺失)</div>'; return; }
  const catNames = RUNE_CATS.filter(c => (RUNES.runes || []).some(r => runeCatOf(r) === c));
  const multi = catNames.length > 1;
  if (multi) {
    catsBar.innerHTML = ['<span class="pm-mod-kind' + (pmBase.rcat === null ? ' on' : '') + '" data-c="">全部</span>']
      .concat(catNames.map(c => `<span class="pm-mod-kind${pmBase.rcat === c ? ' on' : ''}" data-c="${esc(c)}">${esc(c)}</span>`)).join('');
    catsBar.querySelectorAll('.pm-mod-kind').forEach(el => {
      el.addEventListener('click', () => { pmBase.rcat = el.dataset.c || null; renderPmRuneList(); });
    });
  } else catsBar.innerHTML = '';
  const kw = pmBase.kw.trim().toLowerCase();
  const en = S.lang === 'en';
  const rname = r => en ? (r.en || r.n) : r.n;
  const mtext = m => (en && (m.de || []).length ? m.de : m.d || []).join('\n');
  const activeCats = multi ? (pmBase.rcat ? [pmBase.rcat] : catNames) : catNames.slice(0, 1);
  let html = '', shown = 0;
  for (const c of activeCats) {
    const rows = (RUNES.runes || []).map((r, ri) => [r, ri]).filter(([r]) =>
      runeCatOf(r) === c && (!kw || (rname(r) + ' ' + (r.mods || []).map(mtext).join(' ')).toLowerCase().includes(kw)));
    if (!rows.length) continue;
    html += `<div class="pm-mod-sec"><span class="pm-mod-sec-cat">${esc(c)}</span><span class="pm-mod-badge sfx">${rows.length}</span><span class="pm-mod-sec-line"></span></div>`;
    for (const [r, ri] of rows) {
      html += `<div class="pm-mod-fam" data-ri="${ri}">
        <div class="pm-mod-row" data-rn="${ri}" title="点击插入名称到笔记">
          <span class="pm-mod-txt pm-uniq">${esc(rname(r))}</span>
          <span class="pm-mod-lv">${(r.mods || []).length} 词缀</span></div>
        ${(r.mods || []).map((m, mi) => `<div class="pm-mod-row" data-rm="${ri}|${mi}" title="点击插入到笔记">
          <span class="pm-mod-txt">${esc((m.b ? (en ? 'Bonded: ' : '羁绊: ') : '') + mtext(m))}</span></div>`).join('')}
      </div>`;
      shown++;
    }
  }
  if (!shown) html = '<div class="pm-mod-empty">没有匹配的符文</div>';
  list.innerHTML = html;
  list.querySelectorAll('[data-rn]').forEach(el => {
    el.addEventListener('click', () => {
      const ri = +el.dataset.rn, r = (RUNES.runes || [])[ri];
      if (!r) return;
      const txt = rname(r);
      const ta = $('pmGeTxt');
      if (!ta.value.includes(txt)) {
        pmInsertNote(txt);
        recGearRef({ k: 'rname', ri, txt });   // 语言切换时原位重写
      }
      save();
    });
  });
  list.querySelectorAll('[data-rm]').forEach(el => {
    el.addEventListener('click', () => {
      const [ri, mi] = el.dataset.rm.split('|').map(Number);
      const r = (RUNES.runes || [])[ri], m = r && (r.mods || [])[mi];
      if (!m) return;
      const txt = (m.b ? (en ? 'Bonded: ' : '羁绊: ') : '') + mtext(m);
      const ta = $('pmGeTxt');
      if (!ta.value.includes(txt)) {
        pmInsertNote(txt);
        recGearRef({ k: 'rune', ri, mi, bonded: m.b || undefined, txt });   // 语言切换时原位重写
        toast(m.b ? '已插入羁绊词缀' : '已插入符文词缀');
      }
      save();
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
  if (mode === 'base') await ensureRunes();   // 符文/雕像插槽件数据 (kind==='rune' 面板用)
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
  sword: { label: '剑', color: '#c2cad6', order: 5 },
  dagger: { label: '匕首', color: '#c86f9a', order: 6 },
  trap: { label: '陷阱', color: '#5ab8a8', order: 7 },
  quarterstaff: { label: '节杖', color: '#5f97dd', order: 8 },
  elemental: { label: '元素', color: '#5fa8dd', order: 9 },
  occult: { label: '秘术', color: '#9a6fd0', order: 10 },
  primal: { label: '原始', color: '#d3934a', order: 11 },
  shapeshift: { label: '变形', color: '#caa53d', order: 12 },
  flail: { label: '连枷', color: '#8f8fbf', order: 13 },
  kalguur: { label: '卡古兰', color: '#e0a34a', order: 14, en: 'Kalguur' },
};
const GC_META_EN = { mace: 'Mace', bow: 'Bow', crossbow: 'Crossbow', spear: 'Spear', sword: 'Sword', dagger: 'Dagger', trap: 'Trap', quarterstaff: 'Quarterstaff', elemental: 'Elemental', occult: 'Occult', primal: 'Primal', shapeshift: 'Shapeshift', flail: 'Flail', kalguur: 'Kalguur' };
let GC_META = { ...GC_META_DEFAULT };
/* ---------- 简繁切换 (v0.9.11) ----------
   名称数据: 宝石 = poe2db /tw (权威) + GGG skills.po 原文; 天赋/升华 = passives.po 原文;
   基底/传奇 = poe2db /tw 分类页; 分类页签 = 静态映射。词缀文本暂仅简体。 */
const GC_CAT_TW = { mace: '錘', bow: '弓', crossbow: '戰弩', spear: '戰矛',
                    sword: '劍', dagger: '匕首', trap: '陷阱',
                    quarterstaff: '節杖', elemental: '元素', occult: '祕術', primal: '原始',
                    shapeshift: '變形', flail: '連枷', kalguur: '卡古蘭' };
function applyLang() {
  const tc = S.lang === 'tc';
  const swap = (o, f, tf) => {
    if (o[f + 'sc'] === undefined) o[f + 'sc'] = o[f];
    let v = o[f + 'sc'];
    if (tc && o[tf]) v = o[tf];
    else if (S.lang === 'en' && o.en) v = o.en;
    if (v !== undefined && v !== null) o[f] = v;
  };
  for (const g of Object.values(GEMS)) swap(g, 'n', 'ntw');
  for (const v of Object.values(TREE.nodes)) swap(v, 'n', 'ntw');
  for (const c of TREE.classes) {
    if (c.cnsc === undefined) c.cnsc = c.cn;
    c.cn = S.lang === 'en' ? (c.name || c.cnsc) : (tc && c.ntw ? c.ntw : c.cnsc);   // 英文在 name 字段, 繁体在 ntw
    for (const a of c.asc || []) swap(a, 'n', 'ntw');
  }
  if (BASES && BASES.slots) {
    for (const kd of Object.values(BASES.slots)) for (const cd of Object.values(kd)) {
      for (const it of [...(cd.bases || []), ...(cd.uniques || [])]) swap(it, 'n', 'ntw');
    }
  }
  if (JEWELS && JEWELS.uniques) {
    for (const it of [...JEWELS.uniques, ...(JEWELS.bases || []), ...(JEWELS.lost_bases || [])]) swap(it, 'n', 'ntw');
    if (JEWELS.from_nothing) swap(JEWELS.from_nothing, 'n', 'ntw');
    for (const u of Object.values(JEWELS.uniques_info || {})) {
      for (const b of u.branches || []) swap(b, 'n', 'ntw');   // 悲歌/不朽之恨分支名
    }
  }
  for (const [key, m] of Object.entries(GC_META)) {
    const tw = GC_CAT_TW[key] || m.ntw;
    if (m.lsc === undefined) m.lsc = m.label;
    m.label = tc ? (tw || m.lsc) : (S.lang === 'en' && (m.en || GC_META_EN[key])) ? (m.en || GC_META_EN[key]) : m.lsc;
  }
  rewriteNoteRefs();   // 装备笔记中从词缀/基底面板插入的条目跟随语言 (v0.9.17)
  // 导入珠宝 (ia=1): 备注按当前语言重建 (词缀引用 + 头部), 手工编辑过 (无 ia) 的不动
  if (JEWELS && S.jewels) {
    for (const e of Object.values(S.jewels)) {
      if (e && e.ia) e.note = jewelImportNote(e);
    }
    if (typeof jwn !== 'undefined' && jwn && jwn.pid && !$('jewelNoteDlg').hidden) {
      $('jwnNoteTxt').value = (S.jewels[jwn.pid] && S.jewels[jwn.pid].note) || '';
    }
  }
  updateLangBtn();
}
/* ---------- 装备笔记插入条目的语言跟随 (v0.9.17) ----------
   从词缀/基底面板插入笔记时记录结构化引用 iref[sid] = [{k:'mod'|'base'|'uq', kind,cat,fam,i, txt}],
   切换语言时按引用重算当前语言文本并原位替换, 手工输入的文字不动。旧方案无 iref → 不参与切换。 */
function recGearRef(ref) {
  if (!geSlot) return;
  const gs = curGS();
  gs.iref = gs.iref || {};
  (gs.iref[geSlot.sid] = gs.iref[geSlot.sid] || []).push(ref);
}
function refText(ref) {   // 引用 → 当前语言文本 (数据未加载返回 null 跳过)
  if (ref.k === 'mod') {
    if (!MODS || !MODS.slots[ref.kind]) return null;
    const fd = MODS.slots[ref.kind][ref.cat] && MODS.slots[ref.kind][ref.cat][ref.fam];
    const t = fd && fd.tiers && fd.tiers[ref.i];
    if (!t) return null;
    const tpl = (S.lang === 'en' && t.te) ? t.te : t.t;
    return ref.mode === 'imp' ? impModText(tpl, ref.txt) : tpl;   // 导入引用: 保留原数值
  }
  if (ref.k === 'pobhdr') {   // PoB 物品头: RARE · Name (BaseEn · 中文名) — 中文名跟随语言
    const it = baseFindBySlug(ref.slug);
    if (!it) return null;
    const cn = S.lang === 'tc' ? (it.ntw || it.n) : it.n;
    // 传奇名跟随语言 (v0.9.23): UNIQUE 头部物品名按 uniques 数据切换; 稀有随机名无官方译名, 保持原文
    let nm = ref.name;
    if (ref.rarity === 'UNIQUE' && ref.uq) {
      const uqit = ((BASES.slots[ref.uq.kind] || {})[ref.uq.cat] || {}).uniques && BASES.slots[ref.uq.kind][ref.uq.cat].uniques[ref.uq.i];
      if (uqit) nm = S.lang === 'en' ? (uqit.en || uqit.n) : S.lang === 'tc' ? (uqit.ntw || uqit.n) : uqit.n;
    }
    return S.lang === 'en'
      ? `${ref.rarity} · ${nm} (${ref.bl})`
      : `${ref.rarity} · ${nm} (${ref.bl}${cn ? ' · ' + cn : ''})`;
  }
  if (ref.k === 'stat') {   // 面板数值行: Energy Shield: 406 → 能量护盾: 406
    if (S.lang === 'en') return ref.raw || null;
    return ref.sp === 'hascharm'
      ? `拥有 ${ref.n} 个${ref.lab}`
      : `${ref.lab}: ${ref.v}`;
  }
  if (ref.k === 'gem') {    // Grants Skill: [Level N] <GemEn> → 授予技能: [Lv.N] <中文名>
    if (S.lang === 'en') return ref.raw || null;
    const g = GEMS[ref.gid];
    if (!g) return null;
    return `授予技能: ${ref.lvl ? 'Lv.' + ref.lvl + ' ' : ''}${g.n}`;
  }
  if (ref.k === 'alloc') {  // Allocates <NotableEn> → 配置 <天赋名>
    if (S.lang === 'en') return ref.raw || null;
    const n = TREE.nodes[ref.nid];
    return `配置 ${n && n.name ? n.name : ref.name}`;
  }
  if (ref.k === 'rname') {  // 符文/灵魂核心/雕像名行
    if (!RUNES) return null;
    const r = (RUNES.runes || [])[ref.ri];
    if (!r) return null;
    return S.lang === 'en' ? (r.en || r.n) : r.n;
  }
  if (ref.k === 'rune') {   // 符文/羁绊词缀行
    if (!RUNES) return null;
    const m = ((RUNES.runes || [])[ref.ri] || {}).mods && ((RUNES.runes || [])[ref.ri].mods || [])[ref.mi];
    if (!m) return null;
    const arr = (S.lang === 'en' && (m.de || []).length) ? m.de : m.d || [];
    if (!arr.length) return null;
    return (ref.bonded ? (S.lang === 'en' ? 'Bonded: ' : '羁绊: ') : '') + arr.join('\n');
  }
  if (!BASES || !BASES.slots[ref.kind]) return null;
  const cd = BASES.slots[ref.kind][ref.cat] || {};
  const it = ref.k === 'uq' ? (cd.uniques || [])[ref.i] : (cd.bases || [])[ref.i];
  if (!it) return null;
  const nm = S.lang === 'en' ? (it.en || it.n) : S.lang === 'tc' ? (it.ntw || it.n) : it.n;
  if (ref.k === 'uq') return (S.lang === 'en' ? 'Unique: ' : '传奇: ') + nm + (it.tl ? ` (${it.tl})` : '');
  return nm;
}
/* 导入词缀数值保留: 把原文行的数值按位置填进目标模板 (档位区间 → 原值), 数值组数不一致时退回模板原文 */
function impModText(tpl, orig) {
  const g = s => (String(s || '').match(/\([^()]*\d[^()]*\)|\d+(?:\.\d+)?/g) || []);
  const og = g(orig), tg = g(tpl);
  if (!og.length || og.length !== tg.length) return tpl;
  let out = tpl, i = 0;
  for (const tok of tg) {
    const at = out.indexOf(tok);
    if (at < 0) return tpl;
    out = out.slice(0, at) + og[i++] + out.slice(at + tok.length);
  }
  return out;
}
function rewriteNoteRefs() {
  if (!S.gearSchemes) return;
  for (const gs of S.gearSchemes) {
    if (!gs.iref || typeof gs.iref !== 'object') continue;
    for (const [sid, refs] of Object.entries(gs.iref)) {
      const cur = gs.slots[sid];
      if (typeof cur !== 'string' || !cur) continue;
      let txt = cur, changed = false;
      for (const ref of refs) {
        if (!ref.txt) continue;
        const nu = refText(ref);
        if (nu === null || (ref.pre || '') + nu === ref.txt || !txt.includes(ref.txt)) continue;
        txt = txt.replace(ref.txt, (ref.pre || '') + nu);   // 每条引用只替换首次出现 (重复插入各有各的引用)
        ref.txt = (ref.pre || '') + nu;
        changed = true;
      }
      if (changed) {
        gs.slots[sid] = txt;
        if (geSlot && geSlot.sid === sid && !$('pmGearEditor').hidden) $('pmGeTxt').value = txt;
      }
    }
  }
}
/* ---------- 导入文本 → 结构化引用 (v0.9.18) ----------
   外部导入 (.build / PoB XML) 的装备笔记是纯文本, 无法跟随语言切换。
   导入时逐行尝试匹配词缀库/基底库, 命中即转成 iref 引用 → 与手动插入同等待遇。
   词缀匹配用骨架归一化: 数字/数值区间 → #, 忽略大小写差异 (兼容 PoB 英文原文 ↔ poe2db 英文档)。 */
function modSkel(s) {
  return (s || '').toLowerCase()
    .replace(/\{[^}]*\}/g, ' ')                             // PoB 标签 ({enchant}{rune} 等)
    .replace(/【[^】]*】/g, ' ')                             // poe2db 标签 (【攻击】等)
    .replace(/\(\s*[\d.,]+\s*[-–—]\s*[\d.,]+\s*\)/g, '#')   // (5–10) 数值区间
    .replace(/\d+(?:\.\d+)?/g, '#')                          // 裸数字
    .replace(/[–—]/g, '-')
    .replace(/[.。!]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}
let _modSkelIdx = null;   // kind → 骨架 → [{kind,cat,fam,i}] (惰性构建)
function modSkelIndex() {
  if (_modSkelIdx) return _modSkelIdx;
  const idx = {};
  if (MODS && MODS.slots) {
    for (const [kind, cats] of Object.entries(MODS.slots)) {
      for (const [cat, fams] of Object.entries(cats)) {
        for (const [fam, fd] of Object.entries(fams)) {
          (fd.tiers || []).forEach((t, i) => {
            for (const s of new Set([modSkel(t.t), modSkel(t.te)])) {
              if (!s) continue;
              (idx[kind] = idx[kind] || {});
              (idx[kind][s] = idx[kind][s] || []).push({ kind, cat, fam, i });
            }
          });
        }
      }
    }
  }
  _modSkelIdx = idx;
  return idx;
}
/* 名字 → BASES 条目 (匹配简体缓存名/繁体/英文/类型行, 大小写/撇号/下划线不敏感) */
function nameNorm(s) {
  return String(s || '').toLowerCase().replace(/['’_.]/g, '').replace(/\s+/g, ' ').trim();
}
function baseFind(name, kinds, arrKey) {
  if (!BASES || !name) return null;
  const low = nameNorm(name);
  const probes = k => (k && k.length ? k : Object.keys(BASES.slots));
  for (const kind of probes(kinds)) {
    for (const [cat, cd] of Object.entries(BASES.slots[kind] || {})) {
      const arr = (arrKey === 'uniques' ? cd.uniques : arrKey === 'bases' ? cd.bases : [...(cd.uniques || []), ...(cd.bases || [])]) || [];
      for (let i = 0; i < arr.length; i++) {
        const it = arr[i];
        const names = [(it.nsc ?? it.n), it.ntw, it.en, it.tl].filter(Boolean).map(nameNorm);
        if (names.includes(low)) {
          const idx = arrKey === 'uniques' || (!arrKey && cd.uniques && cd.uniques[i] === it) ? i : (cd.bases || []).indexOf(it);
          return { kind, cat, i: idx >= 0 ? idx : i, item: it };
        }
      }
    }
  }
  return null;
}
function baseFindBySlug(slug) {
  if (!BASES || !slug) return null;
  for (const cd of Object.values(BASES.slots || {})) {
    for (const c2 of Object.values(cd)) {
      const it = (c2.bases || []).find(bb => (bb.s || '').toLowerCase() === slug);
      if (it) return it;
    }
  }
  return null;
}
let _uqRefIdx = null;
function uqRefByName(name) {   // 传奇装备名 (中/英/繁) → {kind, cat, i} 引用 (v0.9.23 pobhdr 名字跟随语言)
  if (!BASES || !name) return null;
  if (!_uqRefIdx) {
    _uqRefIdx = {};
    for (const [kind, cd] of Object.entries(BASES.slots || {})) {
      for (const [cat, c2] of Object.entries(cd)) {
        (c2.uniques || []).forEach((u, i) => {
          for (const nm of [u.en, u.n, u.ntw]) {
            if (!nm) continue;
            const k = nameNorm(nm);
            if (!(k in _uqRefIdx)) _uqRefIdx[k] = { kind, cat, i };
          }
        });
      }
    }
  }
  return _uqRefIdx[nameNorm(name)] || null;
}
/* 名字 → 符文/灵魂核心/雕像条目索引 (RUNES 按 n/en 归一匹配, 惰性索引; 未加载返回 -1) */
let _runeNameIdx = null;
function runeFindByName(line) {
  if (!RUNES) return -1;
  if (!_runeNameIdx) {
    _runeNameIdx = {};
    (RUNES.runes || []).forEach((r, i) => {
      for (const nm of [r.n, r.en].filter(Boolean)) {
        const k = nameNorm(nm);
        if (!(k in _runeNameIdx)) _runeNameIdx[k] = i;
      }
    });
  }
  const i = _runeNameIdx[nameNorm(line)];
  return i === undefined ? -1 : i;
}
/* 符文词缀骨架索引: 骨架 → [{ri,mi}] (剥槽位前缀, 中英文各一份, 惰性构建; RUNES 未加载返回 null) */
let _runeSkelIdx = null;
function runeSkelIndex() {
  if (_runeSkelIdx !== null || !RUNES) return _runeSkelIdx;
  const idx = {};
  (RUNES.runes || []).forEach((r, ri) => {
    (r.mods || []).forEach((m, mi) => {
      const seen = new Set();
      for (const arr of [m.d, m.de]) {
        for (let ln of (arr || [])) {
          ln = ln.replace(/^[^:：]{1,16}\s*:\s*/, '');   // 剥槽位前缀 (护甲: / Body Armours: / 盾牌: 等)
          const s = modSkel(ln);
          if (s && !seen.has(s)) {
            seen.add(s);
            (idx[s] = idx[s] || []).push({ ri, mi });
          }
        }
      }
    });
  });
  _runeSkelIdx = idx;
  return idx;
}
function buildIrefFromText(sid, txt) {
  const refs = [];
  const kinds = SLOT_MOD_KINDS[sid] || [];
  const lines = String(txt || '').split('\n').map(s => s.trim());
  for (let li = 0; li < lines.length; li++) {
    // 跨行词缀 (PoB 长词缀自动换行): 先试 3 行/2 行拼合, 再退回单行
    let matched = false;
    for (let w = Math.min(3, lines.length - li); w >= 1 && !matched; w--) {
      let seg = lines.slice(li, li + w).join('\n');
      let pre = '';
      let body = seg;
      const lv = body.match(/^\[Lv\.\d+(?:\s*-\s*\d+)?\]\s*/);
      if (lv) body = body.slice(lv[0].length);
      const pv = body.match(/^((?:\{[^}]*\}\s*)*)/);   // PoB 标签前缀 {enchant}{rune}
      if (pv && pv[1]) { pre += pv[1]; body = body.slice(pv[0].length); }
      const bd = body.match(/^(?:Bonded|羁绊|羈絆)\s*:\s*/i);
      if (bd) body = body.slice(bd[0].length);   // 符文共鸣词缀前缀 (k:'rune' 引用自带按语言重写的前缀)
      const ref = matchNoteLine(body, kinds, !!bd);
      if (ref) {
        if (bd && ref.k === 'rune') ref.bonded = true;
        else if (bd) pre += 'Bonded: ';
        ref.pre = pre || undefined;
        ref.txt = seg;
        refs.push(ref);
        li += w - 1;
        matched = true;
      }
    }
  }
  return refs;
}
/* 单行 → 引用 (装备笔记导入匹配核心); bonded=true 时优先匹配符文羁绊词缀 */
function matchNoteLine(line, kinds, bonded) {
  line = line.trim();
  if (!line) return null;
  // 0) 符文羁绊词缀: 只在符文数据里 (词缀库无 Bonded 条目)
  if (bonded) {
    const rhit = (runeSkelIndex() || {})[modSkel(line)];
    if (rhit && rhit.length) return { k: 'rune', ri: rhit[0].ri, mi: rhit[0].mi };
  }
  // 1) PoB 物品头: RARE · ItemName (BaseEn · 中文名)
  let m = line.match(/^(\S+)\s*·\s*(.+?)\s*\(([^()]*)\)$/);
  if (m && /^(RARE|MAGIC|UNIQUE|NORMAL)\s*$/i.test(m[1])) {
    const bl = (m[3].split('·')[0] || '').trim();
    const item = baseFindBySlug(bl.toLowerCase().replace(/ /g, '_'));
    if (item) {
      const ref2 = { k: 'pobhdr', rarity: m[1].toUpperCase(), name: m[2].trim(), bl, slug: bl.toLowerCase().replace(/ /g, '_') };
      // 传奇名跟随语言 (v0.9.23): UNIQUE 头部物品名 → uniques 条目引用, refText 按语言重写
      if (ref2.rarity === 'UNIQUE') ref2.uq = uqRefByName(ref2.name);
      return ref2;
    }
  }
  // 2) 传奇: 名称 (可选 (类型行))
  m = line.match(/^(?:传奇|傳奇|Unique):\s*(.+)$/);
  if (m) {
    let hit = baseFind(m[1].trim(), kinds, 'uniques');
    if (!hit) hit = baseFind(m[1].replace(/\s*\([^()]*\)\s*$/, '').trim(), kinds, 'uniques');
    if (hit) return { k: 'uq', kind: hit.kind, cat: hit.cat, i: hit.i };
  }
  // 3) 基底名
  const bh = baseFind(line, kinds, 'bases');
  if (bh) return { k: 'base', kind: bh.kind, cat: bh.cat, i: bh.i };
  // 3.5) 符文/灵魂核心/雕像名行 (插槽件不在 BASES 里)
  const ri = runeFindByName(line);
  if (ri >= 0) return { k: 'rname', ri };
  // 4) 授予技能: Grants Skill: [Level N] <GemEn>
  m = line.match(/^(?:Grants Skill|授予技能|獲得技能)\s*[:：]\s*(?:Level\s*(\d+)\s*|Lv\.?\s*(\d+)\s*|等级\s*(\d+)\s+)?(.+)$/i);
  if (m) {
    const gid = gemFindByName(m[4]);
    if (gid) return { k: 'gem', lvl: +(m[1] || m[2] || m[3]) || 0, gid, raw: line };
  }
  // 5) 配置天赋: Allocates <NotableEn>
  m = line.match(/^Allocates\s+(.+)$/i);
  if (m) {
    const nid = treeFindByName(m[1]);
    if (nid) return { k: 'alloc', nid, name: m[1].trim(), raw: line };
  }
  // 6) 面板数值行: Energy Shield: 406 / Sockets: S S / Has 3 Charm Slots
  m = line.match(/^(Armour|Evasion(?: Rating)?|Energy Shield|Ward|Spirit|Quality|Sockets|Charm Slots|Rune(?: Sockets)?|Item Level|LevelReq|Requires(?:\s+\w+)?|Implicits)\s*[:：]\s*(.*)$/i);
  if (m) {
    const lab = statLabel(m[1]);
    if (lab) return { k: 'stat', lab, v: m[2], raw: line };
  }
  m = line.match(/^Has\s+(\d+)\s+Charm Slots$/i);
  if (m) return { k: 'stat', sp: 'hascharm', lab: '魔符插槽', n: m[1], raw: line };
  // 7) 词缀行: 骨架匹配 (覆盖面板插入的原文 + PoB 英文原文), 同族多档 → 取最高阶 (与面板默认一致)
  const sk = modSkel(line);
  const idx = modSkelIndex();
  let cand = null;
  for (const k of (kinds.length ? kinds : Object.keys(idx))) {
    const hit = (idx[k] || {})[sk];
    if (hit && hit.length) { cand = hit[hit.length - 1]; break; }
  }
  if (!cand && kinds.length) {   // 槽位类别无此词缀 → 全局兜底 (数据缺口如头盔元素抗; 词缀模板一致即可信)
    for (const k of Object.keys(idx)) {
      const hit = (idx[k] || {})[sk];
      if (hit && hit.length) { cand = hit[hit.length - 1]; break; }
    }
  }
  if (cand) return { k: 'mod', kind: cand.kind, cat: cand.cat, fam: cand.fam, i: cand.i, mode: 'imp' };   // 导入引用: 保留原数值
  // 8) 符文/灵魂核心/雕像词缀兜底 (词缀库查不到的插槽件词缀, 如雕像专属)
  const rhit = (runeSkelIndex() || {})[sk];
  if (rhit && rhit.length) return { k: 'rune', ri: rhit[0].ri, mi: rhit[0].mi };
  return null;
}
/* 英文名 → 宝石 id (GEMS 按 en/n/ntw 归一匹配, 惰性索引) */
let _gemNameIdx = null;
function gemFindByName(name) {
  if (!name || !GEMS) return null;
  const low = nameNorm(name);
  if (!_gemNameIdx) {
    _gemNameIdx = {};
    for (const [gid, g] of Object.entries(GEMS)) {
      if (/\[DNT/i.test(g.n || '')) continue;
      for (const nm of [g.en, g.n, g.ntw].filter(Boolean)) {
        const key = nameNorm(nm);
        if (!_gemNameIdx[key]) _gemNameIdx[key] = gid;   // 首见优先 (主 gem 早于辅助)
      }
    }
  }
  return _gemNameIdx[low] || null;
}
/* 英文名 → 天赋节点 id (TREE 按 en/name 归一匹配, 惰性索引) */
let _nodeNameIdx = null;
function treeFindByName(name) {
  if (!name || !TREE || !TREE.nodes) return null;
  const low = nameNorm(name);
  if (!_nodeNameIdx) {
    _nodeNameIdx = {};
    for (const [nid, n] of Object.entries(TREE.nodes)) {
      for (const nm of [n.n, n.en, n.name, n.ntw].filter(Boolean)) {
        const key = nameNorm(nm);
        if (!_nodeNameIdx[key]) _nodeNameIdx[key] = nid;
      }
    }
  }
  return _nodeNameIdx[low] || null;
}
/* 英文面板标签 → 中文 (先查全称, 再查去限定词形式: Requires Level→Requires) */
function statLabel(en) {
  const s0 = String(en || '').toLowerCase().trim();
  const s1 = s0.replace(/\s+(level|rating|sockets)$/, '');
  const D = {
    'armour': '护甲', 'evasion': '闪避值', 'evasion rating': '闪避值', 'energy shield': '能量护盾',
    'ward': '结界', 'spirit': '精魂', 'sockets': '插槽', 'charm slots': '魔符插槽', 'rune': '符文',
    'quality': '品质', 'item level': '物品等级', 'levelreq': '需求等级', 'requires': '需求', 'implicits': '隐性',
  };
  return D[s0] || D[s1] || null;
}
function updateLangBtn() {
  const b = $('langBtn');
  if (b) b.textContent = S.lang === 'sc' ? '简' : S.lang === 'tc' ? '繁' : 'EN';   // 菜单模式下显示当前语言
}
function setLang(lang) {
  S.lang = lang;
  document.documentElement.lang = lang === 'tc' ? 'zh-TW' : lang === 'en' ? 'en' : 'zh-CN';
  // 装备笔记里有词缀引用 → 先确保词缀/基底数据在位, 否则 rewriteNoteRefs 无从重写 (刷新后懒加载未触发)
  const needRefs = S.gearSchemes && S.gearSchemes.some(gs => gs.iref && Object.keys(gs.iref).length);
  if (needRefs && (MODS === null || BASES === null)) {
    Promise.all([ensureMods(), ensureBases()]).then(() => { applyLang(); save(); });
  }
  applyLang();
  renderClass();
  refreshAll();
  if (PM.open) renderPlanModal();
  save();
  toast(lang === 'tc' ? '已切换到繁体名称 (poe2db /tw 权威)'
    : lang === 'en' ? '已切换到英文名称 (poe2db /us 编年史英文版对照)'
    : '已切换到简体名称');
}
/* 语言切换菜单 (v0.9.23): 点击按钮弹出三选, 当前语言高亮 */
function closeLangMenu() {
  const m = $('langMenu');
  if (m) m.remove();
  document.removeEventListener('click', closeLangMenu, true);
}
function openLangMenu() {
  closeLangMenu();
  const b = $('langBtn'), r = b.getBoundingClientRect();
  const m = document.createElement('div');
  m.id = 'langMenu';
  const items = [
    ['sc', '简体中文', '简'],
    ['tc', '繁體中文', '繁'],
    ['en', 'English', 'EN'],
  ];
  m.innerHTML = '<div class="jm-title">选择名称语言</div>' + items.map(([k, label, tag]) =>
    `<button data-l="${k}" class="${S.lang === k ? 'jm-on' : ''}">${label}<span style="float:right;color:#8a94ab;font-size:11px">${tag}</span></button>`
  ).join('');
  m.style.left = Math.min(r.left, innerWidth - 220) + 'px';
  m.style.top = (r.bottom + 6) + 'px';
  document.body.appendChild(m);
  m.querySelectorAll('button').forEach(bt => bt.addEventListener('click', () => {
    closeLangMenu();
    if (S.lang !== bt.dataset.l) setLang(bt.dataset.l);
  }));
  setTimeout(() => document.addEventListener('click', closeLangMenu, true), 0);   // 点其他地方关闭
}
$('langBtn').addEventListener('click', openLangMenu);

/* ---------- 赛季数据源切换 (v0.9.24, 借鉴踩蘑菇 planner 按赛季数据源) ---------- */
function seasonList() { return window.__POE2_SEASONS || []; }
function updateSeasonBtn() {
  const b = $('seasonBtn');
  if (!b) return;
  b.textContent = SEASON && SEASON.name ? SEASON.name : '赛季';
  // 只有一个赛季时隐藏按钮 (菜单无意义)
  b.style.display = seasonList().length > 1 ? '' : 'none';
}
function closeSeasonMenu() {
  const m = $('seasonMenu');
  if (m) m.remove();
  document.removeEventListener('click', closeSeasonMenu, true);
}
function openSeasonMenu() {
  closeSeasonMenu();
  const b = $('seasonBtn'), r = b.getBoundingClientRect();
  const m = document.createElement('div');
  m.id = 'seasonMenu';
  const cur = SEASON ? SEASON.id : '';
  const list = seasonList();
  m.innerHTML = '<div class="jm-title">选择赛季数据源</div>' + list.map(s =>
    `<button data-s="${esc(s.id)}" class="${cur === s.id ? 'jm-on' : ''}">${esc(s.name || s.id)}<span style="float:right;color:#8a94ab;font-size:11px">${s.builtin ? '内置' : '数据包'}</span></button>`
  ).join('');
  m.style.left = Math.min(r.left, innerWidth - 220) + 'px';
  m.style.top = (r.bottom + 6) + 'px';
  document.body.appendChild(m);
  m.querySelectorAll('button').forEach(bt => bt.addEventListener('click', () => {
    const entry = list.find(s => s.id === bt.dataset.s);
    closeSeasonMenu();
    if (entry && SEASON && entry.id !== SEASON.id) setSeason(entry);
  }));
  setTimeout(() => document.addEventListener('click', closeSeasonMenu, true), 0);
}
function setSeason(entry) {
  // 写入存档后整页重载: boot 按新赛季加载数据包, 加点/装备/方案等用户数据跨赛季保留
  // (会话尚未 save() 过时 load() 为 null → 用 freshState 兜底, 避免存档只剩 season 字段)
  const st = load() || freshState();
  st.season = entry.id;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(st)); } catch (e) {}
  location.reload();
}
$('seasonBtn').addEventListener('click', openSeasonMenu);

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
  S.ascBoard = 0;
  for (const st of S.stages) { st.nodes = []; st.wset = {}; st.asc = []; st.mc = {}; st.mcv = {}; st.ascW = {}; st.fm = {}; }
  for (const sp of S.skillPlans) { sp.gems = []; }
  S.activeStage = 0;
  renderClass();   // 立即重建升华下拉/职业立绘, 保证 UI 与状态同步
  refreshAll(); save();
  toast('已切换职业，方案已清空');
  focusXY(0, 0, 0.30);
});
$('ascSel').addEventListener('change', () => {
  const prev = S.ascId;
  S.ascId = $('ascSel').value;
  if (S.ascId !== prev) {   // 切换/清空升华: 全部升华点与效果记录清空 (含多选一/武器组升华盘/免费专精绑定)
    for (const st of S.stages) { st.asc = []; st.mc = {}; st.mcv = {}; st.ascW = {}; st.fm = {}; }
    S.ascBoard = 0;
    toast('已切换升华，升华加点已清空');
  }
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

/* ---------- 筛选高亮 / 缩放条 / 侧栏折叠 (借鉴 doryani 模拟器) ---------- */
document.querySelectorAll('#hlFilters .btn').forEach(b => {
  b.addEventListener('click', () => {
    const f = b.dataset.f;
    S.hl[f] = S.hl[f] ? 0 : 1;
    b.classList.toggle('on', !!S.hl[f]);
    applyHlFilters(); save();
  });
});
function syncHlChips() {
  document.querySelectorAll('#hlFilters .btn').forEach(b => {
    b.classList.toggle('on', !!S.hl[b.dataset.f]);
  });
}
/* 天赋搜索框: 高亮匹配节点 (视口外也揭示), 回车跳到匹配包围盒, Esc 清空 */
const tsInput = $('treeSearch');
if (tsInput) {
  const tsCount = $('searchCount');
  const tsApply = () => {
    searchQ = tsInput.value.trim().toLowerCase();
    rebuildSearchHits();
    applyHlFilters();
    if (tsCount) {
      tsCount.hidden = !searchQ;
      tsCount.textContent = searchQ ? `${searchHits.size} 个匹配` : '';
    }
    requestUpdate();
  };
  tsInput.addEventListener('input', tsApply);
  tsInput.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && searchHits.size) {
      let x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
      for (const pid of searchHits) {
        const n = NODES()[pid];
        if (!n) continue;
        x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y);
        x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y);
      }
      const rect = $('treeSvg').getBoundingClientRect();
      const k = clamp(Math.min(rect.width / (x1 - x0 + 600), rect.height / (y1 - y0 + 600)) * 0.92, 0.05, 0.9);
      view.k = k;
      view.tx = rect.width / 2 - (x0 + x1) / 2 * k;
      view.ty = rect.height / 2 - (y0 + y1) / 2 * k;
      updateView();
    } else if (ev.key === 'Escape') {
      tsInput.value = '';
      tsApply();
      tsInput.blur();
    }
  });
}
$('zoomIn').addEventListener('click', () => zoomBy(1.25));
$('zoomOut').addEventListener('click', () => zoomBy(1 / 1.25));
$('zoomFit').addEventListener('click', fitAll);
$('sideToggle').addEventListener('click', () => {
  const hidden = $('layout').classList.toggle('side-hidden');
  $('sideToggle').textContent = hidden ? '»' : '«';
  S.sideHidden = hidden; save();
  requestUpdate();
});
$('btnCheckUpd').addEventListener('click', () => { toast('正在检查更新...'); checkUpdate(true); });
$('fnToggle').addEventListener('change', ev => {
  S.fnOn = ev.target.checked;
  rebuildJewels(); save();
  toast(S.fnOn ? '已显示全部核心天赋的「从无到有」预览圈 (无需分配, 1.0 半径700)' : '已隐藏「从无到有」预览圈');
});
$('barToggle').addEventListener('change', ev => {
  S.baryanic = ev.target.checked;
  rebuildJewels(); save();
  toast(S.baryanic ? '巴雅地脉 +40%: 失落珠宝范围 980/1127/1274/1470 (不影响环带与从无到有)' : '已恢复失落珠宝 1.0 基准范围 700/805/910/1050');
});
/* 珠宝与属性面板: 折叠 + 双 tab 切换 */
$('jpToggle').addEventListener('click', () => {
  const closed = $('jpPanel').classList.toggle('jp-closed');
  $('jpToggle').textContent = closed ? '«' : '»';
});
document.querySelectorAll('.jp-tab').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.jp-tab').forEach(x => x.classList.toggle('on', x === b));
  $('jpJewel').hidden = b.dataset.t !== 'jewel';
  $('jpStat').hidden = b.dataset.t !== 'stat';
}));
$('btnToggleLabel').addEventListener('click', () => {
  S.labelsOn = !S.labelsOn;
  updateToggleBtns();
  refreshLabels(); save();
});
document.querySelectorAll('#allocMode .btn').forEach(b => {
  b.addEventListener('click', () => {
    if (+b.dataset.m === 3 && !manifoldOn()) { toast('「武器③」需分配升华「千面大师」后解锁', 'err'); return; }
    S.allocMode = +b.dataset.m;
    updateToggleBtns();
    refreshTreeVisual(); save();
  });
});
/* 升华盘切换 (千面大师): 组①②③ 三个可切换盘, 每盘对应一个武器组 (各6点独立方案) */
document.querySelectorAll('#ascBoard .btn').forEach(b => {
  b.addEventListener('click', () => {
    S.ascBoard = +b.dataset.w;
    syncAllocModeUI();
    refreshTreeVisual(); save();
    toast(`升华盘: ${WS_NAME[S.ascBoard]} (6点, 每盘独立分配, 千面大师与专精自动激活)`);
  });
});
function syncAllocModeUI() {   // 武器③与升华盘切换器随千面大师显隐 + 选中态
  const moa = manifoldOn();
  const b3 = document.querySelector('#allocMode .btn[data-m="3"]');
  if (b3) b3.hidden = !moa;
  const ab = $('ascBoard');
  ab.hidden = !moa;
  if (!moa) S.ascBoard = 0;   // 退掉千面大师 → 恢复单盘
  document.querySelectorAll('#ascBoard .btn').forEach(b => b.classList.toggle('on', +b.dataset.w === (S.ascBoard || 1)));
  // 武器模式越界回退 (退掉千面大师后)
  if (!moa) {
    if (S.allocMode === 3) { S.allocMode = 0; document.querySelectorAll('#allocMode .btn').forEach(x => x.classList.toggle('on', +x.dataset.m === 0)); }
  }
}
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
    const touch = (pid, ws, choice, mv) => {
      const n = NODES()[pid];
      if (!n || n.free || n.cs || n.as0 || pid === startPid()) return;
      if (ws && n.j) return;
      const key = pid + '|' + ws;
      const r = runs.get(key);
      if (r && s <= r.e + 1) { r.e = Math.max(r.e, e); if (choice && !r.choice) r.choice = choice; if (mv != null && r.mv == null) r.mv = mv; }   // 与上一区间相邻 → 延长
      else runs.set(key, { pid, ws, s, e, choice, mv });
    };
    for (const pid of st.nodes) touch(pid, 0);
    for (const [pid, ws] of Object.entries(st.wset)) touch(pid, ws);
    for (const pid of st.asc) touch(pid, 0, (st.mc || {})[pid], (st.mcv || {})[pid]);   // 升华点: 跟随阶段等级区间 (含二选一效果/多选一已选变体)
    for (const [w, arr] of Object.entries(st.ascW || {})) for (const pid of arr) touch(pid, Number(w));   // 武器组升华方案 (千面大师)
    for (const [w, pid] of Object.entries(st.fm || {})) if (pid) touch(pid, Number(w));   // 免费武器专精 (每组绑定)
  });
  return [...runs.values()];
}
/* 珠宝孔 → additional_text: 机器标记 [jw t s]/[jwu slug]/[jwv 分支]/[jwf 核心]/[jxa 词缀] 供导入解析 + 游戏内悬停可见的人话说明 */
/* 珠宝 → 导出 additional_text (v0.9.22: 纯净文本, 不再写入 [jw]/[jwu]/[jxa] 机器标记)。
   游戏对 additional_text 原样显示 (官方 markup 语法 <kw>{...}, 裸 {}/[] 会被解析器干扰) 且约 300 字符截断,
   旧格式的 标记+词缀备注重复 会吃掉一半预算。还原导入改走文本匹配 (传奇名/建议插入行/词缀骨架),
   旧版带标记的导出文件仍兼容 (标记解析优先)。 */
function jewelNote(jw) {
  const tc = S.lang === 'tc';
  const lines = [];
  if (jw.uq) {   // 传奇珠宝: 名称 + 分支/核心绑定 (v0.9.23: 导出保持「传奇珠宝: X」首行 — 游戏端已实测正常显示;
                 // 导入端另兼容「建议插入: 传奇珠宝·X」格式)
    let l = `传奇珠宝: ${uqName(jw.uq, tc)}`;
    if (jw.uqv) l += ` · 分支: ${branchOf(jw.uq, jw.uqv, tc)}`;
    if (jw.fnk) { const kn = NODES()[jw.fnk]; l += ` · 绑定核心天赋: ${kn ? kn.n : jw.fnk}`; }
    lines.push(l);
  }
  const def = JEWEL_TYPES[jw.t];
  if (def) {
    let txt;
    if (def.disc) {
      if (def.fixed) txt = `${def.label.replace(/^\S+\s/, '')} · 固定${def.fixed}`;
      else {
        const sizeIdx = (jw.t === 'lost' && JEWELS) ? lostSizeIdx(jw) : clamp(jw.s, 0, JEWEL_DISC.length - 1);
        let prefix = def.label.replace(/^\S+\s/, '');
        if (jw.t === 'lost' && jw.base) {   // 失落珠宝带基底名
          const lb = ((JEWELS || {}).lost_bases || []).find(x => x.key === jw.base);
          if (lb) prefix += `·${(tc && lb.ntw) ? lb.ntw : lb.n}`;
        }
        txt = `${prefix} · ${JEWEL_DISC_NAMES[sizeIdx]}盘 (半径${JEWEL_DISC_G[sizeIdx]})`;
      }
    } else {
      const i = clamp(jw.s, 0, MUTA_RINGS.length - 1);
      const [ri, ro] = MUTA_RINGS_G[i];
      txt = `${def.label.replace(/^\S+\s/, '')} · ${MUTA_NAMES[i]}环带 (${ri}–${ro})，内圈无效`;
    }
    lines.push(`建议插入: ${txt}`);
  }
  for (const a of (jw.affs || [])) {   // 选中词缀: 每条一行
    const t = affText(a, tc);
    if (t) lines.push(`词缀: ${t}`);
  }
  if (jw.note && !jw.ia) {   // 手工自由备注原样导出; ia=1 的自动重建备注与词缀行重复, 不再写入
    lines.push(...String(jw.note).split('\n'));
  }
  return lines.length ? lines.join('\n') : null;
}
/* 装备备注 → 导出纯净文本 (v0.9.22):
   ① 剥 PoB 标签 ({enchant}{rune}/{crafted} 等) — 游戏把 {} 当官方 markup 语法解析, 裸标签会干扰显示且占字符预算;
   ② 非英文模式下符文名行本地化 — 旧版本导入的行可能没建立引用, 存储文本仍是英文名 */
function exportGearText(txt) {
  const out = [];
  for (let l of String(txt || '').split('\n')) {
    l = l.replace(/\s*\{[a-z][a-z_]*\}/gi, '').trim();
    if (!l) continue;
    if (S.lang !== 'en') {
      const m = l.match(/^((?:符文|插槽)\s*[:：])\s*(.+)$/);
      if (m && !/^[SJK\d\s]+$/.test(m[2])) {
        const ri = runeFindByName(m[2].trim());
        if (ri >= 0 && (RUNES.runes || [])[ri] && (RUNES.runes || [])[ri].n) l = `${m[1]} ${(RUNES.runes || [])[ri].n}`;
      }
    }
    out.push(l);
  }
  return out.join('\n');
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
    // 1.0 多选一已选变体 → additional_text 标记 (变体无独立节点, 记下标; 附人话说明供游戏内悬停)
    if (r.mv != null && NODES()[r.pid] && NODES()[r.pid].vs) {
      const v = NODES()[r.pid].vs[r.mv] || {};
      const lbl = v.g ? `授予技能「${v.g}」` : (v.s || []).join(' ');
      const mark = `多选一已选: ${lbl} [mv ${exportId(r.pid)}:${r.mv}]`;
      item.additional_text = item.additional_text ? item.additional_text + '\n' + mark : mark;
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
      // meta 宝石 (格挡时施放/图腾等) 插入的主动技能 → 导出为独立扁平条目 (官方 .build 无嵌套结构)
      if (row.ins && GEMS[row.ins.id]) {
        const ins = { id: row.ins.id, level_interval: iv };
        if (row.ins.sup && row.ins.sup.length) ins.support_skills = row.ins.sup.slice();
        skills.push(ins);
      }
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
      inv.push({ inventory_id: sid, level_interval: iv, additional_text: exportGearText(txt) });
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
async function doExport(filename) {
  // 导出前补载惰性数据: 珠宝词缀文本需 JEWELS (affText 依赖, 不补则词缀行静默丢失);
  // 非英文模式下符文名本地化需 RUNES。重启应用后直接导出的场景两者都可能是 null。
  if (JEWELS === null && S.jewels && Object.keys(S.jewels).length) await ensureJewels();
  if (RUNES === null && S.lang !== 'en' && S.gearSchemes && S.gearSchemes.some(gs => gs.slots && Object.values(gs.slots).some(t => (t || '').trim()))) await ensureRunes();
  const obj = buildExportObj();
  const passives = obj.passives || [], skills = obj.skills || [];
  if (passives.length && !Object.keys(IDREV).length)   // 防御: 官方ID映射缺失 → 导出裸数字ID, 游戏内会报 Unrecognised passive key
    toast('警告: 官方ID映射未加载 (data/maxroll_ids.js 缺失)，被动点将是数字 ID，游戏内无法识别！', 'err');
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

/* ---------- 导入 .build / PoB2 XML ---------- */
/* v0.9.22: 导出不再携带 [jwu]/[jxa] 机器标记 (游戏原样显示且截断), 还原改走文本匹配 */
let _uqNameIdx = null;
function jewelFindUqByName(name) {   // 传奇珠宝名 (中/繁/英) → slug
  if (!JEWELS) return null;
  if (!_uqNameIdx) {
    _uqNameIdx = {};
    for (const u of JEWELS.uniques) {
      for (const nm of [u.n, u.en, u.ntw]) {
        if (!nm) continue;
        const k = nameNorm(nm);
        if (!(k in _uqNameIdx)) _uqNameIdx[k] = u.s;
      }
    }
    const fn = JEWELS.from_nothing || {};   // 无根之源: 单独字段 (非 uniques 成员)
    for (const nm of [fn.n, fn.en, fn.ntw]) {
      if (!nm) continue;
      const k = nameNorm(nm);
      if (!(k in _uqNameIdx)) _uqNameIdx[k] = 'From_Nothing';
    }
  }
  return _uqNameIdx[nameNorm(name)] || null;
}
function parseJewelInsLine(s) {   // 「建议插入: 失落珠宝·失落的蓝玉 · 超大盘 (半径1500)」→ {t, s, base}
  for (const [t, def] of Object.entries(JEWEL_TYPES)) {
    const lab = def.label.replace(/^\S+\s/, '');
    if (!s.startsWith(lab)) continue;
    const rest = s.slice(lab.length).replace(/^[\s·]+/, '');
    if (!def.disc) {   // 可控变形: 环带名 → s
      const mi = MUTA_NAMES.findIndex(nm => rest.startsWith(nm + '环带'));
      return mi >= 0 ? { t, s: mi } : null;
    }
    if (def.fixed) return { t, s: 0 };
    let si = -1;
    const rm = rest.match(/半径\s*(\d+)/);   // 半径优先 (「超大盘」含「大盘」子串, 名称匹配会误中)
    if (rm) {   // 兼容新旧存档备注: 1.0 游戏值 (700/805/910/1050) → 旧版树图值 (1000/1150/1300/1500)
      const v = +rm[1];
      si = JEWEL_DISC_G.indexOf(v);
      if (si < 0) si = JEWEL_DISC.indexOf(v);
      if (si < 0) si = [1000, 1150, 1300, 1500].indexOf(v);
    }
    if (si < 0) si = JEWEL_DISC_NAMES.findIndex(nm => rest.includes(nm + '盘'));
    if (si < 0) si = 0;
    const out = { t, s: si };
    if (t === 'lost' && JEWELS) {   // 失落珠宝: 基底中文名 → lost_bases key
      const bm = rest.match(/^([^·]+?)\s*·/);
      if (bm) {
        const lb = (JEWELS.lost_bases || []).find(x => nameNorm(x.n) === nameNorm(bm[1]) || nameNorm(x.ntw || '') === nameNorm(bm[1]));
        if (lb) out.base = lb.key;
      }
    }
    return out;
  }
  return null;
}
/* PoB2 XML → .build 兼容 obj (天赋走 URL token 解码, 技能走 gemId, 装备走 PoB 物品文本) */
async function pobXmlToObj(txt, fname) {
  const doc = new DOMParser().parseFromString(txt, 'text/xml');
  const root = doc.documentElement;
  if (!root || root.tagName !== 'PathOfBuilding2') throw new Error('不是有效的 PoB2 XML 文件');
  const b = root.querySelector('Build');
  const obj = { passives: [], skills: [] };
  const lvl = (b && +b.getAttribute('level')) || 100;
  const clsEn = (b && b.getAttribute('className')) || '';
  const ascEn = (b && b.getAttribute('ascendClassName')) || '';
  obj.name = (fname || '').replace(/\.(xml|build)$/i, '').trim() || `${ascEn || clsEn} Lv.${lvl}`;
  obj.description = `PoB 导入 · ${clsEn}${ascEn ? ' / ' + ascEn : ''} · Lv.${lvl}`;
  /* 升华: PoB 英文名 → 我们的 asc id */
  if (ascEn) {
    for (const c of CLASSES()) for (const a of c.asc) {
      if ((a.en || '').toLowerCase() === ascEn.toLowerCase()) { obj.ascendancy = a.id; break; }
    }
    if (!obj.ascendancy) {   // 兜底: 按职业英文名
      for (const c of CLASSES()) if ((c.name || '').toLowerCase() === clsEn.toLowerCase()) { obj.ascendancy = c.asc[0].id; break; }
    }
  }
  /* 天赋主体: GGG 树 URL token (ver6: 4B版本+1B职业+1B升华+1B节点数+每点2B大端 [+cluster]+[mastery]) */
  const urlEl = root.querySelector('Tree > Spec > URL');
  if (urlEl) {
    const tok = (urlEl.textContent || '').trim().split('/').pop().replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(tok + '='.repeat((4 - tok.length % 4) % 4));
    const bytes = [];
    for (let i = 0; i < bin.length; i++) bytes.push(bin.charCodeAt(i));
    const ver = (bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3];
    if (ver >= 1 && ver <= 6) {
      const ncnt = ver >= 5 ? bytes[6] : Math.floor((bytes.length - 7) / 2);
      for (let i = 0; i < ncnt; i++) {
        const id = (bytes[7 + 2 * i] << 8) | bytes[7 + 2 * i + 1];
        obj.passives.push({ id: String(id), level_interval: [1, 100] });
      }
    }
  }
  /* 武器组专属点归属 (PoB WeaponSet1/2 = 官方 weapon_set 标记) */
  for (const [tag, ws] of [['WeaponSet1', 1], ['WeaponSet2', 2]]) {
    const el = root.querySelector(`Tree > Spec > ${tag}`);
    if (!el) continue;
    for (let id of (el.getAttribute('nodes') || '').split(',')) {
      id = id.trim();
      if (id) obj.passives.push({ id, weapon_set: ws, level_interval: [1, 100] });
    }
  }
  /* 技能: gemId 就是官方 Metadata 路径; 组内首个非辅助为主技能, SupportGem* 为辅助; 多 SkillSet 去重合并 */
  const seenGems = new Set();
  root.querySelectorAll('Skills > SkillSet > Skill').forEach(sk => {
    const gems = [...sk.children].filter(g => g.tagName === 'Gem' && GEMS[g.getAttribute('gemId')]);
    const mains = gems.filter(g => !/SupportGem/.test(g.getAttribute('gemId')));
    const sups = gems.filter(g => /SupportGem/.test(g.getAttribute('gemId'))).map(g => g.getAttribute('gemId'));
    mains.forEach((m, mi) => {
      const mid = m.getAttribute('gemId');
      if (seenGems.has(mid)) return;
      seenGems.add(mid);
      obj.skills.push({ id: mid, support_skills: mi === 0 ? sups.slice() : [], level_interval: [1, 100] });
    });
  });
  /* 装备: PoB 物品文本 → inventory_slots 笔记 */
  const SLOT_MAP = {
    'weapon 1': 'Weapon1', 'weapon 2': 'Offhand1', 'weapon 1 swap': 'Weapon2', 'weapon 2 swap': 'Offhand2',
    'helmet': 'Helm1', 'body armour': 'BodyArmour1', 'gloves': 'Gloves1', 'boots': 'Boots1',
    'amulet': 'Amulet1', 'ring 1': 'Ring1', 'ring 2': 'Ring2', 'ring 3': 'Ring2',
    'belt': 'Belt1', 'charm 1': 'Charm1', 'charm 2': 'Charm2', 'charm 3': 'Charm3',
  };
  const SKIP_LINE = /^(Unique ID:|Implicits: \d+$|Item Level:|LevelReq:|Limited to:|Variants:|Prefixes:|Suffixes:|Quality:|Radius:|Has Alt|Alternate Quality|Requires)/i;
  const items = {};
  root.querySelectorAll('Items > Item').forEach(it => { items[it.getAttribute('id')] = (it.textContent || '').replace(/\r/g, '').trim(); });
  const usedIds = new Set();
  const setEl = [...root.querySelectorAll('Items > ItemSet')][0] || null;
  const invSlots = [];
  const baseCn = (baseEn) => {
    if (!BASES || !baseEn) return null;
    const slug = baseEn.toLowerCase().replace(/ /g, '_');
    for (const cat of Object.values(BASES.slots || {})) for (const arr of Object.values(cat)) {
      const hit = (arr.bases || []).find(bb => (bb.s || '').toLowerCase() === slug);
      if (hit) return hit;
    }
    return null;
  };
  if (setEl) {
    const slotByName = {};
    setEl.querySelectorAll('Slot').forEach(sl => {
      usedIds.add(sl.getAttribute('itemId'));
      slotByName[sl.getAttribute('name')] = sl.getAttribute('itemId');
    });
    for (const [slotName, itemId] of Object.entries(slotByName)) {
      if (!itemId || itemId === '0' || !items[itemId]) continue;
      let sid = SLOT_MAP[slotName.toLowerCase()];
      if (!sid && /^flask \d/.test(slotName.toLowerCase())) {   // 药剂: 按基底区分生命/魔力
        const base = (items[itemId].split('\n')[2] || '');
        sid = /mana/i.test(base) ? 'ManaFlask1' : 'LifeFlask1';
      }
      if (!sid) continue;
      const lines = items[itemId].split('\n').map(l => l.trim()).filter(Boolean);
      const rarity = (lines[0] || '').replace(/^Rarity:\s*/i, '');
      let nameI = 1;
      if (!lines[nameI]) nameI = 2;
      const itemName = lines[nameI] || '';
      const baseLine = lines[nameI + 1] || '';
      const bc = baseCn(baseLine);
      const mods = lines.filter(l => !SKIP_LINE.test(l) && l !== `Rarity: ${rarity}` && l !== itemName && l !== baseLine);
      let txt = `${rarity} · ${itemName}${baseLine ? ` (${baseLine}${bc ? ' · ' + (S.lang === 'tc' ? (bc.ntw || bc.n) : bc.n) : ''})` : ''}\n` + mods.join('\n');
      txt = txt.trim();
      // unique_name 不设 (头部行已含名称, 避免与 additional_text 双行重复)
      if (txt) invSlots.push({ inventory_id: sid, additional_text: txt, level_interval: [1, 100] });
    }
  }
  if (invSlots.length) obj.inventory_slots = invSlots;
  /* 珠宝: SocketIdURL 节点 ↔ 珠宝物品配对 (v0.9.21: 优先 <Socket nodeId itemId> 精确对应, 旧格式无映射时才按顺序兜底) */
  if (setEl) {
    if (JEWELS === null) await ensureJewels();   // 珠宝数据懒加载 (直接 pobXmlToObj 时可能未初始化)
    const jbases = (JEWELS.bases || []).map(bb => ({ slug: (bb.s || '').toLowerCase(), base: bb }));
    const parseJewelItem = txt => {
      const lines = txt.split('\n').map(l => l.trim()).filter(Boolean);
      const nameI = lines[1] ? 1 : 2;
      const baseLine = lines[nameI + 1] || '';
      const slug = baseLine.toLowerCase().replace(/ /g, '_');
      const jb = jbases.find(x => x.slug === slug);
      if (!jb) return null;
      const mods = lines.filter(l => !SKIP_LINE.test(l) && l !== `Rarity: ${(lines[0] || '').replace(/^Rarity:\s*/i, '')}` && l !== lines[nameI] && l !== baseLine);
      return { nodeName: lines[nameI] || baseLine, baseEn: baseLine, jb: jb.base, mods };
    };
    const assignJewel = (pid, jw) => {
      const n = NODES()[pid];
      if (!n || !n.j) return;
      const isLost = /^time-lost_/i.test(jw.jb.s || '');
      const entry = { t: isLost ? 'lost' : '', s: 0 };
      if (isLost) entry.base = (jw.jb.s || '').replace(/^time-lost_/i, '');
      // PoB 词缀行 → 结构化词缀引用: 传奇珠宝走自有词缀池, 失落走基底专属池, 稀有走通用池
      const uq = (JEWELS.uniques || []).find(u => nameNorm(u.en || u.n) === nameNorm(jw.nodeName));
      const uslug = uq ? uq.s : null;
      const pool = uslug
        ? { src: uslug, rows: uqPool(uslug) || [] }
        : isLost
          ? { src: 'lost_' + entry.base, rows: ((JEWELS.lost_bases || []).find(x => x.key === entry.base) || {}).rows || [] }
          : { src: 'mods', rows: JEWELS.mods || [] };
      if (uslug) entry.uq = uslug;
      const rowHit = (r, sk) =>
        modSkel((r.d || []).join(' ')) === sk ||
        (r.d || []).some(x => modSkel(x) === sk) ||
        modSkel((r.de || []).join(' ')) === sk ||
        (r.de || []).some(x => modSkel(x) === sk);
      const matched = [], unmatched = [];
      for (const ml of jw.mods) {
        const sk = modSkel(ml);
        const ri = pool.rows.findIndex(r => rowHit(r, sk));
        if (ri >= 0) matched.push({ src: pool.src, i: ri });
        else unmatched.push(ml);
      }
      entry.jn = jw.nodeName;   // 导入珠宝备注: 头部 + 当前语言词缀 + 未匹配原文 (applyLang 重建)
      entry.jb = jw.baseEn;
      if (matched.length) entry.affs = matched;
      entry.nu = unmatched;
      entry.ia = 1;
      entry.note = jewelImportNote(entry);
      obj.jewels[pid] = entry;
    };
    obj.jewels = {};
    const assigned = new Set();
    // 精确对应: <Tree><Sockets><Socket nodeId itemId> → 物品直接落位 (PoB2 标准格式, 顺序无关; Sockets 在 Tree 下而非 ItemSet 内)
    const sockMap = {};
    root.querySelectorAll('Sockets Socket').forEach(s => {
      const nid = s.getAttribute('nodeId'), iid = s.getAttribute('itemId');
      if (nid && iid && iid !== '0') sockMap[nid] = iid;
    });
    [...setEl.querySelectorAll('SocketIdURL')].map(s => s.getAttribute('nodeId')).filter(Boolean).forEach(pid => {
      const itemId = sockMap[pid];
      if (!itemId || !items[itemId] || assigned.has(pid)) return;
      const jw = parseJewelItem(items[itemId]);
      if (!jw) return;
      usedIds.add(itemId);
      assigned.add(pid);
      assignJewel(pid, jw);
    });
    // 兜底: 无精确映射的 SocketIdURL ↔ 未被引用的珠宝按顺序配对 (旧格式 XML)
    const sockets = [...setEl.querySelectorAll('SocketIdURL')].map(s => s.getAttribute('nodeId')).filter(pid => pid && !assigned.has(pid));
    const freeJewels = [];
    for (const [iid, txt] of Object.entries(items)) {
      if (usedIds.has(iid)) continue;
      const jw = parseJewelItem(txt);
      if (jw) freeJewels.push(jw);
    }
    const nAss = Math.min(sockets.length, freeJewels.length);
    for (let i = 0; i < nAss; i++) assignJewel(sockets[i], freeJewels[i]);
    if (!Object.keys(obj.jewels).length) delete obj.jewels;
  }
  return obj;
}
/* 统一入口: 先按 .build JSON 解析, 失败则尝试 PoB2 XML */
async function importBuildText(txt, fname) {
  let obj;
  const isXml = /^\s*<\?xml|^\s*<PathOfBuilding/i.test(txt);
  try {
    if (isXml) obj = await pobXmlToObj(txt, fname);
    else obj = JSON.parse(txt);
  } catch (e) {
    obj = await pobXmlToObj(txt, fname);   // 不是 XML 会在这里抛错
  }
  if (obj && isXml) obj._src = 'pobxml';
  doImport(obj);
}
$('btnImport').addEventListener('click', async () => {
  // 桌面版 (pywebview): 走原生打开对话框 (file input 在 WebView2 下可能不可用)
  const pwApi = window.pywebview && window.pywebview.api;
  if (pwApi && pwApi.read_file_b64) {
    try {
      const b64 = await pwApi.read_file_b64('build');
      if (!b64) return;   // 用户取消
      const txt = decodeURIComponent(escape(atob(b64)));
      importBuildText(txt);
    } catch (e) { toast('导入失败: ' + (e.message || e), 'err'); }
    return;
  }
  $('fileInput').click();
});
$('fileInput').addEventListener('change', ev => {
  const f = ev.target.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = async () => {
    try { await importBuildText(rd.result, f.name); }
    catch (e) { toast('导入失败: ' + (e.message || e), 'err'); }
  };
  rd.readAsText(f);
  ev.target.value = '';
});
async function doImport(obj) {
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
  if (obj.jewels && typeof obj.jewels === 'object') {   // 旧版自定义字段 (v0.8.6 导出) + PoB XML 导入 (t 可为 '' 稀有珠宝, 带 note/base)
    if (JEWELS === null) await ensureJewels();   // 词缀渲染需珠宝数据 (重启后直接导入/导出场景)
    for (const [pid, jw] of Object.entries(obj.jewels)) {
      if (!NODES()[pid] || !NODES()[pid].j || !jw || !(JEWEL_TYPES[jw.t] || jw.t === '')) continue;
      S.jewels[pid] = { t: jw.t, s: jw.t === 'dark' ? 1 : clamp(+jw.s || 0, 0, 8) };
      if (jw.base) S.jewels[pid].base = String(jw.base);
      if (jw.note) S.jewels[pid].note = String(jw.note);
      if (Array.isArray(jw.affs)) S.jewels[pid].affs = jw.affs;
      for (const f of ['jn', 'jb', 'nu', 'ia', 'uq']) if (jw[f] !== undefined) S.jewels[pid][f] = jw[f];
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
      /* v0.9.22: 无标记纯净文本还原 (v0.9.22+ 导出不再携带 [jwu]/[jxa] 标记) — 传奇名行/建议插入行/词缀骨架匹配 */
      if (n.j && !/\[jxa /.test(at)) {
        if (JEWELS === null) await ensureJewels();
        let jw2 = S.jewels[pid];
        const uqm = at.match(/^\s*(?:传奇|傳奇|Unique)珠宝\s*[:：]\s*(.+)$/m)
          || at.match(/^\s*建议插入\s*[:：]\s*(?:传奇|傳奇|Unique)珠宝\s*·\s*(.+)$/m);   // v0.9.23 导出格式: 建议插入: 传奇珠宝·X
        if (uqm) {
          const parts = uqm[1].split(/\s*·\s*/);
          const slug = jewelFindUqByName((parts[0] || '').trim());
          if (slug) {
            if (!jw2) S.jewels[pid] = jw2 = { t: '', s: 0 };
            jw2.uq = slug;
            const bv = parts.find(x => /^(?:分支|分支)[:：]/.test(x.trim()) || /^分支[:：]/.test(x.trim()));
            if (bv) {
              const bn = bv.replace(/^分支[:：]\s*/, '').trim();
              const u2 = uqInfo(slug);
              const br = (u2 && u2.branches || []).find(x => nameNorm(x.n) === nameNorm(bn) || nameNorm(x.ntw || '') === nameNorm(bn));
              if (br) jw2.uqv = br.key;
            }
            const fk = parts.find(x => /^绑定核心天赋[:：]/.test(x.trim()));
            if (fk) {
              const kn = treeFindByName(fk.replace(/^绑定核心天赋[:：]\s*/, '').trim());
              if (kn && NODES()[kn] && NODES()[kn].k) { jw2.fnk = kn; jw2.t = 'fn'; }
            }
          }
        }
        const ins = at.match(/^\s*建议插入\s*[:：]\s*(.+)$/m);
        if (ins) {
          const got = parseJewelInsLine(ins[1].trim());
          if (got) {
            if (!jw2) S.jewels[pid] = jw2 = { t: got.t, s: got.s };
            else { jw2.t = got.t; jw2.s = got.s; }
            if (got.base) jw2.base = got.base;
          }
        }
        if (jw2 || /^\s*(?:词缀|詞綴)\s*[:：]/m.test(at)) {
          if (!jw2) S.jewels[pid] = jw2 = { t: '', s: 0 };   // 稀有珠宝: 无头部行, 仅词缀行 → 走通用词缀池
          const pools = [];
          if (jw2.uq) pools.push({ src: jw2.uq, rows: uqPool(jw2.uq) || [] });
          if (jw2.t === 'dark') pools.push({ src: 'Against_the_Darkness', rows: uqPool('Against_the_Darkness') || [] });
          if (jw2.t === 'lost' && jw2.base) pools.push({ src: 'lost_' + jw2.base, rows: (((JEWELS || {}).lost_bases || []).find(x => x.key === jw2.base) || {}).rows || [] });
          pools.push({ src: 'mods', rows: (JEWELS || {}).mods || [] });
          const affs = [];
          for (const ln of at.split('\n')) {
            const pm = ln.match(/^\s*(?:词缀|詞綴)\s*[:：]\s*(.+)$/);   // 只认「词缀:」前缀行, 手工自由备注行不参与结构化
            if (!pm) continue;
            // 跨行词缀被 fmtMod 以「 / 」拼接导出 → 骨架统一归一为空格再比
            const skRaw = modSkel(pm[1].trim());
            const sk = skRaw.replace(/\s*\/\s*/g, ' ');
            const skelsOf = r => [
              ...((r.d || []).map(x => modSkel(x))),
              ...((r.de || []).map(x => modSkel(x))),
              modSkel((r.d || []).join(' ')).replace(/\s*\/\s*/g, ' '),
              modSkel((r.de || []).join(' ')).replace(/\s*\/\s*/g, ' '),
            ].filter(Boolean);
            const hit = pools.find(p2 => p2.rows.some(r => skelsOf(r).includes(sk) || skelsOf(r).includes(skRaw)));
            if (hit) {
              const ri = hit.rows.findIndex(r => skelsOf(r).includes(sk) || skelsOf(r).includes(skRaw));
              if (ri >= 0) affs.push({ src: hit.src, i: ri });
            }
          }
          if (affs.length) jw2.affs = affs;
        }
        // 自由备注行 (v0.9.22 纯净导出的手工备注不带前缀): 除 头部/建议插入/词缀/标记 之外的行 → note
        const free = [];
        for (const ln of at.split('\n')) {
          const t2 = ln.trim();
          if (!t2) continue;
          if (/^\s*(?:传奇|傳奇|Unique)珠宝\s*[:：]/.test(t2)) continue;
          if (/^\s*(?:建议插入|建議插入)\s*[:：]/.test(t2)) continue;
          if (/^\s*(?:词缀|詞綴)\s*[:：]/.test(t2)) continue;
          if (/^\s*(?:词缀备注|詞綴備註)\s*[:：]/.test(t2)) continue;   // 旧格式前缀, 已由上方 nmm 通道处理
          if (/\[(?:jw|jxa|jwu|mc|mv)\b/.test(t2)) continue;   // 旧标记行已由标记通道处理
          free.push(ln);
        }
        if (free.length) {
          if (!jw2) S.jewels[pid] = jw2 = { t: '', s: 0 };
          jw2.note = free.join('\n');
        }
      }
      const cm = at.match(/\[mc (\S+)\]/);
      if (cm && n.mc) {
        const cpid = (IDMAP && IDMAP[cm[1]]) || cm[1];
        p._choice = NODES()[cpid] && NODES()[cpid].mco && mcHubOf(cpid) === pid ? cpid : null;
      }
      // 1.0 多选一已选变体: 机器标记 [mv id:下标] 优先, 旧版纯文本「多选一已选: …」按标签回退匹配
      const mvm = at.match(/\[mv (\S+):(\d+)\]/);
      if (mvm && n.vs && n.vs.length) {
        const vi2 = +mvm[2];
        p._mv = vi2 >= 0 && vi2 < n.vs.length ? vi2 : null;
      } else if (!mvm && n.vs && n.vs.length && at.includes('多选一已选')) {
        const lbl = (at.split('多选一已选:')[1] || '').split('\n')[0].trim();
        if (lbl) {
          const vi2 = n.vs.findIndex(v => mcvLabel(v) === lbl);
          if (vi2 >= 0) p._mv = vi2;
        }
      }
    }
    if (n.free || n.cs) continue;   // 珠宝插槽(j)是路径一部分, 照常分配
    if (n.a) {
      if (n.as0 || pid === startPid()) continue;
      const iv = p.level_interval || [1, 100];
      for (const si of stagesForInterval(iv)) {
        const st = S.stages[si];
        if (!st.asc) st.asc = [];
        if (n.ism) {   // 免费武器专精 (千面大师): 按 weapon_set 绑定, 无 weapon_set 时自动分配空闲组
          const fm = fmOf(st);
          let w = p.weapon_set;
          if (!w || fm[w]) { w = null; for (let k = 1; k <= 3; k++) if (!fm[k]) { w = k; break; } }
          if (w) fm[w] = pid;
          continue;
        }
        if (p.weapon_set) {   // 武器组升华方案 (千面大师 剩余6点按组分配)
          if (!st.ascW) st.ascW = {};
          if (!st.ascW[p.weapon_set]) st.ascW[p.weapon_set] = [];
          if (!st.ascW[p.weapon_set].includes(pid)) st.ascW[p.weapon_set].push(pid);
          continue;
        }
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
        } else {
          if (!st.asc.includes(pid)) st.asc.push(pid);
          if (n.vs && p._mv != null) mcvChosen(st)[pid] = p._mv;   // 多选一变体: 恢复已选变体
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
  /* 技能方案独立重建: 以 skills 区间起点划分方案;
     每条技能落入其区间与之重叠的每一个方案 — 方案视图 = 该等级段的完整当前配置
     (同一宝石多段窗口/辅助升级切窗时, 旧段延续到新段登场前) */
  const rawSkills = (obj.skills || []).map(sk => typeof sk === 'string' ? { id: sk } : sk);
  const skStarts = [...new Set(rawSkills.map(sk => (sk.level_interval || [1, 100])[0]))].sort((a, b) => a - b);
  if (skStarts.length) {
    S.skillPlans = skStarts.map((s0, i) => {
      const e0 = i + 1 < skStarts.length ? skStarts[i + 1] - 1 : 100;
      const def = defaultSkillPlans().find(sp => sp.min === s0 && sp.max === e0);
      return { name: def ? def.name : `Lv.${s0}-${e0}`, min: s0, max: e0, gems: [] };
    });
  }
  for (const item of rawSkills) {
    if (!GEMS[item.id]) { unknown++; continue; }
    const iv = item.level_interval || [1, 100];
    const sups = (item.support_skills || []).map(x => typeof x === 'string' ? x : x.id).filter(id => GEMS[id]);
    for (const sp of S.skillPlans) {
      if (iv[1] < sp.min || iv[0] > sp.max) continue;   // 区间无交集
      if (!sp.gems) sp.gems = [];
      if (sp.gems.some(g => g.id === item.id)) continue;
      sp.gems.push({ id: item.id, sup: sups.slice() });
    }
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
      // 导入文本逐行转结构化引用 (v0.9.18): 命中词缀/基底/传奇/符文的行 → 跟随语言切换
      if (MODS === null || BASES === null) { await ensureMods(); await ensureBases(); }
      if (RUNES === null) await ensureRunes();   // 符文/雕像插槽件数据 (Bonded 词缀/符文名行匹配用)
      const iref = {};
      for (const [sid, txt] of Object.entries(slots)) {
        const refs = buildIrefFromText(sid, txt);
        if (refs.length) iref[sid] = refs;
      }
      let gmin = 1, gmax = 100;
      if (ivs.size === 1) { const [a, b] = [...ivs][0].split('-').map(Number); gmin = a || 1; gmax = b || 100; }
      const gs = { name: '导入装备', min: clamp(gmin, 1, 100), max: clamp(gmax, 1, 100), slots };
      if (Object.keys(iref).length) gs.iref = iref;
      S.gearSchemes = [gs];
      S.gearActive = 0;
      rewriteNoteRefs();   // 当前语言 ≠ 导入原文语言 → 命中的行立即原位翻译
    }
  }
  sanitizeMc();
  $('fnToggle').checked = S.fnOn;
  $('barToggle').checked = !!S.baryanic;
  if (unknown) toast(`导入完成，${unknown} 个未知条目已跳过${idMapped ? ` (识别 ${idMapped} 个官方ID)` : ''}${obj._src === 'pobxml' ? ' · PoB XML' : ''}`);
  else toast(`导入成功${idMapped ? ` (${idMapped} 个天赋ID)` : ''}${obj._src === 'pobxml' ? ' · 来自 PoB XML (含装备/珠宝笔记)' : ''}`);
  renderClass();
  refreshAll();
  save();
  focusXY(0, 0, 0.30);
}

/* ---------- 总刷新 ---------- */
function refreshAll() {
  applyClassOv();   // 职业出门节点替换 (切换职业/升华/导入后均生效)
  renderStages();
  renderPlanSidebar();
  placeClassArt();
  syncAllocModeUI();   // 武器③/升华分配选择器随千面大师显隐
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
  computeStatSummary();
}

/* ---------- 属性汇总 (借鉴 doryani 右栏属性汇总): 聚合当前视图已分配节点的全部词条 ---------- */
function computeStatSummary() {
  const el = $('statSum');
  if (!el) return;
  const scope = $('ssScope');
  if (scope) scope.textContent = S.viewMode === 'stage' ? `「${S.stages[S.activeStage].name}」已分配` : '累计已分配';
  const alloc = viewAllocSet();
  const groups = new Map();   // 数值模板 -> {sum, count}
  const texts = new Map();    // 非数值词条 -> count
  for (const pid of alloc) {
    const n = NODES()[pid];
    if (!n) continue;
    let stats = n.s || [];
    const vi = mcvView(pid);   // 1.0 多选一变体: 已选变体的词条计入汇总
    if (n.vs && vi != null && n.vs[vi]) stats = stats.concat(n.vs[vi].s || []);
    for (const s of stats) {
      const nums = s.match(/-?\d+(?:\.\d+)?/g);
      if (nums && nums.length === 1) {
        const tpl = s.replace(/-?\d+(?:\.\d+)?/, '#');
        const g = groups.get(tpl) || { sum: 0, count: 0 };
        g.sum += parseFloat(nums[0]); g.count++;
        groups.set(tpl, g);
      } else if (!nums) {
        texts.set(s, (texts.get(s) || 0) + 1);
      } else {
        texts.set(s, (texts.get(s) || 0) + 1);   // 多数字词条不求和, 按计数
      }
    }
  }
  const numRows = [...groups.entries()].sort((a, b) => Math.abs(b[1].sum) - Math.abs(a[1].sum));
  const txtRows = [...texts.entries()].sort((a, b) => b[1] - a[1]);
  const html = [];
  for (const [tpl, g] of numRows) {
    const v = Math.abs(Math.round(g.sum * 100) / 100);
    html.push(`<div class="ss-row"><b>${tpl.replace('#', v)}</b></div>`);
  }
  for (const [s, cnt] of txtRows) {
    html.push(`<div class="ss-row">${s}${cnt > 1 ? ` <span class="ss-x">×${cnt}</span>` : ''}</div>`);
  }
  el.innerHTML = html.join('') || '<div class="ss-empty">尚未分配天赋</div>';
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
    if (gs.iref && typeof gs.iref === 'object') {   // 引用与笔记文本同生命周期
      for (const sid of Object.keys(gs.iref)) {
        if (!gs.slots[sid]) delete gs.iref[sid];
      }
      if (!Object.keys(gs.iref).length) delete gs.iref;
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
/* 辅助宝石效果描述惰性加载 (v0.9.25): data/gem_desc.json (http) → data/gem_desc.js (file:// JSONP 兜底) */
async function ensureGemDesc() {
  if (GEM_DESC) return;
  try {
    const r = await fetch('data/gem_desc.json');
    if (r.ok) { GEM_DESC = await r.json(); return; }
    if (r.status === 404) return;   // http 模式且文件未生成 → 不再试 JSONP (避免 console 404 噪音)
  } catch (e) {}   // file:// fetch 直接异常 → 走 JSONP
  try {
    await loadScript('data/gem_desc.js');
    GEM_DESC = window.__POE2_GEM_DESC || null;
    delete window.__POE2_GEM_DESC;
  } catch (e) {}
}
/* 辅助宝石 hover tooltip (v0.9.25): fixed 定位, 独立于天赋树的 #tooltip (modal 内滚动无偏差) */
function gemTipShow(el, gid, ev) {
  const g = GEMS[gid];
  if (!g) return;
  let tip = document.getElementById('gemTip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'gemTip';
    tip.style.cssText = 'position:fixed;z-index:95;pointer-events:none;max-width:320px;background:rgba(10,13,20,.96);border:1px solid #3a4152;border-radius:7px;padding:8px 11px;font-size:12px;line-height:1.55;color:#dfe4ee;box-shadow:0 4px 18px rgba(0,0,0,.5)';
    document.body.appendChild(tip);
  }
  const ROMAN = { 1: 'Ⅰ', 2: 'Ⅱ', 3: 'Ⅲ', 4: 'Ⅳ', 5: 'Ⅴ' };
  let html = `<div style="font-size:13px;font-weight:bold;color:#8fbf6a">${esc(g.n || gid)}</div>`;
  const meta = [g.sl ? `切割 ${ROMAN[g.sl] || g.sl}` : '血统/特殊', g.en && g.en !== g.n ? esc(g.en) : ''].filter(Boolean).join(' · ');
  if (meta) html += `<div style="font-size:11px;color:#8a94ab;margin-bottom:3px">${meta}</div>`;
  const desc = GEM_DESC && GEM_DESC[gid] ? (S.lang === 'tc' ? (GEM_DESC[gid].dtw || GEM_DESC[gid].d) : S.lang === 'en' ? (GEM_DESC[gid].de || null) : GEM_DESC[gid].d) : null;
  if (desc) html += `<div style="white-space:pre-wrap;color:#b8c8e8;margin-top:2px">${esc(desc)}</div>`;
  else html += `<div style="font-size:11px;color:#6b768f;margin-top:2px">(效果描述数据未就绪 — 运行 data/fetch_gem_desc10.py 生成)</div>`;
  html += `<div style="font-size:11px;color:#7d8aa8;margin-top:3px">点击挂载 / 取消</div>`;
  tip.innerHTML = html;
  tip.hidden = false;
  const pad = 14;
  let x = ev.clientX + pad, y = ev.clientY + pad;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  if (x + w > innerWidth - 8) x = ev.clientX - w - pad;
  if (y + h > innerHeight - 8) y = ev.clientY - h - pad;
  tip.style.left = x + 'px';
  tip.style.top = y + 'px';
}
function gemTipHide() {
  const tip = document.getElementById('gemTip');
  if (tip) tip.hidden = true;
}
async function boot() {
  let t, g, m, cats = null;
  // 赛季数据源 (v0.9.24, 借鉴踩蘑菇 planner 按赛季数据源结构):
  // 清单 data/seasons.js (JSONP, file:// 安全) → 按上次选择加载 data/seasons/<id>/data.js 数据包;
  // 内置赛季 (builtin) 走下面的现有三级兜底, 保持旧打包版/测试完全兼容
  let seasons = [];
  try {
    await loadScript('data/seasons.js');
    seasons = window.__POE2_SEASONS || [];
  } catch (e) {}
  const prevSeasonId = (load() || {}).season || '';
  const entry = seasons.find(s => s.id === prevSeasonId) || null;
  if (entry && entry.pack) {
    delete window.__POE2_SEASON_PACK;
    try {
      await loadScript(entry.pack);
      const pk = window.__POE2_SEASON_PACK;
      if (pk && pk.data && pk.data.tree && pk.data.tree.nodes) {
        ({ tree: t, gems: g, ids: m, cats } = pk.data);
        m = m || null;
        SEASON = entry;
      }
    } catch (e) {}
    delete window.__POE2_SEASON_PACK;
  }
  if (!SEASON) {   // 内置赛季: 现有加载路径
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
    SEASON = seasons.find(s => s.builtin) || seasons[0] || { id: '', name: '内置数据' };
  }   // end 内置赛季
  TREE = t; GEMS = g;
  applyKalguurCats();
  if (!m) {   // 官方ID映射兜底: fetch 失败或 data.js 缺 ids (file:// 打包环境) → JSONP 加载, 否则导出的被动点是裸数字 ID 游戏无法识别
    try { await loadScript('data/maxroll_ids.js'); m = window.__POE2_IDS || null; } catch (e2) {}
  }
  IDMAP = m;
  if (cats && cats.cats) GC_META = { ...GC_META_DEFAULT, ...cats.cats };
  if (m) IDREV = Object.fromEntries(Object.entries(m).map(([s, n]) => [n, s]));
  buildAdj();
  S = load() || freshState();
  if (!Number.isInteger(S.classIdx) || S.classIdx < 0 || S.classIdx >= TREE.classes.length) S.classIdx = 6;   // 存档损坏/不完整兜底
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
  if (S.ascBoard === undefined) S.ascBoard = 0;   // 当前升华盘: 0=基础/单盘 1-3=武器组盘 (千面大师)
  if (!S.jewels || typeof S.jewels !== 'object') S.jewels = {};
  if (S.fnOn === undefined) S.fnOn = false;
  if (S.baryanic === undefined) S.baryanic = false;
  if (!S.hl || typeof S.hl !== 'object') S.hl = { k: 0, nt: 0, j: 0, a: 0 };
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
  syncHlChips();
  applyHlFilters();
  if (S.sideHidden) {   // 侧栏折叠状态还原
    document.getElementById('layout').classList.add('side-hidden');
    document.getElementById('sideToggle').textContent = '»';
  }
  renderClass();
  updateToggleBtns();
  refreshAll();
  updateSeasonBtn();
  ensureGemDesc();   // 辅助宝石效果描述后台预载 (不阻塞启动)
  $('fnToggle').checked = S.fnOn;
  $('barToggle').checked = !!S.baryanic;
  focusXY(0, 0, 0.30);
  checkUpdate(false);   // 启动时静默自检 GitHub 新版本
  window.__poeplan = {
    focusOn, focusAsc, fitAll, focusXY,
    state: () => S,
    view: () => ({ ...view }),
    TREE, GEMS,
    refreshTreeVisual, stageOfWset, stageOfNode, wsetOf, doImport, buildExportObj, IDMAP, importBuildText, pobXmlToObj,
    APP_VERSION, checkUpdate,
    season: () => SEASON, setSeason,
    JEWELS: () => JEWELS,
    ensureMods, ensureBases, ensureJewels,
    modSkel, modSkelIndex, buildIrefFromText, refText,
  };
}
boot();