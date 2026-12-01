# -*- coding: utf-8 -*-
"""对照 poe2db 技能宝石页/精魂宝石页 修正 gems.json (用户指令: 精魂页有的从技能页去除).

规则 (2026-12-01, v0.9.8):
1. 技能宝石页主卡片每颗宝石名后 (N) = Gemcutting 等阶 (与 Gemcutting 表 181/181 一致已验证)
   → 全量回填 gt (填充「·」无阶组)
2. 精魂宝石页 53 颗 (slug 全集) → t='spirit'; 同名 active 变体 (UniqueSkillGem*/Player) 一并转 spirit
   → 精魂不再出现在主动面板 (修图2/4/5/6 的 IV/VIII 错组)
3. 精魂 gc = 精魂页 Gemcutting 8 组武器分类; 主动 gc 沿用现有
4. 卡片未收录且带 gc 的 SkillGemAscendancy* → 删 gc (归「其他→升华技能」)
产物: gemtier_fix.json 报告; gems.json / data.js 同步更新
"""
import re, json, sys, io, collections
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

# ---------- 0) gems.json key 候选 ----------
def key_slugs(k):
    """key 尾部 → 可能的 poe2db slug (无下划线小写)"""
    tail = k.rsplit('/', 1)[-1]
    outs = []
    for pat in [r'SkillGem(\w+)$', r'SkillGem(\w+)Player$', r'SkillGemAscendancy(\w+)$',
                r'UniqueSkillGem(\w+)$', r'UniqueSkillGemAscendancy(\w+)$']:
        m = re.match(pat, tail)
        if m:
            outs.append(m.group(1).lower().replace('_', ''))
    return outs

# ---------- 1) 精魂页: 53 颗 + Gemcutting 分组 ----------
sh = open('raw_assets/poe2db_Spirit_Gems.html', encoding='utf-8').read()
i = sh.find('id="精神宝石"')
spirit = {}                                    # slug -> (中文名, tier)
for m in re.finditer(r'href="/cn/([A-Za-z0-9_()%-]+)"[^>]*>\s*([^<]+?)\s*</a>\s*\((\d+)\)', sh[i:i+120000]):
    slug, nm, t = m.group(1), m.group(2).strip(), int(m.group(3))
    if '(' not in nm:
        spirit.setdefault(slug, (nm, t))
print('精魂页 53 颗:', len(spirit))

CAT_MAP = {'秘术': 'occult', '弓': 'bow', '锤': 'mace', '元素': 'elemental',
           '战矛': 'spear', '战弩': 'crossbow', '节杖': 'quarterstaff', '原始': 'primal'}
slug_cats = collections.defaultdict(set)
for cname, tbody in re.findall(r"<table[^>]*>.*?<thead><th><th>([^<]+)<tbody>(.*?)</table>", sh, re.S):
    key = CAT_MAP.get(cname.strip())
    if key:
        for slug in re.findall(r'href="/cn/([A-Za-z0-9_()%-]+)"', tbody):
            slug_cats[slug].add(key)

# ---------- 2) 技能宝石页主卡片: slug -> (中文名, tier, filters) ----------
kh = open('raw_assets/poe2db_cn_Skill_Gems.html', encoding='utf-8').read()
i2 = kh.find('id="技能宝石"')
j2 = kh.find('id="SkillGemsGemcutting"')
card = {}                                      # slug -> (nm, tier, filt)
for c in kh[i2:j2].split('<tr data-filters=')[1:]:
    m = re.search(r'href="/cn/([A-Za-z0-9_()%-]+)">([^<]+)</a>\s*\((\d+)\)', c)
    if m:
        card.setdefault(m.group(1), (m.group(2).strip(), int(m.group(3)), c[:c.find('"')]))
print('技能卡片:', len(card))

# ---------- 3) 卡片/精魂 slug -> gems.json key ----------
gems = json.load(open('gems.json', encoding='utf-8'))
idx = collections.defaultdict(list)            # slugkey -> [key,...]
for k, g in gems.items():
    for s in key_slugs(k):
        idx[s].append(k)
    en = (g.get('en') or '').lower().replace('_', '').replace(' ', '').replace('-', '').replace("'", '')
    if en:
        idx[en].append(k)
name2key = {}
for k, g in gems.items():
    name2key.setdefault(g.get('n', ''), k)

def find_keys(slug):
    """poe2db slug -> gems.json keys (slug 变体 + en 兜底)"""
    lk = slug.lower().replace('_', '').replace('%2c', '').replace('%', '')
    hits = list(dict.fromkeys(idx.get(lk, [])))
    if not hits:
        # 模糊: 单复数差异 (Swarms/Swarm) 或连字符 (Future-Past)
        for cand in (lk.rstrip('s'), lk + 's'):
            if cand in idx:
                hits += idx[cand]
                break
    return list(dict.fromkeys(hits))

card_keys, spirit_keys = {}, {}
un_card, un_spirit = [], []
for slug, (nm, t, filt) in card.items():
    ks = find_keys(slug) or ([name2key[nm]] if nm in name2key else [])
    if ks:
        card_keys[slug] = (nm, t, ks)
    else:
        un_card.append((slug, nm, t))
for slug, (nm, t) in spirit.items():
    ks = find_keys(slug) or ([name2key[nm]] if nm in name2key else [])
    if ks:
        spirit_keys[slug] = (nm, t, ks)
    else:
        un_spirit.append((slug, nm, t))
print(f'卡片匹配 key: {len(card_keys)}, 未匹配: {len(un_card)}')
print(f'精魂匹配 key: {len(spirit_keys)}, 未匹配: {len(un_spirit)}')
for u in un_card: print('   卡片未匹配:', u)
for u in un_spirit: print('   精魂未匹配:', u)

# ---------- 4) 应用修正 ----------
changed = []
# 4a. 精魂: t='spirit' + gc(官方 8 组) + gt(卡片等阶 4/8/14)
for slug, (nm, t, ks) in spirit_keys.items():
    cats = sorted(slug_cats.get(slug, set()))
    for k in ks:
        g = gems[k]
        old = (g.get('t'), g.get('gt'), g.get('gc'))
        g['t'] = 'spirit'
        if cats:
            g['gc'] = cats
        g['gt'] = t
        if old != (g['t'], g['gt'], g.get('gc')):
            changed.append((k, g['n'], old, ('spirit', t, cats)))
# 4b. 卡片等阶回填 (非精魂条目; 精魂已在 4a 处理)
done = {k for _, _, ks in spirit_keys.values() for k in ks}
for slug, (nm, t, ks) in card_keys.items():
    for k in ks:
        if k in done:
            continue
        g = gems[k]
        old = g.get('gt')
        if g.get('t') == 'support':
            continue
        g['gt'] = t
        if old != t:
            changed.append((k, g['n'], old, t))
# 4c. 升华泄漏: 卡片未收录且带 gc 的 Ascendancy key → 删 gc (归其他/升华)
card_all_keys = {k for _, _, ks in card_keys.values() for k in ks} | done
for k, g in gems.items():
    if 'Ascendancy' in k.rsplit('/', 1)[-1] and g.get('gc') and k not in card_all_keys:
        old = g['gc']
        del g['gc']
        changed.append((k, g['n'], old, None))

print('\n修正数:', len(changed))
cnt = collections.Counter(str(x[3]) for x in changed)
print('分类统计:', dict(cnt))

# ---------- 5) 落盘 ----------
json.dump({'card_matched': {s: [v[0], v[1], v[2]] for s, v in card_keys.items()},
           'spirit_matched': {s: [v[0], v[1], v[2]] for s, v in spirit_keys.items()},
           'un_card': un_card, 'un_spirit': un_spirit,
           'changed': changed},
          open('gemtier_fix.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

json.dump(gems, open('gems.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
src = open('data.js', encoding='utf-8').read()
m2 = re.search(r'gems\s*:\s*', src)
dec = json.JSONDecoder()
_, end = dec.raw_decode(src[m2.end():])
src = src[:m2.end()] + json.dumps(gems, ensure_ascii=False, separators=(',', ':')) + src[m2.end() + end:]
open('data.js', 'w', encoding='utf-8').write(src)
print('gems.json / data.js updated')

# ---------- 6) 终态统计 ----------
c1 = collections.Counter(g.get('t') for g in gems.values())
print('t 分布:', dict(c1))
dot = [g['n'] for g in gems.values() if g.get('t') == 'active' and g.get('gc') and not g.get('gt')]
print('主动「·」残留:', len(dot), dot[:10])
dup = [g['n'] for g in gems.values() if g.get('t') == 'active' and g['n'] in {v[0] for v in spirit.values()}]
print('同名 active 残留:', dup)
