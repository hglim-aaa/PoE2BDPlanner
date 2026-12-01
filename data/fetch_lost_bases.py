# -*- coding: utf-8 -*-
"""四颗失落珠宝基底专属词缀: 解析页面内嵌 new ModsView({...}) 的 normal 池
→ JEWELS.lost_bases = [{s,key,n,ntw,rows:[{n,lv,ps,d,rad,ntw?,d_tw?}]}] + 重写 json/js
页面已缓存: raw_assets/tl_{lang}_{slug}.html (probe_lost4.py 抓取)"""
import io, sys, re, json, os
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

HERE = os.path.dirname(os.path.abspath(__file__))
SLUGS = ['Time-Lost_Ruby', 'Time-Lost_Emerald', 'Time-Lost_Sapphire', 'Time-Lost_Diamond']
KEYS = {'Time-Lost_Ruby': 'Ruby', 'Time-Lost_Emerald': 'Emerald',
        'Time-Lost_Sapphire': 'Sapphire', 'Time-Lost_Diamond': 'Diamond'}
PS_MAP = {'1': '前缀', '2': '后缀'}

def extract_mv(h):
    i = h.find('new ModsView(')
    if i < 0: return None
    j = i + len('new ModsView(')
    depth = 0; end = None
    for k in range(j, min(j + 900000, len(h))):
        c = h[k]
        if c == '{': depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0: end = k + 1; break
    return json.loads(h[j:end]) if end else None

def clean(txt):
    txt = re.sub(r'<br\s*/?>', '\n', txt)
    txt = re.sub(r'<span class=["\']mod-value["\']>', ' ', txt)
    txt = re.sub(r'<[^>]+>', '', txt)
    txt = txt.replace('&nbsp;', ' ').replace('&amp;', '&').replace('&mdash;', '—').replace('&#39;', "'")
    lines = [l.strip() for l in txt.split('\n') if l.strip()]
    return lines

def parse_rows(mv):
    out = []
    for r in mv.get('normal') or []:
        s = r.get('str') or ''
        rad = None
        m = re.search(r'base radius \[(\d+)\]', s)
        if m: rad = int(m.group(1))
        out.append({'n': r.get('Name') or '', 'lv': r.get('Level') or '1',
                    'ps': PS_MAP.get(r.get('ModGenerationTypeID'), ''),
                    'd': clean(s), 'rad': rad})
    return out

data = json.load(open(os.path.join(HERE, 'jewels_cn.json'), encoding='utf-8'))
base_names = {b['s']: b for b in data.get('bases', [])}

per_lang = {}
for lang in ('cn', 'tw'):
    per_lang[lang] = {}
    for slug in SLUGS:
        h = open(os.path.join(HERE, f'raw_assets/tl_{lang}_{slug}.html'), encoding='utf-8').read()
        per_lang[lang][slug] = parse_rows(extract_mv(h))

lost_bases = []
for slug in SLUGS:
    cn_rows, tw_rows = per_lang['cn'][slug], per_lang['tw'][slug]
    ok = len(cn_rows) == len(tw_rows) and all(
        a['lv'] == b['lv'] and a['ps'] == b['ps'] for a, b in zip(cn_rows, tw_rows))
    n_align = 0
    if ok:
        for a, b in zip(cn_rows, tw_rows):
            if b['n'] and b['n'] != a['n']: a['ntw'] = b['n']; n_align += 1
            if b['d'] and b['d'] != a['d']: a['d_tw'] = b['d']
    bn = base_names.get(slug, {})
    key = KEYS[slug]
    lost_bases.append({'s': slug, 'key': key,
                       'n': bn.get('n') or slug, 'ntw': bn.get('ntw') or '',
                       'rows': cn_rows})
    print(f'{key}: {slug} rows={len(cn_rows)} TW对齐={ok} ntw={n_align} 基底名={bn.get("n")}→{bn.get("ntw")}')
    for r in cn_rows[:2]: print('   ', r['n'], r['ps'], '|', ' / '.join(r['d'])[:56], '| rad', r['rad'])

data['lost_bases'] = lost_bases
jp = os.path.join(HERE, 'jewels_cn.json')
json.dump(data, open(jp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
js = 'window.__POE2_JEWELS=' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';'
open(os.path.join(HERE, 'jewels_cn.js'), 'w', encoding='utf-8').write(js)
print('keys:', list(data.keys()), '| size:', os.path.getsize(jp))
