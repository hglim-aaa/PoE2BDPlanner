# -*- coding: utf-8 -*-
"""v0.9.33 升华多选一变体 e2e:
1. 数据: 变体节点带 vs (含中文词条/授予技能名), 新四升华全覆盖
2. 交互: 点击已分配变体节点 → 选择菜单; 切换变体; 退点
3. 汇总: 属性汇总计入已选变体词条
4. 导出: additional_text 带「多选一已选: … [mv <id>:<下标>]」
5. 导入: 机器标记 + 旧版纯文本两种通道恢复 mcv
"""
import json, threading, time, http.server, socketserver, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8644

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

def menu_texts(pg):
    return pg.evaluate("() => [...document.querySelectorAll('#jewelMenu button')].map(b => b.textContent)")

def menu_click(pg, text):
    ok = pg.evaluate("""t => {
        const b = [...document.querySelectorAll('#jewelMenu button')].find(x => x.textContent.includes(t));
        if (!b) return false;
        b.click(); return true;
    }""", text)
    assert ok, f"菜单里找不到按钮: {text}"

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

    # step1: 数据 — 15 个变体节点全部带 vs; 新四升华代表节点检查
    info = pg.evaluate("""() => {
        const T = window.__poeplan.TREE;
        const ids = ['635','57008','30726','52121','36189','11312','42151','15622',
                     '18158','60287','57141','16433','3781','52395','42416'];
        return ids.map(id => {
            const n = T.nodes[id];
            return { id, name: n && n.n, hasVs: !!(n && n.vs), k: n ? n.vs.length : 0,
                     g: n && n.vs ? n.vs.filter(v => v.g).length : 0 };
        });
    }""")
    bad = [r for r in info if not r['hasVs'] or r['k'] < 2]
    assert not bad, f"step1 变体数据缺失: {bad}"
    bl = next(r for r in info if r['id'] == '36189')   # 战旗领主 5 选 1 军旗
    assert bl['k'] == 5 and bl['g'] == 5, f"step1 战旗领主应 5 变体全授技: {bl}"
    lt = next(r for r in info if r['id'] == '52121')   # 引领圣战 2 词条变体
    assert lt['k'] == 2 and lt['g'] == 0, f"step1 引领圣战应 2 词条变体: {lt}"
    print('step1 数据 OK (15 节点, 战旗领主 5 军旗, 引领圣战 2 词条)')

    # step2: 交互 — 直接把引领圣战放进当前方案升华, 点击节点应弹出变体菜单
    pg.evaluate("""() => {
        const s = window.__poeplan.state();
        s.ascId = 'Duelist2';
        const cur = s.stages[s.activeStage];
        cur.asc = ['52121'];
        delete cur.mcv;
        document.querySelector('#allocMode .btn[data-m="0"]').click();
    }""")
    pg.wait_for_timeout(300)
    click_node(pg, '52121')
    pg.wait_for_timeout(200)
    txts = menu_texts(pg)
    assert any('选择其一生效' in t for t in txts), f"step2 菜单头缺失: {txts}"
    assert sum(1 for t in txts if t.startswith('1.') or t.startswith('2.')) == 2, f"step2 应 2 个变体项: {txts}"
    assert any('退掉该升华点' in t for t in txts), f"step2 退点按钮缺失: {txts}"
    print('step2 变体菜单 OK:', txts[:3])

    # step3: 切换变体 → st.mcv 记录 + toast
    menu_click(pg, '1.')
    pg.wait_for_timeout(250)
    mcv = pg.evaluate("() => window.__poeplan.state().stages[window.__poeplan.state().activeStage].mcv")
    assert mcv.get('52121') == 0, f"step3 mcv 应为 0: {mcv}"

    # step4: 再点节点 → 菜单里变体1带✓; 切到变体2
    click_node(pg, '52121'); pg.wait_for_timeout(150)
    on_items = pg.evaluate("() => [...document.querySelectorAll('#jewelMenu button.jm-on')].map(b => b.textContent)")
    assert len(on_items) == 1 and on_items[0].startswith('1.'), f"step4 变体1 应带✓: {on_items}"
    menu_click(pg, '2.')
    pg.wait_for_timeout(250)
    mcv = pg.evaluate("() => window.__poeplan.state().stages[window.__poeplan.state().activeStage].mcv")
    assert mcv.get('52121') == 1, f"step4 mcv 应切换为 1: {mcv}"
    print('step3/4 变体切换 OK (0 → 1)')

    # step5: 属性汇总 — 应含变体2词条 (被包围时伤害总增 15%)
    pg.wait_for_timeout(200)
    ss = pg.evaluate("() => document.querySelector('#statSum').textContent")
    assert '被包围时，伤害总增 15%' in ss, f"step5 属性汇总缺变体词条: {ss[:200]}"
    print('step5 属性汇总含已选变体词条 OK')

    # step6: 导出 — additional_text 带人话 + [mv id:1] 标记
    obj = pg.evaluate("() => window.__poeplan.buildExportObj()")
    item = next((x for x in obj['passives'] if 'mv ' in (x.get('additional_text') or '')), None)
    assert item, f"step6 导出缺 [mv 标记: {[p.get('additional_text') for p in obj['passives']]}"
    at = item['additional_text']
    assert '多选一已选' in at and ':1]' in at, f"step6 标记格式异常: {at}"
    print('step6 导出 OK:', at[:120])

    # step7: 导入回放 — 清空后 doImport, mcv/asc 恢复
    pg.evaluate("""obj => {
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        cur.asc = []; delete cur.mcv;
        window.__poeplan.doImport(obj);
    }""", obj)
    pg.wait_for_timeout(400)
    st2 = pg.evaluate("""() => {
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        return { asc: cur.asc.slice(), mcv: cur.mcv || {} };
    }""")
    assert '52121' in st2['asc'], f"step7 导入后升华缺失: {st2}"
    assert st2['mcv'].get('52121') == 1, f"step7 导入后 mcv 应为 1: {st2}"
    print('step7 导入回放 OK (asc + mcv=1)')

    # step8: 旧版纯文本导入 (无 [mv 标记, 只有「多选一已选: 变体2词条」)
    obj2 = json.loads(json.dumps(obj))
    import re as _re
    for x in obj2['passives']:
        if x.get('additional_text') and '[mv ' in x['additional_text']:
            x['additional_text'] = _re.sub(r'\s*\[mv \S+:\d+\]', '', x['additional_text'])
    pg.evaluate("""obj => {
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        cur.asc = []; delete cur.mcv;
        window.__poeplan.doImport(obj);
    }""", obj2)
    pg.wait_for_timeout(400)
    st3 = pg.evaluate("""() => {
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        return { asc: cur.asc.slice(), mcv: cur.mcv || {} };
    }""")
    assert st3['mcv'].get('52121') == 1, f"step8 纯文本回退导入失败: {st3}"
    print('step8 旧版纯文本回退导入 OK')

    # step9: 退点 — 菜单 ✕ 清理 asc+mcv
    click_node(pg, '52121'); pg.wait_for_timeout(150)
    menu_click(pg, '退掉该升华点')
    pg.wait_for_timeout(250)
    st4 = pg.evaluate("""() => {
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        return { asc: cur.asc.slice(), mcv: cur.mcv || {} };
    }""")
    assert '52121' not in st4['asc'] and not st4['mcv'], f"step9 退点未清理: {st4}"
    print('step9 退点清理 OK')

    assert not errs, f"页面报错: {errs[:3]}"
    print('页面无报错')
    print('\n全部通过 ✓')
    b.close()
srv.shutdown()
