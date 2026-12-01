# -*- coding: utf-8 -*-
"""v0.9.13 珠宝数据 v2: 抓全部传奇珠宝详情页 (cn+tw)
产出: 每颗传奇的 radius / 分支表 (英雄悲歌+不朽之恨) / 自有词缀池 (力抗25/泉井73) / 无根之源
合并进 jewels_cn.json: {uniques:[{s,n,ntw,tl,mods,icon,radius,branches?,upools?}], bases, mods, meta}
"""
import io, sys, re, json, os
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from ech_fetch import EchFetcher

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw_assets')

old = json.load(open(os.path.join(HERE, 'jewels_cn.json'), encoding='utf-8'))

def clean(txt):
    txt = re.sub(r'<br\s*/?>', '\n', txt)
    txt = re.sub(r'<span class="mod-value">', ' ', txt)
    txt = re.sub(r"<span class='mod-value'>", ' ', txt)
    txt = re.sub(r'<span class="badge[^"]*"[^>]*>([^<]+)</span>', r'【\1】', txt)
    txt = re.sub(r'<[^>]+>', '', txt)
    txt = txt.replace('&nbsp;', ' ').replace('&amp;', '&').replace('&mdash;', '—').replace('&#39;', "'")
    lines = [l.strip() for l in txt.split('\n')]
    return [l for l in lines if l]

def parse_radius(h):
    """条目卡片区 (首个 explicitMod 前后) 找 base radius; 兜底全局首个"""
    i = h.find('class="explicitMod"')
    seg = h[max(0, i - 2500): i + 3500] if i >= 0 else h
    m = re.search(r'jewel effect base radius \[(\d+)\]', seg)
    if not m:
        m = re.search(r'jewel effect base radius \[(\d+)\]', h)
    return int(m.group(1)) if m else None

def parse_uq_mods(seg):
    rows = []
    for m in re.finditer(r'<tr>(.*?)</tr>', seg, re.S):
        row = m.group(1)
        if '<th' in row:
            continue
        cells = re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', row, re.S)
        if not cells:
            continue
        if len(cells) == 1:   # 单列表 (如 力抗黑暗): 整格就是词缀文本
            d = clean(cells[0])
            if d:
                rows.append({'n': '', 'd': d})
        else:
            name = re.sub(r'<[^>]+>', '', cells[0]).strip()
            d = clean(cells[1])
            if name or d:
                rows.append({'n': name, 'd': d})
    return rows

def parse_branches(h):
    """Alternate Passive 表: 每行=一组 (<div>组名</div> + 多个 <span>Key: <a>选项</a></span>)"""
    i = h.find('id="AlternatePassive"')
    if i < 0:
        i = h.find('id="Alternate Passive"')
    if i < 0:
        return []
    seg = h[i:h.find('</table>', i)]
    out = []
    for rm in re.finditer(r'<tr>(.*?)</tr>', seg, re.S):
        row = rm.group(1)
        if '<th' in row:
            continue
        cells = re.findall(r'<td[^>]*>(.*?)</td>', row, re.S)
        if not cells:
            continue
        gm = re.search(r'<div>([^<]+)</div>', cells[0])
        grp = gm.group(1).strip() if gm else ''
        for bm in re.finditer(r'<span>(\w+):\s*<a[^>]*href="([^"]+)"[^>]*>([^<]+)</a>', row):
            out.append({'grp': grp, 'key': bm.group(1), 's': bm.group(2), 'n': bm.group(3).strip()})
    return out

SLUGS = [u['s'] for u in old['uniques']]
SLUGS = list(dict.fromkeys(SLUGS))   # 去重 (聚光之石/天神之音 多底座同 slug)
SLUGS += ['From_Nothing']            # 无根之源不在珠宝传奇 pane, 单独抓

with EchFetcher() as f:
    for lang in ('cn', 'tw'):
        for slug in SLUGS:
            fp = os.path.join(RAW, f'uq2_{lang}_{slug}.html')
            if os.path.exists(fp) and os.path.getsize(fp) > 20000:
                continue
            try:
                b = f.get(f'https://poe2db.tw/{lang}/{slug}')
                h = (b or b'').decode('utf-8', 'ignore')
                open(fp, 'w', encoding='utf-8').write(h)
                print('fetched', lang, slug, len(h))
            except Exception as e:
                print('ERR', lang, slug, str(e)[:60])

# 解析 cn
name_by_slug = {}
for u in old['uniques']:
    name_by_slug.setdefault(u['s'], u['n'])

info = {}
for slug in dict.fromkeys(SLUGS):
    h = open(os.path.join(RAW, f'uq2_cn_{slug}.html'), encoding='utf-8').read()
    nm = name_by_slug.get(slug) or slug
    d = {
        'radius': parse_radius(h),
        'branches': parse_branches(h),
        'upools': {},   # 词缀池: poolId -> rows
    }
    # 自有词缀 tabs: 找 '词缀 /N' pane
    for tm in re.finditer(r'href="#([^"]+)"[^>]*>([^<]{2,40})词缀\s*/(\d+)\s*</a>', h):
        pane_id, label, cnt = tm.group(1), tm.group(2).strip(), int(tm.group(3))
        if not label or label.endswith('传奇'):
            continue
        pi = h.find(f'id="{pane_id}"')
        if pi < 0:
            continue
        pseg = h[pi:h.find('</table>', pi)]
        d['upools'][pane_id] = parse_uq_mods(pseg)
    info[slug] = d
    print(f'== {slug} ({nm}) radius={d["radius"]} branches={len(d["branches"])} pools={ {k: len(v) for k, v in d["upools"].items()} }')

# TW 对齐: branches 按 key, upools 按行序
tw_info = {}
for slug in dict.fromkeys(SLUGS):
    fp = os.path.join(RAW, f'uq2_tw_{slug}.html')
    if not os.path.exists(fp):
        continue
    h = open(fp, encoding='utf-8').read()
    tw_info[slug] = {
        'branches': parse_branches(h),
        'upools': {},
    }
    for tm in re.finditer(r'href="#([^"]+)"[^>]*>([^<]{2,40})詞綴\s*/(\d+)\s*</a>', h):
        pane_id, label, cnt = tm.group(1), tm.group(2).strip(), int(tm.group(3))
        if not label or label.endswith('傳奇'):
            continue
        pi = h.find(f'id="{pane_id}"')
        if pi < 0:
            continue
        pseg = h[pi:h.find('</table>', pi)]
        tw_info[slug]['upools'][pane_id] = parse_uq_mods(pseg)

for slug, d in info.items():
    t = tw_info.get(slug)
    if not t:
        continue
    for b, tb in zip(d['branches'], t['branches']):
        if b.get('n') and tb.get('n') and b['n'] != tb['n']:
            b['ntw'] = tb['n']
    # 池按出现顺序对齐 (TW pane id 前缀是繁体珠宝名, 无法按 id 匹配)
    cn_pools = list(d['upools'].items())
    tw_pools = list(t['upools'].items())
    for (pid, rows), (tpid, trows) in zip(cn_pools, tw_pools):
        if len(rows) != len(trows):
            continue
        for r, tr in zip(rows, trows):
            if r.get('n') and tr.get('n') and r['n'] != tr['n']:
                r['ntw'] = tr['n']
            elif r.get('d') and tr.get('d') and r['d'] != tr['d']:
                r['d_tw'] = tr['d']

# 无根之源: 名称/ntw/半径
fn_tw = None
if os.path.exists(os.path.join(RAW, 'uq2_tw_From_Nothing.html')):
    fn_tw = open(os.path.join(RAW, 'uq2_tw_From_Nothing.html'), encoding='utf-8').read()
fn_name_tw = None
if fn_tw:
    m = re.search(r'<span class="uniqueName">([^<]+)</span>', fn_tw)
    if m:
        fn_name_tw = m.group(1)

# 写回 jewels_cn.json
meta = {
    'uniques_info': info,
    'from_nothing': {'n': '无根之源', 'ntw': fn_name_tw or '无根之源', 's': 'From_Nothing', 'radius': info.get('From_Nothing', {}).get('radius')},
}
old['uniques_info'] = info
old['from_nothing'] = meta['from_nothing']
json.dump(old, open(os.path.join(HERE, 'jewels_cn.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
open(os.path.join(HERE, 'jewels_cn.js'), 'w', encoding='utf-8').write('window.__POE2_JEWELS=' + json.dumps(old, ensure_ascii=False, separators=(',', ':')) + ';')
print('saved. from_nothing:', meta['from_nothing'])
import os as _os
print('json size:', _os.path.getsize(os.path.join(HERE, 'jewels_cn.json')))
