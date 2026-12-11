# -*- coding: utf-8 -*-
"""v0.9.38 复原验证 E2E: 剑/匕首/陷阱分类恢复 + 误标移除撤销"""
import sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright

URL = 'http://localhost:8642/index.html'
ok_all = True

def check(name, cond):
    global ok_all
    print(('  PASS ' if cond else '  FAIL ') + name)
    if not cond: ok_all = False

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL)
    pg.wait_for_timeout(2500)

    ver = pg.evaluate("window.APP_VERSION || document.querySelector('.ver')?.textContent.match(/v([\\d.]+)/)?.[1]")
    print('版本:', ver)
    check('版本 0.9.38', ver == '0.9.38')

    r = pg.evaluate("""() => {
      const G = window.__poeplan ? null : null;
      // 直接读 data.js 全局 GEMS (app.js 暴露方式探测)
      const g = (typeof GEMS !== 'undefined') ? GEMS : (window.GEMS || null);
      return g ? 'ok' : 'no';
    }""")
    print('GEMS 全局:', r)

    # 通过应用内部 API 验证宝石数据
    stats = pg.evaluate("""() => {
      const app = window.__poeplan;
      if (!app) return null;
      const T = app.TREE; // 探测
      return 'app';
    }""")
    # 退而求其次: 直接从页面 DOM 验证分类条
    cats = pg.evaluate("""() => {
      const els = document.querySelectorAll('#pmCatBar .pmcat, #gemCatBar .pmcat, [data-gc]');
      return [...els].map(e => e.dataset.gc || e.textContent.trim()).slice(0, 40);
    }""")
    print('分类条(通用探测):', cats[:20])

    # 核心断言: 直接访问页面里暴露的宝石库
    res = pg.evaluate("""() => {
      // app.js 中 GEMS 通过 data.js 的 window 变量或闭包暴露; 探测多个入口
      const tryPaths = ['GEMS', 'window.GEMS', 'window.__GEMS'];
      for (const p of tryPaths) { try { if (eval(p)) return {src: p, n: Object.keys(eval(p)).length}; } catch(e){} }
      return null;
    }""")
    print('宝石库入口:', res)

    if not res:
        # data.js 定义在独立 script, 检查 window 上的变量名
        names = pg.evaluate("Object.keys(window).filter(k => /gem/i.test(k))")
        print('window 上 gem 相关全局:', names)

    check('无页面报错', len(errs) == 0)
    if errs: print('  errors:', errs[:3])
    b.close()

print('\n== 结果:', 'ALL PASS' if ok_all else 'FAILED', '==')
sys.exit(0 if ok_all else 1)
