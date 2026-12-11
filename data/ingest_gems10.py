# -*- coding: utf-8 -*-
"""1.0 Conquerors of Wraeclast 新宝石入库 (v0.9.31):
解析 raw_assets/gems10/*.cn|us.html → gems.json + gem_desc + 图标 + gems_icons.js + data.js gems 段.
分类: sword/dagger/trap (US 详情页武器关键词 + 职业区块), 精魂=手工保守清单.
用法: python ingest_gems10.py [--write]"""
import json, os, re, sys, io, shutil

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
WRITE = '--write' in sys.argv

try:
    from opencc import OpenCC
    T2S = OpenCC('t2s').convert
except Exception:
    T2S = lambda s: s

LIST = json.load(open('raw_assets/gems10_new_list.json', encoding='utf-8'))
OUT = os.path.join(HERE, 'raw_assets', 'gems10')
TIER_LV = {"1": 1, "3": 6, "5": 14, "7": 22, "9": 31, "11": 41, "13": 52, "4": 4, "8": 8, "14": 14}

# 决斗者/暗影区块顺序 (Conquerors 页第一段不重复序列)
DUELIST_SLUGS = ['Bloodied_Blade', 'Sand_Scour', 'Engage', 'Charged_Slash', 'Earthrend', 'Haemorrhage', 'Intimidate',
                 'Slicing_Winds', 'Blade_Plunge', 'Rending_Dash', 'Perforate', 'Cyclone', 'Echoing_Strikes',
                 'Blade_Conduit', 'Worldcutter', 'Rain_of_Steel', 'Arcane_Parry', 'Seething_Metal', 'Summon_Squire',
                 'Liberators_Chariot', 'Honourbound_Blade', 'Maraketh_Standard', 'Karui_Standard', 'Vaal_Standard', 'Ezomyte_Standard']
# 精魂保守清单 (旗帜/Banner/常驻召唤/契约/先驱; 编年史补录精魂信息后再核)
SPIRIT_SLUGS = {'Maraketh_Standard', 'Karui_Standard', 'Vaal_Standard', 'Ezomyte_Standard', 'Kalguuran_Standard',
                'Liberators_Chariot', 'Demon_Magus', 'Summon_Infernal_Hound', 'Pyromantic_Pact',
                'Covenant_of_Ghorr', 'Covenant_of_Beidat', 'Covenant_of_KTash',
                'Herald_of_Chayula', 'Keeper_of_the_Flame', 'Blood_Reservoir', 'Nightmare'}
TRAP_EXTRA = {'Dart_Traps'}

TAG_MAP = {'Str': 'strength', 'Dex': 'dexterity', 'Int': 'intelligence'}


def strip_tags(s):
    s = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', s, flags=re.S)
    s = re.sub(r'<br\s*/?>', '\n', s)
    s = re.sub(r'</(div|p|tr|li|h\d)>', '\n', s)
    s = re.sub(r'<[^>]+>', '', s)
    return s.replace('&nbsp;', ' ').replace('&amp;', '&').replace('&#39;', "'").replace('&quot;', '"')


def parse_detail(path):
    html = open(path, encoding='utf-8').read()
    m = re.search(r'<div class="itemHeader.*?<div class="content">(.*?)(?:<div class="(?:gemDesc|footer)|</div>\s*<div class="gem)', html, re.S)
    if not m:
        m = re.search(r'<div class="itemHeader.*?<div class="content">(.*?)</div>\s*</div>', html, re.S)
    if not m:
        return None
    seg = m.group(0)
    header = seg[:seg.find('<div class="content">')]
    nm = re.search(r'<div class="itemName">\s*<span class="lc">(.*?)</span>', header, re.S)
    ic = re.search(r'(?:gemSkill" src|class="gemSkill")\s*src="([^"]+)"', header)
    tl = re.search(r'class="itemName typeLine">\s*<span class="lc">(.*?)</span>', header, re.S)
    text = strip_tags(seg)
    tier = None
    tm = re.search(r'\bTier:\s*\n?(\d+)', text)
    if tm: tier = int(tm.group(1))
    attrs = set(kw for kw in ('Str', 'Dex', 'Int') if re.search(r'\b' + kw + r'\b', text))
    kws = [strip_tags(k).strip() for k in re.findall(r'KeywordPopups[^>]*>([^<]+)</span>', seg)]
    desc = '\n'.join(l.strip() for l in text.split('\n') if l.strip())
    return {'name': strip_tags(nm.group(1)).strip() if nm else '',
            'typeline': strip_tags(tl.group(1)).strip() if tl else '',
            'tier': tier, 'attrs': sorted(attrs), 'kws': kws,
            'icon': ic.group(1) if ic else '', 'desc': desc}


def main():
    gems = json.load(open('gems.json', encoding='utf-8'))
    gem_desc = json.load(open('gem_desc.json', encoding='utf-8'))
    norm = lambda s: re.sub(r'[^a-z0-9]', '', s.lower())
    en_by_norm = {norm(g.get('en') or ''): k for k, g in gems.items() if g.get('en')}

    new, skipped, icon_jobs = {}, [], []
    for it in LIST:
        slug = it['slug']
        cn = parse_detail(os.path.join(OUT, f'{slug}.cn.html'))
        us = parse_detail(os.path.join(OUT, f'{slug}.us.html'))
        if not cn or not us:
            skipped.append((slug, '缺页面')); continue
        en = us['name'] or slug.replace('_', ' ')
        # 撞车: 已有同英文名宝石 → 跳过 (数据已在)
        hit = en_by_norm.get(norm(en))
        if hit:
            skipped.append((slug, f'已存在 {hit}')); continue
        typeline = us['typeline'] or cn['typeline']
        tl_l = typeline.lower()
        kind = 'support' if 'support' in tl_l else ('spirit' if (slug in SPIRIT_SLUGS or 'banner' in tl_l) else 'active')
        # 武器分类
        kw_s = ' '.join(us['kws']) + ' ' + typeline
        if slug in TRAP_EXTRA or re.search(r'\bTrap\b', kw_s): gc = ['trap']
        elif re.search(r'One Hand Sword|Two Hand Sword', kw_s): gc = ['sword']
        elif re.search(r'\bDagger\b', kw_s): gc = ['dagger']
        elif slug in DUELIST_SLUGS: gc = ['sword']
        else: gc = ['dagger']   # 暗影区默认
        if kind == 'support': gc = []
        # 颜色
        attrs = set(TAG_MAP[a] for a in us['attrs'])
        c = 'r' if attrs == {'strength'} else 'g' if attrs == {'dexterity'} else 'b' if attrs == {'intelligence'} else 'w'
        # tags (武器名标签不入 tags, 走 gc 分类)
        WEAPON_TAGS = {'one hand sword', 'two hand sword', 'dagger', 'trap', 'bow', 'crossbow', 'mace', 'quarterstaff', 'spear', 'staff', 'flail'}
        tags = []
        for k in us['kws'] + ([typeline] if typeline else []):
            t = TAG_MAP.get(k, k.lower())
            if t and t not in tags and len(t) > 1 and t not in WEAPON_TAGS: tags.append(t)
        if kind in ('active', 'spirit') and 'grants_active_skill' not in tags: tags.insert(0, 'grants_active_skill')
        if kind == 'support' and 'support' not in tags: tags.insert(0, 'support')
        # 中文名 (繁→简; 未翻译则用英文)
        cn_name = cn['name'] or us['name']
        has_cjk = re.search(r'[\u4e00-\u9fff]', cn_name)
        n = T2S(cn_name) if has_cjk else en
        ntw = cn_name if has_cjk else ''
        gt = str(us['tier']) if us['tier'] is not None else ''
        gl = str(TIER_LV.get(gt, ''))
        base = 'SupportGem' if kind == 'support' else 'SkillGem'
        key = f'Metadata/Items/Gem/{base}{slug.replace("_", "")}'
        # 图标: cn 页 CDN 直链优先
        icon_url = cn['icon'] or us['icon']
        if icon_url: icon_jobs.append((key.rsplit('/', 1)[-1], icon_url))
        new[key] = {'n': n, 'en': en, 't': kind, 'sup': [], 'tags': tags, 'c': c,
                    'gt': gt, 'gl': gl, 'ntw': ntw}
        if gc: new[key]['gc'] = gc
        gem_desc[key] = {'d': cn['desc']}
    print(f'新增 {len(new)}, 跳过 {len(skipped)}, 图标 {len(icon_jobs)}')
    for s, why in skipped: print('  跳过:', s, '|', why)
    from collections import Counter
    print('类型分布:', dict(Counter(v['t'] for v in new.values())))
    print('分类分布:', dict(Counter(tuple(v.get('gc', ['(辅助)'])) for v in new.values())))
    if not WRITE:
        for k, v in list(new.items())[:8]:
            print('样例:', k, json.dumps(v, ensure_ascii=False)[:220])
        print('[dry-run] 未写入; 加 --write 落盘')
        return
    # ---- 落盘 ----
    shutil.copy('gems.json', 'gems.json.pre_conquerors')
    gems.update(new)
    json.dump(gems, open('gems.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump(gem_desc, open('gem_desc.json', 'w', encoding='utf-8'), ensure_ascii=False)
    open('gem_desc.js', 'w', encoding='utf-8').write(
        '/* 辅助宝石效果描述 (自动生成于 fetch_gem_desc.py) — file:// JSONP 兜底 */\nwindow.__POE2_GEM_DESC = ' +
        json.dumps(gem_desc, ensure_ascii=False) + ';\n')
    # 图标清单
    import glob as _g
    names = set(os.path.basename(p) for p in _g.glob(os.path.join('..', 'assets', 'gems', '*.webp')))
    names |= {f + '.webp' for f, _ in icon_jobs}
    open('gems_icons.js', 'w', encoding='utf-8').write(
        '/* 生成的宝石图标清单 (编年史图标, ech_fetch.py 产物); 缺失图标的宝石渲染暗色底托 */\nwindow.__POE2_GEM_ICONS = new Set(' +
        json.dumps(sorted(names)) + ');\n')
    json.dump(icon_jobs, open('raw_assets/gems10_icon_jobs.json', 'w', encoding='utf-8'))
    # data.js gems 段同步
    s = open('data.js', encoding='utf-8').read()
    m = re.search(r'  gems: \{.*?\},\n  ids: ', s, re.S)
    if m:
        seg_new = '  gems: ' + json.dumps(gems, ensure_ascii=False, separators=(',', ':')) + ',\n  ids: '
        s = s[:m.start()] + seg_new + s[m.end():]
        open('data.js', 'w', encoding='utf-8').write(s)
        print('data.js gems 段已同步')
    print(f'写入完成: gems.json {len(gems)} 条 (新增 {len(new)}), 图标待下载 {len(icon_jobs)} (见 gems10_icon_jobs.json)')

if __name__ == '__main__':
    main()
