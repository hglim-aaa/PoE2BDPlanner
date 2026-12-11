# -*- coding: utf-8 -*-
"""试 ninja pob JSON 端点"""
import urllib.request, os, json

PROXY = os.environ.get('HTTPS_PROXY')
opener = urllib.request.build_opener(urllib.request.ProxyHandler({'http': PROXY, 'https': PROXY}))
opener.addheaders = [('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), ('Accept', 'application/json')]

for u in ['https://poe.ninja/poe2/pob/28fda.json',
          'https://poe.ninja/api/poe2/pob/28fda',
          'https://poe.ninja/poe2/api/builds/pob/28fda',
          'https://poe.ninja/api/builds/pob/28fda']:
    try:
        r = opener.open(u, timeout=40)
        d = r.read()
        print(u, '->', r.status, len(d))
        txt = d[:300].decode('utf-8', 'replace')
        print('   ', txt.replace('\n', ' ')[:280])
    except Exception as e:
        print(u, '->', e)
