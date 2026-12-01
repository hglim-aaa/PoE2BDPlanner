# -*- coding: utf-8 -*-
"""v0.9.14 UI 截图: 失落珠宝词缀池 前/后缀过滤按钮 + 极大型前缀"""
import os, sys, threading, time, http.server, socketserver
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8699

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)
    def log_message(self, *a): pass

srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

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
    pg.goto(f"http://127.0.0.1:{PORT}/index.html")
    pg.wait_for_timeout(2500)
    for _ in range(20):
        if pg.evaluate("() => !!window.__poeplan"): break
        pg.wait_for_timeout(500)
    JS_PID = pg.evaluate("() => { const T = window.__poeplan.TREE; for (const [pid, n] of Object.entries(T.nodes)) if (n.j) return pid; return null; }")
    NEIGH = pg.evaluate(f"""() => {{
        const T = window.__poeplan.TREE; const n = T.nodes['{JS_PID}'];
        for (const e of T.edges) {{
            if ((e.a === '{JS_PID}' && !T.nodes[e.b].a) || (e.b === '{JS_PID}' && !T.nodes[e.a].a))
                return e.a === '{JS_PID}' ? e.b : e.a;
        }} return null;
    }}""")
    pg.evaluate(f"""() => {{
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        for (const q of ['{NEIGH}', '{JS_PID}']) if (!cur.nodes.includes(q)) cur.nodes.push(q);
        document.querySelector('#allocMode .btn[data-m="0"]').click();
        openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }});
    }}""")
    pg.wait_for_timeout(300)
    pg.evaluate("() => { [...document.querySelectorAll('#jewelMenu button')].find(b => b.textContent.includes('失落珠宝')).click(); }")
    pg.wait_for_timeout(300)
    pg.evaluate("() => { [...document.querySelectorAll('#jewelMenu button')].find(b => b.textContent.includes('失落的红玉')).click(); }")
    pg.wait_for_timeout(400)
    pg.click('#jwnGens .pm-mod-kind[data-g="前缀"]')
    pg.wait_for_timeout(200)
    pg.fill('#jwnSearch', '范围')
    pg.wait_for_timeout(200)
    pg.screenshot(path=os.path.join(ROOT, '_ui_jwn_gens.png'), full_page=False)
    print("saved _ui_jwn_gens.png")
    b.close()
srv.shutdown()
