# -*- coding: utf-8 -*-
"""v0.9.13 珠宝 e2e: 分层右键菜单 (添加珠宝→传奇/失落/稀有) / 分支 / 词缀池 / 无根之源核心 / 导出导入"""
import json, threading, time, http.server, socketserver, sys, os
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

def circles(pg):
    return pg.evaluate("""() => {
        const layers = [...document.querySelectorAll('#treeSvg > g > g')];
        const jl = layers.find(l => l.style.pointerEvents === 'none');
        return jl ? jl.querySelectorAll('circle').length : 0;
    }""")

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

    STATE_JS = """() => {
        const s = window.__poeplan.state();
        const cur = s.stages[s.activeStage];
        return { nodes: cur.nodes.slice(), jewels: s.jewels, fnOn: s.fnOn };
    }"""
    def export_pid(pid):
        return pg.evaluate("p => { const m = window.__poeplan.IDMAP || {}; for (const [k, v] of Object.entries(m)) if (String(v) === String(p)) return k; return p; }", pid)
    JS_PID = pg.evaluate("""() => {
        const T = window.__poeplan.TREE;
        for (const [pid, n] of Object.entries(T.nodes)) if (n.j) return pid;
        return null;
    }""")
    assert JS_PID, "树上没有珠宝孔"
    NEIGH = pg.evaluate(f"""() => {{
        const T = window.__poeplan.TREE;
        const n = T.nodes['{JS_PID}'];
        for (const e of T.edges) {{
            if ((e.a === '{JS_PID}' && !T.nodes[e.b].a) || (e.b === '{JS_PID}' && !T.nodes[e.a].a)) {{
                return e.a === '{JS_PID}' ? e.b : e.a;
            }}
        }}
        return null;
    }}""")
    assert NEIGH, "珠宝孔无主树相邻节点"
    KS_PID = pg.evaluate("() => { const T = window.__poeplan.TREE; for (const [pid, n] of Object.entries(T.nodes)) if (n.k) return pid; return null; }")
    assert KS_PID, "树上没有核心天赋"

    def setup_socket():
        pg.evaluate(f"""() => {{
            const s = window.__poeplan.state();
            const cur = s.stages[s.activeStage];
            for (const p of ['{NEIGH}', '{JS_PID}']) if (!cur.nodes.includes(p)) cur.nodes.push(p);
            s.jewels = {{}};
            document.querySelector('#allocMode .btn[data-m="0"]').click();
        }}""")
        pg.wait_for_timeout(250)

    def menu_click(txt):
        # 真实鼠标点击 (mousedown+click): 可捕获 "同步重渲染致菜单误关" 类回归
        pg.locator('#jewelMenu button', has_text=txt).first.click()
        pg.wait_for_timeout(300)

    def assert_menu_open(tag):
        assert not pg.evaluate("() => document.getElementById('jewelMenu').hidden"), f"{tag} 菜单被误关闭"

    setup_socket()

    # 1) 根菜单: 添加珠宝 三分类
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(200)
    assert not pg.evaluate("() => document.getElementById('jewelMenu').hidden"), "右键菜单未弹出"
    root_txt = pg.evaluate("() => [...document.querySelectorAll('#jewelMenu button')].map(b=>b.textContent).join('|')")
    for need in ['传奇珠宝', '失落珠宝', '稀有珠宝', '自由备注']:
        assert need in root_txt, f"step1 根菜单缺 {need}: {root_txt}"

    # 2) 传奇珠宝 → 英雄的悲歌 → 分支选择 (真实点击, 校验菜单不被误关)
    menu_click('传奇珠宝')
    assert_menu_open("step2 传奇列表")
    uq_txt = pg.evaluate("() => [...document.querySelectorAll('#jewelMenu button')].map(b=>b.textContent).join('|')")
    assert '英雄的悲歌' in uq_txt and '无根之源' in uq_txt, f"step2 传奇列表: {uq_txt[:200]}"
    menu_click('‹ 返回')
    assert_menu_open("step2 返回根层")
    root_txt2 = pg.evaluate("() => [...document.querySelectorAll('#jewelMenu button')].map(b=>b.textContent).join('|')")
    assert '传奇珠宝' in root_txt2 and '稀有珠宝' in root_txt2, f"step2 返回后根层: {root_txt2[:150]}"
    menu_click('传奇珠宝')
    menu_click('英雄的悲歌')
    assert_menu_open("step2 分支层")
    br_txt = pg.evaluate("() => [...document.querySelectorAll('#jewelMenu button')].map(b=>b.textContent).join('|')")
    assert 'Vorana' in br_txt and 'Amanamu' in br_txt and '‹ 返回' in br_txt, f"step2 分支层: {br_txt[:300]}"
    menu_click('Vorana')
    st = pg.evaluate(STATE_JS)
    jw2 = st['jewels'].get(JS_PID) or {}
    assert jw2.get('uq') == 'Heroic_Tragedy' and jw2.get('uqv') == 'Vorana' and jw2.get('t') == '', f"step2 状态: {jw2}"
    assert circles(pg) >= 1, f"step2 半径1500圈未绘制"
    # 菜单应已关闭 (pickAndClose)
    assert pg.evaluate("() => document.getElementById('jewelMenu').hidden"), "step2 选择分支后菜单未关闭"

    # 3) 力抗黑暗 → 词缀池弹窗 (25条) 多选
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(150)
    menu_click('传奇珠宝'); pg.wait_for_timeout(300)
    menu_click('抗衡黑暗'); pg.wait_for_timeout(400)
    assert not pg.evaluate("() => document.getElementById('jewelNoteDlg').hidden"), "step3 词缀弹窗未打开"
    n_rows = pg.evaluate("() => document.querySelectorAll('#jwnUqList .jwn-uq').length")
    assert n_rows == 25, f"step3 力抗词缀池 {n_rows} != 25"
    pg.fill('#jwnSearch', '额外冰霜伤害'); pg.wait_for_timeout(150)
    assert pg.evaluate("() => document.querySelectorAll('#jwnUqList .jwn-uq').length") == 1, "step3 搜索过滤失败"
    pg.click('#jwnUqList .jwn-uq'); pg.wait_for_timeout(100)
    pg.fill('#jwnNoteTxt', '自定义备注A')
    pg.click('#jwnSave'); pg.wait_for_timeout(200)
    jw3 = pg.evaluate(STATE_JS)['jewels'].get(JS_PID) or {}
    assert jw3.get('uq') == 'Against_the_Darkness' and jw3.get('t') == 'dark' and jw3.get('s') == 0, f"step3 状态: {jw3}"
    assert jw3.get('affs') == [{'src': 'Against_the_Darkness', 'i': 4}] and jw3.get('note') == '自定义备注A', f"step3 affs: {jw3}"
    assert circles(pg) >= 1, "step3 力抗小盘未绘制"

    # 4) 可控变形 → 环带选择
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(150)
    menu_click('传奇珠宝'); pg.wait_for_timeout(300)
    menu_click('可控变形'); pg.wait_for_timeout(250)
    menu_click('中环带 1100–1400'); pg.wait_for_timeout(200)
    jw4 = pg.evaluate(STATE_JS)['jewels'].get(JS_PID) or {}
    assert jw4.get('uq') == 'Controlled_Metamorphosis' and jw4.get('t') == 'muta' and jw4.get('s') == 3, f"step4 状态: {jw4}"

    # 5) 无根之源 → 核心天赋选择 (单选) → 圈画在核心天赋上
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(150)
    menu_click('传奇珠宝'); pg.wait_for_timeout(300)
    menu_click('无根之源'); pg.wait_for_timeout(400)
    assert not pg.evaluate("() => document.getElementById('jewelNoteDlg').hidden"), "step5 核心选择弹窗未打开"
    n_ks = pg.evaluate("() => document.querySelectorAll('#jwnUqList .jwn-uq').length")
    total_ks = pg.evaluate("() => Object.values(window.__poeplan.TREE.nodes).filter(n => n.k).length")
    assert n_ks == total_ks, f"step5 核心列表 {n_ks} != {total_ks}"
    pg.evaluate(f"""() => {{
        const rows = [...document.querySelectorAll('#jwnUqList .jwn-uq')];
        rows.find(r => r.textContent.includes(window.__poeplan.TREE.nodes['{KS_PID}'].n)).click();
    }}""")
    pg.wait_for_timeout(150)
    assert pg.evaluate(f"""() => (window.__poeplan.state().jewels['{JS_PID}']||{{}}).fnk === '{KS_PID}'"""), "step5 fnk 未设置"
    pg.click('#jwnSave'); pg.wait_for_timeout(200)
    jw5 = pg.evaluate(STATE_JS)['jewels'].get(JS_PID) or {}
    assert jw5.get('t') == 'fn' and jw5.get('uq') == 'From_Nothing' and jw5.get('fnk') == KS_PID, f"step5 状态: {jw5}"
    assert circles(pg) >= 1, "step5 无根之源圈未绘制"

    # 6) 失落珠宝 → 基底四选一 → 该基底专属词缀池 (前缀/后缀分组)
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(150)
    menu_click('失落珠宝')
    assert_menu_open("step6 基底层")
    base_txt = pg.evaluate("() => [...document.querySelectorAll('#jewelMenu button')].map(b=>b.textContent).join('|')")
    for need in ['失落的红玉', '失落的翡翠', '失落的蓝玉', '失落的宝钻']:
        assert need in base_txt, f"step6 基底缺 {need}: {base_txt[:250]}"
    menu_click('失落的红玉'); pg.wait_for_timeout(200)
    assert not pg.evaluate("() => document.getElementById('jewelNoteDlg').hidden"), "step6 失落词缀弹窗未打开"
    ttl6 = pg.evaluate("() => document.getElementById('jwnTitle').textContent")
    assert '失落的红玉' in ttl6, f"step6 弹窗标题: {ttl6}"
    n_rows = pg.evaluate("() => document.querySelectorAll('#jwnUqList .jwn-uq').length")
    assert n_rows == 54, f"step6 红玉专属词缀池 {n_rows} != 54"
    grp_txt = pg.evaluate("() => [...document.querySelectorAll('#jwnUqList .jwn-grp')].map(g=>g.textContent)")
    assert any('前缀' in g for g in grp_txt) and any('后缀' in g for g in grp_txt), f"step6 前后缀分组缺失: {grp_txt}"
    first_grp = pg.evaluate("() => document.querySelector('#jwnUqList .jwn-grp') && document.querySelector('#jwnUqList .jwn-grp').textContent")
    assert '前缀' in first_grp, f"step6 首组应为前缀: {first_grp}"
    # 6a) 前/后缀过滤按钮 (与装备词缀面板一致)
    chips = pg.evaluate("() => [...document.querySelectorAll('#jwnGens .pm-mod-kind')].map(e=>e.dataset.g)")
    assert chips == ['全部', '前缀', '后缀'], f"step6a 过滤chips: {chips}"
    n_sfx_exp = pg.evaluate("() => { const J = window.__poeplan.JEWELS(); return J ? J.lost_bases.find(x=>x.key==='Ruby').rows.filter(r=>r.ps==='后缀').length : 0; }")
    n_pfx_exp = pg.evaluate("() => { const J = window.__poeplan.JEWELS(); return J ? J.lost_bases.find(x=>x.key==='Ruby').rows.filter(r=>r.ps==='前缀').length : 0; }")
    pg.click('#jwnGens .pm-mod-kind[data-g="后缀"]'); pg.wait_for_timeout(120)
    n_sfx = pg.evaluate("() => document.querySelectorAll('#jwnUqList .jwn-uq').length")
    assert n_sfx == n_sfx_exp, f"step6a 红玉后缀数 {n_sfx} != {n_sfx_exp}"
    assert pg.evaluate("() => document.querySelector('#jwnUqList .jwn-uq .jwn-uq-mods').textContent.includes('范围内的小型天赋效果提高')"), "step6a 后缀过滤后首行应为后缀词缀"
    pg.click('#jwnGens .pm-mod-kind[data-g="前缀"]'); pg.wait_for_timeout(120)
    n_pfx = pg.evaluate("() => document.querySelectorAll('#jwnUqList .jwn-uq').length")
    assert n_pfx == n_pfx_exp, f"step6a 红玉前缀数 {n_pfx} != {n_pfx_exp}"
    # 6b) 极大型范围升级 → 超大盘 1500
    pg.click('#jwnGens .pm-mod-kind[data-g="全部"]'); pg.wait_for_timeout(120)
    pg.fill('#jwnSearch', '极大型'); pg.wait_for_timeout(120)
    assert pg.evaluate("() => document.querySelectorAll('#jwnUqList .jwn-uq').length") == 1, "step6b 极大型搜索应命中1条"
    xl_txt = pg.evaluate("() => document.querySelector('#jwnUqList .jwn-uq .jwn-uq-mods').textContent")
    assert '将范围升级为极大型' in xl_txt and '500' in xl_txt, f"step6b 极大型文本: {xl_txt}"
    pg.click('#jwnUqList .jwn-uq'); pg.wait_for_timeout(100)
    pg.fill('#jwnSearch', ''); pg.wait_for_timeout(100)
    pg.click('#jwnSave'); pg.wait_for_timeout(200)
    jw6b = pg.evaluate(STATE_JS)['jewels'].get(JS_PID) or {}
    assert any(a['i'] == 2 for a in jw6b.get('affs') or []), f"step6b 极大型(i=2)未选中: {jw6b.get('affs')}"
    r_xl = pg.evaluate(f"""() => {{
        const layers = [...document.querySelectorAll('#treeSvg > g > g')];
        const jl = layers.find(l => l.style.pointerEvents === 'none');
        for (const c of jl.querySelectorAll('circle'))
            if (Math.abs(+c.getAttribute('cx') - window.__poeplan.TREE.nodes['{JS_PID}'].x) < 1) return +c.getAttribute('r');
        return 0;
    }}""")
    assert r_xl == 1500, f"step6b 极大型盘半径 {r_xl} != 1500"
    # 重开红玉池, 清词缀还原, 走原有多选流程
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(150)
    menu_click('失落珠宝')
    menu_click('失落的红玉'); pg.wait_for_timeout(200)
    pg.click('#jwnClearUq'); pg.wait_for_timeout(100)
    pg.click('#jwnClose'); pg.wait_for_timeout(100)
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(150)
    menu_click('失落珠宝')
    menu_click('失落的红玉'); pg.wait_for_timeout(200)
    pg.evaluate("() => { document.querySelectorAll('#jwnUqList .jwn-uq')[0].click(); document.querySelectorAll('#jwnUqList .jwn-uq')[1].click(); }")
    pg.wait_for_timeout(100)
    pg.click('#jwnSave'); pg.wait_for_timeout(200)
    jw6 = pg.evaluate(STATE_JS)['jewels'].get(JS_PID) or {}
    assert jw6.get('t') == 'lost' and jw6.get('base') == 'Ruby' and len(jw6.get('affs') or []) == 2, f"step6 状态: {jw6}"
    assert all(a['src'] == 'lost_Ruby' for a in jw6.get('affs') or []), f"step6 affs src 应为 lost_Ruby: {jw6.get('affs')}"
    assert circles(pg) >= 1, "step6 失落盘未绘制"
    # 搜索过滤仍可用
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(150)
    menu_click('失落珠宝')
    menu_click('失落的蓝玉'); pg.wait_for_timeout(200)
    assert '失落的蓝玉' in pg.evaluate("() => document.getElementById('jwnTitle').textContent"), "step6 蓝玉池标题"
    n_sa = pg.evaluate("() => document.querySelectorAll('#jwnUqList .jwn-uq').length")
    assert n_sa == 61, f"step6 蓝玉池 {n_sa} != 61"
    pg.fill('#jwnSearch', '冰霜'); pg.wait_for_timeout(150)
    n_t = pg.evaluate("() => document.querySelectorAll('#jwnUqList .jwn-uq').length")
    assert 0 < n_t < 61, f"step6 蓝玉池搜索: {n_t}"
    pg.click('#jwnClose'); pg.wait_for_timeout(100)

    # 7) 稀有珠宝 → 纯词缀无圈
    pg.evaluate(f"""() => openJewelMenu('{JS_PID}', {{ clientX: 400, clientY: 300 }})""")
    pg.wait_for_timeout(150)
    menu_click('稀有珠宝'); pg.wait_for_timeout(400)
    assert not pg.evaluate("() => document.getElementById('jewelNoteDlg').hidden"), "step7 稀有词缀弹窗未打开"
    assert pg.evaluate("() => document.querySelectorAll('#jwnUqList .jwn-uq').length") == 193, "step7 通用词缀池 != 193"
    grp7 = pg.evaluate("() => [...document.querySelectorAll('#jwnUqList .jwn-grp')].map(g=>g.textContent)")
    assert any('前缀' in g for g in grp7) and any('后缀' in g for g in grp7), f"step7 通用池前后缀分组缺失: {grp7}"
    pg.evaluate("() => { document.querySelectorAll('#jwnUqList .jwn-uq')[3].click(); }")
    pg.wait_for_timeout(100)
    pg.click('#jwnSave'); pg.wait_for_timeout(200)
    jw7 = pg.evaluate(STATE_JS)['jewels'].get(JS_PID) or {}
    assert len(jw7.get('affs') or []) == 1 and jw7.get('t') == '' and not jw7.get('uq'), f"step7 状态: {jw7}"
    assert circles(pg) == 0, f"step7 稀有珠宝不应画圈: {circles(pg)}"

    # 8) 导出官方 schema: 传奇+分支+词缀+[jxa] 标记
    pg.evaluate(f"""() => {{
        const s = window.__poeplan.state();
        s.jewels['{JS_PID}'] = {{ t: '', s: 0, uq: 'Undying_Hate', uqv: 'Kurgal',
            affs: [{{ src: 'Undying_Hate', i: 0 }}, {{ src: 'mods', i: 5 }}], note: '备注X' }};
        document.querySelector('#allocMode .btn[data-m="0"]').click();
    }}""")
    obj2 = pg.evaluate("() => window.__poeplan.buildExportObj()")
    ats = [p.get('additional_text', '') for p in obj2['passives'] if p['id'] == export_pid(JS_PID)]
    assert ats, "step8 导出缺珠宝孔条目"
    at = ats[0]
    assert '传奇珠宝: 不朽之恨' in at and '分支: 心智牺牲' in at, f"step8 传奇行: {at}"
    assert '[jwu Undying_Hate][jwv Kurgal]' in at, f"step8 标记: {at}"
    assert '[jxa Undying_Hate 0]' in at and '[jxa mods 5]' in at, f"step8 词缀行: {at}"
    assert '词缀备注: 备注X' in at
    flat = json.dumps(obj2, ensure_ascii=False)
    for bad in ['"choice"', '"jewels"', '"from_nothing"']:
        assert bad not in flat, f"step8 不合官方 schema 字段 {bad}"

    # 9) 导入还原: uq/uqv/affs/note + 无根之源 [jwf] 核心绑定
    pg.evaluate("() => { const s = window.__poeplan.state(); s.jewels = {}; document.querySelector('#allocMode .btn[data-m=\"0\"]').click(); }")
    pg.evaluate("o => window.__poeplan.doImport(o)", obj2)
    pg.wait_for_timeout(400)
    jw9 = pg.evaluate(STATE_JS)['jewels'].get(JS_PID) or {}
    assert jw9.get('uq') == 'Undying_Hate' and jw9.get('uqv') == 'Kurgal', f"step9 roundtrip: {jw9}"
    assert jw9.get('affs') == [{'src': 'Undying_Hate', 'i': 0}, {'src': 'mods', 'i': 5}], f"step9 affs: {jw9}"
    assert jw9.get('note') == '备注X', f"step9 note: {jw9}"
    # 无根之源 roundtrip
    pg.evaluate(f"""() => {{
        const s = window.__poeplan.state();
        s.jewels = {{}};
        s.jewels['{JS_PID}'] = {{ t: 'fn', s: 0, uq: 'From_Nothing', fnk: '{KS_PID}' }};
        document.querySelector('#allocMode .btn[data-m="0"]').click();
    }}""")
    obj3 = pg.evaluate("() => window.__poeplan.buildExportObj()")
    at3 = next(p.get('additional_text', '') for p in obj3['passives'] if p['id'] == export_pid(JS_PID))
    assert '[jwu From_Nothing]' in at3 and '[jwf ' in at3 and '绑定核心天赋' in at3, f"step9 FN导出: {at3}"
    pg.evaluate("() => { const s = window.__poeplan.state(); s.jewels = {}; document.querySelector('#allocMode .btn[data-m=\"0\"]').click(); }")
    pg.evaluate("o => window.__poeplan.doImport(o)", obj3)
    pg.wait_for_timeout(400)
    jw9b = pg.evaluate(STATE_JS)['jewels'].get(JS_PID) or {}
    assert jw9b.get('t') == 'fn' and jw9b.get('fnk') == KS_PID and jw9b.get('uq') == 'From_Nothing', f"step9 FN roundtrip: {jw9b}"
    assert circles(pg) >= 1, "step9 FN 导入后圈未绘制"

    # 9c) 失落珠宝 roundtrip: 基底 + 范围升级词缀 → 半径推导 1300
    pg.evaluate(f"""() => {{
        const s = window.__poeplan.state();
        s.jewels = {{}};
        s.jewels['{JS_PID}'] = {{ t: 'lost', s: 0, base: 'Ruby',
            affs: [{{ src: 'lost_Ruby', i: 1 }}, {{ src: 'lost_Ruby', i: 5 }}] }};
        document.querySelector('#allocMode .btn[data-m="0"]').click();
    }}""")
    obj4 = pg.evaluate("() => window.__poeplan.buildExportObj()")
    at4 = next(p.get('additional_text', '') for p in obj4['passives'] if p['id'] == export_pid(JS_PID))
    assert '失落的红玉' in at4 and '大盘 (半径1300)' in at4, f"step9c 失落导出: {at4}"
    assert '[jw lost 2]' in at4 and '[jxa lost_Ruby 1]' in at4, f"step9c 标记: {at4}"
    pg.evaluate("() => { const s = window.__poeplan.state(); s.jewels = {}; document.querySelector('#allocMode .btn[data-m=\"0\"]').click(); }")
    pg.evaluate("o => window.__poeplan.doImport(o)", obj4)
    pg.wait_for_timeout(400)
    jw9c = pg.evaluate(STATE_JS)['jewels'].get(JS_PID) or {}
    assert jw9c.get('t') == 'lost' and jw9c.get('base') == 'Ruby', f"step9c roundtrip: {jw9c}"
    assert jw9c.get('affs') == [{'src': 'lost_Ruby', 'i': 1}, {'src': 'lost_Ruby', 'i': 5}], f"step9c affs: {jw9c}"

    # 10) 旧版兼容: v0.9.12 格式 [jwu Heroic_Tragedy] 无分支 + 旧 jewels 字段 dark
    old_obj = {"name": "legacy", "passives": [
        {"id": export_pid(NEIGH), "level_interval": [1, 100]},
        {"id": export_pid(JS_PID), "level_interval": [1, 100],
         "additional_text": "传奇珠宝: 英雄的悲歌 — modtext [jwu Heroic_Tragedy]"}],
        "skills": [], "jewels": {JS_PID: {"t": "dark", "s": 1}}}
    pg.evaluate("o => window.__poeplan.doImport(o)", old_obj)
    pg.wait_for_timeout(400)
    jw10 = pg.evaluate(STATE_JS)['jewels'].get(JS_PID) or {}
    assert jw10.get('uq') == 'Heroic_Tragedy' and jw10.get('t') == 'dark', f"step10 legacy: {jw10}"

    # 11) 退掉珠宝孔点数 → 珠宝自动移除
    setup_socket()
    pg.evaluate(f"""() => {{
        const s = window.__poeplan.state();
        s.jewels['{JS_PID}'] = {{ t: 'lost', s: 1 }};
        document.querySelector('#allocMode .btn[data-m="0"]').click();
        const cur = s.stages[s.activeStage];
        const i = cur.nodes.indexOf('{JS_PID}');
        if (i >= 0) cur.nodes.splice(i, 1);
        document.querySelector('#allocMode .btn[data-m="0"]').click();
    }}""")
    pg.wait_for_timeout(250)
    st = pg.evaluate(STATE_JS)
    assert JS_PID not in st['jewels'], f"step11 退点未移除珠宝: {st['jewels']}"

    assert not errs, f"页面报错: {errs[:3]}"
    print("JEWEL E2E PASS")
    b.close()
srv.shutdown()
