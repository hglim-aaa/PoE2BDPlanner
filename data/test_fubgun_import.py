# -*- coding: utf-8 -*-
"""合并 Fubgun .build 导入 E2E: 逐技能方案对比「该等级段实际配置」与源阶段文件全等
语义 = 什么等级有哪些: 同宝石多段窗口 (辅助升级切窗) 后, 每个方案视图必须还原
该等级段的完整配置 — 含上一段延续下来的宝石与当时的辅助组合。
需本地服务器: python -m http.server 8642 (poe2-planner 目录)
"""
import json, os, re, sys, zipfile
from playwright.sync_api import sync_playwright

BASE_URL = 'http://localhost:8642/index.html'
DATA = os.path.dirname(os.path.abspath(__file__))
SRC = r'C:\Users\72392\Downloads\[1.0] Ice Shot Deadeye Leveling Guide by Fubgun.zip'
MERGED = r'C:\Users\72392\Downloads\[1.0] Ice Shot Deadeye Leveling Guide by Fubgun (merged 1-100).build'

z = zipfile.ZipFile(SRC)
names = sorted(z.namelist(), key=lambda n: int(re.search(r'lvl (\d+)', n).group(1))
               if re.search(r'lvl (\d+)', n) else 1)
# 源阶段: [(起点, {gem_id: [sup ids]})]
stages = []
for n in names:
    d = json.loads(z.read(n))
    m = re.search(r'lvl (\d+)', n)
    cfg = {s['id']: sorted(x['id'] for x in (s.get('support_skills') or []))
           for s in d.get('skills', [])}
    stages.append((int(m.group(1)) if m else 1, cfg))
merged = json.load(open(MERGED, encoding='utf-8'))


def main():
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': 1600, 'height': 950})
        _errs = []
        pg.on('pageerror', lambda e: _errs.append(str(e)))
        pg.goto(BASE_URL)
        pg.evaluate('() => localStorage.clear()')
        pg.reload()
        pg.wait_for_timeout(2200)

        pg.evaluate(f"""async () => {{
            await window.__poeplan.doImport({json.dumps(merged)});
        }}""")
        pg.wait_for_timeout(600)
        plans = pg.evaluate("""() => window.__poeplan.state().skillPlans.map(sp => ({
            min: sp.min, max: sp.max,
            gems: (sp.gems || []).map(g => ({ id: g.id, sup: (g.sup || []).slice().sort() }))
        }))""")
        if _errs:
            errs.append(f'页面 JS 错误: {_errs}')
        b.close()

    assert plans, '导入后无技能方案'
    got_starts = [sp['min'] for sp in plans]
    print('导入方案窗口:', [(sp['min'], sp['max'], len(sp['gems'])) for sp in plans])
    # 方案窗口 = 配置变化点 (比源阶段更细), 校验: 覆盖 1-100 连续无缺且起点=全部记录起点
    rec_starts = sorted({e['level_interval'][0] for e in merged['skills']})
    assert got_starts == rec_starts, f'方案起点与记录起点不符: {got_starts} vs {rec_starts}'
    assert got_starts[0] == 1 and [sp['max'] for sp in plans[:-1]] == \
        [m - 1 for m in got_starts[1:]] and plans[-1]['max'] == 100, '方案区间未连续覆盖 1-100'

    for sp in plans:
        lo, hi = sp['min'], sp['max']
        # 定位包含该方案区间的源阶段
        j = max(i for i, (s, _) in enumerate(stages) if s <= lo)
        s0, cfg = stages[j]
        stage_end = stages[j + 1][0] - 1 if j + 1 < len(stages) else 100
        assert s0 <= lo, f'方案 {lo}-{hi} 起点不在任何源阶段'
        # 方案可跨多个源阶段 (如 42-100), 但跨过的阶段配置必须一致
        for k in range(j + 1, len(stages)):
            if stages[k][0] > hi:
                break
            if stages[k][1] != cfg:
                assert False, f'方案 {lo}-{hi} 跨过配置不同的阶段 {stages[k][0]}'
        want = {}
        for gid, sups in cfg.items():
            recs = sorted([e for e in merged['skills'] if e['id'] == gid],
                          key=lambda e: e['level_interval'][0])
            if recs[0]['level_interval'][0] > hi:
                continue                      # 该等级段还没获得
            cur = next((e for e in recs if e['level_interval'][0] <= hi
                        and hi <= e['level_interval'][1]), recs[0])
            want[gid] = sorted(x['id'] for x in (cur.get('support_skills') or []))
        got = {g['id']: sorted(g['sup']) for g in sp['gems']}
        if got.keys() != want.keys():
            miss = set(want) - set(got)
            extra = set(got) - set(want)
            errs.append(f"方案 {sp['min']}-{sp['max']}: 缺 {sorted(x.split('/')[-1] for x in miss)} "
                        f"多 {sorted(x.split('/')[-1] for x in extra)}")
            continue
        for gid in want:
            if got[gid] != want[gid]:
                errs.append(f"方案 {sp['min']}-{sp['max']}: {gid.split('/')[-1]} 辅助不符 "
                            f"got={[s.split('/')[-1] for s in got[gid]]} "
                            f"want={[s.split('/')[-1] for s in want[gid]]}")

    if errs:
        print('校验失败:')
        for e in errs:
            print(' ', e)
        sys.exit(1)
    print('全部方案与源阶段文件全等 ✓')


if __name__ == '__main__':
    main()
