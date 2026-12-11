# -*- coding: utf-8 -*-
"""复原 v0.9.37 对剑/匕首/陷阱的误判剔除 (v0.9.38):
背景: 1.0 未上线, poe2db 主宝石页/PoB2 均未收录 Conquerors(征服者)新技能,
      fix_gems10_v2.py 以"主页面无此宝石"误判 213 颗为 1.0 已移除 (标 lg=1) 并删除分类.
证据: GGG 1.0.0 preview 官方导出含 Duelist/Shadow 职业; poe2db /cn/Conquerors_of_Wraeclast_gems
      页列出全部新技能; gemcat.json (v0.9.36 时代) 完整保留 sword/dagger/trap 分类定义.
操作:
  1. gems.json / data.js gems 段: 撤销全部 lg 标记 (213 颗, 全部为 v0.9.37 新增, 无一是历史标记)
  2. gemcats.json: 恢复 sword/dagger/trap (定义以 gemcat.json 为准, 保留 v0.9.37 新增的 变形/连枷)
保留 v0.9.37 正确改动: 官方简体译名同步(536) / support sc 官方分类(451) / 变形·元素 gc 归组(23)
用法: python restore_sword10.py [--write]
"""
import json, re, sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
WRITE = '--write' in sys.argv

# ---- 1) gems.json: 撤 lg ----
gems = json.load(open('gems.json', encoding='utf-8'))
dropped = [k for k in gems if gems[k].pop('lg', None)]
print(f'gems.json: 撤销 lg 标记 {len(dropped)} 颗')

# ---- 2) gemcats.json: 恢复 sword/dagger/trap ----
gc = json.load(open('gemcats.json', encoding='utf-8'))
gc0 = json.load(open('gemcat.json', encoding='utf-8'))
for key in ('sword', 'dagger', 'trap'):
    if key not in gc['cats']:
        gc['cats'][key] = gc0['cats'][key]
        print('gemcats +', key, gc['cats'][key])

# ---- 3) data.js gems 段同步 ----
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
    json.dump(gems, open('gems.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump(gc, open('gemcats.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    n = sync_datajs(gems)
    print(f'已写入: gems.json + gemcats.json + data.js (gems 段 {n}B)')
    print('lg 残留:', sum(1 for g in gems.values() if g.get('lg')),
          '| sword 颗数:', sum(1 for g in gems.values() if 'sword' in (g.get('gc') or [])),
          '| dagger:', sum(1 for g in gems.values() if 'dagger' in (g.get('gc') or [])),
          '| trap:', sum(1 for g in gems.values() if 'trap' in (g.get('gc') or [])))
else:
    print('(dry-run; 加 --write 落盘)')
