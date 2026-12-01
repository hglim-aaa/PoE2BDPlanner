# -*- coding: utf-8 -*-
"""抓取 poe2db /cn/Jewels + /tw/Jewels → data/jewels_cn.json (+ .js file:// 兜底)
内容: 珠宝传奇 (slug/名/ntw/类型/词缀行) + JewelMods 词缀表 (名称/等级/前后缀/描述) + 基底珠宝
"""
import io, sys, re, json, os
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from ech_fetch import EchFetcher

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw_assets')

def clean(txt):
    txt = re.sub(r'<br\s*/?>', '\n', txt)
    txt = re.sub(r'<span class="mod-value">', ' ', txt)
    txt = re.sub(r"<span class='mod-value'>", ' ', txt)
    txt = re.sub(r'<span class="badge[^"]*"[^>]*>([^<]+)</span>', r'【\1】', txt)
    txt = re.sub(r'<[^>]+>', '', txt)
    txt = txt.replace('&nbsp;', ' ').replace('&amp;', '&').replace('&mdash;', '—').replace('&#39;', "'")
    lines = [l.strip() for l in txt.split('\n')]
    return [l for l in lines if l]

def pane(h, pid):
    i = h.find(f'id="{pid}"')
    if i < 0: return ''
    # 找到配对的关闭比较难, 粗略取到下一个 pane 或文件尾
    nxt = h.find('class="tab-pane', i + 20)
    return h[i:nxt if nxt > 0 else len(h)]

def parse_uniques(seg):
    out = []
    for m in re.finditer(r'<div class="col"><div class="d-flex border-top rounded">(.*?)</div></div></div>', seg, re.S):
        blk = m.group(1)
        hm = re.search(r'href="/(?:cn|tw)/([^"/]+)"><span class="uniqueName">([^<]+)</span>\s*<span class="uniqueTypeLine">([^<]+)</span>', blk)
        if not hm: continue
        slug, name, typ = hm.group(1), hm.group(2), hm.group(3)
        mods = []
        for em in re.finditer(r'<div class="explicitMod">(.*?)</div>', blk, re.S):
            mods.extend(clean(em.group(1)))
        ic = re.search(r'src="([^"]+\.webp)"', blk)
        out.append({'s': slug, 'n': name, 'tl': typ, 'mods': mods, 'icon': ic.group(1) if ic else ''})
    return out

def parse_mods(seg):
    rows = []
    i = seg.find('<tbody')
    body = seg[i:seg.find('</tbody>', i)] if i >= 0 else ''
    for m in re.finditer(r'<tr><td>(.*?)</td><td>(.*?)</td><td>(.*?)</td><td>(.*?)</td></tr>', body, re.S):
        name, lvl, ps, desc = (re.sub(r'<[^>]+>', '', x).strip() for x in m.groups())
        d = clean(m.group(4))
        rows.append({'n': name, 'lv': lvl, 'ps': ps, 'd': d})
    return rows

def parse_bases(seg):
    out = []
    for m in re.finditer(r'<a class="whiteitem[^"]*"[^>]*?href="/?(?:cn|tw/)?([^"/]+)"[^>]*>([^<]+)</a>', seg):
        out.append({'s': m.group(1), 'n': m.group(2)})
    return out

pages = {}
with EchFetcher() as f:
    for lang in ('cn', 'tw'):
        b = f.get(f'https://poe2db.tw/{lang}/Jewels')
        h = b.decode('utf-8', 'ignore')
        open(os.path.join(RAW, f'jewels_{lang}.html'), 'w', encoding='utf-8').write(h)
        pages[lang] = h
        print(lang, 'len', len(h))

def extract(h):
    # Desecrated pane 的 id 是锚点, 表在其后到下一个 </table>
    li = h.find('id="JewelsDesecratedMods"')
    lost_seg = h[li:h.find('</table>', li)] if li >= 0 else ''
    return {
        'uniques': parse_uniques(pane(h, '珠宝传奇') or pane(h, '珠寶傳奇')),
        'bases': parse_bases(pane(h, '珠宝物品') or pane(h, '珠寶物品')),
        'mods': parse_mods(pane(h, 'JewelMods')),
        'lost_mods': parse_mods(lost_seg),   # 失落珠宝专属词缀 (Desecrated Mods)
    }

cn, tw = extract(pages['cn']), extract(pages['tw'])
print('cn: uniques', len(cn['uniques']), '| bases', len(cn['bases']), '| mods', len(cn['mods']))
print('tw: uniques', len(tw['uniques']), '| bases', len(tw['bases']), '| mods', len(tw['mods']))

# TW 对齐: uniques/mods/bases 按 slug
twu = {u['s']: u for u in tw['uniques']}
twb = {b['s']: b for b in tw['bases']}
for u in cn['uniques']:
    t = twu.get(u['s'])
    if t:
        u['ntw'] = t['n']
        if t['mods'] and t['mods'] != u['mods']: u['mods_tw'] = t['mods']
n_tw_u = sum(1 for u in cn['uniques'] if u.get('ntw'))
for b in cn['bases']:
    if b['s'] in twb: b['ntw'] = twb[b['s']]['n']
n_tw_b = sum(1 for b in cn['bases'] if b.get('ntw'))

# mods: TW 表行数一致 → 按序对齐 (名称列 TW 页风格不同: 部分行显示属性名而非词缀字)
PS_MAP = {'前缀': '前綴', '后缀': '後綴'}
def align_tw(a_list, b_list):
    if len(a_list) != len(b_list) or not a_list: return False
    for a, b2 in zip(a_list, b_list):
        if a['lv'] != b2['lv'] or PS_MAP.get(a['ps'], a['ps']) != b2['ps']: return False
    for a, b2 in zip(a_list, b_list):
        if b2['n'] != a['n']: a['ntw'] = b2['n']
        if b2['d'] != a['d']: a['d_tw'] = b2['d']
    return True
print('mods TW 对齐:', align_tw(cn['mods'], tw['mods']))
print('lost_mods TW 对齐:', align_tw(cn['lost_mods'], tw['lost_mods']))

data = {'uniques': cn['uniques'], 'bases': cn['bases'], 'mods': cn['mods'], 'lost_mods': cn['lost_mods']}
# 保留 fetch_jewels2.py 产出的传奇详情 (uniques_info/from_nothing) — 本脚本不抓详情页
prev = os.path.join(HERE, 'jewels_cn.json')
if os.path.exists(prev):
    old = json.load(open(prev, encoding='utf-8'))
    for k in ('uniques_info', 'from_nothing'):
        if k in old: data[k] = old[k]
jp = os.path.join(HERE, 'jewels_cn.json')
json.dump(data, open(jp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
js = 'window.__POE2_JEWELS=' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';'
open(os.path.join(HERE, 'jewels_cn.js'), 'w', encoding='utf-8').write(js)
print('ntw uniques:', n_tw_u, '/', len(cn['uniques']), '| ntw bases:', n_tw_b, '/', len(cn['bases']), '| mods ntw:', sum(1 for m in cn['mods'] if m.get('ntw')))
print('json size:', os.path.getsize(jp))
for u in cn['uniques'][:4]: print(' UQ:', u['n'], '→', u.get('ntw'), '|', u['tl'], '| mods', len(u['mods']))
