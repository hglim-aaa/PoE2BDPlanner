# -*- coding: utf-8 -*-
"""poe2db pobbin: 从 PathOfBuilding 页拿一个 pob id, GET /pob/:id/raw, 试解码 PoB2 代码 (urlsafe b64 + raw deflate -> XML)"""
import urllib.request, os, re, base64, zlib

PROXY = os.environ.get('HTTPS_PROXY')
opener = urllib.request.build_opener(urllib.request.ProxyHandler({'http': PROXY, 'https': PROXY}))
opener.addheaders = [('User-Agent', 'poe2bd-planner/0.9.14 (contact: local)')]

def open_retry(url, tries=6):
    import time
    for i in range(tries):
        try:
            return opener.open(url, timeout=60).read()
        except Exception as e:
            if i == tries - 1:
                raise
            time.sleep(2 + i * 2)

html = open_retry('https://poe2db.tw/cn/PathOfBuilding').decode('utf-8', 'replace')
print('list size:', len(html))
ids = re.findall(r'/pob/([a-zA-Z0-9]{4,12})\b', html)
ids = [i for i in dict.fromkeys(ids) if i not in ('raw', 'api')]
print('ids found:', ids[:10])

for pid in ids[:3]:
    try:
        raw = open_retry(f'https://poe2db.tw/pob/{pid}/raw').decode('utf-8', 'replace').strip()
        print(f'--- id {pid}: raw len {len(raw)} head: {raw[:60]!r}')
        s = raw.strip().replace('-', '+').replace('_', '/')
        s += '=' * (-len(s) % 4)
        data = base64.b64decode(s)
        for wb in (-15, 15, 47):
            try:
                xml = zlib.decompress(data, wb)
                print(f'   decode OK (wbits={wb}), xml len {len(xml)}, head: {xml[:200]!r}')
                open(f'pob_sample_{pid}.xml', 'wb').write(xml)
                break
            except Exception as e:
                print(f'   wbits={wb}: {e}')
    except Exception as e:
        print(pid, 'error:', e)
