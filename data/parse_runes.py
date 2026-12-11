# -*- coding: utf-8 -*-
"""解析 poe2db 符文/灵魂核心页 (cn+us) → runes_cn.json + runes_cn.js
每个符文/灵魂核心: {s: slug, n: 中文名, en: 英文名, mods: [{p: 槽位前缀, d: [中文], de: [英文]}]}
implicitMod/enchantMod/bondedMod 全部收录 (Bonded: 标签行跳过, 槽位前缀 'Helmets: ' 剥离存储)。
供 app.js: ①导入装备笔记 {rune}/{enchant} 标记行与 Bonded: 行的骨架匹配翻译 ②装备编辑器符文面板。
"""
import io
import json
import os
import re
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw_assets')

SLOT_PREFIX_RE = re.compile(r'^(Armour|Body Armour|Martial Weapon|One Handed Weapon|Two Handed Weapon|Weapon|Wand or Staff|Helmets|Helmet|Gloves|Boots|Shields|Shield|Bows|Bow|Quivers|Quiver|Wands|Wand|Daggers|Dagger|Claws|Claw|Sceptres|Sceptre|Staves|Staff|Spears|Spear|Crossbows|Crossbow|Flails|Flail|Focus|Foci|Belts|Belt|Rings|Ring|Amulets|Amulet|Charms|Charm|Off-Hands|Off-Hand)\s*:\s*', re.I)


def clean(txt):
    txt = re.sub(r'<br\s*/?>', ' ', txt)
    txt = re.sub(r'<span[^>]*>((?:(?!</span>).)*)</span>', r'\1', txt)
    txt = re.sub(r'<[^>]+>', '', txt)
    for a, b in (('&nbsp;', ' '), ('&amp;', '&'), ('&#39;', "'"), ('&quot;', '"'), ('&mdash;', '—')):
        txt = txt.replace(a, b)
    txt = re.sub(r'\s+', ' ', txt).strip()
    return txt


def parse_page(path):
    h = open(path, encoding='utf-8').read()
    items = []
    for m in re.finditer(r'<div class="flex-grow-1 ms-2"><a class="whiteitem SoulCore" data-hover="[^"]*" href="([A-Za-z_]+)">([^<]+)</a><div>((?:(?!</div></div></div>).)*)</div></div></div>', h, re.S):
        slug, name, body = m.group(1), m.group(2).strip(), m.group(3)
        mods = []
        # body 截取会吞掉最后一个 div 的闭合标签 → 补 sentinel 保证末尾词缀可匹配
        for dm in re.finditer(r'<div class="(implicitMod|enchantMod|bondedMod)">((?:(?!</div>).)*)</div>', body + '</div></div></div></div></div>', re.S):
            cls, txt = dm.group(1), clean(dm.group(2))
            if not txt:
                continue
            if cls == 'bondedMod' and re.match(r'^(Bonded|羁绊)\s*[：:]?\s*$', txt):
                continue   # "Bonded:" 纯标签行
            if cls == 'enchantMod' and re.match(r'^(Socket-bound|插槽绑定)', txt):
                continue
            pm = SLOT_PREFIX_RE.match(txt)
            prefix, stripped = ('', txt)
            if pm:
                prefix, stripped = pm.group(1), txt[pm.end():].strip()
            if not stripped:
                continue
            mods.append({'p': prefix, 'd': [stripped], 'b': cls == 'bondedMod'})
        if mods:
            items.append({'s': slug, 'n': name, 'mods': mods})
    return items


def parse_single(path, slug):
    """解析单个物品详情页 (雕像等): implicitMod/bondedMod div 直接出现在页面里"""
    if not os.path.exists(path):
        return []
    h = open(path, encoding='utf-8').read()
    name = (re.search(r'<title>([^<]*)</title>', h).group(1)).split(' - ')[0].strip()
    mods = []
    for dm in re.finditer(r'<div class="(implicitMod|bondedMod)">((?:(?!</div>).)*)</div>', h, re.S):
        txt = clean(dm.group(2) + '</div>')
        if not txt or re.match(r'^(Bonded|羁绊)\s*[：:]?\s*$', txt):
            continue
        pm = SLOT_PREFIX_RE.match(txt)
        prefix, stripped = ('', txt)
        if pm:
            prefix, stripped = pm.group(1), txt[pm.end():].strip()
        if not stripped:
            continue
        mods.append({'p': prefix, 'd': [stripped], 'b': dm.group(1) == 'bondedMod'})
    return [{'s': slug, 'n': name, 'mods': mods}] if mods else []


IDOL_SLUGS = ['Bear_Idol', 'Boar_Idol', 'Cat_Idol', 'Fox_Idol', 'Hawk_Idol', 'Owl_Idol', 'Ox_Idol', 'Panther_Idol', 'Primate_Idol', 'Rabbit_Idol', 'Snake_Idol', 'Stag_Idol', 'Stoat_Idol', 'Wolf_Idol'] + [f'Idol_of_{n}' for n in ('Alira', 'Eeshta', 'Egrin', 'Eramir', 'Greust', 'Grold', 'Kraityn', 'Maxarius', 'Oak', 'Ralakesh', 'Silk', 'Sirrius', 'Thruldana', 'Yeena', 'The_Martyr', 'The_Pharisee', 'The_Sycophant')]


def main():
    cn = parse_page(os.path.join(RAW, 'runes_cn.html'))
    us = parse_page(os.path.join(RAW, 'runes_us.html'))
    print('cn items:', len(cn), 'us items:', len(us))
    assert len(cn) == len(us), f'中英条目数不一致 {len(cn)} vs {len(us)}'
    # 符文/插槽件: 符文页中英对齐
    n_en = 0
    for c, u in zip(cn, us):
        assert c['s'] == u['s'], f'顺序不一致 {c["s"]} vs {u["s"]}'
        c['en'] = u['n']
        if len(c['mods']) == len(u['mods']):
            for cm, um in zip(c['mods'], u['mods']):
                cm['de'] = um['d']
                n_en += 1
        else:
            # 词缀数不一致 → 保留中文, de 缺失 (英文模式回退 d)
            print(f"  mod count mismatch {c['s']}: cn {len(c['mods'])} vs us {len(u['mods'])}")
    # 雕像: cn 详情页 (中文名+中文词缀) + us Bonded_Modifiers 总表 (英文名+英文词缀, 含全部符文/雕像)
    us_by_slug = {it['s']: it for it in parse_page(os.path.join(RAW, 'bonded_us.html'))}
    n_idol = 0
    for s in IDOL_SLUGS:
        c = (parse_single(os.path.join(RAW, f'idol_{s}_cn.html'), s) or [None])[0]
        u = us_by_slug.get(s)
        if not c and not u:
            print('  idol missing both:', s)
            continue
        cm = (c or {}).get('mods') or []
        um = (u or {}).get('mods') or []
        item = {'s': s, 'n': (c or u or {}).get('n', s), 'en': (u or c or {}).get('n', s), 'mods': []}
        if cm and len(cm) == len(um):
            for a, b2 in zip(cm, um):
                a['de'] = b2['d']
            item['mods'] = cm
        elif um:
            item['mods'] = [{'p': m2['p'], 'd': m2['d'], 'de': m2['d'], 'b': m2['b']} for m2 in um]   # en-only
            if cm:
                print(f'  idol mod count mismatch {s}: cn {len(cm)} vs us {len(um)} → en fallback')
        else:
            item['mods'] = cm   # cn only
        if not c:
            item['n'] = item['en']
        cn.append(item)
        n_idol += 1
    print('idols merged:', n_idol)
    data = {'runes': list({r['s']: r for r in cn}.values())}
    json.dump(data, open(os.path.join(HERE, 'runes_cn.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    js = 'window.__POE2_RUNES=' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';'
    open(os.path.join(HERE, 'runes_cn.js'), 'w', encoding='utf-8').write(js)
    n_bonded = sum(1 for r in cn for m in r['mods'] if m['b'])
    print(f'runes: {len(data["runes"])}, mods: {sum(len(r["mods"]) for r in data["runes"])} (bonded {n_bonded}), with en: {sum(1 for r in data["runes"] for m in r["mods"] if m.get("de"))}')


if __name__ == '__main__':
    main()
