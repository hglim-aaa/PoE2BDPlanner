# -*- coding: utf-8 -*-
"""v0.9.6 e2e: 力抗黑暗固定中盘菜单 + 更新自检横幅 (mock fetch)"""
import threading, http.server, socketserver, sys, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
PORT = 8644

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

    # ---- 1) 力抗黑暗: 传奇珠宝子级选中 → 固定小盘 s=0 + 词缀弹窗 ----
    JS_PID = pg.evaluate("""() => {
        const T = window.__poeplan.TREE;
        for (const [pid, n] of Object.entries(T.nodes)) if (n.j) return pid;
        return null;
    }""")
    NEIGH = pg.evaluate(f"""() => {{
        const T = window.__poeplan.TREE;
        for (const e of T.edges) {{
            if (e.a === '{JS_PID}' && !T.nodes[e.b].a) return e.b;
            if (e.b === '{JS_PID}' && !T.nodes[e.a].a) return e.a;
        }}
        return null;
    }}""")
    assert NEIGH, "珠宝孔无主树相邻节点"
    pg.evaluate(f"""() => {{
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        for (const q of ['{NEIGH}', '{JS_PID}']) if (!cur.nodes.includes(q)) cur.nodes.push(q);
        document.querySelector('#allocMode .btn[data-m="0"]').click();
    }}""")
    pg.wait_for_timeout(250)
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(200)
    root_btns = pg.evaluate("() => [...document.querySelectorAll('#jewelMenu button')].map(b=>b.textContent)")
    assert any('传奇珠宝' in t for t in root_btns) and any('失落珠宝' in t for t in root_btns), f"根菜单: {root_btns}"
    pg.evaluate("""() => { [...document.querySelectorAll('#jewelMenu button')].find(b => b.textContent.includes('传奇珠宝')).click(); }""")
    pg.wait_for_timeout(400)
    pg.evaluate("""() => { [...document.querySelectorAll('#jewelMenu button')].find(b => b.textContent.includes('抗衡黑暗')).click(); }""")
    pg.wait_for_timeout(400)
    st = pg.evaluate("() => window.__poeplan.state().jewels")
    assert st.get(JS_PID, {}).get('t') == 'dark' and st.get(JS_PID, {}).get('s') == 0, f"力抗黑暗插入: {st}"
    assert not pg.evaluate("() => document.getElementById('jewelNoteDlg').hidden"), "力抗词缀弹窗未打开"
    pg.evaluate("() => document.getElementById('jwnClose').click()")
    pg.wait_for_timeout(150)
    # 渲染半径应为 1000 (官方 base radius)
    r = pg.evaluate(f"""() => {{
        const layers = [...document.querySelectorAll('#treeSvg > g > g')];
        const jl = layers.find(l => l.style.pointerEvents === 'none');
        for (const c of jl.querySelectorAll('circle'))
            if (Math.abs(+c.getAttribute('r') - 1000) < 1 && Math.abs(+c.getAttribute('cx') - window.__poeplan.TREE.nodes['{JS_PID}'].x) < 1) return +c.getAttribute('r');
        return 0;
    }}""")
    assert r == 1000, f"力抗黑暗圈半径 {r} != 1000"
    # additional_text 人话核对
    note = pg.evaluate("() => jewelNote({ t: 'dark', s: 0 })")
    assert '力抗黑暗' in note and '小盘 (半径1000)' in note, f"jewelNote: {note}"

    # ---- 2) 更新自检: mock fetch ----
    pg.evaluate("""() => {
        window.__mockVer = null;
        window.fetch = async () => ({ ok: true, json: async () => window.__mockVer });
    }""")
    # 2a) 有新版本
    pg.evaluate("() => { window.__mockVer = { version: '9.9.9', url: 'https://example.com/rel' }; }")
    pg.evaluate("() => window.__poeplan.checkUpdate(true)")
    pg.wait_for_timeout(300)
    assert not pg.evaluate("() => document.getElementById('updBanner').hidden"), "新版本横幅未显示"
    txt = pg.evaluate("() => document.getElementById('updText').textContent")
    assert '9.9.9' in txt and 'v0.9.14' in txt, f"横幅文本: {txt}"
    # 2b) 已是最新
    pg.evaluate("() => { window.__mockVer = { version: '0.9.7', url: '' }; }")
    pg.evaluate("() => window.__poeplan.checkUpdate(true)")
    pg.wait_for_timeout(300)
    assert pg.evaluate("() => document.getElementById('updBanner').hidden"), "无新版时横幅应隐藏"
    # 2c) fetch 失败静默
    pg.evaluate("() => { window.fetch = async () => { throw new Error('offline'); }; }")
    pg.evaluate("() => window.__poeplan.checkUpdate(false)")
    pg.wait_for_timeout(300)
    assert pg.evaluate("() => document.getElementById('updBanner').hidden"), "失败时横幅应保持隐藏"
    # 2d) 手动检查 + 失败 → toast 提示
    pg.evaluate("() => window.__poeplan.checkUpdate(true)")
    pg.wait_for_timeout(300)
    t = pg.evaluate("() => document.getElementById('toast').textContent")
    assert '无法连接' in t or '检查更新失败' in t, f"失败提示: {t}"
    ver = pg.evaluate("() => window.__poeplan.APP_VERSION")
    assert ver == '0.9.14', f"APP_VERSION: {ver}"

    assert not errs, f"页面报错: {errs[:3]}"
    print("UPD E2E PASS")
    b.close()
srv.shutdown()
