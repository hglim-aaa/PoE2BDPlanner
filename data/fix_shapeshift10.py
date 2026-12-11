# -*- coding: utf-8 -*-
"""v0.9.38 修复包 2: 原始/变形归组 + 精魂类型修正 (依据编年史职业页截图核对):
1. 原始(primal)/变形(shapeshift) 同组: 15 颗 shapeshift → primal; 5 颗误入变形
   (走火入魔/熔岩冲击/狼爪撕裂/重殴/龙爪撕裂, 官方标签无"原始") → 撤销 gc
   (主动技能选择器空分类将不再显示, 变形 chip 消失, 只留 原始)
2. 精魂类型修正 (编年史决斗者/暗影精魂页): Arcane Parry/Seething Metal/Scrap Collector/
   Grim Bargain/Cloak of Darkness  t=active → spirit
3. Slicing Winds 补 gt=3 (编年史 T3 行)
保留: 译名 (熔岩冲击/走火入魔 为官方 1.0 改名), support sc 分类
用法: python fix_shapeshift10.py [--write]
"""
import json, sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
WRITE = '--write' in sys.argv

gems = json.load(open('gems.json', encoding='utf-8'))

def K(tail):
    for k in gems:
        if k.endswith(tail): return k
    return None

# ---- 1) gc 归组修复 ----
to_primal_tails = ['SkillGemBearFuryOfTheMountain','SkillGemLunarAssault','SkillGemOilBarrage',
    'SkillGemWingBlast','SkillGemWolfArcticHowl','SkillGemWolfCrossSlash','SkillGemWolfLunarBlessing',
    'SkillGemWyvernDevour','SkillGemWyvernFlameBreath','SkillGemBearRampage','SkillGemFerociousRoar',
    'SkillGemFuriousSlam','SkillGemRollingMagma','SkillGemWalkingCalamity','SkillGemWolfPounce']
to_none_tails = ['SkillGemAscendancyDemonForm','SkillGemWolfShred','SkillGemBearMaul',
    'SkillGemMoltenCrash','SkillGemRend']

n1 = n2 = 0
for tail in to_primal_tails:
    k = K(tail)
    if k and 'shapeshift' in (gems[k].get('gc') or []):
        gems[k]['gc'] = ['primal']; n1 += 1
for tail in to_none_tails:
    k = K(tail)
    if k and 'shapeshift' in (gems[k].get('gc') or []):
        gems[k].pop('gc', None); n2 += 1
print(f'gc: {n1} 颗 → primal, {n2} 颗撤销分类')

# ---- 2) 精魂类型修正 ----
spirit_tails = ['SkillGemArcaneParry','SkillGemSeethingMetal','SkillGemScrapCollector',
    'SkillGemGrimBargain','SkillGemCloakofDarkness']
n3 = 0
for tail in spirit_tails:
    k = K(tail)
    if k and gems[k].get('t') != 'spirit':
        gems[k]['t'] = 'spirit'; n3 += 1
print(f't: {n3} 颗 active → spirit')

# ---- 3) Slicing Winds tier ----
k = K('SkillGemSlicingWinds')
if k and not gems[k].get('gt'):
    gems[k]['gt'] = '3'; print('Slicing Winds gt=3 补齐')

if WRITE:
    json.dump(gems, open('gems.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    # data.js gems 段同步
    import re
    src = open('data.js', encoding='utf-8').read()
    m = re.search(r'gems\s*:\s*', src)
    dec = json.JSONDecoder()
    _, end = dec.raw_decode(src[m.end():])
    src = src[:m.end()] + json.dumps(gems, ensure_ascii=False, separators=(',', ':')) + src[m.end() + end:]
    open('data.js', 'w', encoding='utf-8').write(src)
    print('已写入 gems.json + data.js')
else:
    print('(dry-run; 加 --write 落盘)')
