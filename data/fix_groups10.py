# -*- coding: utf-8 -*-
"""v0.9.39: 按用户官方职业页截图修正技能组归属与精魂名单.
依据 (用户 12-11 截图, 编年史官方职业页):
  A. 不属于武器技能组的宝石 -> 撤 gc (显示到 其他/spiritgen):
     - 剑: Honourbound Blade, Summon Squire (骑士升华技能)
     - 剑(精魂): 5 面军旗 + Liberator's Chariot (骑士升华战旗 buff)
     - 匕首: Assassin's Mark / Bloodstalker / Cadigan's Masterwork / Dominate /
       Dreamer's Path / Engulf in Darkness / Guillotine / Into The Shadows /
       Molten Forge / Scapegoat / Soul Extraction
     - 陷阱: Dart Traps, Shrapnel Trap
  B. 剑精魂名单 (9 颗, 不多不少): Arcane Parry, Seething Metal, Herald of Blood,
     War Banner, Overwhelming Presence, Combat Frenzy, Defiance Banner, Berserk, Dread Banner
  C. 暗影(匕首+陷阱)精魂名单 (7 颗, 不多不少): Scrap Collector, Plague Bearer,
     Ghost Dance, Grim Bargain, Trail of Caltrops, Herald of Plague, Cloak of Darkness
     (匕首与陷阱同属暗影分类, 精魂按职业给两组)
  D. 撤掉名单外精魂的 dagger (血库/盟约x3/Herald of Chayula/Kalguuran Standard/
     Keeper of the Flame/Nightmare/Pyromantic Pact)
用法: python fix_groups10.py [--write]
"""
import json, re, sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
WRITE = '--write' in sys.argv

REMOVE = {
    'sword': ['Honourbound Blade', 'Summon Squire', 'Ezomyte Standard', 'Karui Standard',
              "Liberator's Chariot", 'Maraketh Standard', 'Vaal Standard'],
    'dagger': ["Assassin's Mark", 'Bloodstalker', "Cadigan's Masterwork", 'Dominate',
               "Dreamer's Path", 'Engulf in Darkness', 'Guillotine', 'Into The Shadows',
               'Molten Forge', 'Scapegoat', 'Soul Extraction',
               # 名单外精魂, 撤 dagger (D)
               'Blood Reservoir', 'Covenant of Beidat', 'Covenant of Ghorr', "Covenant of K'Tash",
               'Herald of Chayula', 'Kalguuran Standard', 'Keeper of the Flame',
               'Nightmare', 'Pyromantic Pact'],
    'trap': ['Dart Traps', 'Shrapnel Trap'],
}
SHADOW_SPIRIT = ['Scrap Collector', 'Plague Bearer', 'Ghost Dance', 'Grim Bargain',
                 'Trail of Caltrops', 'Herald of Plague', 'Cloak of Darkness']
ADD = {
    'sword': ['Herald of Blood', 'War Banner', 'Overwhelming Presence', 'Combat Frenzy',
              'Defiance Banner', 'Berserk', 'Dread Banner'],
    'dagger': SHADOW_SPIRIT,
    'trap': SHADOW_SPIRIT,
}

gems = json.load(open('gems.json', encoding='utf-8'))
by_en = {}
for k, g in gems.items():
    by_en.setdefault(g.get('en') or g.get('n'), []).append((k, g))

def resolve(name):
    hits = by_en.get(name) or by_en.get(name.replace("'s", "'s"))
    return hits or []

n_rm = n_add = 0
missing = []
for cat, names in REMOVE.items():
    for nm in names:
        hits = resolve(nm)
        if not hits: missing.append(('rm', cat, nm)); continue
        for k, g in hits:
            gc = g.get('gc') or []
            if cat in gc:
                g['gc'] = [c for c in gc if c != cat]
                n_rm += 1
for cat, names in ADD.items():
    for nm in names:
        hits = resolve(nm)
        if not hits: missing.append(('add', cat, nm)); continue
        for k, g in hits:
            gc = g.get('gc') or []
            if cat not in gc:
                g['gc'] = gc + [cat]
                n_add += 1

print(f'撤 gc: {n_rm} 处 | 加 gc: {n_add} 处 | 未匹配: {missing or "无"}')

# ---- 校验 ----
def spirit_set(cat):
    return sorted(g.get('en') for g in gems.values()
                  if g.get('t') == 'spirit' and cat in (g.get('gc') or []))
SW_EXP = sorted(['Arcane Parry', 'Seething Metal', 'Herald of Blood', 'War Banner',
                 'Overwhelming Presence', 'Combat Frenzy', 'Defiance Banner', 'Berserk', 'Dread Banner'])
SH_EXP = sorted(SHADOW_SPIRIT)
sw, dg, tp = spirit_set('sword'), spirit_set('dagger'), spirit_set('trap')
print('sword 精魂', len(sw), '与名单一致:', sw == SW_EXP)
print('dagger 精魂', len(dg), '与名单一致:', dg == SH_EXP)
print('trap 精魂', len(tp), '与名单一致:', tp == SH_EXP)
if sw != SW_EXP: print('  sword 差异:', set(sw) ^ set(SW_EXP))
if dg != SH_EXP: print('  dagger 差异:', set(dg) ^ set(SH_EXP))

# ---- data.js gems 段同步 ----
def sync_datajs(gems):
    src = open('data.js', encoding='utf-8').read()
    m = re.search(r'gems\s*:\s*', src)
    dec = json.JSONDecoder()
    _, end = dec.raw_decode(src[m.end():])
    new_seg = json.dumps(gems, ensure_ascii=False, separators=(',', ':'))
    src = src[:m.end()] + new_seg + src[m.end() + end:]
    open('data.js', 'w', encoding='utf-8').write(src)
    return len(new_seg)

if WRITE:
    if sw != SW_EXP or dg != SH_EXP or missing:
        print('!! 校验未过, 拒绝落盘'); sys.exit(1)
    json.dump(gems, open('gems.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    n = sync_datajs(gems)
    print(f'已写入 gems.json + data.js (gems 段 {n}B)')
else:
    print('(dry-run; 加 --write 落盘)')
