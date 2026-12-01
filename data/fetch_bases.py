# -*- coding: utf-8 -*-
"""抓取 poe2db 各装备分类页 → data/bases_cn.json (+bases_cn.js 兜底)
结构: slots[kind][cat] = {bases:[{n,lv,grant:[gemkey]}], uniques:[{n,tl,lv,grant:[gemkey]}]}
传奇 pane 自带 获得技能(gemitem 锚点): 中文名匹配 GEMS.n, href slug 兜底匹配 GEMS.en
"""
import json
import re
import html as HT
import sys
from ech_fetch import EchFetcher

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
SLOT_CATS = {
    'weapon1h': ['匕首', '单手剑', '单手斧', '单手锤', '战矛', '权杖', '法杖', '爪类', '连枷', '魔符'],
    'weapon2h': ['双手剑', '双手斧', '双手锤', '弓类', '战弩', '节杖', '长杖'],
    'offhand': ['法器', '盾牌', '箭袋', '轻盾'],
    'helm': ['头盔'], 'body': ['护甲'], 'glove': ['手套'], 'boot': ['鞋子'],
    'amulet': ['项链'], 'ring': ['戒指'], 'belt': ['腰带'],
    'charm': ['咒符'], 'flask_life': ['生命药剂'], 'flask_mana': ['魔力药剂'],
}

norm = lambda s: re.sub(r'[^a-z0-9]', '', (s or '').lower())

gems = json.load(open('gems.json', encoding='utf-8'))
cn_map, en_map = {}, {}
for k, g in gems.items():
    cn_map.setdefault(g.get('n'), []).append(k)
    if g.get('en'):
        en_map.setdefault(norm(g['en']), []).append(k)

def resolve_grants(names, slugs):
    """ granted 锚点(中文名/页面slug) → GEMS keys """
    keys = []
    for nm in names:
        for k in cn_map.get(nm, []):
            if k not in keys:
                keys.append(k)
    for sg in slugs:
        for k in en_map.get(norm(sg), []):
            if k not in keys:
                keys.append(k)
    return keys

GEMITEM = re.compile(r'<a class="gemitem"[^>]*href="/cn/([^"]+)"[^>]*>([^<]+)</a>')
UNQ_NAME = re.compile(r'<span class="uniqueName">([^<]+)</span>')
UNQ_TL = re.compile(r'<span class="uniqueTypeLine">([^<]+)</span>')
BASE_NAME = re.compile(r'<a class="whiteitem[^"]*"[^>]*href="[^"]+"[^>]*>([^<]+)</a>')
REQ_LV = re.compile(r'等级\s*(\d+)')

def parse_pane(seg):
    """解析一个 pane 的条目块 → [(name, typeline, lv, grant_keys)]"""
    out = []
    blocks = seg.split('<div class="col">')[1:]
    for b in blocks:
        b = b.split('<div class="col">')[0]
        names = re.findall(r'<span class="uniqueName">([^<]+)</span>', b)
        names += [m for m in BASE_NAME.findall(b)]
        if not names:
            continue
        name = HT.unescape(names[0]).strip()
        tl = UNQ_TL.search(b)
        tl = HT.unescape(tl.group(1)).strip() if tl else None
        lv = REQ_LV.search(b)
        lv = int(lv.group(1)) if lv else None
        gs, sg = [], []
        for slug, gname in GEMITEM.findall(b):
            gname = HT.unescape(gname).strip()
            if gname not in gs:
                gs.append(gname)
            slug = slug.split('#')[0]
            if slug not in sg:
                sg.append(slug)
        out.append({'n': name, 'tl': tl, 'lv': lv, '_gs': gs, '_sg': sg})
    return out

def main():
    urls = {cat: f'https://poe2db.tw/cn/{pg}' for cat, pg in CAT_PAGE.items()}
    pages = {}
    with EchFetcher() as f:
        res = f.get_many(sorted(set(urls.values())), concur=5, timeout=60000)
    for cat, pg in CAT_PAGE.items():
        body = res.get(urls[cat])
        if body:
            pages[cat] = body.decode('utf-8', 'ignore')
        print(cat, 'OK' if body else 'FAIL', flush=True)

    out = {'version': '1.0', 'source': 'poe2db.tw/cn', 'fetched': '2026-12-01', 'slots': {}}
    for kind, cats in SLOT_CATS.items():
        sk = {}
        for cat in cats:
            htmltxt = pages.get(cat, '')
            # 切 pane
            pane_spans = [(m.group(1), m.start(), m.end()) for m in
                          re.finditer(r'<div[^>]*id="([^"]+)"[^>]*class="[^"]*tab-pane', htmltxt)]
            unq_seg = base_seg = ''
            for i, (pid, s, e) in enumerate(pane_spans):
                end = pane_spans[i + 1][1] if i + 1 < len(pane_spans) else len(htmltxt)
                if pid.endswith('传奇'):
                    unq_seg += htmltxt[e:end]
                elif pid.endswith('物品'):
                    base_seg += htmltxt[e:end]
            bases = parse_pane(base_seg)
            uniques = parse_pane(unq_seg)
            for it in bases:
                it['grant'] = resolve_grants(it.pop('_gs'), it.pop('_sg'))
            for it in uniques:
                it['grant'] = resolve_grants(it.pop('_gs'), it.pop('_sg'))
            # 基底按名去重 (同类基底多阶变体只留一条), 传奇按名去重
            bd = {}
            for it in bases:
                bd.setdefault(it['n'], it)
            ud = {}
            for it in uniques:
                ud.setdefault(it['n'], it)
            bases = sorted(bd.values(), key=lambda x: (x['lv'] or 999, x['n']))
            uniques = sorted(ud.values(), key=lambda x: (x['lv'] or 999, x['n']))
            sk[cat] = {'bases': bases, 'uniques': uniques}
            print(f'  {cat}: bases={len(bases)} uniques={len(uniques)}')
        out['slots'][kind] = sk

    json.dump(out, open('bases_cn.json', 'w', encoding='utf-8'), ensure_ascii=False)
    js = 'window.__POE2_BASES=' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';'
    open('bases_cn.js', 'w', encoding='utf-8').write(js)
    n_b = sum(len(c['bases']) for k in out['slots'].values() for c in k.values())
    n_u = sum(len(c['uniques']) for k in out['slots'].values() for c in k.values())
    n_g = sum(len(it['grant']) for k in out['slots'].values() for c in k.values() for it in c['bases'] + c['uniques'])
    print(f'TOTAL bases={n_b} uniques={n_u} grant-links={n_g}')

    # 未解析的 granted 锚点样本
    miss = set()
    for k in out['slots'].values():
        for c in k.values():
            for it in c['bases'] + c['uniques']:
                pass
    print('done')

if __name__ == '__main__':
    main()
