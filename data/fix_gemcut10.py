# -*- coding: utf-8 -*-
"""v0.9.9: 以用户提供的 1.0 游戏内宝石切割截图(16张: 8武器全表 + 8武器精魂表)为权威,
重建 gems.json 的 t/gc/gt。表外主动宝石 gc 清空 -> 归「其他(装备/升华)」。
用法: python fix_gemcut10.py   (会先备份 gems.json -> gems.json.bak)"""
import json, shutil, io, sys
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

# ---------- 精魂表 (官方精魂页签, 名=游戏内名) ----------
SPIRIT = {}
def sp(tier, ws, *names):
    for n in names: SPIRIT[n] = (tier, ws)
sp(4,  ['occult'], '饕餮飨宴', '饕餮虫群', '凋零姿态', '康复')
sp(8,  ['occult'], '诅咒光环', '召唤生物死亡时施放', '屏障咒言')
sp(14, ['occult'], '暴击时施放', '替代牺牲')
sp(4,  ['bow'], '瘟疫使者', '风舞者', '闪电之捷')
sp(8,  ['bow'], '荒芜之捷', '战斗狂怒', '幻影射手')
sp(14, ['bow'], '炼金师的恩典', '恐喙鸟坐骑')
sp(4,  ['mace'], '钢铁看守', '岩浆屏障', '装甲回收', '灰烬之捷')
sp(8,  ['mace'], '紧急时刻', '压迫气场')
sp(14, ['mace'], '盛怒', '恐怖战旗')
sp(4,  ['elemental'], '极地装甲', '魔力残片', '愤怒狂灵', '康复')
sp(8,  ['elemental'], '闪现', '汲取元素', '元素祈求', '屏障咒言')
sp(14, ['elemental'], '大法师', '元素异常状态时施放', '元素汇流')
sp(4,  ['spear'], '赤血之捷', '风舞者', '闪电之捷')
sp(8,  ['spear'], '铁蒺藜之路', '战斗狂怒', '幻影射手')
sp(14, ['spear'], '恐喙鸟坐骑', '三位一体')
sp(4,  ['crossbow'], '持久鏖战', '战旗', '闪电之捷')
sp(8,  ['crossbow'], '抗争战旗', '碎片回收', '压迫气场')
sp(14, ['crossbow'], '恐怖战旗', '能量球调节')
sp(4,  ['quarterstaff'], '幽灵舞步', '寒冰之捷', '闪电之捷')
sp(8,  ['quarterstaff'], '徘徊幻影', '元素祈求', '屏障咒言')
sp(14, ['quarterstaff'], '躲闪时施放', '收割祈求', '能量球调节')
sp(4,  ['primal'], '荆刺之缚', '凶蛮怒火', '灰烬之捷', '寒冰之捷')
sp(8,  ['primal'], '树肤术', '狼群', '紧急时刻', '压迫气场')
sp(14, ['primal'], '永恒狂怒', '野性祈求', '三位一体')  # 游戏名「野性召唤」= poedb「野性祈求」

# ---------- 主动全表 (8武器全页签去掉精魂成员后的主动部分) ----------
FULL = {}
def ac(tier, ws, *names):
    for n in names:
        if n in SPIRIT: raise SystemExit(f'{n} 同时在精魂表和主动表')
        FULL[n] = (tier, ws)
ac(1, ['occult'], '瘟疫', '魔侍神射手', '尸术矢')
ac(3, ['occult'], '画地为牢', '衰弱', '精华吸取', '魔侍焚焰使')
ac(5, ['occult'], '尖刺风暴', '苦痛奉献', '魔卫复苏', '魔侍冰霜法师')
ac(7, ['occult'], '束缚灵体', '爆灵术', '不敬之礼', '脆弱')
ac(9, ['occult'], '黑暗塑像', '绝望', '魔侍掠夺者')
ac(11, ['occult'], '装甲奉献', '魔蛊爆炸', '魔侍风暴法师')
ac(13, ['occult'], '魔侍蛮兵', '魔侍祭司', '灵之奉献')
ac(1, ['bow'], '逃脱射击', '闪电箭矢', '引雷针', '毒爆箭')
ac(3, ['bow'], '冻结齐射', '狙击', '唤雷箭')
ac(5, ['bow'], '电殛箭', '冰尖箭矢', '剧毒增生', '弹幕')
ac(7, ['bow'], '瓦斯之箭', '狙击印记', '流电印记', '冰冻印记')
ac(9, ['bow'], '爆破箭', '冰霜射击', '箭雨')
ac(11, ['bow'], '连环震击箭', '龙卷射击')
ac(13, ['bow'], '磁性齐射', '螺旋齐射', '毒性领域')
ac(1, ['mace'], '七伤破', '震地', '轰动猛击')
ac(3, ['mace'], '摧甲重击', '炽焰战吼', '重盾冲锋', '震波图腾')
ac(5, ['mace'], '熔岩爆裂', '完美一击', '共振护盾')
ac(7, ['mace'], '碎地重击', '跃击', '盾墙', '火山裂缝')
ac(9, ['mace'], '锻造之锤', '坚韧战吼', '大地震击')
ac(11, ['mace'], '震地战吼', '奔踏', '蓄威神锤')
ac(13, ['mace'], '先祖战吼', '先祖战士图腾', '诸天之锤')
ac(1, ['elemental'], '烈焰之墙', '寒霜爆', '冰霜新星', '电球')
ac(3, ['elemental'], '火球', '冰霜飞镖', '活动炸弹', '风暴漩涡')
ac(5, ['elemental'], '电弧', '灰烬连射', '寒冰弹', '激变')
ac(7, ['elemental'], '元素要害', '魔力风暴', '时空锁链')
ac(9, ['elemental'], '冰墙', '烧毁', '闪电传送')
ac(11, ['elemental'], '天雷之珠', '彗星落', '烈炎风暴')
ac(13, ['elemental'], '凛冬之眼', '烈焰爆破', '闪电通道')
ac(1, ['spear'], '爆破战矛', '旋龙', '回旋挥斩')
ac(3, ['spear'], '终结弱者', '刺骨寒冰', '闪电战矛', '斜掠')
ac(5, ['spear'], '极速进攻', '枪林矛阵', '岚舞长枪', '弹幕')
ac(7, ['spear'], '猎血寻腥', '冰川长枪', '驯服野兽')
ac(9, ['spear'], '血犬印记', '原始打击', '雷鸣飞跃')
ac(11, ['spear'], '元素碎裂', '旋风投枪')
ac(13, ['spear'], '日耀之矛', '腾蛇之怒')
ac(1, ['crossbow'], '贯甲弹药', '高爆榴弹', '碎裂弹药', '永冻弩箭')
ac(3, ['crossbow'], '闪光榴弹', '高速弹药', '燃烧射击')
ac(5, ['crossbow'], '电光散射', '冰屑', '快速射击', '瓦斯榴弹')
ac(7, ['crossbow'], '火力弩炮', '爆炸射击', '冰川弩箭', '电涌榴弹')
ac(9, ['crossbow'], '黏油榴弹', '攻城炮台', '轰雷弩箭')
ac(11, ['crossbow'], '紧急装填', '冰雹弹药', '迫击大炮', '震爆弹药')
ac(13, ['crossbow'], '集束榴弹', '离子轰击', '摧城倾泻')
ac(1, ['quarterstaff'], '霹雳闪', '冰凌座', '冰川之刺', '终结掌')
ac(3, ['quarterstaff'], '惊风掌', '风雷钟', '迅风爆')
ac(5, ['quarterstaff'], '幽寒打', '风暴乱舞', '跳跃撞击')
ac(7, ['quarterstaff'], '汲能击', '移风岚', '寒霜浪涌', '冰冻印记')
ac(9, ['quarterstaff'], '充能杖', '夏乌拉之手', '毁灭之兆')
ac(11, ['quarterstaff'], '冰裂掌', '旋风击')
ac(13, ['quarterstaff'], '闪现打击', '聚风雨')
ac(1, ['primal'], '狂怒猛击', '月痕突袭', '火山')
ac(3, ['primal'], '熔岩奔涌', '烈风吹袭', '巨狼猛扑', '震波图腾')
ac(5, ['primal'], '山岳之怒', '雷霆风暴', '极地战嚎', '吞噬')
ac(7, ['primal'], '凶蛮咆哮', '法术图腾', '双爪劈击')
ac(9, ['primal'], '黏油炮弹')
ac(11, ['primal'], '横冲直撞', '龙卷旋风')
ac(13, ['primal'], '灾厄行者', '月神赐福', '龙炎吐息')

# ---------- 应用 ----------
shutil.copy('gems.json', 'gems.json.bak')
gems = json.load(open('gems.json', encoding='utf-8'))
by_name = {}
for k, g in gems.items():
    by_name.setdefault(g.get('n', ''), []).append((k, g))

missing = {n for n in SPIRIT} | {n for n in FULL}
found_names = set()
nchg = 0
for name, (tier, ws) in SPIRIT.items():
    hits = by_name.get(name)
    if not hits:
        print(f'!! 精魂表未找到: {name}')
        continue
    found_names.add(name)
    for k, g in hits:
        g['t'] = 'spirit'; g['gc'] = ws; g['gt'] = tier
        nchg += 1
for name, (tier, ws) in FULL.items():
    hits = by_name.get(name)
    if not hits:
        print(f'!! 主动表未找到: {name}')
        continue
    found_names.add(name)
    for k, g in hits:
        g['t'] = 'active'; g['gc'] = ws; g['gt'] = tier
        nchg += 1

# 清 gc: 不在表内的宝石不得占据武器面板 (升华/装备/1.0未收录)
cleared = []
for k, g in gems.items():
    if g.get('t') == 'support':  # 辅助宝石无武器分组
        g.pop('gc', None); continue
    if g.get('t') == 'active' and g['n'] not in FULL:
        if g.get('gc'): cleared.append((g['n'], g['gc']))
        g.pop('gc', None)
    elif g.get('t') == 'spirit' and g['n'] not in SPIRIT:
        if g.get('gc'): cleared.append((g['n'], g['gc']))
        g.pop('gc', None)

json.dump(gems, open('gems.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f'赋值 {nchg} 条, 清 gc {len(cleared)} 条, 表内宝石 {len(found_names)}/{len(missing)}')
print('清 gc 明细:', [(n, w) for n, w in cleared][:40])
json.dump({n: {'tier': v[0], 'ws': v[1]} for n, v in {**SPIRIT, **FULL}.items()},
          open('gemcut10_table.json', 'w', encoding='utf-8'), ensure_ascii=False)
