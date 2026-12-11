# -*- coding: utf-8 -*-
"""抓 poe.ninja pob 页 HTML, 找 PoB2 分享码或其 API 端点"""
import urllib.request, re, os

PROXY = os.environ.get('HTTPS_PROXY')
opener = urllib.request.build_opener(urllib.request.ProxyHandler({'http': PROXY, 'https': PROXY}))
opener.addheaders = [('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), ('Accept', 'text/html')]

url = 'https://poe.ninja/poe2/pob/28fda'
html = opener.open(url, timeout=60).read().decode('utf-8', 'replace')
print('html size:', len(html))
open('pobpage.html', 'w', encoding='utf-8').write(html)

# 找 api 端点 / base64 大块 / pob 相关字段
for pat in [r'https?://[^"\']+pob[^"\']{0,120}', r'"(?:pob|code|buildCode)[^"]{0,40}"\s*:\s*"[^"]{20,80}']:
    hits = sorted(set(re.findall(pat, html, re.I)))[:15]
    print('---', pat[:40])
    for h in hits: print('  ', h[:150])
