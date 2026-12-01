# -*- coding: utf-8 -*-
"""抓取全部辅助宝石详情页, 提取切割等级 (未切割的辅助宝石 等级 N, N=1..5).
输出: data/support_levels.json  {slug: level}  (无切割来源的宝石不出现在表里)
"""
import json
import os
import re
import sys

HERE = os.path.dirname(__file__)
sys.path.insert(0, HERE)
from ech_fetch import EchFetcher  # noqa: E402

OUT = os.path.join(HERE, 'support_levels.json')


def load_slugs():
    gems = json.load(open(os.path.join(HERE, 'gems.json'), encoding='utf-8'))
    im = json.load(open(os.path.join(HERE, 'raw_assets', 'poe2db_cn_iconmap.json'), encoding='utf-8'))
    slugs = {}
    for k, g in gems.items():
        if g.get('t') == 'support' and k in im and im[k].get('slug'):
            slugs[im[k]['slug']] = k
    return slugs


def extract_level(html):
    # 详情页属性区: <a href="Uncut_Support_Gem_%28Level_4%29">未切割的辅助宝石（等级 4）</a>
    m = re.search(r'Uncut_Support_Gem_%28Level_([1-9])%29', html)
    if not m:
        m = re.search(r'Uncut_Support_Gem_\(Level_([1-9])\)', html)
    return int(m.group(1)) if m else None


def main():
    slugs = load_slugs()
    print('slugs:', len(slugs))
    if os.path.exists(OUT):
        old = json.load(open(OUT, encoding='utf-8'))
        print('cached:', len(old))
    else:
        old = {}
    todo = [s for s in slugs if s not in old]
    print('todo:', len(todo))
    if todo:
        urlmap = {f'https://poe2db.tw/cn/{s}': s for s in todo}
        urls = list(urlmap)
        lv = {}
        CH = 120
        with EchFetcher() as f:
            for i in range(0, len(urls), CH):
                batch = urls[i:i + CH]
                r = f.get_many(batch, timeout=45000, concur=8)
                ok = sum(1 for b in r.values() if b)
                for u, b in r.items():
                    if b:
                        s = urlmap[u]
                        n = extract_level(b.decode('utf-8', 'ignore'))
                        if n:
                            lv[s] = n
                print(f'batch {i // CH + 1}: fetched {ok}/{len(batch)}, leveled {len(lv)}')
                # 分批落盘, 防中断丢进度
                merged = dict(old); merged.update(lv)
                json.dump(merged, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False)
        old.update(lv)
    merged = {s: old[s] for s in slugs if s in old}
    json.dump(merged, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False)
    import collections
    print('final:', len(merged), collections.Counter(merged.values()))
    print('no level:', len(slugs) - len(merged))


if __name__ == '__main__':
    main()
