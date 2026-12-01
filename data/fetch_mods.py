# -*- coding: utf-8 -*-
"""抓取 poe2db 全部装备词缀分类页, 提取内嵌 ModsView JSON, 生成结构化中文词缀库."""
import re
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from ech_fetch import EchFetcher

OUT = os.path.join(os.path.dirname(__file__), 'raw_assets', 'mods_pages')
os.makedirs(OUT, exist_ok=True)

CATS = [
    'Claws', 'Daggers', 'Wands', 'One_Hand_Swords', 'One_Hand_Axes', 'One_Hand_Maces',
    'Sceptres', 'Spears', 'Flails', 'Bows', 'Staves', 'Two_Hand_Swords', 'Two_Hand_Axes',
    'Two_Hand_Maces', 'Quarterstaves', 'Crossbows', 'Traps', 'Talismans',
    'Amulets', 'Rings', 'Belts',
    'Gloves_str', 'Gloves_dex', 'Gloves_int', 'Gloves_str_dex', 'Gloves_str_int', 'Gloves_dex_int',
    'Boots_str', 'Boots_dex', 'Boots_int', 'Boots_str_dex', 'Boots_str_int', 'Boots_dex_int',
    'Body_Armours_str', 'Body_Armours_dex', 'Body_Armours_int', 'Body_Armours_str_dex',
    'Body_Armours_str_int', 'Body_Armours_dex_int', 'Body_Armours_str_dex_int',
    'Helmets_str', 'Helmets_dex', 'Helmets_int', 'Helmets_str_dex', 'Helmets_str_int', 'Helmets_dex_int',
    'Quivers', 'Shields_str', 'Shields_str_dex', 'Shields_str_int', 'Bucklers', 'Foci',
    'Ruby', 'Emerald', 'Sapphire', 'Diamond',
    'Time-Lost_Ruby', 'Time-Lost_Emerald', 'Time-Lost_Sapphire', 'Time-Lost_Diamond',
    'Life_Flasks', 'Mana_Flasks', 'Charms',
]


def extract_modsview(html):
    i = html.find('new ModsView(')
    if i < 0:
        return None
    j = html.find('(', i)
    depth = 0
    k = j
    instr = False
    esc = False
    while k < len(html):
        c = html[k]
        if instr:
            if esc:
                esc = False
            elif c == '\\':
                esc = True
            elif c == '"':
                instr = False
        else:
            if c == '"':
                instr = True
            elif c == '(':
                depth += 1
            elif c == ')':
                depth -= 1
                if depth == 0:
                    break
        k += 1
    return json.loads(html[j + 1:k])


if __name__ == '__main__':
    missing = [c for c in CATS if not os.path.exists(f'{OUT}/{c}.mods.json')]
    print('to fetch:', len(missing), '/', len(CATS))
    if missing:
        with EchFetcher() as f:
            urls = [f'https://poe2db.tw/cn/{c}' for c in missing]
            res = f.get_many(urls, timeout=40000, concur=8)
        for c in missing:
            b = res.get(f'https://poe2db.tw/cn/{c}')
            if not b:
                print('FAIL page', c)
                continue
            d = extract_modsview(b.decode('utf-8', 'ignore'))
            if not d:
                print('NO ModsView', c)
                continue
            json.dump(d, open(f'{OUT}/{c}.mods.json', 'w', encoding='utf-8'),
                      ensure_ascii=False)
    ok = sum(1 for c in CATS if os.path.exists(f'{OUT}/{c}.mods.json'))
    print('done:', ok, '/', len(CATS))
