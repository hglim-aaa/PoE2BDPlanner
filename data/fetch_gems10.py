# -*- coding: utf-8 -*-
"""1.0 Conquerors of Wraeclast 新宝石批量抓取:
1) Skill_Gems / Spirit_Gems 列表页 (gemcutting 权威表: 等阶/武器页签)
2) gems10_new_list.json 里 105 个新宝石的 cn/us 详情页
产物: raw_assets/gems10/<slug>.cn.html / <slug>.us.html, raw_assets/gems10_gc_*.html
"""
import json, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)
sys.path.insert(0, HERE)
from ech_fetch import EchFetcher

OUT = os.path.join(HERE, 'raw_assets', 'gems10')
os.makedirs(OUT, exist_ok=True)

gems = json.load(open(os.path.join(HERE, 'raw_assets', 'gems10_new_list.json'), encoding='utf-8'))
slugs = [g['slug'] for g in gems]

jobs = []
# 详情页: 已缓存的跳过
for slug in slugs:
    for lang in ('cn', 'us'):
        p = os.path.join(OUT, f'{slug}.{lang}.html')
        if not (os.path.exists(p) and os.path.getsize(p) > 5000):
            jobs.append((f'{slug}.{lang}', f'https://poe2db.tw/{lang}/{slug}?t=deferred&n={slug.replace("_", "+")}'))
# 列表页 (gemcutting 权威)
for name, url in [('gc_Skill_Gems', 'https://poe2db.tw/cn/Skill_Gems'),
                  ('gc_Spirit_Gems', 'https://poe2db.tw/cn/Spirit_Gems')]:
    p = os.path.join(HERE, 'raw_assets', f'gems10_{name}.html')
    if not (os.path.exists(p) and os.path.getsize(p) > 100000):
        jobs.append((name, url))

print(f'待抓 {len(jobs)} 页')
ok = fail = 0
with EchFetcher() as f:
    for name, url in jobs:
        b = None
        for _ in range(3):
            b = f.get(url)
            if b:
                break
            time.sleep(3)
        if b:
            path = os.path.join(OUT, f'{name}.html') if '.' in name and name.count('.') == 1 and name.split('.')[1] in ('cn', 'us') else os.path.join(HERE, 'raw_assets', f'gems10_{name}.html')
            open(path, 'wb').write(b)
            ok += 1
        else:
            fail += 1
            print(f'[fail] {name} {url[:60]}')
print(f'完成: 成功 {ok}, 失败 {fail}')
