# -*- coding: utf-8 -*-
"""千面大师 (Manifold Master) + 战团解锁约束 数据补丁 (1.0 官方权威数据).

补丁内容:
  1) ism: 1  — isFree 武器专精节点 (千面大师的 7 个 Weapon Mastery: 免费, 每武器组绑 1 项)
  2) uc: [effectId] — Duelist1 战团解锁约束节点 (unlockConstraint 引用变体效果 id):
     战火历练 635 选定战团技能后对应组节点生效 (熔火之主锻炉 19007 / 雪峰风暴 19993 / 怒海导雷 20051)
作用于 tree.json 与 data.js 内嵌树 (往返校验后就地替换).
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)

ggg = json.load(open('ggg_data10_preview.json', encoding='utf-8'))
gnodes = ggg['nodes']

# isFree 且名称以 Weapon Mastery 开头 → 武器专精 (免费绑定)
ism_skills = set()
for k, n in gnodes.items():
    if n.get('isFree') and (n.get('name') or '').startswith('Weapon Mastery'):
        ism_skills.add(int(n['skill']))

# Duelist1 unlockConstraint (约束引用变体效果 id, 非真实节点 id)
uc_map = {}   # skill -> [effectId,...]
for k, n in gnodes.items():
    ucc = n.get('unlockConstraint')
    if not ucc or n.get('ascendancyId') != 'Duelist1':
        continue
    effs = [e for e in ucc.get('nodes', []) if str(e) not in gnodes]
    if effs:
        uc_map[int(n['skill'])] = effs

print('ism 节点:', sorted(ism_skills))
print('uc 节点:', uc_map)


def apply(d, tag):
    cnt = 0
    for sk in ism_skills:
        node = d['nodes'].get(str(sk))
        if node:
            node['ism'] = 1
            node['free'] = 0   # 官方 isFree 曾被旧转换管线映射为 free:1 (自动生效不可点) — 免费专精需要可点击绑定
            cnt += 1
        else:
            print(f'[warn] {tag} 缺节点 {sk}')
    for sk, effs in uc_map.items():
        node = d['nodes'].get(str(sk))
        if node:
            node['uc'] = effs
            cnt += 1
        else:
            print(f'[warn] {tag} 缺节点 {sk}')
    return cnt


# ---- 1) tree.json ----
t = json.load(open('tree.json', encoding='utf-8'))
n1 = apply(t, 'tree.json')
with open('tree.json', 'w', encoding='utf-8') as f:
    json.dump(t, f, ensure_ascii=False, separators=(',', ':'))
print('tree.json 补丁字段:', n1)


# ---- 2) data.js 内嵌 tree (平衡花括号提取 + 往返校验) ----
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
i = s.find('tree: ')
start = s.find('{', i)
end = extract_json_object(s, start)
tree_txt = s[start:end]
d = json.loads(tree_txt)
rt = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
assert rt == tree_txt, 'data.js tree 往返序列化不一致, 放弃就地替换'
n2 = apply(d, 'data.js')
new_txt = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
open('data.js', 'w', encoding='utf-8').write(s[:start] + new_txt + s[end:])
print('data.js 补丁字段:', n2)

# ---- 汇总 ----
for sk in sorted(ism_skills):
    print(f"  ism {sk} {t['nodes'][str(sk)]['n']}")
for sk, effs in sorted(uc_map.items()):
    print(f"  uc  {sk} {t['nodes'][str(sk)]['n']}  效果={effs}")
print('完成')
