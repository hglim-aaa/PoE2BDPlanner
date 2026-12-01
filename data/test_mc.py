# -*- coding: utf-8 -*-
"""二选一专精节点 e2e: 中枢占1点 / 选项只记录效果 / 切换 / 取消"""
import json, os, sys, threading, http.server, socketserver, functools

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def serve(port=8765):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=BASE)
    class Srv(socketserver.TCPServer):
        allow_reuse_address = True
    srv = Srv(('127.0.0.1', port), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port

CLICK_JS = """(pid) => {
    const el = document.querySelector(`#treeSvg .node[data-pid="${pid}"]`);
    if (!el) return 'no el: ' + pid;
    el.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    return 'ok';
}"""

STATE_JS = """() => {
    const s = window.__poeplan.state();
    const cur = s.stages[s.activeStage];
    return { asc: (cur.asc||[]).slice().sort(), mc: Object.assign({}, cur.mc||{}),
             gems: (s.skillPlans[0].gems||[]).map(g => g.id) };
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

        # 选 游侠 + 锐眼(Ranger1)
        pg.evaluate("""() => {
            const cs = document.getElementById('classSel');
            cs.value = '1'; cs.dispatchEvent(new Event('change'));
            const as = document.getElementById('ascSel');
            as.value = 'Ranger1'; as.dispatchEvent(new Event('change'));
        }""")
        pg.wait_for_timeout(400)

        HUB, OPT_A, OPT_B, VIA = '42416', '41875', '59542', '61461'

        # 1) 点击选项A → 中枢+路径占2点, mc 记录 A (选项本身不占点)
        pg.evaluate(CLICK_JS, OPT_A); pg.wait_for_timeout(200)
        st = pg.evaluate(STATE_JS)
        assert set(st['asc']) == {HUB, VIA}, f'step1 asc: {st["asc"]}'
        assert st['mc'] == {HUB: OPT_A}, f'step1 mc: {st["mc"]}'
        assert OPT_A not in st['asc'] and OPT_B not in st['asc'], f'选项不应占点: {st["asc"]}'

        # 2) 点击选项B → 切换效果, 点数不变
        pg.evaluate(CLICK_JS, OPT_B); pg.wait_for_timeout(200)
        st = pg.evaluate(STATE_JS)
        assert st['mc'] == {HUB: OPT_B}, f'step2 mc: {st["mc"]}'
        assert set(st['asc']) == {HUB, VIA}, f'step2 asc 变了: {st["asc"]}'

        # 3) 再点已选中的 B → 整体取消 (中枢+效果; 61461 与升华起点直连, 作为独立占点保留)
        pg.evaluate(CLICK_JS, OPT_B); pg.wait_for_timeout(200)
        st = pg.evaluate(STATE_JS)
        assert st['asc'] == [VIA] and st['mc'] == {}, f'step3 取消失败: {st}'

        # 4) 直接点中枢 → 占点但效果未选
        pg.evaluate(CLICK_JS, HUB); pg.wait_for_timeout(200)
        st = pg.evaluate(STATE_JS)
        assert set(st['asc']) == {HUB, VIA} and st['mc'] == {}, f'step4: {st}'

        # 5) 中枢已分配 → 点选项A 确定效果, 不重复扣点
        pg.evaluate(CLICK_JS, OPT_A); pg.wait_for_timeout(200)
        st = pg.evaluate(STATE_JS)
        assert st['mc'] == {HUB: OPT_A} and set(st['asc']) == {HUB, VIA}, f'step5: {st}'

        # 6) 点中枢 → 取消整体 (mc 一并清除)
        pg.evaluate(CLICK_JS, HUB); pg.wait_for_timeout(200)
        st = pg.evaluate(STATE_JS)
        assert st['asc'] == [VIA] and st['mc'] == {}, f'step6: {st}'

        # 7) 旧存档迁移: 选项当普通点计入 → reload 后转中枢+效果, 点数 3→2
        pg.evaluate("""() => {
            const s = window.__poeplan.state();
            const cur = s.stages[s.activeStage];
            cur.asc = ['61461', '42416', '41875'];   // 旧格式: 路径+中枢+选项
            save();
        }""")
        pg.reload(); pg.wait_for_timeout(2000)
        mig = pg.evaluate(STATE_JS)
        assert set(mig['asc']) == {HUB, VIA} and mig['mc'] == {HUB: OPT_A}, f'step7 reload: {mig}'

        b.close()
    if errs:
        print('页面错误:', errs[:5]); sys.exit(1)
    print('MC E2E PASS')

if __name__ == '__main__':
    main()
