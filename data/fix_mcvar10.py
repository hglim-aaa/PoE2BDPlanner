# -*- coding: utf-8 -*-
"""1.0 多选一变体节点 (isMultipleChoiceVariant) 数据补丁.

1.0 官方 data.json 新增 15 个 isMultipleChoiceVariant 节点: 单节点多效果,
分配后在变体中选其一生效 (与旧式 mc/mco 中枢+选项 不同, 变体是同一个节点).
新增的四个升华几乎全带此类节点:
  Duelist1 大师 of Arms: 战火历练/防御风格/成长岁月 (3)
  Duelist2 骑士: 引领圣战/战旗领主 (2, 战旗领主 5 选 1 军旗)
  Shadow1 刺客: 遁入暗影 (2)
  Shadow2 渗透者: 惊天劫案/目标：卡迪甘的锻炉 (2)
其余 7 个分布在已有升华 (炼狱契约/植入宝石/调制剂酿制/寻路者/混沌丝线/清明梦/弹道近距特化).

补丁: tree.json 与 data.js 内嵌树的节点增加 vs 字段 (紧凑, 来自权威中文源):
  vs: [{e: effectId, s: [中文词条], g: 授予技能中文名(可空)}, ...]
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)

ext = json.load(open('tree10_cn_ext.json', encoding='utf-8'))
by_skill = {}
for x in ext['nodes'].values():
    if x.get('isMultipleChoiceVariant') and x.get('skill') is not None:
        by_skill[int(x['skill'])] = x


def mk(x):
    vs = []
    for ve in x.get('variantEffects') or []:
        gs = ve.get('grantedSkill') or {}
        vs.append({'e': ve.get('effect'), 's': ve.get('stats') or [],
                   'g': gs.get('typeLine') or ''})
    return vs


# ---- 1) tree.json ----
t = json.load(open('tree.json', encoding='utf-8'))
n1 = 0
for sk, x in sorted(by_skill.items()):
    node = t['nodes'].get(str(sk))
    if not node:
        print('[warn] tree.json 缺节点', sk)
        continue
    node['vs'] = mk(x)
    n1 += 1
with open('tree.json', 'w', encoding='utf-8') as f:
    json.dump(t, f, ensure_ascii=False, separators=(',', ':'))
print('tree.json 补丁节点:', n1)


# ---- 2) data.js 内嵌 tree (平衡花括号提取) ----
def extract_json_object(s, start):
    depth = 0
    instr = False
    esc = False
    for p in range(start, len(s)):
        c = s[p]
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
            elif c == '{':
                depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0:
                    return p + 1
    raise ValueError('未找到闭合花括号')


s = open('data.js', encoding='utf-8').read()
key = 'tree: '
i = s.find(key)
start = s.find('{', i)
end = extract_json_object(s, start)
tree_txt = s[start:end]
d = json.loads(tree_txt)
# 往返校验: 序列化必须与原文完全一致才允许就地替换
rt = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
assert rt == tree_txt, 'data.js tree 往返序列化不一致, 放弃就地替换'
n2 = 0
for sk, x in sorted(by_skill.items()):
    node = d['nodes'].get(str(sk))
    if not node:
        print('[warn] data.js 缺节点', sk)
        continue
    node['vs'] = mk(x)
    n2 += 1
new_txt = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
open('data.js', 'w', encoding='utf-8').write(s[:start] + new_txt + s[end:])
print('data.js 补丁节点:', n2)

# ---- 汇总 ----
for sk, x in sorted(by_skill.items()):
    node = t['nodes'].get(str(sk))
    print(f"  {sk} {node['n']}  变体数={len(node['vs'])}  "
          f"授技={sum(1 for v in node['vs'] if v['g'])} 词条={sum(1 for v in node['vs'] if v['s'])}")
print('完成')
