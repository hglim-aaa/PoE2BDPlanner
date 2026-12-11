# -*- coding: utf-8 -*-
"""抓取 poe2db /us/ 英文版珠宝页 → raw_assets/
  jewels_us.html              (/us/Jewels 主页: 传奇列表 + JewelMods 表 + Desecrated 表)
  uq2_us_{slug}.html          (13 颗传奇珠宝详情页: 分支表 + 自有词缀池)
  tl_us_{slug}.html           (4 颗失落珠宝详情页: ModsView normal 池)
供 patch_jewels_en.py 按行序对齐, 给珠宝词缀补英文 (de/ne)。
/us/ 曾被 WAF 封锁: ECH 通道被拒时走系统代理回退 (与 fetch_mods_us.py 相同策略)。"""
import io
import json
import os
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
sys.path.insert(0, os.path.dirname(__file__))
from ech_fetch import EchFetcher

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw_assets')

data = json.load(open(os.path.join(HERE, 'jewels_cn.json'), encoding='utf-8'))
UQ_SLUGS = list(dict.fromkeys([u['s'] for u in data.get('uniques', [])] + ['From_Nothing']))
TL_SLUGS = ['Time-Lost_Ruby', 'Time-Lost_Emerald', 'Time-Lost_Sapphire', 'Time-Lost_Diamond']

TARGETS = [('jewels_us.html', 'https://poe2db.tw/us/Jewels')]
TARGETS += [(f'uq2_us_{s}.html', f'https://poe2db.tw/us/{s}') for s in UQ_SLUGS]
TARGETS += [(f'tl_us_{s}.html', f'https://poe2db.tw/us/{s}') for s in TL_SLUGS]


def fetch_via_proxy(missing):
    """ECH 被拒时的备用通道: 系统代理直抓"""
    import urllib.request
    proxy = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')
    op = urllib.request.build_opener(urllib.request.ProxyHandler(
        {'http': proxy, 'https': proxy} if proxy else {}))
    op.addheaders = [('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')]
    ok = 0
    for fname, url in missing:
        try:
            b = op.open(url, timeout=60).read()
            if len(b) > 20000:
                open(os.path.join(RAW, fname), 'wb').write(b)
                print('  proxy ok', fname, len(b))
                ok += 1
            else:
                print('  proxy SHORT', fname, len(b))
        except Exception as e:
            print('  proxy FAIL', fname, str(e)[:60])
    return ok


if __name__ == '__main__':
    missing = [(f, u) for f, u in TARGETS if not os.path.exists(os.path.join(RAW, f))]
    print('to fetch:', len(missing), '/', len(TARGETS))
    if missing:
        try:
            with EchFetcher() as f:
                res = f.get_many([u for _, u in missing], timeout=40000, concur=4)
            for fname, url in missing:
                b = res.get(url)
                if b and len(b) > 20000:
                    open(os.path.join(RAW, fname), 'wb').write(b)
                    print('  ech ok', fname, len(b))
                else:
                    print('  ech FAIL', fname, (len(b) if b else 0))
        except Exception as e:
            print('ECH error:', str(e)[:80])
    ok = sum(1 for f, _ in TARGETS if os.path.exists(os.path.join(RAW, f)))
    print('after ECH:', ok, '/', len(TARGETS))
    still = [(f, u) for f, u in TARGETS if not os.path.exists(os.path.join(RAW, f))]
    if still:
        print('ECH blocked on /us/, trying system proxy fallback...')
        ok += fetch_via_proxy(still)
        print('after proxy:', ok, '/', len(TARGETS))
    print('ALL DONE' if ok == len(TARGETS) else 'INCOMPLETE - rerun or fix network')
