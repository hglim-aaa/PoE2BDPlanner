# -*- coding: utf-8 -*-
"""给 bases_cn.json / jewels_cn.json 补英文名兜底 (en 字段, slug 推导).
poe2db /us/ 可抓后由 fetch_bases_us.py / fetch_jewels_us.py 精确覆盖。幂等。"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))


def slug2en(slug):
    """poe2db 页面 slug → 英文名: Time-Lost_Ruby → Time-Lost Ruby"""
    return (slug or '').replace('_', ' ').strip()


# --- bases_cn.json: 每个基底/传奇条目补 en ---
pb = os.path.join(HERE, '..', 'data', 'bases_cn.json')
b = json.load(open(pb, encoding='utf-8'))
n = 0
for kd in b['slots'].values():
    for cd in kd.values():
        for it in (cd.get('bases') or []) + (cd.get('uniques') or []):
            if it.get('s') and not it.get('en'):
                it['en'] = slug2en(it['s'])
                n += 1
json.dump(b, open(pb, 'w', encoding='utf-8'), ensure_ascii=False)
print(f'bases_cn.json: {n} entries got en fallback')

# --- jewels_cn.json: uniques / bases / lost_bases 补 en ---
pj = os.path.join(HERE, '..', 'data', 'jewels_cn.json')
j = json.load(open(pj, encoding='utf-8'))
n = 0
for it in j.get('uniques') or []:
    if it.get('s') and not it.get('en'):
        it['en'] = slug2en(it['s'])
        n += 1
for it in j.get('bases') or []:
    if it.get('s') and not it.get('en'):
        it['en'] = slug2en(it['s'])
        n += 1
for lb in j.get('lost_bases') or []:
    if lb.get('s') and not lb.get('en'):
        lb['en'] = slug2en(lb['s'])
        n += 1
for u in (j.get('uniques_info') or {}).values():
    for b in u.get('branches') or []:
        if b.get('key') and not b.get('en'):
            b['en'] = b['key'].replace('_', ' ').strip()
            n += 1
json.dump(j, open(pj, 'w', encoding='utf-8'), ensure_ascii=False)
print(f'jewels_cn.json: {n} entries got en fallback')
