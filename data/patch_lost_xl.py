# -*- coding: utf-8 -*-
"""v0.9.14: 四颗失落基底词缀池各插入前缀「将范围升级为极大型」(local jewel effect base radius [500])
来源: poe2db Time-Lost_Ruby #ModifiersCalc 液化情感(DilutedDistilledIre) 前缀组 / JewelRadiusLargerRadius
同步更新 jewels_cn.json 与 jewels_cn.js 兜底。插入位置: 高级的(中/150) → 宏伟的(大/300) → 极大型(超大/500) → 后缀首条
"""
import json, os

DIR = os.path.dirname(os.path.abspath(__file__))
ROW = {
    "n": "", "lv": "1", "ps": "前缀",
    "d": ["将范围升级为极大型", "local jewel effect base radius [500]"],
    "rad": 500, "ntw": "",
    "d_tw": ["升級範圍至極大", "local jewel effect base radius [500]"],
}

p_json = os.path.join(DIR, "jewels_cn.json")
d = json.load(open(p_json, encoding="utf-8"))
for lb in d.get("lost_bases", []):
    rows = lb["rows"]
    # 已存在则跳过 (幂等)
    if any("将范围升级为极大型" in (x.get("d") or [None])[0] for x in rows if x.get("d")):
        print(lb["key"], "already has 极大型, skip")
        continue
    # 插在「宏伟的」(rad=300 前缀) 之后
    pos = 0
    for i, r in enumerate(rows):
        if r.get("ps") == "前缀" and r.get("rad") == 300:
            pos = i + 1
            break
    rows.insert(pos, ROW.copy())
    print(lb["key"], "inserted at", pos, "total", len(rows))
json.dump(d, open(p_json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("json saved")

# 同步 js 兜底
p_js = os.path.join(DIR, "jewels_cn.js")
src = open(p_js, encoding="utf-8").read()
m_start = src.find("{")
m_end = src.rfind("}")
assert m_start >= 0 and m_end > m_start, "js 兜底文件结构异常"
jsd = json.loads(src[m_start:m_end + 1])
changed = False
for lb in jsd.get("lost_bases", []):
    rows = lb["rows"]
    if any((x.get("d") or [""])[0] == "将范围升级为极大型" for x in rows):
        print(lb["key"], "js already has 极大型, skip")
        continue
    pos = 0
    for i, r in enumerate(rows):
        if r.get("ps") == "前缀" and r.get("rad") == 300:
            pos = i + 1
            break
    rows.insert(pos, ROW.copy())
    changed = True
    print(lb["key"], "js inserted at", pos, "total", len(rows))
if changed:
    head = src[:m_start]
    open(p_js, "w", encoding="utf-8").write(head + json.dumps(jsd, ensure_ascii=False, indent=1) + src[m_end + 1:])
    print("js saved")
else:
    print("js unchanged")
