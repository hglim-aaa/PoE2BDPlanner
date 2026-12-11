# -*- coding: utf-8 -*-
"""抓取 poe2db /us/ 英文版装备词缀分类页 → raw_assets/mods_pages_us/{Cat}.mods.json
供 build_mods_cn.py 按行序 zip 对齐, 给词缀库补英文 (te/ne/ce)。
注意: /us/ 路径被 WAF 地区封锁, 需本机代理在线 (ECH 通道被拒时改走系统代理浏览器不可行,
此脚本仍走 ECH; 若 ECH 对 /us/ 持续 CONNECTION_REFUSED, 需代理在线 + 直连 UA 抓取)。"""
import re
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from ech_fetch import EchFetcher
from fetch_mods import CATS, extract_modsview

OUT = os.path.join(os.path.dirname(__file__), 'raw_assets', 'mods_pages_us')
os.makedirs(OUT, exist_ok=True)


def fetch_via_proxy():
    """ECH 被拒时的备用通道: 系统代理直抓"""
    import urllib.request
    proxy = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')
    op = urllib.request.build_opener(urllib.request.ProxyHandler(
        {'http': proxy, 'https': proxy} if proxy else {}))
    op.addheaders = [('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')]
    ok = 0
    for c in CATS:
        dst = f'{OUT}/{c}.mods.json'
        if os.path.exists(dst):
            ok += 1
            continue
        try:
            b = op.open(f'https://poe2db.tw/us/{c}', timeout=60).read()
            d = extract_modsview(b.decode('utf-8', 'ignore'))
            if d:
                json.dump(d, open(dst, 'w', encoding='utf-8'), ensure_ascii=False)
                ok += 1
                print('  proxy ok', c)
            else:
                print('  proxy NO ModsView', c)
        except Exception as e:
            print('  proxy FAIL', c, str(e)[:60])
    return ok


if __name__ == '__main__':
    missing = [c for c in CATS if not os.path.exists(f'{OUT}/{c}.mods.json')]
    print('to fetch:', len(missing), '/', len(CATS))
    if missing:
        with EchFetcher() as f:
            urls = [f'https://poe2db.tw/us/{c}' for c in missing]
            res = f.get_many(urls, timeout=40000, concur=4)
        for c in missing:
            b = res.get(f'https://poe2db.tw/us/{c}')
            if not b:
                print('FAIL page', c)
                continue
            d = extract_modsview(b.decode('utf-8', 'ignore'))
            if not d:
                print('NO ModsView', c)
                continue
            json.dump(d, open(f'{OUT}/{c}.mods.json', 'w', encoding='utf-8'),
                      ensure_ascii=False)
    ok = sum(1 for c in CATS if os.path.exists(f'{OUT}/{c}.mods.json'))
    print('after ECH:', ok, '/', len(CATS))
    if ok < len(CATS):
        print('ECH blocked on /us/, trying system proxy fallback...')
        ok = fetch_via_proxy()
        print('after proxy:', ok, '/', len(CATS))
    if ok == len(CATS):
        print('ALL DONE - run: python build_mods_cn.py')
