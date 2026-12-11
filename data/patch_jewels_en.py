# -*- coding: utf-8 -*-
"""珠宝词缀英文对齐: 用 raw_assets/*_us_*.html (/us/ 英文版) 按行序对齐 jewels_cn.json
  JEWELS.mods / lost_mods      ← /us/Jewels JewelMods + Desecrated 表   (加 ne/de)
  JEWELS.uniques[].en          ← /us/Jewels 传奇列表 (英文名)
  JEWELS.bases[].en            ← /us/Jewels JewelsItem 列表
  uniques_info.upools 行       ← uq2_us_{slug}.html 自有词缀池           (加 ne/de)
  uniques_info.branches 行     ← uq2_us_{slug}.html AlternatePassive 表  (加 en)
  lost_bases[].rows            ← tl_us_{slug}.html ModsView normal 池    (加 ne/de)
输出: 重写 jewels_cn.json + jewels_cn.js
对齐策略: 行数一致 + (lv/ps 归一化一致 | difflib 按 (lv,ps,rad) 签名容错对齐)"""
import difflib
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw_assets')
PS_EN2CN = {'Prefix': '前缀', 'Suffix': '后缀', 'Hybrid': '通用'}


def clean(txt):
    txt = re.sub(r'<br\s*/?>', '\n', txt)
    txt = re.sub(r'<span class=["\']mod-value["\']>', ' ', txt)
    txt = re.sub(r"<span class='mod-value'>", ' ', txt)
    txt = re.sub(r'<span class="badge[^"]*"[^>]*>([^<]+)</span>', r'【\1】', txt)
    txt = re.sub(r'<[^>]+>', '', txt)
    txt = txt.replace('&nbsp;', ' ').replace('&amp;', '&').replace('&mdash;', '—').replace('&#39;', "'")
    lines = [l.strip() for l in txt.split('\n')]
    return [l for l in lines if l]


def seg_to_table_end(h, pid):
    i = h.find(f'id="{pid}"')
    if i < 0: return ''
    end = h.find('</table>', i)
    return h[i:end if end > 0 else len(h)]


def parse_mods(seg):
    rows = []
    for m in re.finditer(r'<tr><td>(.*?)</td><td>(.*?)</td><td>(.*?)</td><td>(.*?)</td></tr>', seg, re.S):
        name, lvl, ps, desc = (re.sub(r'<[^>]+>', '', x).strip() for x in m.groups())
        rows.append({'n': name, 'lv': lvl, 'ps': PS_EN2CN.get(ps, ps), 'd': clean(m.group(4))})
    return rows


def parse_uniques(seg):
    out = []
    for m in re.finditer(r'<div class="col"><div class="d-flex border-top rounded">(.*?)</div></div></div>', seg, re.S):
        hm = re.search(r'href="/(?:cn|tw|us)/([^"/]+)"><span class="uniqueName">([^<]+)</span>', m.group(1))
        if hm: out.append({'s': hm.group(1), 'n': hm.group(2)})
    return out


def parse_bases(seg):
    out = []
    for m in re.finditer(r'<a class="whiteitem[^"]*"[^>]*?href="/?(?:cn|tw|us/)?([^"/]+)"[^>]*>([^<]+)</a>', seg):
        out.append({'s': m.group(1), 'n': m.group(2)})
    return out


def parse_uq_mods(seg):
    rows = []
    for m in re.finditer(r'<tr>(.*?)</tr>', seg, re.S):
        row = m.group(1)
        if '<th' in row: continue
        cells = re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', row, re.S)
        if not cells: continue
        if len(cells) == 1:
            d = clean(cells[0])
            if d: rows.append({'n': '', 'd': d})
        else:
            name = re.sub(r'<[^>]+>', '', cells[0]).strip()
            d = clean(cells[1])
            if name or d: rows.append({'n': name, 'd': d})
    return rows


def parse_branches(h):
    """Alternate Passive 表 → 扁平行 [{grp,key,s,n}] (与 jewels_cn.json uniques_info.branches 同构)
    us 页结构: <tr><td><div>Faction</div></td><td><span>Holder: <a href="Slug">Name</a></span>...</td></tr>"""
    i = h.find('id="AlternatePassive"')
    if i < 0: i = h.find('id="Alternate Passive"')
    if i < 0: return []
    seg = h[i:h.find('</table>', i)] if i >= 0 else ''
    rows = []
    for m in re.finditer(r'<tr><td>(.*?)</td><td>(.*?)</td></tr>', seg, re.S):
        grp = re.sub(r'<[^>]+>', '', m.group(1)).strip()
        for om in re.finditer(r'<span>([A-Za-z]+):\s*<a[^>]*href="([^"/]+)"[^>]*>([^<]+)</a>', m.group(2)):
            rows.append({'grp': grp, 'key': om.group(1), 's': om.group(2), 'n': om.group(3).strip()})
    return rows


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


def parse_tl_rows(h):
    mv = extract_mv(h)
    if not mv: return []
    out = []
    for r in mv.get('normal') or []:
        s = r.get('str') or ''
        m = re.search(r'base radius \[(\d+)\]', s)
        out.append({'n': r.get('Name') or '', 'lv': r.get('Level') or '1',
                    'ps': {'1': '前缀', '2': '后缀'}.get(str(r.get('ModGenerationTypeID')), ''),
                    'd': clean(s), 'rad': int(m.group(1)) if m else None})
    return out


def tl_extra_rows(h):
    """us 页 normal 池缺失的行 (如 极大范围升级 在 liquid 池) → 全部列表行的合集 (仅用于失配行反查)"""
    mv = extract_mv(h)
    if not mv: return []
    out = []
    for v in mv.values():
        if not isinstance(v, list): continue
        for r in v:
            if not isinstance(r, dict) or 'str' not in r: continue
            s = r.get('str') or ''
            m = re.search(r'base radius \[(\d+)\]', s)
            out.append({'n': r.get('Name') or '', 'lv': r.get('Level') or '1',
                        'ps': {'1': '前缀', '2': '后缀'}.get(str(r.get('ModGenerationTypeID')), ''),
                        'd': clean(s), 'rad': int(m.group(1)) if m else None})
    return out


data = json.load(open(os.path.join(HERE, 'jewels_cn.json'), encoding='utf-8'))

# ---------- 1) /us/Jewels 主页 ----------
h = open(os.path.join(RAW, 'jewels_us.html'), encoding='utf-8').read()
us_mods = parse_mods(seg_to_table_end(h, 'JewelMods'))
us_lost = parse_mods(seg_to_table_end(h, 'JewelsDesecratedMods'))


def align_table(cn_rows, us_rows, label):
    n = 0
    if not cn_rows or len(us_rows) != len(cn_rows):
        print(f'{label}: SKIP ({len(us_rows)} vs {len(cn_rows)})')
        return -1
    ok = all(u['lv'] == r.get('lv') and u['ps'] == r.get('ps') for r, u in zip(cn_rows, us_rows))
    if not ok:
        print(f'{label}: MISMATCH lv/ps')
        return -1
    for r, u in zip(cn_rows, us_rows):
        if u['n'] and u['n'] != r['n']: r['ne'] = u['n']; n += 1
        if u['d'] and u['d'] != r['d']: r['de'] = u['d']; n += 1
    print(f'{label}: {n} 行已补英文')
    return n


align_table(data.get('mods', []), us_mods, 'mods EN')
align_table(data.get('lost_mods', []), us_lost, 'lost_mods EN')

us_uq = {u['s']: u['n'] for u in parse_uniques(seg_to_table_end(h, 'JewelsUnique'))}
n_un = 0
for u in data.get('uniques', []):
    if us_uq.get(u['s']) and us_uq[u['s']] != u['n']:
        u['en'] = us_uq[u['s']]; n_un += 1
print('uniques en:', n_un)

us_bases = {b['s']: b['n'] for b in parse_bases(seg_to_table_end(h, 'JewelsItem'))}
n_ba = 0
for b in data.get('bases', []):
    if us_bases.get(b['s']) and us_bases[b['s']] != b['n']:
        b['en'] = us_bases[b['s']]; n_ba += 1
print('bases en:', n_ba)

# ---------- 2) 传奇详情页: upools de/ne + branches en ----------
info = data.get('uniques_info', {})
n_pool, skipped, n_br = 0, [], 0
for slug, d in info.items():
    fp = os.path.join(RAW, f'uq2_us_{slug}.html')
    if not os.path.exists(fp):
        if d.get('upools') or d.get('branches'):
            skipped.append(slug + '(no page)')
        continue
    uh = open(fp, encoding='utf-8').read()
    if d.get('upools'):
        # us 池 pane: 标签以 Mods/N 或 Modifiers/N 结尾, 排除 Unique 主表
        us_pools = []
        for tm in re.finditer(r'href="#([^"]+)"[^>]*>([^<]{2,60}?(?:Mods|Modifiers))\s*/\s*(\d+)\s*</a>', uh):
            pane_id = tm.group(1)
            pi = uh.find(f'id="{pane_id}"')
            if pi < 0: continue
            us_pools.append(parse_uq_mods(uh[pi:uh.find('</table>', pi)]))
        cn_pools = list(d['upools'].items())
        if len(cn_pools) != len(us_pools):
            skipped.append(f'{slug}(pool count {len(cn_pools)} vs {len(us_pools)})')
        else:
            for (pid, rows), urows in zip(cn_pools, us_pools):
                if len(rows) != len(urows):
                    skipped.append(f'{slug}/{pid}({len(rows)} vs {len(urows)})')
                    continue
                for r, ur in zip(rows, urows):
                    if ur['n'] and ur['n'] != r.get('n'):
                        r['ne'] = ur['n']; n_pool += 1
                    if ur['d'] and ur['d'] != r.get('d'):
                        r['de'] = ur['d']; n_pool += 1
    # 分支表: 按 slug 对齐修正 en (旧数据 en 被错误写成持有者名)
    ubr = parse_branches(uh)
    brs = d.get('branches') or []
    umap = {r['s']: r for r in ubr}
    for b in brs:
        u = umap.get(b.get('s'))
        if u:
            if u['n'] and u['n'] != b['n']:
                b['en'] = u['n']; n_br += 1
            if u['grp'] and b.get('grp') and u['grp'] != b['grp']:
                b['grp_en'] = u['grp']
print('upool 行 EN:', n_pool, '| branches en:', n_br, '| skipped:', skipped)

# ---------- 3) 失落珠宝详情页: difflib 容错对齐 ----------
n_tl = 0
for lb in data.get('lost_bases', []):
    fp = os.path.join(RAW, f"tl_us_{lb['s']}.html")
    if not os.path.exists(fp): continue
    uh = open(fp, encoding='utf-8').read()
    urows = parse_tl_rows(uh)
    extras = tl_extra_rows(uh)
    sig = lambda r: (r['lv'], r['ps'], r['rad'])
    sm = difflib.SequenceMatcher(a=[sig(r) for r in lb['rows']], b=[sig(r) for r in urows])
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == 'equal' or i2 - i1 != j2 - j1:
            if tag == 'equal':
                for r, ur in zip(lb['rows'][i1:i2], urows[j1:j2]):
                    if ur['n'] and ur['n'] != r['n']: r['ne'] = ur['n']
                    if ur['d'] and ur['d'] != r['d']: r['de'] = ur['d']; n_tl += 1
            continue
        # 等长替换段: 逐行按 rad 反查 (范围升级行); 普通 lv/ps 相同则直接对齐
        seg_cn, seg_us = lb['rows'][i1:i2], urows[j1:j2]
        for r, ur in zip(seg_cn, seg_us):
            if sig(r) == sig(ur):
                if ur['n'] and ur['n'] != r['n']: r['ne'] = ur['n']
                if ur['d'] and ur['d'] != r['d']: r['de'] = ur['d']; n_tl += 1
    # 剩余无英文的 rad 行 → 全池反查 (us 页把个别范围升级行挪到其他池)
    for r in lb['rows']:
        if r.get('de') or r.get('ne') or not r.get('rad'): continue
        hit = next((x for x in extras if x['rad'] == r['rad'] and x['ps'] == r['ps'] and x['lv'] == r['lv']), None)
        if hit:
            if hit['n'] and hit['n'] != r['n']: r['ne'] = hit['n']
            if hit['d'] and hit['d'] != r['d']: r['de'] = hit['d']; n_tl += 1
            print(f"  {lb['key']}: rad{r['rad']} 行经全池反查补英文: {' / '.join(hit['d'])[:48]}")
print('lost rows EN:', n_tl)

# ---------- 4) from_nothing en ----------
fp = os.path.join(RAW, 'uq2_us_From_Nothing.html')
if os.path.exists(fp) and data.get('from_nothing'):
    m = re.search(r'<span class="uniqueName">([^<]+)</span>', open(fp, encoding='utf-8').read())
    if m and m.group(1) != data['from_nothing']['n']:
        data['from_nothing']['en'] = m.group(1)
        print('from_nothing en:', m.group(1))

# ---------- 写回 ----------
jp = os.path.join(HERE, 'jewels_cn.json')
json.dump(data, open(jp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
open(os.path.join(HERE, 'jewels_cn.js'), 'w', encoding='utf-8').write(
    'window.__POE2_JEWELS=' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';')
print('json size:', os.path.getsize(jp))
mods = data.get('mods', [])
print('mods EN 覆盖:', sum(1 for r in mods if r.get('de')), '/', len(mods))
cnt = de = 0
for u, inf in info.items():
    for pk, rows in (inf.get('upools') or {}).items():
        for r in rows:
            cnt += 1
            if r.get('de') or r.get('ne'): de += 1
print('upool rows 覆盖:', de, '/', cnt)
cnt = de = 0
for lb in data.get('lost_bases', []):
    for r in lb['rows']:
        cnt += 1
        if r.get('de') or r.get('ne'): de += 1
print('lost_bases rows 覆盖:', de, '/', cnt)
lm = data.get('lost_mods', [])
print('lost_mods EN 覆盖:', sum(1 for r in lm if r.get('de')), '/', len(lm))
