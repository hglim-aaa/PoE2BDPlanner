# -*- coding: utf-8 -*-
"""构建繁体名称数据 (v0.9.11 简繁切换):
- gems.json: 加 ntw (poe2db /tw 宝石页 slug 匹配 → skills.po 原文 → OpenCC s2twp 兜底)
- tree.json: 节点/职业/升华加 ntw (passives.po 原文 = GGG 官方繁中; 职业名硬映射)
- bases_cn.json: 重抓 /cn/ + /tw/ 各分类页, 按 slug 对齐加 s(slug)/ntw
- 同步 data.js 的 gems/tree
poe2db /tw 为繁体权威 (用户指定), po 文件即 GGG 繁中本地化原文。
"""
import io, os, re, sys, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from opencc import OpenCC
cc_tw = OpenCC('s2twp')
def s2twp(s):
    return cc_tw.convert(s) if s else s

# ---------- PO 解析 (原文, 不转简) ----------
def parse_po(path):
    msgs = {}
    cur_id, cur_str, field = None, None, None
    for line in open(os.path.join(HERE, path), encoding='utf-8'):
        line = line.rstrip('\n')
        if line.startswith('msgid '):
            if cur_id is not None and cur_str is not None:
                msgs[cur_id] = cur_str
            cur_id, cur_str, field = line[6:].strip(), None, 'id'
        elif line.startswith('msgstr'):
            cur_str, field = line[7:].strip(), 'str'
        elif field and line.startswith('"'):
            v = line.strip()
            if field == 'id':
                cur_id += v
            else:
                cur_str = (cur_str or '') + v
    if cur_id is not None and cur_str is not None:
        msgs[cur_id] = cur_str
    return {k.strip('"').replace('\\n', '\n').replace('\\"', '"'):
            v.strip('"').replace('\\n', '\n').replace('\\"', '"')
            for k, v in msgs.items() if k.strip('"') and v.strip('"')}

GEMS_TW = parse_po('skills.po')
NAMES_TW = parse_po('passives.po')
print(f'PO 原文: gems={len(GEMS_TW)} names={len(NAMES_TW)}')

norm = lambda s: re.sub(r'[^a-z0-9]', '', (s or '').lower())
CLS_CN = {'战士': '戰士', '武僧': '武僧', '女术士': '女術士', '女巫': '女巫',
          '游侠': '遊俠', '女猎手': '女獵手', '佣兵': '傭兵', '德鲁伊': '德魯伊'}

# ---------- poe2db /tw 宝石页 slug→TW名 ----------
CAT_PAGE = {
    '匕首': 'Daggers', '单手剑': 'One_Hand_Swords', '单手斧': 'One_Hand_Axes', '单手锤': 'One_Hand_Maces',
    '战矛': 'Spears', '权杖': 'Sceptres', '法杖': 'Wands', '爪类': 'Claws', '连枷': 'Flails', '魔符': 'Talismans',
    '双手剑': 'Two_Hand_Swords', '双手斧': 'Two_Hand_Axes', '双手锤': 'Two_Hand_Maces',
    '弓类': 'Bows', '战弩': 'Crossbows', '节杖': 'Quarterstaves', '长杖': 'Staves',
    '法器': 'Foci', '盾牌': 'Shields', '箭袋': 'Quivers', '轻盾': 'Bucklers',
    '头盔': 'Helmets', '护甲': 'Body_Armours', '手套': 'Gloves', '鞋子': 'Boots',
    '项链': 'Amulets', '戒指': 'Rings', '腰带': 'Belts', '咒符': 'Charms',
    '生命药剂': 'Life_Flasks', '魔力药剂': 'Mana_Flasks',
}
GEM_PAGES = ['https://poe2db.tw/tw/Skill_Gems', 'https://poe2db.tw/tw/Support_Gems',
             'https://poe2db.tw/tw/Spirit_Gems']

UNQ_NAME = re.compile(r'<span class="uniqueName">([^<]+)</span>')
UNQ_TL = re.compile(r'<span class="uniqueTypeLine">([^<]+)</span>')
BASE_NAME = re.compile(r'<a class="whiteitem[^"]*"[^>]*href="[^"]+"[^>]*>([^<]+)</a>')
GEMITEM = re.compile(r'<a class="gemitem"[^>]*href="/(?:cn|tw)/([^"]+)"[^>]*>([^<]+)</a>')
REQ_LV = re.compile(r'等级\s*(\d+)|等級\s*(\d+)')
FIGCAP = re.compile(r'<figure.*?</figure>', re.S)

import html as HT

def parse_tw_gems(html):
    """整页所有 figure 卡: slug → TW 名"""
    out = {}
    for fm in FIGCAP.finditer(html):
        fig = fm.group(0)
        nm = re.search(r'<figcaption>\s*<a[^>]*>([^<]+)</a>', fig)
        sl = re.search(r'<a href="/tw/([A-Za-z0-9_()%-]+)"', fig) or re.search(r'<a href="([A-Za-z0-9_()%-]+)"', fig)
        if nm and sl:
            out.setdefault(sl.group(1), HT.unescape(nm.group(1)).strip())
    return out

def parse_pane_tw(seg):
    """传奇/基底 pane 条目: [(slug, tw名, tw类型)]"""
    out = []
    blocks = seg.split('<div class="col">')[1:]
    for b in blocks:
        b = b.split('<div class="col">')[0]
        sls = re.findall(r'<a class="(?:whiteitem[^"]*|UniqueItems UniqueItem)"[^>]*href="(?:/tw/)?([A-Za-z0-9_%()-]+)"', b)
        names = UNQ_NAME.findall(b) + BASE_NAME.findall(b)
        if not names or not sls:
            continue
        tl = UNQ_TL.search(b)
        out.append((HT.unescape(sls[0]), HT.unescape(names[0]).strip(),
                    HT.unescape(tl.group(1)).strip() if tl else None))
    return out

def panes_of(html):
    spans = [(m.group(1), m.start(), m.end()) for m in
             re.finditer(r'<div[^>]*id="([^"]+)"[^>]*class="[^"]*tab-pane', html)]
    res = {}
    for i, (pid, s, e) in enumerate(spans):
        end = spans[i + 1][1] if i + 1 < len(spans) else len(html)
        if pid.endswith('传奇') or pid.endswith('傳奇'):
            res.setdefault('u', '') + ''
            res['u'] = res.get('u', '') + html[e:end]
        elif pid.endswith('物品'):
            res['b'] = res.get('b', '') + html[e:end]
    return res

def main():
    from ech_fetch import EchFetcher
    urls = [f'https://poe2db.tw/{loc}/{pg}' for loc in ('cn', 'tw') for pg in CAT_PAGE.values()] + GEM_PAGES
    with EchFetcher() as f:
        res = f.get_many(sorted(set(urls)), concur=5, timeout=60000)
    def body(loc, pg):
        return res.get(f'https://poe2db.tw/{loc}/{pg}')

    # ---- 1) 宝石 TW 名: poe2db slug 匹配 → po 原文 → s2twp ----
    tw_by_slug = {}
    for u in GEM_PAGES:
        b = res.get(u)
        if b:
            tw_by_slug.update(parse_tw_gems(b.decode('utf-8', 'ignore')))
    print(f'poe2db /tw 宝石名: {len(tw_by_slug)} 条')

    gems = json.load(open(os.path.join(HERE, 'gems.json'), encoding='utf-8'))
    en2key = {}
    for k, g in gems.items():
        en2key.setdefault(norm(g.get('en')), []).append(k)
    n_poe2db = n_po = n_cc = 0
    for k, g in gems.items():
        tw = None
        cand = tw_by_slug.get(k.split('/')[-1])   # key 尾段即 poe2db slug (近似)
        if cand is None:
            cand = tw_by_slug.get(g.get('en', '').replace(' ', '_'))
        if cand:
            tw = cand; n_poe2db += 1
        elif GEMS_TW.get(g.get('en')):
            tw = GEMS_TW[g['en']]; n_po += 1
        else:
            tw = s2twp(g['n']); n_cc += 1
        if tw and tw != g['n']:
            g['ntw'] = tw
    print(f'gems ntw: poe2db={n_poe2db} po={n_po} opencc兜底={n_cc} / {len(gems)}')
    json.dump(gems, open(os.path.join(HERE, 'gems.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

    # ---- 2) tree.json ntw ----
    tree = json.load(open(os.path.join(HERE, 'tree.json'), encoding='utf-8'))
    n_ok = 0
    for k, v in tree['nodes'].items():
        if v.get('n') in CLS_CN:
            v['ntw'] = CLS_CN[v['n']]
        else:
            tw = NAMES_TW.get(v.get('en', ''))
            if tw and tw != v['n']:
                v['ntw'] = tw
            elif not tw:
                v['ntw'] = s2twp(v['n'])
        if v.get('ntw'):
            n_ok += 1
    for c in tree['classes']:
        if c.get('cn') in CLS_CN:
            c['ntw'] = CLS_CN[c['cn']]
        for a in c.get('asc', []):
            tw = NAMES_TW.get(a.get('en', ''))
            a['ntw'] = tw if tw and tw != a.get('n') else (a.get('n') if not tw else tw)
            if not a.get('ntw'):
                a['ntw'] = s2twp(a.get('n'))
    print(f'tree 节点 ntw: {n_ok}/{len(tree["nodes"])}')
    json.dump(tree, open(os.path.join(HERE, 'tree.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

    # ---- 3) bases_cn.json: 重抓 cn+tw, slug 对齐 ----
    bases = json.load(open(os.path.join(HERE, 'bases_cn.json'), encoding='utf-8'))
    for kind, cats in bases['slots'].items():
        for cat, cd in cats.items():
            pg = CAT_PAGE.get(cat)
            if not pg:
                continue
            hc = body('cn', pg)
            ht_ = body('tw', pg)
            if not hc or not ht_:
                print(f'!! {cat} 页面缺失, 跳过 TW 合并')
                continue
            pc = panes_of(hc.decode('utf-8', 'ignore'))
            pt = panes_of(ht_.decode('utf-8', 'ignore'))
            def collect(seg):
                d = {}
                for slug, nm, tl in parse_pane_tw(seg):
                    d.setdefault(slug, {'n': nm, 'tl': tl})
                return d
            cu, cb = collect(pc.get('u', '')), collect(pc.get('b', ''))
            tu, tb = collect(pt.get('u', '')), collect(pt.get('b', ''))
            def merge_list(lst, cnmap, twmap):
                for it in lst:
                    slug = None
                    for s, v in cnmap.items():
                        if v['n'] == it['n']:
                            slug = s; break
                    it['s'] = slug or it['n']
                    t = twmap.get(slug) if slug else None
                    if t:
                        it['ntw'] = t['n']
                        if t['tl'] and not it.get('tl'):
                            it['tl'] = t['tl']
                    else:
                        it['ntw'] = s2twp(it['n'])
            merge_list(cd['uniques'], cu, tu)
            merge_list(cd['bases'], cb, tb)
    json.dump(bases, open(os.path.join(HERE, 'bases_cn.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    js = 'window.__POE2_BASES=' + json.dumps(bases, ensure_ascii=False, separators=(',', ':')) + ';'
    open(os.path.join(HERE, 'bases_cn.js'), 'w', encoding='utf-8').write(js)
    n_tw = sum(1 for k in bases['slots'].values() for c in k.values()
               for it in c['bases'] + c['uniques'] if it.get('ntw') and it['ntw'] != it['n'])
    n_all = sum(len(c['bases']) + len(c['uniques']) for k in bases['slots'].values() for c in k.values())
    print(f'bases ntw: {n_tw}/{n_all} 有繁体差异名')

    # ---- 4) 同步 data.js (gems + tree) ----
    dj = os.path.join(HERE, 'data.js')
    src = open(dj, encoding='utf-8').read()
    dec = json.JSONDecoder()
    for field, obj in (('gems', gems), ('tree', tree)):
        m = re.search(rf'{field}\s*:\s*', src)
        _, end = dec.raw_decode(src[m.end():])
        src = src[:m.end()] + json.dumps(obj, ensure_ascii=False, separators=(',', ':')) + src[m.end() + end:]
    open(dj, 'w', encoding='utf-8').write(src)
    print('data.js 同步完成')

    # ---- 5) 抽样核对 ----
    print('\n抽样:')
    for k in list(gems)[:3]:
        print(' gem', gems[k]['n'], '→', gems[k].get('ntw'))
    sn = [v for v in tree['nodes'].values() if v.get('nt', 0) and v.get('ntw')][:3]
    for v in sn:
        print(' node', v['n'], '→', v['ntw'])

if __name__ == '__main__':
    main()
