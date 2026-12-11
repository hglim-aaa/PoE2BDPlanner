# -*- coding: utf-8 -*-
"""v0.9.33b e2e: 从无到有隔空分配存活 (pruneOrphans 豁免) + 天赋搜索框高亮/跳转 + 小地图移除"""
import json, threading, http.server, socketserver, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8645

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

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1600, 'height': 950})
    pg.add_init_script("""
      const _of = window.fetch ? window.fetch.bind(window) : null;
      window.fetch = (u, o) => {
        const s = String(u);
        if (s.includes('raw.githubusercontent.com') || s.includes('jsdelivr')) return Promise.reject(new Error('test-blocked'));
        return _of ? _of(u, o) : Promise.reject(new Error('no fetch'));
      };
    """)
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"http://127.0.0.1:{PORT}/index.html")
    pg.wait_for_timeout(2200)

    # step0: 小地图已移除
    mm = pg.evaluate("() => ({ el: !!document.getElementById('miniMap'), fn: typeof window.initMiniMap })")
    assert not mm['el'], "step0 小地图 DOM 仍存在"
    print('step0 小地图移除 OK')

    # step1: 场景 — 孔 jid, 最近核心 ksid, 预分配 jid→ksid 整条路径 + 孔的其余普通邻居 (连通合法);
    #        镶无根之源绑定 ksid; fnTarget = 圈内且不与任何已分配点相邻的真正隔空节点
    setup = pg.evaluate("""() => {
        const T = window.__poeplan.TREE;
        const adj = {};
        for (const e of T.edges) {
            (adj[e.a] = adj[e.a] || new Set()).add(e.b);
            (adj[e.b] = adj[e.b] || new Set()).add(e.a);
        }
        const R2 = 840 * 840;
        const isPlain = n => n && !n.a && !n.j && !n.k && !n.cs && !n.m;
        const S = window.__poeplan.state();
        const start = window.__poeplan.TREE.classes[S.classIdx] && window.__poeplan.TREE.classes[S.classIdx].start;
        if (!start) return null;
        const bfsPath = (a, b, block) => {
            const prev = { [a]: null };
            const q = [a];
            while (q.length && prev[b] === undefined) {
                const u = q.shift();
                for (const v of (adj[u] || [])) {
                    const n = T.nodes[v];
                    if (prev[v] === undefined && n && !n.a && !(block && block.has(v))) { prev[v] = u; q.push(v); }
                }
            }
            if (prev[b] === undefined) return null;
            const out = [];
            for (let u = b; u; u = prev[u]) out.push(u);
            return out;
        };
        for (const [jid, jn] of Object.entries(T.nodes)) {
            if (!jn.j) continue;
            const plains = [...(adj[jid] || [])].filter(o => isPlain(T.nodes[o]));
            if (plains.length < 2) continue;
            // 最近核心
            let ks = null, bd = 1e18;
            for (const [pid, n] of Object.entries(T.nodes)) {
                if (!n.k) continue;
                const d = (n.x - jn.x) ** 2 + (n.y - jn.y) ** 2;
                if (d < bd) { bd = d; ks = pid; }
            }
            if (!ks) continue;
            // 路径: 起点→孔, 孔→核心 (保证 pruneOrphans 两阶段连通校验都通过)
            const p1 = bfsPath(start, jid);
            if (!p1) continue;
            const p2 = bfsPath(jid, ks);
            if (!p2) continue;
            const alloc = new Set([...p1, ...p2, ...plains]);
            // 退点目标: 孔位普通邻居且不在两条路径上
            const onPath = new Set([...p1, ...p2]);
            const n2 = plains.find(o => !onPath.has(o));
            if (!n2) continue;
            // 真隔空目标: 圈内 + 不与任何已分配点相邻
            const kn = T.nodes[ks];
            let fnTarget = null;
            for (const [pid, n] of Object.entries(T.nodes)) {
                if (!isPlain(n)) continue;
                if (alloc.has(pid)) continue;
                if ([...(adj[pid] || [])].some(o => alloc.has(o))) continue;
                if ((n.x - kn.x) ** 2 + (n.y - kn.y) ** 2 <= R2) { fnTarget = pid; break; }
            }
            if (fnTarget) return { jid, ks, n2, fnTarget, alloc: [...alloc] };
        }
        return null;
    }""")
    assert setup and setup['fnTarget'], f"step1 场景构造失败: {setup}"
    pg.evaluate("""v => {
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        cur.nodes = v.alloc.slice();
        s.jewels = { [v.jid]: { t: 'fn', s: 0, fnk: v.ks } };
        document.querySelector('#allocMode .btn[data-m="0"]').click();
    }""", setup)
    pg.wait_for_timeout(300)
    print('step1 场景 OK:', {k: setup[k] for k in ('jid', 'ks', 'n2', 'fnTarget')}, f"预分配 {len(setup['alloc'])} 点")

    # step2: 点击圈内隔空节点 → 只分配该节点 (不铺路)
    click_node(pg, setup['fnTarget'])
    pg.wait_for_timeout(250)
    got = pg.evaluate(f"() => window.__poeplan.state().stages[window.__poeplan.state().activeStage].nodes.includes('{setup['fnTarget']}')")
    assert got, "step2 隔空分配失败"
    only = pg.evaluate(f"""() => {{
        const cur = window.__poeplan.state().stages[window.__poeplan.state().activeStage];
        return cur.nodes.length === {len(setup['alloc'])} + 1;   // 只 +1, 没有铺路新增
    }}""")
    assert only, "step2 隔空分配不应铺路"
    print('step2 隔空分配 OK (仅 +1 点, 无铺路)')

    # step3: 退掉无关点 n2 (触发 pruneOrphans) → 隔空点必须存活
    click_node(pg, setup['n2'])
    pg.wait_for_timeout(300)
    st = pg.evaluate(f"""() => {{
        const cur = window.__poeplan.state().stages[window.__poeplan.state().activeStage];
        return {{ nodes: cur.nodes.slice(), jid: '{setup['jid']}', ks: '{setup['ks']}', fn: '{setup['fnTarget']}', n2: '{setup['n2']}' }};
    }}""")
    assert setup['fnTarget'] in st['nodes'], f"step3 隔空点被 pruneOrphans 剪掉: {st}"
    assert setup['jid'] in st['nodes'] and setup['ks'] in st['nodes'], f"step3 孔/核心被误剪: {st}"
    assert setup['n2'] not in st['nodes'], f"step3 n2 应已退掉: {st}"
    print('step3 pruneOrphans 豁免 OK (隔空点存活)')

    # step4: 搜索框 — 输入关键词高亮 + 计数 + 视口外揭示
    hit = pg.evaluate("""() => {
        // 找一个确定有中文名的非升华 notable 的名字前两个字 (搜索范围不含升华节点)
        const T = window.__poeplan.TREE;
        for (const n of Object.values(T.nodes)) if (n.nt && !n.a && !n.m && n.n && n.n.length >= 2) return n.n.slice(0, 2);
        return null;
    }""")
    pg.fill('#treeSearch', hit)
    pg.wait_for_timeout(300)
    sr = pg.evaluate("""() => {
        const cnt = document.getElementById('searchCount');
        const fhlOn = [...document.querySelectorAll('#treeSvg g.node circle[stroke="#f2c14e"]')]
            .filter(c => c.style.display !== 'none').length;
        // 找一个视口外的命中节点是否被强制揭示
        const T = window.__poeplan.TREE;
        const rect = document.getElementById('treeSvg').getBoundingClientRect();
        let farShown = 0, farTotal = 0;
        document.querySelectorAll('#treeSvg g.node circle[stroke="#f2c14e"]').forEach(c => {
            if (c.style.display === 'none') return;
            const g = c.closest('g.node');
            const n = T.nodes[g.dataset.pid];
            if (!n) return;
            const sx = n.x * window.__poeplan.view().k + window.__poeplan.view().tx;
            const sy = n.y * window.__poeplan.view().k + window.__poeplan.view().ty;
            if (sx < 0 || sy < 0 || sx > rect.width || sy > rect.height) { farTotal++; if (g.style.display !== 'none') farShown++; }
        });
        return { cnt: cnt && !cnt.hidden ? cnt.textContent : '', fhlOn, farShown, farTotal };
    }""")
    assert sr['cnt'] and '个匹配' in sr['cnt'] and not sr['cnt'].startswith('0'), f"step4 计数异常: {sr}"
    assert sr['fhlOn'] > 0, f"step4 无金圈高亮: {sr}"
    assert sr['farTotal'] == 0 or sr['farShown'] == sr['farTotal'], f"step4 视口外未全部揭示: {sr}"
    print(f"step4 搜索高亮 OK: '{hit}' → {sr['cnt']}, 金圈 {sr['fhlOn']} 个, 视口外揭示 {sr['farShown']}/{sr['farTotal']}")

    # step5: 回车跳转到匹配区域 (视图变化 + 命中进入视口)
    k0 = pg.evaluate("() => window.__poeplan.view().k")
    pg.press('#treeSearch', 'Enter')
    pg.wait_for_timeout(300)
    inview = pg.evaluate("""() => {
        const T = window.__poeplan.TREE, v = window.__poeplan.view();
        const rect = document.getElementById('treeSvg').getBoundingClientRect();
        let n = 0;
        document.querySelectorAll('#treeSvg g.node circle[stroke="#f2c14e"]').forEach(c => {
            if (c.style.display === 'none') return;
            const g = c.closest('g.node');
            const nd = T.nodes[g.dataset.pid];
            if (!nd) return;
            const sx = nd.x * v.k + v.tx, sy = nd.y * v.k + v.ty;
            if (sx >= 0 && sy >= 0 && sx <= rect.width && sy <= rect.height) n++;
        });
        return n;
    }""")
    k1 = pg.evaluate("() => window.__poeplan.view().k")
    assert inview > 0 and k1 != k0, f"step5 回车跳转失败: inview={inview} k {k0}→{k1}"
    print(f"step5 回车跳转 OK: 视口内命中 {inview} 个, k {k0:.2f}→{k1:.2f}")

    # step6: Esc 清空
    pg.press('#treeSearch', 'Escape')
    pg.wait_for_timeout(250)
    sr2 = pg.evaluate("""() => ({
        q: document.getElementById('treeSearch').value,
        cnt: document.getElementById('searchCount').hidden,
        fhlOn: [...document.querySelectorAll('#treeSvg g.node circle[stroke="#f2c14e"]')].filter(c => c.style.display !== 'none').length,
    })""")
    assert sr2['q'] == '' and sr2['cnt'] and sr2['fhlOn'] == 0, f"step6 Esc 清空失败: {sr2}"
    print('step6 Esc 清空 OK')

    assert not errs, f"页面报错: {errs[:3]}"
    print('页面无报错')
    print('\n全部通过 ✓')
    b.close()
srv.shutdown()
