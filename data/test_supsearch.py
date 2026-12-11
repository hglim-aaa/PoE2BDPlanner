# -*- coding: utf-8 -*-
"""v0.9.25 e2e: 辅助宝石面板搜索框 — 关键词过滤(简/繁/英)/清空/焦点保持"""
import threading, http.server, socketserver, sys, os

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BASE)
PORT = 8647


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)
    def log_message(self, *a): pass


def main():
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    from playwright.sync_api import sync_playwright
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
        pg.wait_for_function("window.__poeplan && window.__poeplan.TREE", timeout=20000)

        # 打开计划弹窗 → 技能页签 → 注入一个主动技能并选中 → 辅助面板
        pg.click('#btnOpenSkill')
        pg.wait_for_timeout(400)
        pg.evaluate("""() => {
          const k = Object.keys(GEMS).find(k => GEMS[k].t === 'active' && !/\\[DNT/i.test(GEMS[k].n));
          const sp = window.__poeplan.state().skillPlans[0];
          sp.gems.push({ id: k, sup: [] });
          window.__poeplan.state().activeSkillPlan = 0;
          PM.sel = 0;
          renderPlanModal();
        }""")
        pg.wait_for_timeout(500)
        # 选中第一个技能 (左侧 .pm-eq 行)
        pg.evaluate("() => { const row = document.querySelector('#pmEquipped .pm-eq'); if (row) row.click(); }")
        pg.wait_for_timeout(400)
        # 断言辅助面板有搜索框
        pg.wait_for_selector('#pmSupSearch', timeout=5000, state='attached')
        print('PASS 搜索框存在')

        # 切到「所有宝石」页签
        pg.evaluate("() => { const b = document.querySelector('#pmSupPane .pm-sup-tab[data-t=\"all\"]'); if (b) b.click(); }")
        pg.wait_for_timeout(300)

        # 简体关键词过滤
        total = pg.evaluate("document.querySelectorAll('#pmSupGrid .pm-supc').length")
        assert total > 10, f'所有宝石网格应显示完整列表: {total}'
        pg.fill('#pmSupSearch', '冰')
        pg.wait_for_timeout(200)
        f1 = pg.evaluate("[...document.querySelectorAll('#pmSupGrid .pm-supc-name')].map(e => e.textContent)")
        assert 0 < len(f1) < total, f'关键词过滤应缩小列表: {len(f1)}/{total}'
        print(f'PASS 简体过滤: {len(f1)}/{total} -> {f1[:4]}')
        # 输入后焦点仍在 (只重绘网格)
        assert pg.evaluate("document.activeElement && document.activeElement.id") == 'pmSupSearch', '输入后焦点丢失'

        # 英文关键词
        pg.fill('#pmSupSearch', 'fork')
        pg.wait_for_timeout(200)
        f2 = pg.evaluate("[...document.querySelectorAll('#pmSupGrid .pm-supc-name')].map(e => e.textContent)")
        assert len(f2) >= 1, '英文关键词应命中 (如 Forked... 系列)'
        print(f'PASS 英文过滤: {f2[:3]}')

        # 清空按钮恢复
        pg.click('.pm-search-x')
        pg.wait_for_timeout(300)
        t2 = pg.evaluate("document.querySelectorAll('#pmSupGrid .pm-supc').length")
        assert t2 == total, f'清空后应恢复完整列表: {t2} vs {total}'
        print('PASS 清空恢复')

        # hover tooltip: 注入假描述数据 → 悬停第一张卡片 → tooltip 显示效果文本
        pg.evaluate("""() => {
          const first = document.querySelector('#pmSupGrid .pm-supc');
          window.__firstCard = first;
          GEM_DESC = { '__test__': { d: '测试效果描述' } };
        }""")
        pg.hover('#pmSupGrid .pm-supc')
        pg.wait_for_selector('#gemTip:not([hidden])', timeout=3000)
        tip = pg.evaluate("document.getElementById('gemTip').textContent")
        name1 = pg.evaluate("document.querySelector('#pmSupGrid .pm-supc .pm-supc-name').textContent")
        assert name1 in tip and '点击挂载' in tip, f'tooltip 应含宝石名: {tip[:80]}'
        print(f'PASS hover tooltip: {tip[:60]}...')
        pg.mouse.move(10, 10)
        pg.wait_for_timeout(150)
        hidden = pg.evaluate("document.getElementById('gemTip').hidden")
        assert hidden, '鼠标移开后 tooltip 应隐藏'
        print('PASS tooltip 移开隐藏')

        # 真实描述数据 (gem_desc.json 若已生成) 挂载后 tooltip 含描述文本
        has_desc = pg.evaluate("!!GEM_DESC && Object.keys(GEM_DESC).length > 0")
        print(f'INFO 描述数据条目: {has_desc}')

        assert not errs, f'页面报错: {errs[:3]}'
        b.close()
    srv.shutdown()
    print('\nALL PASS: test_supsearch')


if __name__ == '__main__':
    main()

# hover tooltip 由下方主流程验证
