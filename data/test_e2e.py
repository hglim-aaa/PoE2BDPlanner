# -*- coding: utf-8 -*-
"""PoE2 规划器 e2e 测试: 阶段独立加点 / 武器组 / 分阶段技能 / 导出导入"""
import json, os, sys, time

BASE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(BASE, 'test_export.build')

ALLOC_JS = """(args) => {
    const T = window.__poeplan.TREE;
    const els = {};
    document.querySelectorAll('#treeSvg .node').forEach(e => els[e.dataset.pid] = e);
    const adj = new Map();
    for (const e of T.edges) {
        const a = e.a, b2 = e.b;
        if(!adj.has(a)) adj.set(a, new Set());
        if(!adj.has(b2)) adj.set(b2, new Set());
        adj.get(a).add(b2); adj.get(b2).add(a);
    }
    const cls = T.classes[args.ci];
    const start = cls.start;
    const isMain = pid => {
        const n = T.nodes[pid];
        return n && !n.a && !n.j && !n.free && !n.m && !n.cs && pid !== start;
    };
    // 实时读取当前阶段的独立方案 (每阶段从起点独立铺路; 节点可同时在多个方案)
    const st = window.__poeplan.state();
    const cur = st.stages[st.activeStage];
    cur.wset = cur.wset || {};
    const inCur = pid => pid === start || cur.nodes.includes(pid)
        || Object.prototype.hasOwnProperty.call(cur.wset, pid);
    const mine = pid => cur.wset[pid] === args.ws;
    const canExtend = pid => {
        if (!isMain(pid)) return false;
        if (inCur(pid)) return false;
        for (const nb of (adj.get(pid)||[])) {
            const n = T.nodes[nb];
            if (n.a || n.j) continue;
            const anchor = cur.nodes.includes(nb) || (nb === start && !cur.wset[nb]);
            if (args.ws === 0) { if (anchor) return true; }
            else { if (anchor || mine(nb)) return true; }
        }
        return false;
    };
    const clicked = [];
    const anchors = [start, ...cur.nodes, ...Object.keys(cur.wset)];
    let frontier = anchors.flatMap(p => [...(adj.get(p)||[])])
        .filter(canExtend).filter(p => !inCur(p));
    for (let i=0; i<args.n; i++){
        const pid = frontier.find(q => !clicked.includes(q) && canExtend(q));
        if (!pid) break;
        els[pid].dispatchEvent(new MouseEvent('click', {bubbles:true}));
        clicked.push(pid);
        for (const nb of (adj.get(pid)||[])) frontier.push(nb);
    }
    return clicked;
}"""

ADD_GEM_JS = """(args) => {
    document.getElementById('btnOpenSkill').click();
    document.getElementById('pmAddActive').click();
    const cards = document.querySelectorAll('#pmTierGrid .gemc');
    if (!cards.length) return null;
    const name = cards[0].querySelector('.gemc-name').textContent;
    cards[0].click();
    return name;
}"""

ADD_SUP_SEL_JS = """(args) => {
    const eq = document.querySelectorAll('#pmEquipped .pm-eq');
    if (!eq.length) return null;
    eq[eq.length-1].click();
    return 'sel';
}"""

ADD_SUP_TAB_JS = """(args) => {
    const tab = document.querySelector('.pm-sup-tab[data-t="all"]');
    if (!tab) return null;
    tab.click();
    return document.querySelectorAll('#pmSupGrid .pm-supc').length;
}"""

ADD_SUP_CLICK_JS = """(args) => {
    const c = document.querySelector('#pmSupGrid .pm-supc');
    if (!c) return null;
    const name = c.querySelector('.pm-supc-name').textContent;
    c.click();
    return name;
}"""

def count_halos(pg):
    return pg.evaluate("""() => {
        let on = 0;
        document.querySelectorAll('#treeSvg .node .halo').forEach(h => {
            if (h.style.display !== 'none' && h.style.stroke && h.style.stroke !== 'none') on++;
        });
        return on;
    }""")

def main():
    from playwright.sync_api import sync_playwright
    b = None
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': 1600, 'height': 950})
        # 测试环境拦截 GitHub 更新自检 fetch (避免无外网时的 console 资源错误)
        pg.add_init_script("""
          const _of = window.fetch ? window.fetch.bind(window) : null;
          window.fetch = (u, o) => {
            const s = String(u);
            if (s.includes('raw.githubusercontent.com') || s.includes('jsdelivr')) return Promise.reject(new Error('test-blocked'));
            return _of ? _of(u, o) : Promise.reject(new Error('no fetch'));
          };
        """)
        pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
        pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
        pg.goto('http://localhost:8642/index.html')
        pg.evaluate('() => localStorage.clear()')
        pg.reload()
        pg.wait_for_timeout(2500)

        assert pg.evaluate('() => typeof window.__poeplan === "object"'), 'poeplan 未初始化'

        # --- 阶段1: 4 个普通点 (独立方案, 从起点开始) ---
        s1 = pg.evaluate(ALLOC_JS, {'ci': 6, 'n': 4, 'ws': 0})
        assert len(s1) == 4, f'stage1 alloc got {len(s1)}'
        # --- 阶段2: 3 个普通点 (独立方案, 不依赖阶段1) ---
        pg.evaluate("() => document.querySelectorAll('#stageList .stage-item')[1].click()")
        pg.wait_for_timeout(200)
        s2 = pg.evaluate(ALLOC_JS, {'ci': 6, 'n': 3, 'ws': 0})
        assert len(s2) == 3, f'stage2 alloc got {len(s2)}'
        overlap = set(s1) & set(s2)
        assert overlap, 'stage2 should reuse the start exits independently'

        # --- 武器组①: 2 点 / ②: 2 点 (归入当前阶段2) ---
        pg.click('#allocMode .btn[data-m="1"]')
        w1 = pg.evaluate(ALLOC_JS, {'ci': 6, 'n': 2, 'ws': 1})
        assert len(w1) == 2, f'ws1 alloc got {len(w1)}'
        pg.click('#allocMode .btn[data-m="2"]')
        w2 = pg.evaluate(ALLOC_JS, {'ci': 6, 'n': 2, 'ws': 2})
        assert len(w2) == 2, f'ws2 alloc got {len(w2)}'
        pg.click('#allocMode .btn[data-m="0"]')

        # --- 独立性: 阶段2视图 halo = 3+2+2 = 7 (不含阶段1) ---
        halos2 = count_halos(pg)
        assert halos2 == 7, f'stage2 view halos {halos2} != 7'
        # 切回阶段1: halo = 4, 且阶段2数据不变
        pg.evaluate("() => document.querySelectorAll('#stageList .stage-item')[0].click()")
        pg.wait_for_timeout(300)
        halos1 = count_halos(pg)
        assert halos1 == 4, f'stage1 view halos {halos1} != 4'
        # 在阶段1再补 1 点, 阶段2 必须不受影响
        s1b = pg.evaluate(ALLOC_JS, {'ci': 6, 'n': 1, 'ws': 0})
        assert len(s1b) == 1, f'stage1 extra alloc {len(s1b)}'
        snap = pg.evaluate("""() => {
            const s = window.__poeplan.state();
            return {s2n: s.stages[1].nodes.length, s2w: Object.keys(s.stages[1].wset||{}).length};
        }""")
        assert snap['s2n'] == 3 and snap['s2w'] == 4, f'stage2 affected! {snap}'

        # --- 技能方案(独立): 方案1 加主动+辅助 ---
        gem1 = pg.evaluate(ADD_GEM_JS)
        assert gem1, 'add active gem failed'
        sel = pg.evaluate(ADD_SUP_SEL_JS)
        assert sel, 'select skill row failed'
        pg.wait_for_timeout(250)
        n_sup = pg.evaluate(ADD_SUP_TAB_JS)
        assert n_sup, 'support tab/grid missing'
        pg.wait_for_timeout(200)
        sup1 = pg.evaluate(ADD_SUP_CLICK_JS)
        assert sup1, 'add support gem failed'
        pg.click('#pmClose')
        pg.wait_for_timeout(150)
        # 技能方案2 加一个主动 (与天赋阶段无关)
        pg.evaluate("() => { document.getElementById('btnOpenSkill').click(); document.querySelectorAll('#pmSchemeTabs .pm-sch')[1].click(); }")
        pg.wait_for_timeout(200)
        gem2 = pg.evaluate(ADD_GEM_JS)
        assert gem2, 'add gem skillPlan2 failed'
        pg.click('#pmClose')
        pg.wait_for_timeout(150)

        # --- 导出 (v0.7.8: 按钮弹对话框, 填名确认) ---
        union_n = len(set(s1) | set(s1b) | set(s2) | set(w1) | set(w2))
        with pg.expect_download() as dl:
            pg.click('#btnExport')
            pg.wait_for_timeout(150)
            pg.click('#exConfirm')
        path = dl.value.path()
        with open(OUT, 'wb') as fh:
            fh.write(open(path, 'rb').read())
        obj = json.load(open(OUT, encoding='utf-8'))
        # v0.7.8 区间合并语义: 跨阶段连续存在 → 合并区间; 各阶段集合互不相交 → 区间不变
        iv1 = [x for x in obj.get('passives', []) if x.get('level_interval') == [1, 16]]
        iv2 = [x for x in obj.get('passives', []) if x.get('level_interval') == [17, 33]]
        ws1 = [x for x in obj.get('passives', []) if x.get('weapon_set') == 1]
        ws2 = [x for x in obj.get('passives', []) if x.get('weapon_set') == 2]
        # 导出现在输出官方字符串ID, 反查回数字ID再断言
        imap = json.load(open(os.path.join(BASE, 'maxroll_ids.json'), encoding='utf-8'))
        rev = {v: k for k, v in imap.items()}
        def E(ids): return {rev.get(str(i), str(i)) for i in ids}
        # v0.7.8 区间合并语义: 节点在连续阶段出现 → 单一合并区间
        def merge_ivs(ivs):
            out = []
            for s, e in sorted(ivs):
                if out and s <= out[-1][1] + 1: out[-1][1] = max(out[-1][1], e)
                else: out.append([s, e])
            return {tuple(x) for x in out}
        got = {}
        for x in obj.get('passives', []):
            got.setdefault((x['id'], x.get('weapon_set')), set()).add(tuple(x['level_interval']))
        want = {}
        for pid in set(s1) | set(s1b): want.setdefault((rev.get(str(pid), str(pid)), None), set()).add((1, 16))
        for pid in set(s2): want.setdefault((rev.get(str(pid), str(pid)), None), set()).add((17, 33))
        for pid in set(w1): want.setdefault((rev.get(str(pid), str(pid)), 1), set()).add((17, 33))
        for pid in set(w2): want.setdefault((rev.get(str(pid), str(pid)), 2), set()).add((17, 33))
        assert {k: merge_ivs(v) for k, v in got.items()} == {k: merge_ivs(v) for k, v in want.items()}, \
            f'export interval mismatch: got={ {k: sorted(v) for k, v in got.items()} }'
        sk1 = [x for x in obj.get('skills', []) if x.get('level_interval') == [1, 16]]
        sk2 = [x for x in obj.get('skills', []) if x.get('level_interval') == [17, 33]]
        assert len(sk1) == 1 and len(sk2) == 1, f'skills per stage: {[len(x) for x in (sk1, sk2)]}'
        assert sk1[0].get('support_skills') and len(sk1[0]['support_skills']) == 1, 'support gem not exported'

        # --- 导入回读 ---
        pg.evaluate('() => localStorage.clear()')
        pg.reload()
        pg.wait_for_timeout(2200)
        pg.click('#btnImport')
        pg.set_input_files('#fileInput', OUT)
        pg.wait_for_timeout(900)
        st = pg.evaluate("""() => {
            const s = window.__poeplan.state();
            return {
                stages: s.stages.map(x => ({name: x.name, min: x.min, max: x.max,
                    nodes: x.nodes.length, wset: Object.values(x.wset || {})})),
                skillPlans: s.skillPlans.map(x => ({name: x.name, min: x.min, max: x.max,
                    gems: (x.gems||[]).map(g => ({id: g.id, sup: (g.sup||[]).length}))})),
            };
        }""")
        by_min = {x['min']: x for x in st['stages']}
        sp_by_min = {x['min']: x for x in st['skillPlans']}
        assert by_min[1]['nodes'] == 5, f"import stage1 nodes {by_min[1]['nodes']}"
        assert by_min[17]['nodes'] == 3, f"import stage2 nodes {by_min[17]['nodes']}"
        assert sp_by_min[1]['gems'] and sp_by_min[1]['gems'][0]['sup'] == 1, f"import skillPlan1 gems {sp_by_min[1]['gems']}"
        assert sp_by_min[17]['gems'], 'import skillPlan2 gem missing'
        assert sorted(by_min[17]['wset']) == [1, 1, 2, 2], f"import stage2 wset {by_min[17]['wset']}"
        assert not by_min[1]['wset'], f"stage1 should have no wset {by_min[1]['wset']}"

        # --- 导入后独立视图: 阶段1 halo=5, 阶段2 halo=7, 累计 halo=12 ---
        pg.evaluate("() => document.querySelectorAll('#stageList .stage-item')[0].click()")
        pg.wait_for_timeout(300)
        assert count_halos(pg) == 5, f"imported stage1 halos {count_halos(pg)}"
        pg.evaluate("() => document.querySelectorAll('#stageList .stage-item')[1].click()")
        pg.wait_for_timeout(300)
        assert count_halos(pg) == 7, f"imported stage2 halos {count_halos(pg)}"
        pg.click('#btnViewMode')
        pg.wait_for_timeout(300)
        assert count_halos(pg) == union_n, f"cumulative halos {count_halos(pg)} != {union_n}"

        assert not errs, errs
        print('ALL E2E TESTS PASSED')
        print(f"  stage1 [1,14]: {len(iv1)} nodes | stage2 [15,29]: {len(iv2)} nodes")
        print(f"  ws1: {len(ws1)} (red) | ws2: {len(ws2)} (green), per-stage wset OK")
        print(f"  gems: plan1={sk1[0]['id'].split('/')[-1]} + 1 sup | plan2={sk2[0]['id'].split('/')[-1]} (独立技能方案)")
        print(f"  independence: stage2 unaffected by stage1 edits; halos s1=5 s2=7 cum={union_n}")
        b.close()

if __name__ == '__main__':
    main()
