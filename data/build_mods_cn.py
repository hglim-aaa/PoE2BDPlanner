# -*- coding: utf-8 -*-
"""把 poe2db ModsView JSON 归并成规划器用的中文词缀库 data/mods_cn.json (v2 层级结构).

v2: slots[槽位组][分类名] -> {families: {词缀族: {g:1前缀/2后缀/0通用, tiers:[{l,n,t}]}}}
武器按类型分 (匕首/单手剑/...), 副手分 法器/盾牌/箭袋/轻盾, 其余槽位单分类.
v3: 若 raw_assets/mods_pages_us/ 存在同分类英文页, 按行序 zip 对齐补英文:
    分类 ce(英文名), tier te(英文文本) ne(英文名)。对齐校验: 行数/生成类型/等级一致。
"""
import re
import json
import os
import glob

HERE = os.path.dirname(__file__)
PAGES = os.path.join(HERE, 'raw_assets', 'mods_pages')
PAGES_US = os.path.join(HERE, 'raw_assets', 'mods_pages_us')

CAT_KIND = {
    'Claws': 'weapon1h', 'Daggers': 'weapon1h', 'Wands': 'weapon1h',
    'One_Hand_Swords': 'weapon1h', 'One_Hand_Axes': 'weapon1h', 'One_Hand_Maces': 'weapon1h',
    'Sceptres': 'weapon1h', 'Spears': 'weapon1h', 'Flails': 'weapon1h',
    'Bows': 'weapon2h', 'Staves': 'weapon2h', 'Quarterstaves': 'weapon2h',
    'Two_Hand_Swords': 'weapon2h', 'Two_Hand_Axes': 'weapon2h', 'Two_Hand_Maces': 'weapon2h',
    'Crossbows': 'weapon2h', 'Traps': 'weapon2h', 'Talismans': 'weapon1h',
    'Amulets': 'amulet', 'Rings': 'ring', 'Belts': 'belt',
    'Quivers': 'offhand', 'Shields_str': 'offhand', 'Shields_str_dex': 'offhand',
    'Shields_str_int': 'offhand', 'Bucklers': 'offhand', 'Foci': 'offhand',
    'Ruby': 'jewel', 'Emerald': 'jewel', 'Sapphire': 'jewel', 'Diamond': 'jewel',
    'Time-Lost_Ruby': 'jewel_lost', 'Time-Lost_Emerald': 'jewel_lost',
    'Time-Lost_Sapphire': 'jewel_lost', 'Time-Lost_Diamond': 'jewel_lost',
    'Life_Flasks': 'flask_life', 'Mana_Flasks': 'flask_mana', 'Charms': 'charm',
}
for a in ('dex', 'int', 'str', 'str_dex', 'str_int', 'dex_int', 'str_dex_int'):
    CAT_KIND[f'Gloves_{a}'] = 'glove'
    CAT_KIND[f'Boots_{a}'] = 'boot'
    CAT_KIND[f'Body_Armours_{a}'] = 'body'
    CAT_KIND[f'Helmets_{a}'] = 'helm'

# 页面 → 分类中文名 (无 baseitem link 的用这里)
CAT_CN = {
    'Charms': '咒符', 'Life_Flasks': '生命药剂', 'Mana_Flasks': '魔力药剂',
    'Shields_str': '盾牌', 'Shields_str_dex': '盾牌', 'Shields_str_int': '盾牌',
}
# 同名分类页之间的槽位顺序 (武器1H 排列与游戏/编年史一致)
CAT_ORDER = {
    'weapon1h': ['匕首', '单手剑', '单手斧', '单手锤', '战矛', '权杖', '法杖', '爪类', '连枷', '魔符'],
    'weapon2h': ['双手剑', '双手斧', '双手锤', '弓类', '战弩', '节杖', '长杖', '陷阱'],
    'offhand': ['法器', '盾牌', '箭袋', '轻盾'],
    'jewel': ['宝钻', '红玉', '翡翠', '蓝玉'],
    'jewel_lost': ['失落的宝钻', '失落的红玉', '失落的翡翠', '失落的蓝玉'],
}


def clean_str(s):
    s = re.sub(r'<span class="ndash">[^<]*</span>', '–', s)
    for _ in range(4):
        s2 = re.sub(r'<span[^>]*>(.*?)</span>', r'\1', s, flags=re.S)
        if s2 == s:
            break
        s = s2
    s = re.sub(r'<[^>]+>', '', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s


def build():
    out = {'version': 3, 'source': 'poe2db.tw/cn Modifiers (ECH fetch 2026-12-01)',
           'slots': {}, 'cats_en': {}}
    for f in glob.glob(f'{PAGES}/*.mods.json'):
        cat_file = os.path.basename(f).replace('.mods.json', '')
        kind = CAT_KIND.get(cat_file)
        if not kind:
            print('skip unknown cat', cat_file)
            continue
        d = json.load(open(f, encoding='utf-8'))
        bi = d.get('baseitem') or {}
        link = bi.get('link_name', '')
        m = re.search(r'>([^<]+)</a>', link)
        cat = m.group(1) if m else CAT_CN.get(cat_file, cat_file)
        if cat_file in CAT_CN and (not m or cat_file.startswith('Shields')):
            cat = CAT_CN[cat_file]
        # 英文对照: /us/ 页面按行序 zip (行数/生成类型/等级一致才启用)
        en_rows = None
        ce = None
        fu = os.path.join(PAGES_US, os.path.basename(f))
        if os.path.exists(fu):
            du = json.load(open(fu, encoding='utf-8'))
            cn_rows = d.get('normal') or []
            us_rows = du.get('normal') or []
            if len(cn_rows) == len(us_rows) and all(
                    str(a.get('ModGenerationTypeID')) == str(b2.get('ModGenerationTypeID'))
                    and str(a.get('Level')) == str(b2.get('Level'))
                    for a, b2 in zip(cn_rows, us_rows)):
                en_rows = [(clean_str(r.get('str', '')), clean_str(r.get('Name', '')))
                           for r in us_rows]
                blu = du.get('baseitem') or {}
                mu = re.search(r'>([^<]+)</a>', blu.get('link_name', ''))
                ce = mu.group(1) if mu else None
            else:
                print('US misalign, skip en:', cat_file)
        slot = out['slots'].setdefault(kind, {})
        fams = slot.setdefault(cat, {})
        if ce:
            out['cats_en'][cat] = ce
        idx = -1
        for e in d.get('normal', []):
            idx += 1
            g = e.get('ModGenerationTypeID')
            try:
                g = int(str(g))
            except (TypeError, ValueError):
                g = 0
            try:
                lv = int(str(e.get('Level', 0)))
            except (TypeError, ValueError):
                lv = 0
            txt = clean_str(e.get('str', ''))
            if not txt:
                continue
            nm = clean_str(e.get('Name', ''))
            # 分组键 = 文本模式 (数字替换为#): 同一族里不同词条必须分开,
            # 如 WeaponDamageTypePrefix 下 纯法术物理/物理法术/火焰/冰霜/闪电/混沌 inc 各是独立词条
            pattern = re.sub(r'\d+(?:\.\d+)?', '#', txt)
            famd = fams.setdefault(pattern, {'g': g, 'tiers': []})
            if famd['g'] != g and famd['g'] == 0:
                famd['g'] = g
            if not any(t['t'] == txt for t in famd['tiers']):
                tier = {'l': lv, 'n': nm, 't': txt}
                if en_rows is not None and idx < len(en_rows):
                    te, ne = en_rows[idx]
                    if te:
                        tier['te'] = te
                    if ne:
                        tier['ne'] = ne
                famd['tiers'].append(tier)
    # 排序 + 分类排序
    for kind, cats in out['slots'].items():
        for cat, fams in cats.items():
            for fam, fd in fams.items():
                fd['tiers'].sort(key=lambda t: (t['l'], t['t']))
        ordered = {}
        for cname in CAT_ORDER.get(kind, []):
            if cname in cats:
                ordered[cname] = cats.pop(cname)
        for cname in sorted(cats):   # 剩余的按名排 (手套/头盔/咒符等单分类)
            ordered[cname] = cats[cname]
        out['slots'][kind] = ordered
    dst = os.path.join(HERE, '..', 'data', 'mods_cn.json')
    json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False)
    n_cat = sum(len(c) for c in out['slots'].values())
    n_fam = sum(len(f) for c in out['slots'].values() for f in c.values())
    n_tier = sum(len(fd['tiers']) for c in out['slots'].values() for f in c.values() for fd in f.values())
    size = os.path.getsize(dst)
    print(f'saved {dst}: {len(out["slots"])} kinds, {n_cat} cats, {n_fam} families, {n_tier} tiers, {size/1024:.0f}KB')
    for kind, cats in out['slots'].items():
        t = sum(len(fd['tiers']) for f in cats.values() for fd in f.values())
        print(f'  {kind:11s} cats={len(cats)} fams={sum(len(f) for f in cats.values()):4d} tiers={t:4d} [{"/".join(cats)}]')


if __name__ == '__main__':
    build()
