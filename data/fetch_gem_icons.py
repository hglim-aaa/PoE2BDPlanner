# -*- coding: utf-8 -*-
"""按 poedb_icon_map.json 下载宝石图标 -> assets/gems/<gemKey末段>.webp"""
import json, os
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BASE)
OUT = os.path.join(ROOT, 'assets', 'gems')
os.makedirs(OUT, exist_ok=True)

imap = json.load(open(os.path.join(BASE, 'raw_assets', 'poedb_icon_map.json'), encoding='utf-8'))
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Referer': 'https://poedb.tw/'}
CDN = 'https://cdn.poedb.tw/image/'
sess = requests.Session(); sess.headers.update(UA)

def fetch(key):
    fn = key.rsplit('/', 1)[-1] + '.webp'
    dest = os.path.join(OUT, fn)
    if os.path.exists(dest) and os.path.getsize(dest) > 100:
        return 'cached'
    r = sess.get(CDN + imap[key], headers=UA, timeout=15)
    if r.status_code == 200 and len(r.content) > 100:
        open(dest, 'wb').write(r.content)
        return 'ok'
    return 'fail:' + str(r.status_code)

todo = {k: v for k, v in imap.items() if k.rsplit('/', 1)[-1] + '.webp' not in set(os.listdir(OUT)) or os.path.getsize(os.path.join(OUT, k.rsplit('/',1)[-1]+'.webp')) <= 100}
print('todo', len(todo), 'of', len(imap))
cnt = {}
with ThreadPoolExecutor(max_workers=12) as ex:
    futs = [ex.submit(fetch, k) for k in todo]
    for f in as_completed(futs):
        cnt[f.result()] = cnt.get(f.result(), 0) + 1
print(cnt)
files = os.listdir(OUT)
print('total files in assets/gems:', len(files))
