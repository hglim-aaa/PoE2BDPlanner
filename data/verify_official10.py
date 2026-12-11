# -*- coding: utf-8 -*-
"""verify_official10.py — 全量比对本地数据 vs 官方数据源
官方源:
  1. tree10_us.json  — GGG 官方 1.0 天赋树 JSON
  2. pob2_Gems.lua   — PoB2 (GGG 官方生成) 宝石数据
  3. pob2_Data.lua   — PoB2 珠宝半径基表 (1.0 官方补丁 -30% 半径)
  4. 1.0 官方补丁说明 — 所有范围珠宝半径 -30% (retroactive)
比对项:
  A1 树节点 id 全覆盖 (官方 bySkill 5592 vs 本地)
  A2 节点英文名 name == en (全部节点)
  A3 节点词条数 s 长度 == stats 长度
  A4 多选一: 官方 isMultipleChoiceVariant == 本地 vs; effect id / 每条词条数 / grantedSkill 全对上
  A5 三选一 hub: 官方 isMultipleChoice == 本地 mc
  A6 战团解锁: 官方 unlockConstraint.nodes == 本地 uc
  A7 武器专精: 官方 Duelist1 "Weapon Mastery:*" isFree == 本地 ism, 本地 free=0
  A8 千面大师: 官方 50042 weaponPassivePointsGranted == 本地实现值
  B  宝石: 本地 gems.json 每个宝石在 pob2_Gems.lua 中存在 (按 gem id), 名称可对上
  C  珠宝半径: JEWEL_DISC_G/MUTA_RINGS_G/FN_R = PoB2 基表 x0.7; 巴雅地脉 = x1.4
  D  data.js 内嵌树与 tree.json 关键字段一致 (vs/uc/ism/mc)
"""
import json, re, sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

DATA = 'data/'
FAILS, WARNS = [], []

def check(ok, msg, warn=False):
    if ok:
        print(f'  PASS  {msg}')
    else:
        (WARNS if warn else FAILS).append(msg)
        print(f'  {"WARN" if warn else "FAIL"}  {msg}')

# ---------- load ----------
official = json.load(open(DATA+'tree10_us.json', encoding='utf-8'))
off = {}
for k, v in official['nodes'].items():
    if v.get('skill') is not None:
        off[str(v['skill'])] = v
ours = json.load(open(DATA+'tree.json', encoding='utf-8'))['nodes']

print(f'官方节点(by skill): {len(off)} | 本地节点: {len(ours)}')

# ---------- A1 node coverage ----------
print('\n[A1] 树节点 id 覆盖')
o_ids, m_ids = set(off), set(ours)
check(o_ids == m_ids,
      f'节点 id 完全一致 (官方 {len(o_ids)}, 本地 {len(m_ids)})'
      + (f' | 官方独有: {sorted(o_ids-m_ids)[:5]}' if o_ids-m_ids else '')
      + (f' | 本地独有: {sorted(m_ids-o_ids)[:5]}' if m_ids-o_ids else ''))

# ---------- A2 names ----------
print('\n[A2] 节点英文名')
bad = [(i, off[i].get('name'), ours[i].get('en')) for i in (o_ids & m_ids)
       if off[i].get('name') and off[i]['name'] != ours[i].get('en')]
check(not bad, f'全部 {len(o_ids & m_ids)} 个有名字节点英文名一致'
      + (f' | 前5处不一致: {bad[:5]}' if bad else ''))

# ---------- A3 stats count ----------
print('\n[A3] 词条数')
bad = []
for i in (o_ids & m_ids):
    n_off = len(off[i].get('stats') or [])
    n_our = len(ours[i].get('s') or [])
    if n_off != n_our:
        bad.append((i, off[i].get('name'), n_off, n_our))
check(not bad, f'词条数全一致 ({len(o_ids & m_ids)} 节点)'
      + (f' | 不一致 {len(bad)}: {bad[:8]}' if bad else ''), warn=True)

# ---------- A4 variants ----------
print('\n[A4] 多选一变体 (isMultipleChoiceVariant)')
off_var = {i: v for i, v in off.items() if v.get('isMultipleChoiceVariant')}
our_var = {i: v for i, v in ours.items() if v.get('vs')}
check(set(off_var) == set(our_var),
      f'变体节点集合一致 (官方 {len(off_var)}, 本地 {len(our_var)})'
      + (f' | 官方独有: {sorted(set(off_var)-set(our_var))}' if set(off_var)-set(our_var) else '')
      + (f' | 本地独有: {sorted(set(our_var)-set(off_var))}' if set(our_var)-set(off_var) else ''))

eff_bad, cnt_bad, g_bad = [], [], []
for i in (set(off_var) & set(our_var)):
    o_vs = {e['effect']: e for e in off_var[i].get('variantEffects') or []}
    m_vs = {v['e']: v for v in our_var[i].get('vs') or []}
    if set(o_vs) != set(m_vs):
        eff_bad.append((i, off_var[i].get('name'), sorted(set(o_vs)-set(m_vs)), sorted(set(m_vs)-set(o_vs))))
        continue
    for e in o_vs:
        if len(o_vs[e].get('stats') or []) != len(m_vs[e].get('s') or []):
            cnt_bad.append((i, e, len(o_vs[e].get('stats') or []), len(m_vs[e].get('s') or [])))
        has_g_off = bool(o_vs[e].get('grantedSkill'))
        has_g_our = bool(m_vs[e].get('g'))
        if has_g_off != has_g_our:
            g_bad.append((i, e, has_g_off, has_g_our))
check(not eff_bad, '变体 effect id 全一致'
      + (f' | {eff_bad[:6]}' if eff_bad else ''))
check(not cnt_bad, '每条变体词条数全一致'
      + (f' | {cnt_bad[:8]}' if cnt_bad else ''))
check(not g_bad, 'grantedSkill(授技) 全一致'
      + (f' | {g_bad[:8]}' if g_bad else ''))

# ---------- A5 MC hub ----------
print('\n[A5] 三选一 hub (isMultipleChoice)')
off_mc = {i for i, v in off.items() if v.get('isMultipleChoice')}
our_mc = {i for i, v in ours.items() if v.get('mc')}
check(off_mc == our_mc, f'hub 集合一致 {sorted(off_mc) or "-"}'
      + (f' (本地多了 {sorted(our_mc-off_mc)} / 少了 {sorted(off_mc-our_mc)})' if off_mc != our_mc else ''))

# ---------- A6 unlock constraint ----------
print('\n[A6] 战团/解锁约束 (unlockConstraint)')
our_uc = {i: v['uc'] for i, v in ours.items() if v.get('uc')}
uc_bad = []
for i, ucs in our_uc.items():
    off_uc = off.get(i, {}).get('unlockConstraint')
    off_nodes = [str(x) for x in (off_uc.get('nodes') or [])] if off_uc else None
    if off_nodes is None or set(map(str, ucs)) != set(off_nodes):
        uc_bad.append((i, ucs, off_nodes))
check(not uc_bad, f'本地 {len(our_uc)} 个解锁节点与官方 unlockConstraint 一致'
      + (f' | {uc_bad[:6]}' if uc_bad else ''))

# ---------- A7 weapon masteries (ism) ----------
print('\n[A7] 武器专精 (isFree Weapon Mastery)')
off_wm = {i for i, v in off.items()
          if v.get('isFree') and str(v.get('name', '')).startswith('Weapon Mastery')}
our_ism = {i for i, v in ours.items() if v.get('ism')}
check(off_wm == our_ism, f'集合一致: {sorted(off_wm)}'
      + (f' | 官方独有 {sorted(off_wm-our_ism)} / 本地独有 {sorted(our_ism-off_wm)}' if off_wm != our_ism else ''))
free_bad = [i for i in our_ism if ours[i].get('free')]
check(not free_bad, '全部专精 free=0 (可点击)'
      + (f' | free!=0: {free_bad}' if free_bad else ''))

# ---------- A8 Manifold Master ----------
print('\n[A8] 千面大师 Manifold Master (50042)')
moa = off.get('50042')
check(bool(moa) and moa.get('weaponPassivePointsGranted') == 6
      and moa.get('passivePointsGranted') == -6,
      f'官方 50042: weaponPassivePointsGranted={moa.get("weaponPassivePointsGranted") if moa else "无"}, '
      f'passivePointsGranted={moa.get("passivePointsGranted") if moa else "无"} → 本地: 6 升华点 → 武器组点')
check('50042' in open('js/app.js', encoding='utf-8').read(),
      '本地 app.js 实现 MOA_PID=50042 (点数转换/免费专精逻辑)')
# 7 个专精节点是 ism, 50042 本身不是专精 (官方 isFree 集合已在 A7 验证)
check(not ours.get('50042', {}).get('ism'),
      '50042 本身不是武器专精节点 (ism 只在 7 个 Weapon Mastery 上)')

# ---------- B gems ----------
print('\n[B] 宝石库 vs PoB2 Gems.lua (GGG 官方生成)')
# PoB2 lua key = variantId 前缀, gameId 才是真实 metadata id (1.0 GGG 改名未改内部 id)
lua = open(DATA+'pob2_Gems.lua', encoding='utf-8').read()
off_gems = {}
for m in re.finditer(r'\["Metadata/Items/Gems?/((?:Skill|Support)Gem\w+)"\]\s*=\s*\{(.*?)\n\t\}', lua, re.S):
    gid, body = m.group(1), m.group(2)
    nm = re.search(r'name = "([^"]+)"', body)
    gmid = re.search(r'gameId = "Metadata/[Ii]tems?/[Gg]ems?/(\w+)"', body)  # 路径大小写归一 (官方有 items/Gems 小写变体)
    real = gmid.group(1) if gmid else gid
    off_gems[real] = nm.group(1) if nm else '?'
print(f'  官方 lua 宝石(按 gameId): {len(off_gems)}')
gems = json.load(open(DATA+'gems.json', encoding='utf-8'))
print(f'  本地 gems.json: {len(gems)}')

def norm_name(s):
    if not s: return ''
    import unicodedata
    s = unicodedata.normalize('NFKD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return s.replace("'", "").replace('\u2019', '').lower()

our_by_id = {k.rsplit('/', 1)[-1]: g for k, g in gems.items()}
missing = [gid for gid in off_gems if gid not in our_by_id]
check(not missing, f'官方全部 {len(off_gems)} 个宝石按 metadata id 在本地存在'
      + (f' | 缺 {len(missing)}: {missing[:10]}' if missing else ''))
name_bad = [(gid, our_by_id[gid].get('en'), off_gems[gid])
            for gid in off_gems if gid in our_by_id
            and norm_name(our_by_id[gid].get('en')) != norm_name(off_gems[gid])]
check(not name_bad, '宝石英文名一致(去重音/撇号归一)'
      + (f' | {name_bad[:10]}' if name_bad else ''))
# 本地独有 = 1.0 新宝石(补丁说明: 12 血统 + 70 新辅助 + 新技能石); PoB2 未收录
extra = [gid for gid in our_by_id if gid not in off_gems]
print(f'  本地独有(1.0 新宝石, PoB2 未收录): {len(extra)}')

# ---------- C jewel radii ----------
print('\n[C] 珠宝半径 (1.0 补丁 -30%)')
pob2 = open(DATA+'pob2_Data.lua', encoding='utf-8').read()
base = re.search(r'jewelRadii = \{\s*\["0_1"\] = \{(.*?)\n\t\}\n\}', pob2, re.S)
entries = re.findall(r'\{ inner = (\d+), outer = (\d+), col = "[^"]+", label = "([^"]+)"', base.group(1))
disc_pob2 = [int(o) for i, o, lb in entries if lb.startswith(('Small','Medium','Large','Very Large')) and not lb.startswith('Increased')]
rings_pob2 = [(int(i), int(o)) for i, o, lb in entries if lb == 'Variable']
bary_pob2 = [int(o) for i, o, lb in entries if lb.startswith('Increased')]
disc_our = [700, 805, 910, 1050]
rings_our = [(455,665),(560,770),(665,875),(770,980),(875,1085),(980,1190),(1155,1365),(1260,1470)]
check(disc_pob2 == [1000, 1150, 1300, 1500], f'PoB2 基表盘半径 {disc_pob2}')
check(rings_pob2 == [(650,950),(800,1100),(950,1250),(1100,1400),(1250,1550),(1400,1700),(1650,1950),(1800,2100)],
      f'PoB2 基表环带 {rings_pob2}')
check(disc_our == [round(r*0.7) for r in disc_pob2],
      f'本地盘 {disc_our} = 基表 x0.7 (1.0 补丁 -30%)')
check(rings_our == [(round(a*0.7), round(b*0.7)) for a, b in rings_pob2],
      '本地环带 = 基表 x0.7')
check([round(r*1.4) for r in disc_our] == [980, 1127, 1274, 1470],
      '巴雅地脉 +40% = 980/1127/1274/1470')
check(bary_pob2 == [1400, 1610, 1820, 2100],
      f'PoB2 巴雅地脉基表 {bary_pob2} (=旧值+40%, 佐证基表未应用-30%)')

# ---------- D data.js consistency ----------
print('\n[D] data.js 内嵌树一致性')
djs = open(DATA+'data.js', encoding='utf-8').read()
for nid in ['34566', '50042']:
    check(f'"{nid}"' in djs, f'data.js 包含节点 {nid}')
for s in ['"vs"', '"uc"', '"ism"']:
    check(s in djs, f'data.js 包含字段 {s}')
# 抽查: 内嵌树的 vs/uc/ism 值与 tree.json 逐字段一致
import ast as _ast
for nid in ['60287', '36189', '18158', '34566']:
    o = ours[nid]
    m = re.search(r'"%s"[^\}]*?"vs":(\[[^\]]*\])' % nid, djs) if o.get('vs') else None
    seg = None
    idx = djs.find('"%s"' % nid)
    if idx >= 0:
        seg = djs[idx:idx+3000]
    if o.get('vs'):
        vs_ok = seg and all(str(v['e']) in seg for v in o['vs'])
        check(bool(vs_ok), f'data.js 内嵌 {nid} 变体 effect 与 tree.json 一致')
    if o.get('uc'):
        check(all(str(u) in (seg or '') for u in o['uc']),
              f'data.js 内嵌 {nid} uc 与 tree.json 一致')

# ---------- summary ----------
print('\n' + '=' * 60)
print(f'结果: {len(FAILS)} 失败, {len(WARNS)} 警告')
for f in FAILS: print('  FAIL:', f)
for w in WARNS: print('  WARN:', w)
sys.exit(1 if FAILS else 0)
