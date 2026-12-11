# -*- coding: utf-8 -*-
"""1.0 官方宝石数据全面重建 (v0.9.37):
权威源 = raw_assets/gems10_official.json (poe2db 1.0 三页: Skill/Support/Spirit, data-filters 含官方分组)
产出:
  1. active/spirit 的 gc 武器分类重建 (新增 变形 shapeshift / 连枷 flail; 剑/匕首/陷阱 1.0 已移除)
  2. support 的 sc 官方分类 (武器组+元素/秘术/原始/连枷/变形)
  3. 官方简体中文译名同步 ( Ascendancy/Unique/PassiveSkills 行也更新)
  4. 1.0 已移除宝石标记 lg=1 (保留数据供旧导入兼容, UI 不再显示)
  5. gemcats.json 分类表增删 (变形/连枷 加入; 零使用分类移除)
  6. data.js gems 段同步
用法: python fix_gems10_v2.py [--write]  (默认 dry-run)
"""
import json, re, sys, io, shutil
from collections import Counter
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

WRITE = '--write' in sys.argv

CAT10 = {'锤': 'mace', '弓': 'bow', '战弩': 'crossbow', '战矛': 'spear', '节杖': 'quarterstaff',
         '剑': 'sword', '匕首': 'dagger', '陷阱': 'trap', '连枷': 'flail', '元素': 'elemental',
         '秘术': 'occult', '原始': 'primal', '变形': 'shapeshift'}
META = {'UniqueItems', 'PassiveSkills', 'CharacterMeleeSkills', 'ItemInherentSkills'}

def norm(s):
    return re.sub(r'[^a-z0-9]', '', (s or '').lower())

gems = json.load(open('gems.json', encoding='utf-8'))
shutil.copy('gems.json', 'gems.json.bak_gems10v2')
off = json.load(open('raw_assets/gems10_official.json', encoding='utf-8'))

# ---- 匹配索引 ----
en_idx, slug_idx, name_idx = {}, {}, {}
for k, g in gems.items():
    if g.get('en'):
        en_idx.setdefault(norm(g['en']), []).append(k)
    tail = k.rsplit('/', 1)[-1]
    m = re.match(r'(?:Unique)?SkillGem(\w+?)(?:Player)?$', tail)
    if m:
        slug_idx.setdefault(norm(m.group(1)), []).append(k)
    name_idx.setdefault(g.get('n', ''), []).append(k)

def resolve(r):
    """官方行 → 本地 keys (en 主匹配 → key slug 兜底 → 中文名兜底)"""
    for idx, via in ((en_idx, 'en'), (slug_idx, 'slug')):
        c = idx.get(norm(r['en']))
        if c:
            return c, via
    if r['name'] and not re.search(r'\[DNT', r['name']):
        c = name_idx.get(r['name'])
        if c and len(set(c)) == 1:
            return c, 'name'
    return None, None

# ---- 逐官方行处理 ----
auth = {}      # key -> {kinds:set, groups:set, tiers:{kind:set}, names:set}
matched_keys = set()
changes, unmatched = [], []
for typ, kind in (('skill', 'active'), ('spirit', 'spirit'), ('support', 'support')):
    for r in off[typ]:
        ks, via = resolve(r)
        if not ks:
            if not re.search(r'\[DNT', r['name']) and r['en']:
                unmatched.append((typ, r['name'], r['en'], r['grp']))
            continue
        grp = r['grp']
        cat = CAT10.get(grp)
        is_meta = grp in META or not cat
        for k in set(ks):
            a = auth.setdefault(k, {'kinds': set(), 'groups': set(), 'tiers': {}, 'names': set()})
            matched_keys.add(k)
            a['kinds'].add(kind)
            if not is_meta and cat:
                a['groups'].add(cat)
        if r['tier']:
            a['tiers'].setdefault(kind, set()).add(r['tier'])
            if r['name'] and not re.search(r'\[DNT', r['name']):
                a['names'].add(r['name'])

# ---- 应用 ----
n_gc = n_sc = n_name = n_legacy = n_type = 0
for k, g in gems.items():
    if g['t'] not in ('active', 'spirit', 'support'):
        continue
    a = auth.get(k)
    old = (g['t'], tuple(g.get('gc') or []), g.get('gt'), g['n'], tuple(g.get('sc') or []))
    if not a:
        g['lg'] = 1   # 1.0 已移除 (三页均无)
        n_legacy += 1
        continue
    g.pop('lg', None)
    # 类型: 精魂表优先; 仅技能页命中 → active
    if 'spirit' in a['kinds']:
        kind = 'spirit'
    elif 'active' in a['kinds']:
        kind = 'active'
    else:
        kind = 'support'
    if g['t'] != kind and g['t'] in ('active', 'spirit') and kind in ('active', 'spirit'):
        g['t'] = kind
        n_type += 1
    # 分类: active/spirit → gc; support → sc
    if kind in ('active', 'spirit'):
        want_gc = sorted(a['groups'])
        if (g.get('gc') or []) != want_gc:
            g['gc'] = want_gc
            n_gc += 1
        # tier 按所属类型页取 (精魂页优先, 技能页兜底)
        tiers = a['tiers'].get(kind) or a['tiers'].get('skill' if kind == 'spirit' else 'spirit') or set()
        if tiers:
            if len(tiers) > 1:
                print(f'!! tier 冲突 {k}: {sorted(tiers)}')
            if g.get('gt') != min(tiers):
                g['gt'] = min(tiers)
    else:
        want_sc = sorted(a['groups'])
        if (g.get('sc') or []) != want_sc:
            g['sc'] = want_sc
            n_sc += 1
    # 译名: 官方简体 (en/slug 匹配才更新, name 匹配本身已同)
    if a['names']:
        nm = sorted(a['names'])[0]
        if nm != g['n']:
            changes.append(f'译名 {g["n"]} -> {nm}')
            g['n'] = nm
            n_name += 1

# 统计 sword/dagger/trap 残留 (非 legacy)
leftover = [(k, g['n']) for k, g in gems.items() if not g.get('lg') and g.get('gc') and any(c in ('sword', 'dagger', 'trap') for c in g['gc'])]
print(f'匹配 {len(matched_keys)} | legacy 标记 {n_legacy} | gc 更新 {n_gc} | sc 更新 {n_sc} | 译名 {n_name} | 类型修正 {n_type}')
print('非legacy 仍持 sword/dagger/trap:', len(leftover), leftover[:5])
print('官方行未匹配(本地缺):', len(unmatched))
for u in unmatched[:12]:
    print('   ', u)

# ---- gemcats.json 更新 ----
gc = json.load(open('gemcats.json', encoding='utf-8'))
cats = gc['cats']
used = Counter()
for g in gems.values():
    if not g.get('lg'):
        for c in (g.get('gc') or []):
            used[c] += 1
        for c in (g.get('sc') or []):
            used[c] += 1
add = {'shapeshift': {'label': '变形', 'color': '#caa53d', 'order': 12},
       'flail': {'label': '连枷', 'color': '#8f8fbf', 'order': 13}}
for key, meta in add.items():
    if key not in cats:
        cats[key] = meta
        print('gemcats +', key, meta)
drop = [key for key in ('sword', 'dagger', 'trap') if used[key] == 0 and key in cats]
for key in drop:
    cats.pop(key)
    print('gemcats -', key, '(1.0 已移除该分类)')
json.dump(gc, open('gemcats.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

if WRITE:
    json.dump(gems, open('gems.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    # data.js gems 段同步
    dj = 'data.js'
    src = open(dj, encoding='utf-8').read()
    m = re.search(r'gems\s*:\s*', src)
    dec = json.JSONDecoder()
    _, end = dec.raw_decode(src[m.end():])
    src = src[:m.end()] + json.dumps(gems, ensure_ascii=False, separators=(',', ':')) + src[m.end() + end:]
    open(dj, 'w', encoding='utf-8').write(src)
    print(f'\n已写入: gems.json + data.js | 类型分布: {dict(Counter(g["t"] for g in gems.values()))}')
    print('legacy:', sum(1 for g in gems.values() if g.get('lg')),
          '| active+gc:', sum(1 for g in gems.values() if g.get('t') == 'active' and g.get('gc')),
          '| spirit+gc:', sum(1 for g in gems.values() if g.get('t') == 'spirit' and g.get('gc')),
          '| support+sc:', sum(1 for g in gems.values() if g.get('t') == 'support' and g.get('sc')))
    json.dump({k.rsplit('/', 1)[-1]: {'t': sorted(v['kinds']), 'w': sorted(v['groups']), 'n': sorted(v['names'])}
               for k, v in auth.items()}, open('authority_result.json', 'w', encoding='utf-8'), ensure_ascii=False)
else:
    print('\n(dry-run; 加 --write 落盘)')
print('变更样例:', changes[:8])
