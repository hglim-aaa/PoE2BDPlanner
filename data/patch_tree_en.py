# -*- coding: utf-8 -*-
"""给 data/tree.json 全部节点补英文名 (en 字段), 来源 PoB2 TreeData (节点哈希一致).
幂等: 重跑覆盖 en。classes/升华已有 en 字段不动。"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
POB_TREE = os.path.join(os.environ.get('TEMP', '/tmp'), 'tree_master.json')

pob = json.load(open(POB_TREE, encoding='utf-8'))
dst = os.path.join(HERE, '..', 'data', 'tree.json')
t = json.load(open(dst, encoding='utf-8'))

n_ok, n_skip = 0, 0
for k, node in t['nodes'].items():
    p = pob['nodes'].get(k)
    if p and p.get('name'):
        node['en'] = p['name'].strip()
        n_ok += 1
    else:
        n_skip += 1

json.dump(t, open(dst, 'w', encoding='utf-8'), ensure_ascii=False)
print(f'tree en patched: {n_ok} nodes got en, {n_skip} skipped (total {len(t["nodes"])})')
