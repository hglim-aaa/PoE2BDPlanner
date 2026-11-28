# -*- coding: utf-8 -*-
"""整理 PoE2 天赋树 + 宝石数据 → tree.json / gems.json，并切片美术资源"""
import json, re, os, math, collections

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BASE)

# ---------- PO 解析 ----------
def parse_po(path):
    msgs = {}
    cur_id, cur_str, field = None, None, None
    for line in open(os.path.join(BASE, path), encoding='utf-8'):
        line = line.rstrip('\n')
        if line.startswith('msgid '):
            if cur_id is not None and cur_str is not None:
                msgs[cur_id] = cur_str
            cur_id, cur_str, field = line[6:].strip(), None, 'id'
        elif line.startswith('msgstr'):
            cur_str, field = line[7:].strip(), 'str'
        elif field and line.startswith('"'):
            v = line.strip()
            if field == 'id':
                cur_id += v
            else:
                cur_str = (cur_str or '') + v
    if cur_id is not None and cur_str is not None:
        msgs[cur_id] = cur_str
    out = {}
    for k, v in msgs.items():
        k = k.strip('"').replace('\\n', '\n').replace('\\"', '"')
        v = v.strip('"').replace('\\n', '\n').replace('\\"', '"')
        if k and v:
            out[k] = v
    return out

try:
    from opencc import OpenCC
    cc = OpenCC('t2s')
    def s2(t): return cc.convert(t)
except Exception:
    def s2(t): return t

print('解析 PO ...')
PO_NAMES = {s2(k): s2(v) for k, v in parse_po('passives.po').items()}
PO_STATS = {s2(k): s2(v) for k, v in parse_po('stats.po').items()}
PO_GEMS  = {s2(k): s2(v) for k, v in parse_po('skills.po').items()}
print(f'PO: names={len(PO_NAMES)} stats={len(PO_STATS)} gems={len(PO_GEMS)}')

# ---------- 树数据 ----------
t = json.load(open(os.path.join(BASE, 'tree_raw.json'), encoding='utf-8'))
n = t['nodes']

def plain(st):
    st = re.sub(r'\[\[([^\]]+)\]\]', r'\1', st)
    st = re.sub(r'\[([^\|\]]+)\|([^\]]+)\]', r'\2', st)
    st = re.sub(r'\[([^\]]+)\]', r'\1', st)
    return st

def tr_stats(stats):
    out = []
    for st in stats:
        pt = s2(plain(st))
        lines = pt.split('\n')
        tr = [PO_STATS.get(l, l) for l in lines]
        out.append('\n'.join(tr))
    return out

def tr_name(name):
    if not name: return ''
    cn = PO_NAMES.get(name)
    return s2(cn) if cn else name

# ---------- 类别 ----------
CLS_CN = {'Warrior': '战士', 'Monk': '武僧', 'Sorceress': '女术士', 'Witch': '女巫',
          'Ranger': '游侠', 'Huntress': '女猎手', 'Mercenary': '佣兵', 'Druid': '德鲁伊'}
classes_raw = t['classes']
keep_classes = []
for ci, c in enumerate(classes_raw):
    if not c.get('ascendancies'):   # PoE1 类 (Marauder/Duelist/Shadow/Templar) 无升华 → 排除
        continue
    ascs = []
    for a in c['ascendancies']:
        if not a.get('name'):       # 未实装 (Ranger2 / Druid3)
            continue
        ascs.append({'id': a['id'], 'n': s2(PO_NAMES.get(a['name'], a['name'])),
                     'en': a['name'], 'art': (a.get('image') or '').split('/')[-1]})
    start = None
    for k, v in n.items():
        csi = v.get('classStartIndex')
        if csi and ci in csi:
            start = k; break
    keep_classes.append({'i': ci, 'name': c['name'], 'cn': CLS_CN.get(c['name'], c['name']),
                         'start': start, 'asc': ascs})
print('保留职业:', [(c['name'], c['start'], len(c['asc'])) for c in keep_classes])

# ---------- 节点集合 ----------
asc_ids = {a['id'] for c in keep_classes for a in c['asc']}
main_pids = [k for k, v in n.items()
             if k != 'root' and not v.get('ascendancyId') and 'x' in v]
asc_pids = [k for k, v in n.items() if v.get('ascendancyId') in asc_ids]
print('main:', len(main_pids), '| ascendancy:', len(asc_pids))

main_set = set(main_pids) | set(asc_pids)

# ---------- 边 ----------
raw_edges = set()
for e in t['edges']:
    a, b = str(e['from']), str(e['to'])
    if a == 'root' or b == 'root': continue
    if a in main_set and b in main_set and a != b:
        raw_edges.add(tuple(sorted((a, b))))
ADJ = collections.defaultdict(set)
for a, b in raw_edges:
    ADJ[a].add(b); ADJ[b].add(a)

# ---------- 重叠节点处理 (同 group/orbit/orbitIndex) ----------
pos = collections.defaultdict(list)
for k in main_pids:
    v = n[k]
    pos[(v['group'], v.get('orbit'), v.get('orbitIndex'))].append(k)
removed, redirect = set(), {}
for p, ks in pos.items():
    if len(ks) < 2: continue
    # 保留优先级: 普通/珠宝/关键 > 精通 (精通与 notable 重叠时保 notable)
    def rank(k):
        v = n[k]
        return (1 if v.get('isMastery') else 0, k)
    ks2 = sorted(ks, key=rank)
    keeper = ks2[0]
    for k in ks2[1:]:
        removed.add(k); redirect[k] = keeper
for k in removed:
    main_set.discard(k)
# 边重定向
edges = set()
for a, b in raw_edges:
    a = redirect.get(a, a); b = redirect.get(b, b)
    if a != b and a in main_set and b in main_set:
        edges.add(tuple(sorted((a, b))))
print(f'重叠剔除 {len(removed)} 个节点, 边 {len(raw_edges)} -> {len(edges)}')

# ---------- 孤岛剔除 ----------
deg = collections.Counter()
for a, b in edges:
    deg[a] += 1; deg[b] += 1
islands = {k for k in main_set if deg.get(k, 0) == 0}
main_set -= islands
edges = {(a, b) for a, b in edges if a in main_set and b in main_set}
print(f'孤岛剔除 {len(islands)} 个: {sorted(islands)[:6]}...')

# ---------- 精灵图帧 ----------
sk = json.load(open(os.path.join(BASE, 'raw_assets/skills.json'), encoding='utf-8'))
def basename(p):
    b = p.split('/')[-1]
    return b[:-4] if b.endswith('.png') else b
icon_frames = {}   # basename -> (state, key)
for key, fr in sk['frames'].items():
    state, art = key.split(':', 1)
    icon_frames.setdefault(basename(art), (state, key, fr['frame']))

me = json.load(open(os.path.join(BASE, 'raw_assets/mastery-effect-active.json'), encoding='utf-8'))
me_keys = {}
for key, fr in me['frames'].items():
    me_keys[basename(key.split(':', 1)[1])] = (key, fr['frame'])

# ---------- 输出节点 ----------
NODES = {}
GRANT_RE = re.compile(r'Grants Skill:\s*(?:<underline>)?\{?(.*?)\}?\s*$')
for k in sorted(main_set):
    v = n[k]
    ic = basename(v.get('icon', '')) if v.get('icon') else ''
    if ic and ic not in icon_frames:
        ic = ''
    mef = ''
    aei = v.get('activeEffectImage', '')
    if aei:
        b = basename(aei)
        if b in me_keys: mef = b
    gsk = ''
    for st in (v.get('stats') or []):
        m = GRANT_RE.search(plain(st))
        if m:
            en = m.group(1).strip()
            gsk = s2(PO_GEMS.get(en) or (GCMAP.get(gc_key(en)) or {}).get('cn') or en)
            break
    NODES[k] = {
        'id': k,
        'skill': v.get('skill'),
        'n': tr_name(v.get('name', '')),
        'en': v.get('name', ''),
        's': tr_stats(v.get('stats', [])),
        'gsk': gsk,
        'x': round(v['x'], 2), 'y': round(v['y'], 2),
        'ic': ic,
        'nt': 1 if v.get('isNotable') else 0,
        'k': 1 if v.get('isKeystone') else 0,
        'm': 1 if v.get('isMastery') else 0,
        'j': 1 if v.get('isJewelSocket') else 0,
        'free': 1 if v.get('isFree') else 0,
        'a': v.get('ascendancyId') or '',
        'as0': 1 if v.get('isAscendancyStart') else 0,
        'cs': 1 if v.get('classStartIndex') else 0,
        'g': v['group'], 'orbit': v.get('orbit', 0), 'oi': v.get('orbitIndex', 0),
        'me': mef,
    }
    if not gsk:
        del NODES[k]['gsk']   # 仅升华等授予技能的节点携带 gsk
    # 二选一专精节点 (升华): mc=选择中枢(本体占1点), mco=效果选项(不占点, 同中枢互斥)
    if v.get('isMultipleChoice'):
        NODES[k]['mc'] = 1
    if v.get('isMultipleChoiceOption'):
        NODES[k]['mco'] = 1
        if v.get('multipleChoiceParent'):
            NODES[k]['mcp'] = str(v['multipleChoiceParent'])

# 类别起点归属 (删除无坐标的 root 后 class start 就是入口)
for c in keep_classes:
    if c['start'] in NODES:
        NODES[c['start']]['cs'] = 1
        NODES[c['start']]['n'] = c['cn']  # 起点名显示为职业中文名

GROUPS = {str(gk): {'x': g['x'], 'y': g['y']} for gk, g in t['groups'].items()}

# ---------- 宝石 ----------
print('整理宝石 ...')
gems_raw = json.load(open(os.path.join(BASE, 'gems_raw.json'), encoding='utf-8'))
# 编年史 (poe2db) Gemcutting 分类: 键=英文名归一化; cn=编年史简体名, c=类别, t=等阶
gemcat = json.load(open(os.path.join(BASE, 'gemcat.json'), encoding='utf-8'))
GCMAP = gemcat['gems']
TIER_LV = {int(k): v for k, v in gemcat['tierLv'].items()}
def gc_key(en):
    return re.sub(r'[^a-z0-9]', '', en.lower())
GEMS = {}
for path, g in gems_raw.items():
    if g.get('release_state') != 'released': continue
    name_en = g['base_item']['display_name']
    if (name_en.startswith('[DNT') or name_en in ('Coming Soon', 'Removed Skill') or
            name_en.startswith('Playtest ')):   # 未实装占位宝石
        continue
    gt = g.get('gem_type') or ('support' if '/Support' in path else 'active')
    sups = []
    for sp in (g.get('recommended_supports') or []):
        sv = gems_raw.get(sp)
        if sv and sv.get('base_item'):
            sups.append(sp)
    gc = GCMAP.get(gc_key(name_en))
    item = {
        'n': (gc['cn'] if gc else s2(PO_GEMS.get(name_en, name_en))),
        'en': name_en,
        't': gt,
        'sup': sups,
        'tags': (g.get('tags') or []),
        'c': g.get('color') or 'w',   # r=力量 g=敏捷 b=智慧 w=通用 (辅助宝石属性分组)
    }
    if gc:   # 编年史分类: 类别(可多值)/等阶/需求等级 (t=0 → 编年史未标等阶, 排组末尾)
        item['gc'] = gc['c']
        item['gt'] = gc['t']
        item['gl'] = TIER_LV.get(gc['t']) or (999 if not gc['t'] else 1)
    GEMS[path] = item
# 支持宝石自身也入库 (可能不在 released 主循环里补齐)
for path, g in gems_raw.items():
    if path not in GEMS and g.get('base_item'):
        name_en = g['base_item']['display_name']
        if (name_en.startswith('[DNT') or name_en in ('Coming Soon', 'Removed Skill') or
                name_en.startswith('Playtest ')):
            continue
        gc = GCMAP.get(gc_key(name_en))
        item = {'n': ((gc.get('cn') if gc else None) or s2(PO_GEMS.get(name_en, name_en))), 'en': name_en,
                't': g.get('gem_type') or 'support', 'sup': [],
                'tags': (g.get('tags') or []), 'c': g.get('color') or 'w'}
        if gc:
            item['gc'] = gc['c']
            item['gt'] = gc['t']
            item['gl'] = TIER_LV.get(gc['t'], 1)
        GEMS[path] = item
cn_gem_rate = sum(1 for v in GEMS.values() if v['n'] != v['en']) / len(GEMS)
print(f'gems: {len(GEMS)} | 中文名率 {cn_gem_rate:.1%}')

# ---------- 写出 ----------
tree = {
    'classes': keep_classes,
    'nodes': NODES,
    'edges': [{'a': a, 'b': b} for a, b in sorted(edges)],
    'groups': GROUPS,
    'bounds': [t['min_x'], t['min_y'], t['max_x'], t['max_y']],
    'iconDims': {b: [fr['w'], fr['h']] for b, (st, key, fr) in icon_frames.items()},
}
json.dump(tree, open(os.path.join(BASE, 'tree.json'), 'w', encoding='utf-8'),
          ensure_ascii=False, separators=(',', ':'))
json.dump(GEMS, open(os.path.join(BASE, 'gems.json'), 'w', encoding='utf-8'),
          ensure_ascii=False, separators=(',', ':'))
json.dump({'iconFrames': {b: key for b, (st, key, fr) in icon_frames.items()},
           'meFrames': {b: key for b, (key, fr) in me_keys.items()}},
          open(os.path.join(BASE, 'assets_map.json'), 'w', encoding='utf-8'),
          ensure_ascii=False)
# file:// 协议兜底: fetch 被拦截时 app.js 注入此脚本加载同一份数据
try:
    ids_raw = json.load(open(os.path.join(BASE, 'maxroll_ids.json'), encoding='utf-8'))
except Exception:
    ids_raw = {}
# 宝石类别元数据 (数据驱动: 1.0 加新武器类别只改 gemcat.json 的 cats)
cats_meta = gemcat.get('cats', {})
json.dump({'cats': cats_meta}, open(os.path.join(BASE, 'gemcats.json'), 'w', encoding='utf-8'),
          ensure_ascii=False, indent=1)
with open(os.path.join(BASE, 'data.js'), 'w', encoding='utf-8') as f:
    f.write('/* 自动生成于 prep.py — file:// 协议下的数据兜底 */\nwindow.__POE2_DATA = {\n')
    f.write('  tree: ' + json.dumps(tree, ensure_ascii=False, separators=(',', ':')) + ',\n')
    f.write('  gems: ' + json.dumps(GEMS, ensure_ascii=False, separators=(',', ':')) + ',\n')
    f.write('  ids: ' + json.dumps(ids_raw, ensure_ascii=False, separators=(',', ':')) + ',\n')
    f.write('  cats: ' + json.dumps(cats_meta, ensure_ascii=False, separators=(',', ':')) + '\n};\n')
cn_rate = sum(1 for v in NODES.values() if v['n'] and v['n'] != v['en']) / len(NODES)
st_have = sum(1 for v in NODES.values() if v['s'])
st_tr = sum(1 for v in NODES.values() if any(s != s_en for s, s_en in
            zip(tr_stats(n[v['id']]['stats']), [plain(x) for x in n[v['id']]['stats']]) if v['id'] in n) ) if False else 0
print(f'tree.json: {len(NODES)} nodes, {len(edges)} edges | 节点名中文化 {cn_rate:.1%}')
print('DONE')
