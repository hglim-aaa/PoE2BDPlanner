# -*- coding: utf-8 -*-
"""1.0 天赋树 e2e: 数据加载 / 新职业 / 升华切换 / 渲染完整性"""
import json
import os
import sys
import time

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

from playwright.sync_api import sync_playwright


def main():
    errs = []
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
        pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
        pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
        pg.goto('http://localhost:8642/index.html')
        pg.evaluate('() => localStorage.clear()')
        pg.reload()
        pg.wait_for_timeout(2500)

        assert pg.evaluate('() => typeof window.__poeplan === "object"'), 'poeplan 未初始化'

        # --- 数据完整性 ---
        info = pg.evaluate("""() => {
            const T = window.__poeplan.TREE;
            const manifold = Object.values(T.nodes).find(n => n.en === 'Manifold Master');
            return {
                nodeCount: Object.keys(T.nodes).length,
                edgeCount: T.edges.length,
                classes: T.classes.map(c => ({name: c.name, cn: c.cn, asc: c.asc.map(a => a.n)})),
                manifold: manifold ? {a: manifold.a, s0: manifold.s[0], ic: manifold.ic} : null,
                mountain: !!Object.values(T.nodes).find(n => n.en === "Mountain's Favour"),
                winter: !!Object.values(T.nodes).find(n => n.en === 'One with Winter'),
            };
        }""")
        assert info['nodeCount'] == 5592, f'节点数 {info["nodeCount"]}'
        assert info['edgeCount'] > 6000, f'边数 {info["edgeCount"]}'
        cls_names = {c['name'] for c in info['classes']}
        assert {'Duelist', 'Shadow'} <= cls_names, f'缺新职业: {cls_names}'
        duelist = next(c for c in info['classes'] if c['name'] == 'Duelist')
        assert duelist['cn'] == '决斗者' and '武器大师' in duelist['asc'] and '骑士' in duelist['asc'], duelist
        assert info['manifold'] and info['manifold']['a'] == 'Duelist1', info['manifold']
        assert '获得一个额外武器组' in info['manifold']['s0'], info['manifold']['s0']
        assert info['mountain'] and info['winter'], '冰系升华节点缺失'
        print(f"节点 {info['nodeCount']}, 边 {info['edgeCount']}, 职业 {len(info['classes'])}")
        print(f"Manifold Master: a={info['manifold']['a']} ic={info['manifold']['ic']}")

        # --- 图标文件齐全性 (新增节点) ---
        missing_icons = pg.evaluate("""() => {
            const T = window.__poeplan.TREE;
            return Object.values(T.nodes).filter(n => n.ic && !n.a).length;
        }""")
        # 磁盘校验
        import glob
        icons_dir = os.path.join(BASE, '..', 'assets', 'icons')
        have = set(os.listdir(icons_dir))
        tree = json.load(open(os.path.join(BASE, 'tree.json'), encoding='utf-8'))
        miss = [n['ic'] for n in tree['nodes'].values()
                if n.get('ic') and n['ic'] + '.png' not in have]
        assert not miss, f'图标缺失 {len(miss)}: {miss[:5]}'
        print(f'图标文件齐全 ({len(have)} 个)')

        # --- UI: 切换到决斗者 ---
        idx = pg.evaluate("""() => {
            const sel = document.getElementById('classSel');
            const i = [...sel.options].findIndex(o => o.textContent.includes('决斗者'));
            return i;
        }""")
        assert idx >= 0, '决斗者不在职业下拉里'
        pg.select_option('#classSel', str(idx))
        pg.evaluate("() => document.getElementById('classSel').dispatchEvent(new Event('change'))")
        pg.wait_for_timeout(800)
        # 升华下拉
        ascs = pg.evaluate("""() => [...document.getElementById('ascSel').options].map(o => o.textContent)""")
        assert any('武器大师' in a for a in ascs) and any('骑士' in a for a in ascs), ascs
        # 选武器大师 → 渲染升华节点
        pg.evaluate("""() => {
            const sel = document.getElementById('ascSel');
            const i = [...sel.options].findIndex(o => o.textContent.includes('武器大师'));
            sel.value = sel.options[i].value;
            sel.dispatchEvent(new Event('change'));
        }""")
        pg.wait_for_timeout(800)
        rendered = pg.evaluate("""() => document.querySelectorAll('#treeSvg .node').length""")
        assert rendered > 300, f'渲染节点过少: {rendered}'
        print(f'决斗者+武器大师: 升华选项 {ascs}, 渲染节点 {rendered}')

        # 暗影同理
        idx2 = pg.evaluate("""() => {
            const sel = document.getElementById('classSel');
            return [...sel.options].findIndex(o => o.textContent.includes('暗影'));
        }""")
        pg.select_option('#classSel', str(idx2))
        pg.evaluate("() => document.getElementById('classSel').dispatchEvent(new Event('change'))")
        pg.wait_for_timeout(600)
        ascs2 = pg.evaluate("""() => [...document.getElementById('ascSel').options].map(o => o.textContent)""")
        assert any('刺客' in a for a in ascs2), ascs2
        print(f'暗影升华选项: {ascs2}')

        assert not errs, errs
        print('ALL TREE10 TESTS PASSED')

        # --- 职业出门节点替换 (overridePairs) ---
        ov_info = pg.evaluate("""() => {
            const P = window.__poeplan, T = P.TREE;
            const witch = T.classes.find(c => c.name === 'Witch');
            const src = witch.ov && witch.ov['4739'];
            // 切到女巫后 4739 应显示替换版名字
            const selW = [...document.getElementById('classSel').options].findIndex(o => o.textContent.includes('女巫'));
            document.getElementById('classSel').value = selW;
            document.getElementById('classSel').dispatchEvent(new Event('change'));
            const nWitch = P.TREE.nodes['4739'].n;
            // 切到魔巫 (Sorceress, 无覆盖)
            const selS = [...document.getElementById('classSel').options].findIndex(o => o.textContent.includes('魔巫'));
            document.getElementById('classSel').value = selS;
            document.getElementById('classSel').dispatchEvent(new Event('change'));
            const nSorc = P.TREE.nodes['4739'].n;
            return {hasOv: !!src, tgt: src || null, nWitch, nSorc,
                    ovnHas: !!(src && P.TREE.ovn[src])};
        }""")
        assert ov_info['hasOv'], '女巫缺出门节点替换映射'
        assert ov_info['ovnHas'], '替换目标不在 ovn'
        assert ov_info['nWitch'] != ov_info['nSorc'], f"替换未生效: 两职业同名 {ov_info['nWitch']}"
        print(f"出门替换: 魔巫={ov_info['nSorc']} / 女巫={ov_info['nWitch']} (目标 {ov_info['tgt']})")

        # 升华级替换 (深渊巫妖)
        asc_ov = pg.evaluate("""() => {
            const T = window.__poeplan.TREE;
            const witch = T.classes.find(c => c.name === 'Witch');
            const abyss = (witch.asc || []).find(a => (a.ov && Object.keys(a.ov).length));
            return {name: abyss && abyss.n, ovCount: abyss && Object.keys(abyss.ov || {}).length};
        }""")
        assert asc_ov['ovCount'], '深渊巫妖升华级替换缺失'
        print(f"升华级替换: {asc_ov['name']} {asc_ov['ovCount']} 对")

        b.close()


if __name__ == '__main__':
    main()
