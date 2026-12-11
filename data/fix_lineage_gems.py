# -*- coding: utf-8 -*-
"""补齐 2 个血统 (Lineage) 辅助宝石 (1.0 新机制, PoB2 Gems.lua 权威 + poe2db 中文名):
  Morrigan's Insight 莫丽根的洞察 / Oisin's Oath 奥辛之誓
写入 gems.json 与 data.js 内嵌 gems 段 (往返校验后就地替换).
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)

NEW = [
    {'key': 'Metadata/Items/Gem/SupportGemMorrigansInsight',
     'n': '莫丽根的洞察', 'en': "Morrigan's Insight", 'ntw': '莫麗根的洞察',
     'tags': ['support', 'grants_active_skill', 'lineage', 'trigger', 'cold', 'duration', 'payoff'],
     'sup': [], 'c': 'b', 'sl': 1},
    {'key': 'Metadata/Items/Gem/SupportGemOisinsOath',
     'n': '奥辛之誓', 'en': "Oisin's Oath", 'ntw': '奧辛之誓',
     'tags': ['support', 'lineage', 'spell'],
     'sup': [], 'c': 'b', 'sl': 1},
]


def mk(d):
    return {'n': d['n'], 'en': d['en'], 't': 'support', 'sup': d['sup'],
            'tags': d['tags'], 'c': d['c'], 'sl': d['sl'], 'ntw': d['ntw']}


# ---- 1) gems.json ----
g = json.load(open('gems.json', encoding='utf-8'))
added = 0
for d in NEW:
    if d['key'] in g:
        print('[skip] 已存在', d['key'])
        continue
    g[d['key']] = mk(d)
    added += 1
with open('gems.json', 'w', encoding='utf-8') as f:
    json.dump(g, f, ensure_ascii=False, separators=(',', ':'))
print('gems.json 新增:', added, '总数:', len(g))


# ---- 2) data.js gems 段 ----
def extract_json_object(s, start):
    depth = 0
    instr = False
    esc = False
    for p in range(start, len(s)):
        c = s[p]
        if instr:
            if esc:
                esc = False
            elif c == '\\':
                esc = True
            elif c == '"':
                instr = False
        else:
            if c == '"':
                instr = True
            elif c == '{':
                depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0:
                    return p + 1
    raise ValueError('未找到闭合花括号')


s = open('data.js', encoding='utf-8').read()
i = s.find('gems: {')
start = s.find('{', i)
end = extract_json_object(s, start)
gems_txt = s[start:end]
d = json.loads(gems_txt)
rt = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
assert rt == gems_txt, 'data.js gems 往返序列化不一致, 放弃就地替换'
n2 = 0
for x in NEW:
    if x['key'] in d:
        print('[skip] data.js 已存在', x['key'])
        continue
    d[x['key']] = mk(x)
    n2 += 1
new_txt = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
open('data.js', 'w', encoding='utf-8').write(s[:start] + new_txt + s[end:])
print('data.js gems 新增:', n2, '总数:', len(d))
print('完成')
