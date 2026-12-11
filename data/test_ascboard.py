# -*- coding: utf-8 -*-
"""v0.9.36 千面大师三升华盘 e2e:
1. 分配千面大师 → 升华盘切换器出现, 自动切到组①盘
2. 盘内分配/退点 → ascW[1] 独立记录; 组色连线 (#e0342c)
3. 切换组②盘 → 独立分配, 互不干扰; 切回组① 数据保留
4. 免费专精绑定到当前盘 (fm[1]/fm[2] 各自绑定)
5. 退掉千面大师 → 恢复单盘, ascW/fm 全清, 切换器隐藏
6. 导出 .build → weapon_set 字段; 导入 → ascW/fm 完整还原
"""
import json, threading, http.server, socketserver, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8646

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)
    def log_message(self, *a): pass

srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

def click_node(pg, pid):
    pg.evaluate(f"""pid => {{
        const el = document.querySelector(`g.node[data-pid="${{pid}}"]`);
        el.dispatchEvent(new MouseEvent('click', {{ bubbles: true, cancelable: true, clientX: 600, clientY: 380 }}));
    }}""", pid)

def st(pg):
    return pg.evaluate("() => { const s = window.__poeplan.state(); return { asc: s.stages[s.activeStage].asc, ascW: s.stages[s.activeStage].ascW || {}, fm: s.stages[s.activeStage].fm || {}, board: s.ascBoard }; }")

def alloc_candidate(pg):
    """找一个与 (升华起点/基础盘/当前盘已分配) 相邻的可分配升华节点"""
    return pg.evaluate("""() => {
        const P = window.__poeplan;
        const s = P.state();
        const cur = s.stages[s.activeStage];
        const w = (s.ascBoard || 1);
        const arr = (cur.ascW || {})[w] || [];
        const as0 = Object.values(P.TREE.nodes).find(n => n.a === s.ascId && n.as0);
        const anchors = new Set([...cur.asc, ...arr, as0 ? as0.id : null].filter(Boolean));
        const T = P.TREE;
        const adj = {};
        for (const e of T.edges) {
            const a = String(e.a || e.u || e.from), b = String(e.b || e.v || e.to);
            (adj[a] = adj[a] || []).push(b);
            (adj[b] = adj[b] || []).push(a);
        }
        for (const [pid, nbs] of Object.entries(adj)) {
            if (!anchors.has(pid)) continue;
            for (const nb of nbs) {
                const n = T.nodes[nb];
                if (!n || n.a !== s.ascId || n.as0 || n.ism || n.vs) continue;
                if (cur.asc.includes(nb) || arr.includes(nb)) continue;
                return nb;
            }
        }
        return null;
    }""")

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1600, 'height': 950})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"http://127.0.0.1:{PORT}/index.html")
    pg.wait_for_timeout(2200)
    pg.evaluate("() => localStorage.clear()")
    pg.reload(); pg.wait_for_timeout(2200)

    # step0: 选择游侠? 不 — 决斗家 + Duelist1 (千面大师所在升华)
    pg.select_option('#classSel', '8')
    pg.wait_for_timeout(300)
    pg.select_option('#ascSel', 'Duelist1')
    pg.wait_for_timeout(600)

    # step1: 未分配千面大师 → 切换器隐藏; 分配千面大师 → 自动切组①盘
    click_node(pg, '50042')
    pg.wait_for_timeout(300)
    s = st(pg)
    assert '50042' in s['asc'], f"step1 千面大师未入基础盘: {s}"
    assert s['board'] == 1, f"step1 分配后应自动切组①盘: board={s['board']}"
    vis = pg.evaluate("() => !document.getElementById('ascBoard').hidden")
    assert vis, "step1 分配千面大师后盘切换器应显示"
    print('step1 OK: 千面大师分配 → 自动切组①盘, 切换器显示')

    # step2: 组①盘分配 — 状态入 ascW[1], 组色连线出现
    n1 = alloc_candidate(pg)
    assert n1, "step2 找不到组①盘候选节点"
    click_node(pg, n1); pg.wait_for_timeout(200)
    n2 = alloc_candidate(pg)
    if n2:
        click_node(pg, n2); pg.wait_for_timeout(200)
    s = st(pg)
    assert n1 in (s['ascW'].get('1') or s['ascW'].get(1) or []), f"step2 组①盘未记录分配: {s}"
    # 组色连线: 组①盘内至少一条红色 (#e0342c) 边 (盘内 2 节点相连或与基础盘相连)
    red = pg.evaluate("""() => [...document.querySelectorAll('path.edge.on')]
        .some(e => (e.style.stroke || '') === 'rgb(224, 52, 44)' || (e.style.stroke || '') === '#e0342c')""")
    assert red, "step2 组①盘连线应为红色 (WS_COLOR[1])"
    print('step2 OK: 组①盘分配入 ascW[1], 连线组色')

    # step3: 切组②盘 → 独立分配, 组①数据保留; 组色不同 (绿 #2fa53f)
    pg.evaluate("() => document.querySelector('#ascBoard .btn[data-w=\"2\"]').click()")
    pg.wait_for_timeout(200)
    n3 = alloc_candidate(pg)
    assert n3, "step3 组②盘找不到候选节点"
    click_node(pg, n3); pg.wait_for_timeout(200)
    s = st(pg)
    w2 = s['ascW'].get('2') or s['ascW'].get(2) or []
    w1 = s['ascW'].get('1') or s['ascW'].get(1) or []
    assert n3 in w2, f"step3 组②盘独立分配失败: {s}"
    assert n1 in w1, f"step3 切盘后组①数据丢失: {s}"
    # 同节点多盘分配合法 (同游戏: 每组独立付费); 组②分配后 w2 至少 1 条记录
    assert len(w2) >= 1, f"step3 组②盘记录为空: {s}"
    green = pg.evaluate("""() => [...document.querySelectorAll('path.edge.on')]
        .some(e => (e.style.stroke || '') === 'rgb(47, 165, 63)' || (e.style.stroke || '') === '#2fa53f')""")
    assert green, "step3 组②盘连线应为绿色 (WS_COLOR[2])"
    print('step3 OK: 组②盘独立分配, 组①保留, 连线绿色')

    # step4: 免费专精绑定当前盘
    click_node(pg, '32805'); pg.wait_for_timeout(200)   # 武器专精:毁灭 → fm[2]
    s = st(pg)
    fm = s['fm']
    assert fm.get('2') == '32805' or fm.get(2) == '32805', f"step4 组②盘绑定专精失败: {s}"
    pg.evaluate("() => document.querySelector('#ascBoard .btn[data-w=\"1\"]').click()")
    pg.wait_for_timeout(200)
    click_node(pg, '46444'); pg.wait_for_timeout(200)   # 武器专精:决意 → fm[1]
    s = st(pg)
    fm = s['fm']
    assert (fm.get('1') or fm.get(1)) == '46444', f"step4 组①盘绑定专精失败: {s}"
    print('step4 OK: 各盘独立绑定免费专精')

    # step5: 退掉千面大师 → 单盘恢复, ascW/fm 全清, 切换器隐藏
    click_node(pg, '50042'); pg.wait_for_timeout(300)
    s = st(pg)
    assert '50042' not in s['asc'], f"step5 千面大师未退: {s}"
    assert not s['ascW'] and not s['fm'], f"step5 ascW/fm 未清空: {s}"
    assert s['board'] == 0, f"step5 未恢复单盘: {s}"
    vis = pg.evaluate("() => document.getElementById('ascBoard').hidden")
    assert vis, "step5 切换器应隐藏"
    print('step5 OK: 退千面大师 → 单盘 + 全清')

    # step6: 导出/导入回环 — weapon_set 字段还原 ascW 与 fm
    click_node(pg, '50042'); pg.wait_for_timeout(200)   # 重新分配 → 组①盘
    s = st(pg)
    assert s['board'] == 1
    n1 = alloc_candidate(pg)
    click_node(pg, n1); pg.wait_for_timeout(200)
    click_node(pg, '32805'); pg.wait_for_timeout(200)   # fm[1]
    pg.evaluate("() => document.querySelector('#ascBoard .btn[data-w=\"2\"]').click()")
    pg.wait_for_timeout(200)
    n3 = alloc_candidate(pg)
    click_node(pg, n3); pg.wait_for_timeout(200)
    click_node(pg, '46444'); pg.wait_for_timeout(200)   # fm[2]
    obj = pg.evaluate("() => window.__poeplan.buildExportObj()")
    ws_items = [x for x in obj.get('passives', []) if x.get('weapon_set')]
    assert ws_items, "step6 导出缺少 weapon_set 条目"
    MOA_KEYS = ('50042', 'AscendancyDuelist1ThreeWeaponSetsNode_')
    has_moa = any(x['id'] in MOA_KEYS for x in obj['passives'])
    assert has_moa, "step6 导出缺少千面大师"
    # 导入回环
    pg.evaluate("obj => window.__poeplan.doImport(obj)", json.loads(json.dumps(obj)))
    pg.wait_for_timeout(800)
    s = st(pg)
    w1 = s['ascW'].get('1') or s['ascW'].get(1) or []
    w2 = s['ascW'].get('2') or s['ascW'].get(2) or []
    fm = s['fm']
    assert '50042' in s['asc'], f"step6 导入后千面大师丢失: {s}"
    assert n1 in w1 and n3 in w2, f"step6 导入后 ascW 不符: n1={n1} w1={w1} n3={n3} w2={w2}"
    assert (fm.get('1') or fm.get(1)) == '32805' and (fm.get('2') or fm.get(2)) == '46444', f"step6 导入后 fm 不符: {s}"
    print(f"step6 OK: 导出/导入回环 (ascW {len(w1)}+{len(w2)} 节点, fm 两组绑定)")

    assert not errs, f"页面报错: {errs[:3]}"
    print('ALL PASS: test_ascboard')
