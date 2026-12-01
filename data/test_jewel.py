# -*- coding: utf-8 -*-
"""v0.8.6 珠宝孔范围圈 e2e: 右键插珠宝/换尺寸/退点移除/无根之源开关/导出导入"""
import json, threading, time, http.server, socketserver, functools, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8643

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)
    def log_message(self, *a): pass

srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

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
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"http://127.0.0.1:{PORT}/index.html")
    pg.wait_for_timeout(2200)

    STATE_JS = """() => {
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        return { nodes: cur.nodes.slice(), jewels: s.jewels, fnOn: s.fnOn,
                 circles: document.querySelectorAll('#treeSvg g[style*="pointer-events: none"] > circle, #treeSvg > g > g:nth-child(4) circle').length };
    }"""
    def export_pid(pid):
        return pg.evaluate("p => { const m = window.__poeplan.IDMAP || {}; for (const [k, v] of Object.entries(m)) if (String(v) === String(p)) return k; return p; }", pid)
    # 找一个珠宝孔 (先职业选游标/任意, 用数据接口找树上珠宝孔 pid)
    JS_PID = pg.evaluate("""() => {
        const T = window.__poeplan.TREE;
        for (const [pid, n] of Object.entries(T.nodes)) if (n.j) return pid;
        return null;
    }""")
    assert JS_PID, "树上没有珠宝孔"
    # 珠宝孔必须有相邻已分配节点才能点到; 找它的一个相邻普通节点先点亮, 再右键
    NEIGH = pg.evaluate(f"""() => {{
        const T = window.__poeplan.TREE;
        const n = T.nodes['{JS_PID}'];
        // 找树上与珠宝孔相连的边
        for (const e of T.edges) {{
            if ((e.a === '{JS_PID}' && !T.nodes[e.b].a) || (e.b === '{JS_PID}' && !T.nodes[e.a].a)) {{
                return e.a === '{JS_PID}' ? e.b : e.a;
            }}
        }}
        return null;
    }}""")
    assert NEIGH, "珠宝孔无主树相邻节点"

    # 1) 邻节点属某阶段: 直接把邻点+珠宝孔放进当前阶段, 再右键珠宝孔
    pg.evaluate(f"""() => {{
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        for (const p of ['{NEIGH}', '{JS_PID}']) if (!cur.nodes.includes(p)) cur.nodes.push(p);
        window.__poeplan.refreshTreeVisual();
        // 手动触发 refreshAll 等价: 派发? 直接调用 state 无 refreshAll; 用刷新按钮路径
    }}""")
    # refreshAll 未导出 → 通过切换 allocMode 触发一次完整刷新
    pg.evaluate("() => { document.querySelector('#allocMode .btn[data-m=\"0\"]').click(); }")
    pg.wait_for_timeout(300)
    st = pg.evaluate(STATE_JS)
    assert st['nodes'] == [NEIGH, JS_PID] or set(st['nodes']) >= {NEIGH, JS_PID}, f"step1 {st}"

    # 2) 右键珠宝孔 → 菜单出现 → 选 失落珠宝 小盘 (用 JS 直调右键, 视口裁剪下元素不可见)
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(200)
    assert not pg.evaluate("() => document.getElementById('jewelMenu').hidden"), "右键菜单未弹出"
    pg.evaluate("""() => {
        const btns = [...document.querySelectorAll('#jewelMenu button')];
        btns.find(b => b.textContent.includes('半径 1000（小盘）')).click();
    }""")
    pg.wait_for_timeout(200)
    st = pg.evaluate(STATE_JS)
    assert st['jewels'].get(JS_PID) == {'t': 'lost', 's': 0}, f"step2 插入失败: {st}"
    n_circles = pg.evaluate(f"""() => {{
        const g = document.querySelectorAll('#treeSvg > g > g');
        // gJewels 是 gWorld 的第4个子层
        for (const layer of g) {{
            if (layer.style.pointerEvents === 'none') return layer.querySelectorAll('circle').length;
        }}
        return 0;
    }}""")
    assert n_circles >= 1, f"step2 范围圈未绘制: {n_circles}"

    # 3) 换成可控变形 中环带
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(150)
    pg.evaluate("""() => {
        const btns = [...document.querySelectorAll('#jewelMenu button')];
        btns.find(b => b.textContent.includes('中环带 1100–1400')).click();
    }""")
    pg.wait_for_timeout(150)
    st = pg.evaluate(STATE_JS)
    assert st['jewels'][JS_PID] == {'t': 'muta', 's': 3}, f"step3 {st}"

    # 4) 无根之源开关 → 每个核心天赋一个圈
    pg.check('#fnToggle'); pg.wait_for_timeout(250)
    n_fn = pg.evaluate("""() => {
        const s = window.__poeplan.state();
        const layers = [...document.querySelectorAll('#treeSvg > g > g')];
        const jl = layers.find(l => l.style.pointerEvents === 'none');
        return jl.querySelectorAll('circle').length;
    }""")
    n_ks = pg.evaluate("() => Object.values(window.__poeplan.TREE.nodes).filter(n => n.k).length")
    assert n_fn >= n_ks, f"step4 无根之源圈数 {n_fn} < 核心天赋 {n_ks}"
    st = pg.evaluate(STATE_JS)
    assert st['fnOn'] is True

    # 5) 退掉珠宝孔点数 → 珠宝自动移除
    pg.evaluate(f"""() => {{
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        const i = cur.nodes.indexOf('{JS_PID}');
        if (i >= 0) cur.nodes.splice(i, 1);
        document.querySelector('#allocMode .btn[data-m="0"]').click();
    }}""")
    pg.wait_for_timeout(250)
    st = pg.evaluate(STATE_JS)
    assert JS_PID not in st['jewels'], f"step5 退点未移除珠宝: {st['jewels']}"

    # 6) 导出 → 导入 roundtrip (重新插入珠宝 + 开关)
    pg.evaluate(f"""() => {{
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        if (!cur.nodes.includes('{JS_PID}')) cur.nodes.push('{JS_PID}');
        document.querySelector('#allocMode .btn[data-m="0"]').click();
        s.jewels['{JS_PID}'] = {{ t: 'dark', s: 1 }};
        s.fnOn = true;
        document.querySelector('#allocMode .btn[data-m="1"]').click();
        document.querySelector('#allocMode .btn[data-m="0"]').click();
    }}""")
    obj = pg.evaluate(f"""() => {{
        const s = window.__poeplan.state();
        return {{ name: 'jewel-test',
                  passives: [{{ id: '{NEIGH}', level_interval: [1, 100] }},
                             {{ id: '{JS_PID}', level_interval: [1, 100] }}],
                  skills: [],
                  jewels: s.jewels, from_nothing: s.fnOn }};
    }}""")
    pg.evaluate("obj => window.__poeplan.doImport(obj)", obj)
    pg.wait_for_timeout(400)
    st = pg.evaluate(STATE_JS)
    assert st['jewels'].get(JS_PID) == {'t': 'dark', 's': 1} and st['fnOn'] is True, f"step6 roundtrip: {st}"
    assert pg.evaluate("() => document.getElementById('fnToggle').checked") is True, "开关状态未同步"

    # 7) 官方 schema 合规导出: 珠宝信息走 additional_text, 无 choice/jewels/from_nothing 自定义字段
    pg.evaluate(f"""() => {{
        const s = window.__poeplan.state();
        s.jewels['{JS_PID}'] = {{ t: 'lost', s: 1 }};
        s.fnOn = true;
    }}""")
    obj2 = pg.evaluate("() => window.__poeplan.buildExportObj()")
    ats = [p.get('additional_text', '') for p in obj2['passives'] if p['id'] == export_pid(JS_PID)]
    assert ats and '[jw lost 1]' in ats[0] and '中盘 (半径1150)' in ats[0], f"step7 additional_text: {ats}"
    assert '[fn]' in (obj2.get('description') or ''), f"step7 description: {obj2.get('description')}"
    flat = json.dumps(obj2, ensure_ascii=False)
    for bad in ['"choice"', '"jewels"', '"from_nothing"']:
        assert bad not in flat, f"step7 存在不合官方 schema 的字段 {bad}"

    # 8) 新格式 roundtrip: additional_text/description 标记 → 导入还原珠宝+开关
    pg.evaluate("() => { const s = window.__poeplan.state(); s.jewels = {}; s.fnOn = false; document.querySelector('#allocMode .btn[data-m=\"0\"]').click(); }")
    pg.evaluate("o => window.__poeplan.doImport(o)", obj2)
    pg.wait_for_timeout(400)
    st = pg.evaluate(STATE_JS)
    assert st['jewels'].get(JS_PID) == {'t': 'lost', 's': 1} and st['fnOn'] is True, f"step8 roundtrip: {st}"

    assert not errs, f"页面报错: {errs[:3]}"
    print("JEWEL E2E PASS")
    b.close()
srv.shutdown()
