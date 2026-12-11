# -*- coding: utf-8 -*-
"""从 pob 页 JS bundle 找 pob code 的 API 端点, 然后抓真实 PoB2 代码并试解码"""
import urllib.request, re, os, base64, zlib

PROXY = os.environ.get('HTTPS_PROXY')
opener = urllib.request.build_opener(urllib.request.ProxyHandler({'http': PROXY, 'https': PROXY}))
opener.addheaders = [('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')]

html = open('pobpage.html', encoding='utf-8').read()
srcs = re.findall(r'src="(/[^"]+\.js)"', html) + re.findall(r'src="(https://[^"]+\.js)"', html)
print('js bundles:', srcs[:10])

hits = set()
for s in srcs:
    u = s if s.startswith('http') else 'https://poe.ninja' + s
    try:
        js = opener.open(u, timeout=60).read().decode('utf-8', 'replace')
    except Exception as e:
        print('fetch fail', u, e)
        continue
    for pat in [r'"/poe2/[^"]*pob[^"]*"', r'pob2://', r'api/pob[^"\']{0,60}', r'poe2/pob/[^"\']{0,60}']:
        for m in set(re.findall(pat, js, re.I)):
            hits.add(m[:120])
for h in sorted(hits)[:25]:
    print('  ', h)
