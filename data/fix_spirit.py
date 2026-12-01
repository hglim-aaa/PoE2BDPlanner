# -*- coding: utf-8 -*-
"""从编年史 Spirit_Gems 页提取官方精魂技能全集与 Gemcutting 武器分组,
   修正 gems.json: 53 颗 1.0 精魂 t='spirit' + gc=官方武器分类(可多分类)。
   产物: spirit_fix.json 报告; gems.json / data.js 同步更新。"""
import re, json, sys, io, collections
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

RAW = 'raw_assets/Spirit_Gems - 流亡2编年史, Path of Exile Wiki cn.html'
html = open(RAW, encoding='utf-8').read()

# 1) 精神宝石 tab: 53 颗官方全集 (slug -> 中文名, 等级)
i = html.find('id="精神宝石"')
seg = html[i:i + 120000]
spirit = {}
for slug, nm, lv in re.findall(r'href="/cn/([^"]+)"[^>]*>([^<]+)</a>\s*\((\d+)\)', seg):
    nm = nm.strip()
    if nm and slug not in spirit:
        spirit[slug] = nm
print('official spirit gems:', len(spirit))

# 2) Gemcutting tab: 8 组武器分类 (slug -> [cat,...])
# pane id 为 SpiritGemsGemcutting, 但 thead 表可能出现在页面更早位置; 直接全页解析 thead 组
cut = html
CAT_MAP = {'秘术': 'occult', '弓': 'bow', '锤': 'mace', '元素': 'elemental',
           '战矛': 'spear', '战弩': 'crossbow', '节杖': 'quarterstaff', '原始': 'primal'}
groups = re.findall(r"<table[^>]*>.*?<thead><th><th>([^<]+)<tbody>(.*?)</table>", cut, re.S)
print('parsed gemcutting tables:', [g[0].strip() for g in groups])
slug_cats = collections.defaultdict(set)
for cname, tbody in groups:
    key = CAT_MAP.get(cname.strip())
    if not key:
        print('  !! unknown gemcutting group:', cname)
        continue
    for slug in re.findall(r'href="/cn/([A-Za-z0-9_()%-]+)"', tbody):
        slug_cats[slug].add(key)
print('gemcutting groups:', [(c, len([s for s, v in slug_cats.items() if c in v])) for c in set(tuple(sorted(v)) for v in slug_cats.values())][:0] or
      {cname.strip(): len({s for s in slug_cats}) for cname, _ in groups} and
      {k: len({s for s, v in slug_cats.items() if k in v}) for k in CAT_MAP.values()})

# 3) slug -> gems.json key (key 末段 SkillGem<Slug 去下划线>)
gems = json.load(open('gems.json', encoding='utf-8'))
key_by_slug = {}
for k in gems:
    tail = k.rsplit('/', 1)[-1]
    mm = re.match(r'SkillGem(\w+)$', tail)
    if mm:
        key_by_slug.setdefault(mm.group(1).lower().replace('_', ''), k)
# 补充: 有些 key 无 SkillGem 前缀 (授予技能等), 用完整尾部匹配
for k in gems:
    tail = k.rsplit('/', 1)[-1].lower().replace('_', '')
    if tail in spirit and tail not in key_by_slug:
        key_by_slug[tail] = k
# 兜底: 按中文名匹配 (slug 与内部 key 命名不一致时, 如 Charge_Regulation -> ChargeInfusion)
name_to_key = {}
for k, g in gems.items():
    name_to_key.setdefault(g.get('n', ''), k)
for slug, nm in spirit.items():
    lk = slug.lower().replace('_', '')
    if lk not in key_by_slug and nm in name_to_key:
        key_by_slug[lk] = name_to_key[nm]

# 4) 修正
changed, missing, kept_old = [], [], []
changed_keys = set()
for slug, nm in spirit.items():
    k = key_by_slug.get(slug.lower().replace('_', ''))
    if not k:
        missing.append((slug, nm))
        continue
    changed_keys.add(k)
    g = gems[k]
    cats = sorted(slug_cats.get(slug, set()))
    old_t = g.get('t')
    g['t'] = 'spirit'
    if cats:
        g['gc'] = cats
    changed.append((k, g['n'], old_t, cats))
# 旧 spirit 中不在官方 53 名单的: 保留 spirit 但清掉与主动冲突的问题 (Cast on X 等旧版技能)
off_names = set(spirit.values())
for k, g in gems.items():
    if k in changed_keys:
        continue   # 已按官方 53 处理 (译名可能不同, 如 野性祈求=官方 野性召唤), 不做旧版清理
    if g.get('t') == 'spirit' and g['n'] not in off_names:
        kept_old.append(g['n'])
        # 旧版精魂不进官方武器分组, 归「通用精魂」
        if g.get('gc'):
            del g['gc']
print('changed:', len(changed))
for k, n, old, cats in changed[:60]:
    if old != 'spirit':
        print(f'   {n}: {old} -> spirit {cats}')
print('missing slugs (not in gems.json):', missing)
print('kept old spirit (not in official 53):', len(kept_old), sorted(kept_old))

json.dump({'changed': changed, 'missing': missing, 'kept_old': kept_old},
          open('spirit_fix.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

json.dump(gems, open('gems.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
# 同步 data.js (用 raw_decode 定位 gems 对象边界)
src = open('data.js', encoding='utf-8').read()
m2 = re.search(r'gems\s*:\s*', src)
dec = json.JSONDecoder()
old, end = dec.raw_decode(src[m2.end():])
new = json.dumps(gems, ensure_ascii=False, separators=(',', ':'))
src = src[:m2.end()] + new + src[m2.end() + end:]
open('data.js', 'w', encoding='utf-8').write(src)
print('gems.json / data.js updated')

# 5) 统计最终精魂分布
cnt = collections.Counter()
for g in gems.values():
    if g.get('t') == 'spirit' and not re.search(r'\[DNT', g.get('n', '')):
        cnt['(通用)' if not g.get('gc') else g['gc'][0]] += 1
print('spirit dist:', dict(cnt))
