# -*- coding: utf-8 -*-
"""1.0 天赋树转换器 v2 — 以第三方全中文数据 (tree10_cn_ext.json) 为唯一权威源.

来源: 《流放之路2》1.0.0 完整版天赋树模拟器 (全中文汉化离线版) 内嵌的
window.POE2_TREE_1_0_CN, 由 convert 提取为 tree10_cn_ext.json.

该数据是 poe2db 1.0 英文数据 (tree10_us.json) 的完整超集:
  - 全部 5593 节点带简体中文名 + 中文词条
  - classes 带 overridePairs (同位置成对职业的出门专属节点替换)
  - skillOverrides 含替换目标节点数据 (含出门属性节点)
  - ascendancies 带中文名 (含升华级 overridePairs, 如深渊巫妖)

本脚本职责:
  1. 用 ext 数据生成紧凑 tree.json (英文名/繁体名从 us/旧数据补充)
  2. classes 附带 ov (节点级替换映射) + ovn (替换目标节点数据)
  3. 输出统计报告

产物: tree.json (备份旧文件为 tree_v05_backup.json) + tree10_missing.json (恒空, 保留兼容)
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)

CLASS_IDX = {'Marauder': 0, 'Witch': 1, 'Ranger': 2, 'Duelist': 3, 'Shadow': 4,
             'Templar': 5, 'Warrior': 6, 'Sorceress': 7, 'Huntress': 8,
             'Mercenary': 9, 'Monk': 10, 'Druid': 11}
CLS_TW = {'Duelist': '決鬥者', 'Shadow': '暗影刺客'}


def load(name):
    with open(name, encoding='utf-8') as f:
        return json.load(f)


def basename(path):
    return path.replace('\\', '/').rsplit('/', 1)[-1].rsplit('.', 1)[0] if path else ''


def main():
    ext = load('tree10_cn_ext.json')    # 权威源 (全中文)
    us = load('tree10_us.json')         # 补充英文名
    old = load('tree_v05_backup.json')  # 0.5 紧凑格式 (繁体名沿用)

    us_by_sk = {n['skill']: n for n in us['nodes'].values() if n.get('skill') is not None}
    old_by_sk = {n['skill']: n for n in old['nodes'].values()}
    old_asc_tw = {}
    for c in old['classes']:
        for a in c.get('asc') or []:
            old_asc_tw[a['id']] = a.get('ntw')

    # ---- 节点转换 ----
    nodes_out = {}
    skill_set = set()
    for en_raw in ext['nodes'].values():
        sk = en_raw.get('skill')
        if sk is None:
            continue
        if sk in skill_set:
            print(f'[warn] skill 重复: {sk} ({en_raw.get("name")})')
            continue
        skill_set.add(sk)
        u = us_by_sk.get(sk) or {}
        o = old_by_sk.get(sk) or {}
        en = u.get('name') or ''
        n_cn = en_raw.get('name') or en
        mastery = bool(en_raw.get('isMastery'))
        me_base = basename(en_raw.get('activeEffectImage')) if mastery else ''
        if me_base and not os.path.exists(os.path.join('..', 'assets', 'mastery', me_base + '.png')):
            me_base = ''
        node = {
            'id': str(sk),
            'skill': sk,
            'n': n_cn,
            'en': en,
            's': en_raw.get('stats') or [],
            'x': en_raw['x'], 'y': en_raw['y'],
            'ic': '' if mastery else basename(en_raw.get('icon')),
            'nt': 1 if en_raw.get('isNotable') else 0,
            'k': 1 if en_raw.get('isKeystone') else 0,
            'm': 1 if mastery else 0,
            'j': 1 if en_raw.get('isJewelSocket') else 0,
            'free': 1 if en_raw.get('isFree') else 0,
            'a': en_raw.get('ascendancyId') or '',
            'as0': 1 if en_raw.get('isAscendancyStart') else 0,
            'cs': 1 if en_raw.get('classStartIndex') is not None else 0,
            'g': en_raw.get('group'),
            'orbit': en_raw.get('orbit', 0),
            'oi': en_raw.get('orbitIndex', 0),
            'me': me_base,
        }
        if o.get('ntw'):
            node['ntw'] = o['ntw']
        if en_raw.get('grantedSkill') is not None:
            node['gsk'] = en_raw['grantedSkill']
        if en_raw.get('isMultipleChoiceOption'):
            node['mco'] = 1
        if en_raw.get('multipleChoiceParent') is not None:
            node['mcp'] = en_raw['multipleChoiceParent']
        if en_raw.get('isMultipleChoice'):
            node['mc'] = 1
        nodes_out[str(sk)] = node

    # ---- 边 (无向去重) ----
    edges = []
    seen_e = set()
    for raw in ext['nodes'].values():
        a = raw.get('skill')
        if a is None:
            continue
        for b in raw.get('out') or []:
            bi = int(b) if str(b).lstrip('-').isdigit() else b
            if bi not in skill_set:
                continue
            key = (min(a, bi), max(a, bi))
            if key not in seen_e:
                seen_e.add(key)
                edges.append({'a': str(a), 'b': str(bi)})

    # ---- groups / bounds / 职业起点 ----
    groups = {gid: {'x': g['x'], 'y': g['y']}
              for gid, g in (ext.get('groups') or {}).items() if 'x' in g}
    start_map = {}
    for raw in ext['nodes'].values():
        csi = raw.get('classStartIndex')
        if csi and raw.get('skill') is not None:
            for ci in (csi if isinstance(csi, list) else [csi]):
                start_map[ci] = raw['skill']

    # ---- ovn: 替换目标节点数据 (来自 skillOverrides) ----
    ovn_out = {}
    for k, v in (ext.get('skillOverrides') or {}).items():
        ic = basename(v.get('icon'))
        if ic and not os.path.exists(os.path.join('..', 'assets', 'icons', ic + '.png')):
            ic = ''   # 图标未落地则留空, 前端回落用源节点图标
        ovn_out[str(k)] = {'n': v.get('name') or '', 'en': v.get('id') or '',
                           's': v.get('stats') or []}
        if ic:
            ovn_out[str(k)]['ic'] = ic

    # ---- classes (保持旧顺序, 中文名/替换映射取自 ext) ----
    ext_cls = ext['classes']
    classes = []
    for c in old['classes']:
        nc = dict(c)
        i = CLASS_IDX.get(c['name'])
        ec = ext_cls[i] if i is not None and i < len(ext_cls) else None
        if ec:
            nc['cn'] = ec['name']
            ov = {str(a): str(b) for a, b in (ec.get('overridePairs') or {}).items()}
            if ov:
                nc['ov'] = ov
            # 升华: 中文名用 ext, 繁体沿用旧数据, art 校验本地文件
            asc = []
            ext_asc = {a['id']: a for a in (ec.get('ascendancies') or []) if a.get('id')}
            old_asc = {a['id']: a for a in c.get('asc') or []}
            for aid, ea in ext_asc.items():
                oa = old_asc.get(aid) or {}
                art = basename(ea.get('image')) + '.png' if ea.get('image') else (oa.get('art') or '')
                if art and not os.path.exists(os.path.join('..', 'assets', 'asc', art)) \
                        and not os.path.exists(os.path.join('..', 'assets', 'bg', art)) \
                        and not os.path.exists(os.path.join('..', 'assets', art)):
                    art = oa.get('art') or ''
                ae = {'id': aid, 'n': ea.get('name') or oa.get('n') or aid, 'en': oa.get('en') or aid,
                      'art': art, 'ntw': oa.get('ntw') or old_asc_tw.get(aid) or ea.get('name') or aid}
                av = {str(a): str(b) for a, b in (ea.get('overridePairs') or {}).items()}
                if av:
                    ae['ov'] = av
                asc.append(ae)
            if asc:
                nc['asc'] = asc
        if i is not None and i in start_map:
            nc['start'] = str(start_map[i])
        classes.append(nc)
    have = {c['name'] for c in classes}
    for cname in ['Duelist', 'Shadow']:
        if cname in have:
            continue
        i = CLASS_IDX[cname]
        ec = ext_cls[i] if i < len(ext_cls) else None
        if not ec:
            continue
        asc = []
        for ea in (ec.get('ascendancies') or []):
            if not ea.get('name'):
                continue
            art = basename(ea.get('image')) + '.png' if ea.get('image') else ''
            if art and not os.path.exists(os.path.join('..', 'assets', 'asc', art)) \
                    and not os.path.exists(os.path.join('..', 'assets', 'bg', art)) \
                    and not os.path.exists(os.path.join('..', 'assets', art)):
                art = ''
            ae = {'id': ea['id'], 'n': ea['name'], 'en': ea['id'], 'art': art,
                  'ntw': CLS_TW.get(cname, ea['name'])}
            av = {str(a): str(b) for a, b in (ea.get('overridePairs') or {}).items()}
            if av:
                ae['ov'] = av
            asc.append(ae)
        classes.append({'i': i, 'name': cname, 'cn': ec['name'], 'ntw': CLS_TW[cname],
                        'start': str(start_map.get(i, '')), 'asc': asc,
                        **({'ov': {str(a): str(b) for a, b in (ec.get('overridePairs') or {}).items()}}
                           if ec.get('overridePairs') else {})})

    # ---- iconDims ----
    dims = {}
    for sheet in (ext.get('sprites') or {}).values():
        for ver in (sheet if isinstance(sheet, dict) else {}).values():
            for art, c in (ver.get('coords') or {}).items():
                dims[basename(art)] = [c['w'], c['h']]
    if not dims:
        dims = dict(old.get('iconDims') or {})

    out = {
        'classes': classes,
        'nodes': nodes_out,
        'edges': edges,
        'groups': groups,
        'bounds': [ext.get('min_x', 0), ext.get('min_y', 0), ext.get('max_x', 0), ext.get('max_y', 0)],
        'iconDims': dims,
        'ovn': ovn_out,
    }
    if not os.path.exists('tree_v05_backup.json'):
        import shutil
        shutil.copy('tree.json', 'tree_v05_backup.json')
    with open('tree.json', 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    with open('tree10_missing.json', 'w', encoding='utf-8') as f:
        json.dump([], f, indent=1)

    n_total = len(nodes_out)
    n_cn = sum(1 for n in nodes_out.values() if n['n'] != n['en'])
    n_s_cn = sum(1 for n in nodes_out.values()
                 if n['s'] and any(ord(ch) > 0x2e80 for ch in n['s'][0]))
    n_ov = sum(len(c.get('ov') or {}) for c in classes)
    n_ascov = sum(len(a.get('ov') or {}) for c in classes for a in c.get('asc') or [])
    print(f'\n转换完成: {n_total} 节点 (ext 权威源)')
    print(f'  中文名: {n_cn}/{n_total} ({100*n_cn//max(1,n_total)}%), 中文词条: {n_s_cn}')
    print(f'  边 {len(edges)}, 组 {len(groups)}, 职业 {len(classes)}, 替换目标 {len(ovn_out)}')
    print(f'  职业级 override: {n_ov} 对, 升华级 override: {n_ascov} 对')


if __name__ == '__main__':
    main()
