# -*- coding: utf-8 -*-
"""v0.9.9: 以 poe2db 两个 Gemcutting tab 为权威重建宝石武器分类/等阶/精魂归属
权威源:
  - raw_assets/skill_gc_parsed.json  (Skill_Gems#SkillGemsGemcutting, 184 主动, 奇数阶)
  - raw_assets/spirit_gc_parsed.json (Spirit_Gems#SpiritGemsGemcutting, 72 精魂条目, 偶数阶 4/8/14)
匹配策略: en 字段主匹配(slug=英文名) → key slug 兜底 → 中文名兜底; 同一匹配命中多个 key(Unique/Player 变体)全部赋值
规则: 表内宝石 => t=kind, gc=[武器...], gt=等阶; 表外主动/精魂 => 清 gc 归其他(装备/升华/已移除)
"""
import json, io, sys, shutil
from collections import Counter
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

CAT_MAP = {'秘术':'occult','弓':'bow','锤':'mace','元素':'elemental','战矛':'spear','战弩':'crossbow','节杖':'quarterstaff','原始':'primal'}

import re

def norm(s):
    return re.sub(r'[^a-z0-9]', '', s.lower())

gems = json.load(open('gems.json', encoding='utf-8'))
shutil.copy('gems.json', 'gems.json.pre_authority')

# ---- 索引 ----
en_idx = {}          # norm(en) -> [keys]  (排除 Ascendancy)
slug_idx = {}        # norm(SkillGemXxx) -> [keys]
name_idx = {}        # 中文名 -> [keys]
for k, g in gems.items():
    tail = k.rsplit('/', 1)[-1]
    if 'Ascendancy' in tail:
        continue
    if g.get('en'):
        en_idx.setdefault(norm(g['en']), []).append(k)
    import re
    m = re.match(r'(?:Unique)?SkillGem(\w+?)(?:Player)?$', tail)
    if m:
        slug_idx.setdefault(norm(m.group(1)), []).append(k)
    name_idx.setdefault(g.get('n', ''), []).append(k)

def cands_of(lst):
    """同 gem 家族: 排除 Ascendancy"""
    return [k for k in (lst or []) if 'Ascendancy' not in k]

def resolve(slug, nm):
    for idx in (en_idx, slug_idx):
        c = cands_of(idx.get(norm(slug)))
        if c:
            return c, 'en' if idx is en_idx else 'slug'
    c = cands_of(name_idx.get(nm))
    if len(c) == 1:
        return c, 'name'
    return None, None

# ---- 解析权威表 ----
auth = {}   # key -> {kind, weapons:set, tier, name, via}
changes, unmatched = [], []
for src, kind in (('raw_assets/skill_gc_parsed.json', 'active'),
                  ('raw_assets/spirit_gc_parsed.json', 'spirit')):
    for wcn, tier, gs in json.load(open(src, encoding='utf-8')):
        w = CAT_MAP.get(wcn, wcn)
        for slug, nm in gs:
            ks, via = resolve(slug, nm)
            if not ks:
                unmatched.append((kind, wcn, tier, slug, nm)); continue
            for k in ks:
                a = auth.setdefault(k, {'kind': kind, 'weapons': set(), 'tier': tier, 'name': nm, 'via': via})
                a['weapons'].add(w)
                if a['tier'] != tier:
                    print(f'!! tier 冲突 {k}: {a["tier"]} vs {tier} ({nm})')
                if a['kind'] != kind:
                    print(f'!! kind 冲突 {k}: {a["kind"]} vs {kind}')
                if a['name'] != nm:
                    print(f'!! 名冲突 {k}: {a["name"]} vs {nm} (取表名 {nm})')
                    a['name'] = nm

# ---- 1) 表内赋值 (slug/en 匹配者同步官方译名) ----
table_keys = set(auth)
for k, a in auth.items():
    g = gems[k]
    old = (g.get('t'), tuple(g.get('gc') or []), g.get('gt'), g.get('n'))
    g['t'] = a['kind']
    g['gc'] = sorted(a['weapons'])
    g['gt'] = a['tier']
    if a['via'] in ('en', 'slug') and a['name'] != g['n']:
        changes.append(f'译名 {g["n"]} -> {a["name"]} [{k.rsplit("/",1)[-1]}]')
        g['n'] = a['name']
    if old[:3] != (g['t'], tuple(g['gc']), g['gt']):
        changes.append(f'{g["n"]}: t={old[0]}->{g["t"]} gc={old[1]}->{tuple(g["gc"])} gt={old[2]}->{g["gt"]}')

# ---- 1.5) 补充: 网页 Gemcutting tab 缺失、游戏内实际存在的宝石 (用户游戏截图确认) ----
# 魔侍神射手 (Skeletal Sniper): 1.0 游戏秘术 T1 可切割, poe2db 网页表漏收
# 注: SkillGemSkeletalWarrior 在 poedb 中 en 误标 'Skeletal Sniper', 与本体同名同组 (面板按名去重)
SUPPLEMENT = [
    ('Metadata/Items/Gems/SkillGemSkeletalSniper',  'active', ['occult'], 1),
    ('Metadata/Items/Gems/SkillGemSkeletalWarrior', 'active', ['occult'], 1),
]
for k, kind, ws, tier in SUPPLEMENT:
    g = gems.get(k)
    if not g:
        print(f'!! 补充条目不存在: {k}'); continue
    old = (g.get('t'), tuple(g.get('gc') or []), g.get('gt'))
    g['t'] = kind
    g['gc'] = ws
    g['gt'] = tier
    table_keys.add(k)
    auth[k] = {'kind': kind, 'weapons': set(ws), 'tier': tier, 'name': g['n'], 'via': 'manual'}
    if old[:3] != (kind, tuple(ws), tier):
        print(f'补充: {g["n"]} [{k.rsplit("/",1)[-1]}] t={kind} gc={ws} gt={tier}')

# ---- 2) 表外: 清 gc / 精魂回退 (不动 Ascendancy) ----
reverted = []
for k, g in gems.items():
    if k in table_keys or 'Ascendancy' in k:
        continue
    if g.get('t') in ('active', 'spirit') and g.get('gc'):
        reverted.append(f'{g["n"]} ({g.get("en")}) 清gc {g.get("gc")}')
        g.pop('gc', None)
    if g.get('t') == 'spirit':
        g['t'] = 'active'
        reverted.append(f'{g["n"]} spirit->active (1.0 精魂表外)')

json.dump(gems, open('gems.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

ct = Counter(g.get('t') for g in gems.values())
print(f'\n类型分布: {dict(ct)}')
print('active+gc:', sum(1 for g in gems.values() if g.get('t') == 'active' and g.get('gc')),
      '| spirit+gc:', sum(1 for g in gems.values() if g.get('t') == 'spirit' and g.get('gc')))
print('多武器宝石:', sorted(g['n'] for g in gems.values() if g.get('gc') and len(g['gc']) > 1))
print(f'\n变更 {len(changes)} 处; 表外处理 {len(reverted)} 处; 未匹配 {len(unmatched)} 条')
print('\n未匹配:')
for u in unmatched: print('   ', u)
print('\n表外处理:')
for r in reverted: print('   ', r)
json.dump({k.rsplit('/',1)[-1]: {'t': v['kind'], 'w': sorted(v['weapons']), 'tier': v['tier'], 'n': v['name']}
           for k, v in auth.items()},
          open('authority_result.json', 'w', encoding='utf-8'), ensure_ascii=False)
