# -*- coding: utf-8 -*-
"""v0.9.21 E2E: 官方ID映射 file:// 兜底
打包 exe 以 file:// 加载 index.html → 所有 fetch 失败 → 数据走 data.js (不含 ids)。
修复前: IDREV 空 → 导出被动点是裸数字 ID ('26572'), 游戏报 Unrecognised passive key。
修复后: boot 自动 loadScript('data/maxroll_ids.js') (window.__POE2_IDS) → exportId 输出官方字符串 key。
"""
import os
import sys
from playwright.sync_api import sync_playwright


def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': 1200, 'height': 800})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        # 模拟打包 exe: 拦截所有 fetch (file:// 下 fetch 全部失败)
        pg.add_init_script("""
          window.__blockFetch = true;
          const _of = window.fetch ? window.fetch.bind(window) : null;
          window.fetch = (u, o) => {
            if (window.__blockFetch) return Promise.reject(new Error('file://-blocked'));
            return _of ? _of(u, o) : Promise.reject(new Error('no fetch'));
          };
        """)
        pg.goto('http://localhost:8642/index.html')
        pg.evaluate('() => localStorage.clear()')
        pg.reload()
        pg.wait_for_timeout(2600)

        # 数据应经 data.js 兜底加载成功
        assert pg.evaluate("() => !!window.__poeplan.TREE && Object.keys(window.__poeplan.TREE.nodes).length > 1000"), \
            'file:// 模拟下 tree 未加载'
        n = pg.evaluate("() => Object.keys(IDREV).length")
        assert n > 4000, f'IDREV 未通过 maxroll_ids.js 兜底加载: {n}'
        assert pg.evaluate("() => IDMAP['26572']") is not None or pg.evaluate("() => IDREV['26572']"), '26572 不在映射里'
        assert pg.evaluate("() => exportId('26572')") == 'daze_7', \
            f"exportId('26572') 应为官方 key 'daze_7': {pg.evaluate('() => exportId(26572)')}"
        assert pg.evaluate("() => exportId('11495')") == 'AscendancyMonk1Start', 'exportId 11495 错误'

        # 端到端: file:// 环境下导出 .build → 被动点应为官方字符串 key (游戏可识别)
        exp = pg.evaluate("""() => {
            const st = window.__poeplan.state();
            const others = Object.entries(window.__poeplan.TREE.nodes)
              .filter(([k, n]) => !n.a && !n.j && k !== '26572').slice(0, 2).map(([k]) => k);
            st.stages[0].nodes = ['26572', ...others];
            return window.__poeplan.buildExportObj();
        }""")
        ids = [p_['id'] for p_ in exp.get('passives', [])]
        assert 'daze_7' in ids, f'26572 未映射为官方 key: {ids[:5]}'
        assert all(not i.isdigit() for i in ids), f'导出含裸数字 ID: {ids}'

        # 恢复 fetch 后正常模式也不受影响
        pg.evaluate("() => { window.__blockFetch = false; }")
        assert pg.evaluate("() => exportId('26572')") == 'daze_7'

        assert not errs, f'页面 JS 错误: {errs[:3]}'
        b.close()
        print('IDS E2E PASS')


if __name__ == '__main__':
    try:
        main()
    except AssertionError as e:
        print('FAIL:', e)
        sys.exit(1)
    except Exception as e:
        import traceback
        traceback.print_exc()
        sys.exit(2)
