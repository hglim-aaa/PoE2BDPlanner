# -*- coding: utf-8 -*-
"""阶段/技能方案复制粘贴 e2e: 复制→粘贴到其他阶段→粘贴为新阶段→技能方案同流程"""
import json, os, sys, threading, http.server, socketserver, functools

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def serve(port=8766):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=BASE)
    class Srv(socketserver.TCPServer):
        allow_reuse_address = True
    srv = Srv(('127.0.0.1', port), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port

# 从 test_e2e.py 复用加点 JS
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
    const st = window.__poeplan.state();
    const cur = st.stages[st.activeStage];
    cur.wset = cur.wset || {};
    const inCur = pid => pid === start || cur.nodes.includes(pid)
        || Object.prototype.hasOwnProperty.call(cur.wset, pid);
    const canExtend = pid => {
        if (!isMain(pid)) return false;
        if (inCur(pid)) return false;
        for (const nb of (adj.get(pid)||[])) {
            const n = T.nodes[nb];
            if (n.a || n.j) continue;
            const anchor = cur.nodes.includes(nb) || (nb === start && !cur.wset[nb]);
            if (anchor) return true;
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

ADD_GEM_JS = """() => {
    document.getElementById('btnAddSkill').click();
    const items = document.querySelectorAll('#gpList .gp-item');
    if (!items.length) return null;
    items[0].click();
    return true;
}"""

STAGE_JS = """() => {
    const s = window.__poeplan.state();
    const st = s.stages[s.activeStage];
    return { nodes: st.nodes.slice().sort(), wset: st.wset || {}, asc: st.asc || [], mc: st.mc || {},
             n: s.stages.length, active: s.activeStage };
}"""

PLAN_JS = """() => {
    const s = window.__poeplan.state();
    const sp = s.skillPlans[s.activeSkillPlan];
    return { gems: sp.gems.map(g => g.id).sort(), n: s.skillPlans.length, active: s.activeSkillPlan };
}"""

def main():
    from playwright.sync_api import sync_playwright
    srv, port = serve()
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
        pg.goto(f'http://localhost:{port}/index.html')
        pg.evaluate('() => localStorage.clear()')
        pg.reload()
        pg.wait_for_timeout(2500)
        assert pg.evaluate('() => typeof window.__poeplan === "object"'), 'poeplan 未初始化'

        # --- 阶段1 加 4 点 ---
        s1 = pg.evaluate(ALLOC_JS, {'ci': 6, 'n': 4})
        assert len(s1) == 4, f'stage1 alloc got {len(s1)}'
        pg.wait_for_timeout(200)

        # --- 复制阶段1 → 粘贴按钮出现 ---
        pg.evaluate("() => document.querySelectorAll('#stageList .stage-item')[0].querySelector('.st-copy').click()")
        pg.wait_for_timeout(150)
        vis = pg.evaluate("() => document.getElementById('btnPasteStage').style.display !== 'none'")
        assert vis, '粘贴为新阶段按钮未显示'

        # --- 切阶段2, 行内粘贴 → 数据与阶段1一致 ---
        pg.evaluate("() => document.querySelectorAll('#stageList .stage-item')[1].click()")
        pg.wait_for_timeout(200)
        pg.evaluate("() => document.querySelectorAll('#stageList .stage-item')[1].querySelector('.st-paste').click()")
        pg.wait_for_timeout(200)
        s1d = pg.evaluate("() => { const s=window.__poeplan.state(); const t=s.stages[0]; return {nodes:t.nodes.slice().sort(), wset:t.wset||{}, asc:t.asc||[], mc:t.mc||{}}; }")
        s2d = pg.evaluate(STAGE_JS)
        assert s2d['nodes'] == s1d['nodes'], f'阶段2 nodes 不一致'
        assert s2d['wset'] == s1d['wset'] and s2d['asc'] == s1d['asc'] and s2d['mc'] == s1d['mc'], '阶段2 wset/asc/mc 不一致'
        assert s2d['n'] == 6, f'阶段数应为6: {s2d["n"]}'

        # --- 粘贴为新阶段 → 新增第7阶段, 数据一致, 自动选中 ---
        pg.evaluate("() => document.getElementById('btnPasteStage').click()")
        pg.wait_for_timeout(200)
        s3d = pg.evaluate(STAGE_JS)
        assert s3d['n'] == 7 and s3d['active'] == 6, f'新阶段: n={s3d["n"]} active={s3d["active"]}'
        assert s3d['nodes'] == s1d['nodes'], '新阶段 nodes 不一致'

        # --- 独立性: 新阶段加点不影响阶段1 ---
        extra = pg.evaluate(ALLOC_JS, {'ci': 6, 'n': 1})
        pg.wait_for_timeout(200)
        s1check = pg.evaluate("() => window.__poeplan.state().stages[0].nodes.length")
        assert s1check == 4, f'阶段1被影响: {s1check}'
        assert len(extra) == 1, f'新阶段加点失败: {extra}'

        # --- 技能方案: 方案1 加 2 颗宝石, 复制 → 方案2 粘贴 → 粘贴为新方案 ---
        pg.evaluate(ADD_GEM_JS); pg.wait_for_timeout(150)
        pg.evaluate(ADD_GEM_JS); pg.wait_for_timeout(150)
        pg.evaluate("() => document.querySelectorAll('#skillPlanList .stage-item')[0].querySelector('.st-copy').click()")
        pg.wait_for_timeout(150)
        vis2 = pg.evaluate("() => document.getElementById('btnPastePlan').style.display !== 'none'")
        assert vis2, '粘贴为新方案按钮未显示'
        pg.evaluate("() => document.querySelectorAll('#skillPlanList .stage-item')[1].click()")
        pg.wait_for_timeout(150)
        pg.evaluate("() => document.querySelectorAll('#skillPlanList .stage-item')[1].querySelector('.st-paste').click()")
        pg.wait_for_timeout(150)
        p1d = pg.evaluate("() => { const s=window.__poeplan.state(); const g=s.skillPlans[0].gems; return g.map(x=>x.id).sort(); }")
        p2d = pg.evaluate(PLAN_JS)
        assert p2d['gems'] == p1d and len(p1d) == 2, f'方案2 gems 不一致: {p2d["gems"]} vs {p1d}'
        pg.evaluate("() => document.getElementById('btnPastePlan').click()")
        pg.wait_for_timeout(200)
        p3d = pg.evaluate(PLAN_JS)
        assert p3d['n'] == 5 and p3d['active'] == 4, f'新方案: n={p3d["n"]} active={p3d["active"]}'
        assert p3d['gems'] == p1d, '新方案 gems 不一致'

        # --- 刷新后剪贴板状态正常 (粘贴按钮按 CLIP 显隐, 数据持久) ---
        pg.reload(); pg.wait_for_timeout(2000)
        s4d = pg.evaluate(STAGE_JS)
        assert s4d['n'] == 7, f'reload 后阶段数: {s4d["n"]}'

        b.close()
    if errs:
        print('页面错误:', errs[:5]); sys.exit(1)
    print('CLIP E2E PASS')

if __name__ == '__main__':
    main()
