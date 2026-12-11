# -*- coding: utf-8 -*-
"""v0.9.24 e2e: 赛季数据源切换 — make_season 打包器 / 菜单切换 / 持久化 / 切回内置"""
import json, os, shutil, subprocess, sys, threading, http.server, socketserver

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BASE)
PORT = 8645
PACK_ID = 'tpack'

sys.path.insert(0, BASE)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)
    def log_message(self, *a): pass


def run_make_season(*args):
    r = subprocess.run([sys.executable, os.path.join(BASE, 'make_season.py'), *args],
                       capture_output=True, text=True, encoding='utf-8')
    assert r.returncode == 0, f'make_season {args} 失败: {r.stderr}'
    return r.stdout


def cleanup():
    """恢复环境: 清单移除测试赛季 + 删除数据包目录"""
    try:
        run_make_season('--id', PACK_ID, '--remove')
    except AssertionError:
        pass
    d = os.path.join(BASE, 'seasons', PACK_ID)
    if os.path.isdir(d):
        shutil.rmtree(d)


def main():
    cleanup()
    # 1. 打包器: 当前根数据 → 赛季数据包
    out = run_make_season('--id', PACK_ID, '--name', '测试赛季')
    assert PACK_ID in out and '2 个赛季' in out, f'打包器输出异常: {out}'
    pack_js = os.path.join(BASE, 'seasons', PACK_ID, 'data.js')
    assert os.path.isfile(pack_js), '数据包未生成'
    txt = open(pack_js, encoding='utf-8').read()
    assert '__POE2_SEASON_PACK' in txt and '"name":"测试赛季"' in txt, '数据包内容异常'
    # 清单: 内置置顶 + 数据包在列
    man = open(os.path.join(BASE, 'seasons.js'), encoding='utf-8').read()
    assert '"builtin": true' in man and f'data/seasons/{PACK_ID}/data.js' in man, '清单未更新'
    print('PASS 打包器: 数据包 + 清单生成正确')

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

        # 2. 默认: 内置赛季, 按钮可见并显示内置名
        assert pg.evaluate("window.__poeplan.season().id") == '', '默认应为内置赛季'
        btn_txt = pg.eval_on_selector('#seasonBtn', 'e => e.textContent')
        assert btn_txt == '内置数据', f'按钮应显示 内置数据, 实际 {btn_txt}'
        assert pg.evaluate("document.getElementById('seasonBtn').style.display") != 'none', '两个赛季时按钮应可见'
        node_cnt = pg.evaluate("Object.keys(window.__poeplan.TREE.nodes).length")
        assert node_cnt > 4000, f'内置树节点数异常: {node_cnt}'
        print('PASS 默认内置赛季')

        # 3. 菜单切换到测试数据包 → 整页重载 → 数据包生效
        pg.click('#seasonBtn')
        pg.wait_for_selector('#seasonMenu', timeout=3000)
        items = pg.eval_on_selector_all('#seasonMenu button', 'els => els.map(e => e.textContent.trim())')
        assert len(items) == 2 and any('测试赛季' in x for x in items) and any('内置数据' in x for x in items), f'菜单项异常: {items}'
        with pg.expect_navigation():
            pg.click('#seasonMenu button[data-s="' + PACK_ID + '"]')
        pg.wait_for_function("window.__poeplan && window.__poeplan.TREE", timeout=25000)
        assert pg.evaluate("window.__poeplan.season().id") == PACK_ID, '切换后应加载数据包赛季'
        assert pg.evaluate("window.__poeplan.season().name") == '测试赛季'
        btn_txt = pg.eval_on_selector('#seasonBtn', 'e => e.textContent')
        assert btn_txt == '测试赛季', f'按钮应显示 测试赛季, 实际 {btn_txt}'
        cnt2 = pg.evaluate("Object.keys(window.__poeplan.TREE.nodes).length")
        assert cnt2 == node_cnt, f'数据包树节点数应与内置一致: {cnt2} vs {node_cnt}'
        # 数据包赛季下渲染完好 (节点图标路径 = 根 assets; 节点默认 display:none 视口裁剪 → 用 attached)
        pg.wait_for_selector('#treeSvg .node', timeout=8000, state='attached')
        print('PASS 切换到数据包赛季')

        # 4. 持久化: 直接再刷新一次, 仍是数据包赛季
        pg.reload()
        pg.wait_for_function("window.__poeplan && window.__poeplan.TREE", timeout=25000)
        assert pg.evaluate("window.__poeplan.season().id") == PACK_ID, '刷新后赛季选择应保留'
        print('PASS 赛季选择持久化')

        # 5. 加点 + 导出在数据包赛季下正常 (树数据同构)
        pg.evaluate("""() => {
          const P = window.__poeplan;
          const start = P.TREE.classes[0].start;
          const adj = new Map();
          for (const e of P.TREE.edges) {
            (adj.get(e.a) || adj.set(e.a, new Set()).get(e.a)).add(e.b);
            (adj.get(e.b) || adj.set(e.b, new Set()).get(e.b)).add(e.a);
          }
          const st = P.state(); const cur = st.stages[0];
          cur.nodes.push(start);
          let frontier = [start];
          for (let i = 0; i < 30 && frontier.length; i++) {
            const nxt = [];
            for (const a of frontier) for (const nb of (adj.get(a) || [])) {
              const n = P.TREE.nodes[nb];
              if (n && !n.a && !n.j && !n.m && !cur.nodes.includes(nb)) { cur.nodes.push(nb); nxt.push(nb); if (cur.nodes.length > 25) break; }
            }
            frontier = nxt;
          }
        }""")
        obj = pg.evaluate("window.__poeplan.buildExportObj()")
        assert obj and obj.get('passives') and len(obj['passives']) >= 5, \
            f'数据包赛季下导出应正常 (passives={len((obj or {}).get("passives") or [])})'
        print('PASS 数据包赛季下加点+导出')

        # 6. 切回内置
        pg.click('#seasonBtn')
        pg.wait_for_selector('#seasonMenu', timeout=3000)
        with pg.expect_navigation():
            pg.click('#seasonMenu button[data-s=""]')
        pg.wait_for_function("window.__poeplan && window.__poeplan.TREE", timeout=25000)
        assert pg.evaluate("window.__poeplan.season().id") == '', '切回内置失败'
        print('PASS 切回内置赛季')

        assert not errs, f'页面报错: {errs[:3]}'
        b.close()
    srv.shutdown()

    # 7. --remove: 清单移除, 数据包目录保留
    run_make_season('--id', PACK_ID, '--remove')
    man = open(os.path.join(BASE, 'seasons.js'), encoding='utf-8').read()
    assert PACK_ID not in man and '"builtin": true' in man, '移除后清单异常'
    assert os.path.isdir(os.path.join(BASE, 'seasons', PACK_ID)), '移除不应删目录'
    cleanup()
    print('PASS make_season --remove + 清理')
    print('\n全部通过: test_seasons (7 项)')


if __name__ == '__main__':
    try:
        main()
    finally:
        pass
