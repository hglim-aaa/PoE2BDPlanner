# -*- coding: utf-8 -*-
"""v0.9.16 三态语言切换 (简→繁→英→简) + 六章预设方案 E2E:
默认方案 7 段 / 切换按钮 / 宝石·天赋·职业·分类·基底传奇换名 / 英文对照名 / 词缀面板基底名 / 持久化 / 切回简体
"""
import json

def pick_lang(pg, lang, wait=400):
    """v0.9.23 语言切换为三选菜单: 点按钮 → 点菜单项"""
    pg.click('#langBtn')
    pg.wait_for_timeout(120)
    pg.evaluate(f"() => document.querySelector(\'#langMenu [data-l={lang}]\').click()")
    pg.wait_for_timeout(wait)
import os, sys
from playwright.sync_api import sync_playwright

BASE_URL = 'http://localhost:8642/index.html'
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)))

def main():
    gems = json.load(open(os.path.join(DATA, 'gems.json'), encoding='utf-8'))
    tree = json.load(open(os.path.join(DATA, 'tree.json'), encoding='utf-8'))
    gk = next(k for k, g in gems.items() if g.get('ntw') and g['n'] != g['ntw'] and g.get('t') == 'active' and g.get('gc'))
    gem_sc, gem_tw, gem_en = gems[gk]['n'], gems[gk]['ntw'], gems[gk]['en']
    nk = next(k for k, v in tree['nodes'].items() if v.get('nt') and v.get('ntw') and v['n'] != v['ntw'] and v.get('en'))
    node_sc, node_tw, node_en = tree['nodes'][nk]['n'], tree['nodes'][nk]['ntw'], tree['nodes'][nk]['en']
    cls_idx = next(i for i, c in enumerate(tree['classes']) if c.get('ntw') and c['cn'] != c['ntw'] and c.get('name'))
    cls_sc, cls_tw, cls_en = tree['classes'][cls_idx]['cn'], tree['classes'][cls_idx]['ntw'], tree['classes'][cls_idx]['name']
    bases = json.load(open(os.path.join(DATA, 'bases_cn.json'), encoding='utf-8'))
    u_item = next(it for it in bases['slots']['weapon2h']['弓类']['uniques']
                  if it.get('ntw') and it['n'] != it['ntw'])
    print(f'sample gem: {gem_sc}→{gem_tw}/{gem_en} | node: {node_sc}→{node_tw}/{node_en} | class: {cls_sc}→{cls_tw}/{cls_en} | uniq: {u_item["n"]}→{u_item["ntw"]}')

    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': 1600, 'height': 950})
        _errs = []
        pg.on('pageerror', lambda e: _errs.append(str(e)))
        pg.goto(BASE_URL)
        pg.evaluate('() => localStorage.clear()')
        pg.reload()
        pg.wait_for_timeout(2200)

        # --- 1) 默认: 简体 + 六章预设方案 ---
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'sc', '默认语言应为 sc'
        plans = pg.evaluate("() => window.__poeplan.state().skillPlans")
        assert len(plans) == 7, f'预设方案应为 7 段 (六章+终局): {[(x["name"], x["min"], x["max"]) for x in plans]}'
        assert (plans[0]['min'], plans[0]['max']) == (1, 16) and plans[0]['name'] == '第一章'
        assert (plans[5]['min'], plans[5]['max']) == (60, 65) and plans[5]['name'] == '第六章'
        assert (plans[6]['min'], plans[6]['max']) == (66, 100) and plans[6]['name'] == '终局'
        assert pg.evaluate(f"() => window.__poeplan.GEMS[{json.dumps(gk, ensure_ascii=False)}].n") == gem_sc, '简体宝石名异常'
        assert pg.evaluate(f"() => window.__poeplan.TREE.nodes[{json.dumps(nk, ensure_ascii=False)}].n") == node_sc, '简体节点名异常'

        # --- 2) 菜单切繁体: 宝石/节点/职业/分类 ---
        pick_lang(pg, 'tc')
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'tc', '切换后 lang 应为 tc'
        assert pg.evaluate(f"() => window.__poeplan.GEMS[{json.dumps(gk, ensure_ascii=False)}].n") == gem_tw, f'宝石未换繁体: {pg.evaluate(f"() => window.__poeplan.GEMS[{json.dumps(gk, ensure_ascii=False)}].n")}'
        assert pg.evaluate(f"() => window.__poeplan.TREE.nodes[{json.dumps(nk, ensure_ascii=False)}].n") == node_tw, '节点未换繁体'
        assert pg.evaluate(f"() => [...document.querySelectorAll('#classSel option')][{cls_idx}].textContent") .startswith(cls_tw), '职业下拉未换繁体'
        gc_labels = pg.evaluate("() => Object.values(window.__poeplan.TREE ? {} : {})")
        # 分类页签: 打开技能方案选择窗口看左侧分类
        pg.click('#btnOpenSkill')
        pg.wait_for_timeout(300)
        pg.click('#pmAddActive')
        pg.wait_for_timeout(300)
        cats_txt = pg.evaluate("() => [...document.querySelectorAll('#pmCats .pm-cat')].map(e=>e.textContent).join('|')")
        assert '祕術' in cats_txt or '戰弩' in cats_txt, f'分类页签未换繁体: {cats_txt}'
        # 搜索繁体宝石名可命中
        pg.fill('#pmSearch', gem_tw[:3])
        pg.wait_for_timeout(250)
        names = pg.evaluate("() => [...document.querySelectorAll('.gemc .gemc-name')].map(e=>e.textContent)")
        assert names and all(gem_tw[:3] in n for n in names), f'繁体搜索异常: {names[:6]}'
        pg.evaluate("() => closePlanModal()")
        pg.wait_for_timeout(150)

        # --- 3) 装备基底面板繁体名 ---
        pg.click('#btnOpenGear')
        pg.wait_for_timeout(300)
        pg.evaluate("""() => {
            const els=[...document.querySelectorAll('#pmDoll .pm-slot')];
            els.find(e=>e.querySelector('.pm-slot-label').textContent.startsWith('武器 Ⅰ') || e.querySelector('.pm-slot-label').textContent.includes('武器 Ⅰ')).click();
        }""")
        pg.wait_for_timeout(150)
        pg.click('#pmGeBaseBtn')
        pg.wait_for_timeout(500)
        pg.evaluate("() => [...document.querySelectorAll('#pmModKinds .pm-mod-kind')].find(e=>e.textContent==='雙手武器'||e.textContent==='双手武器')?.click()")
        pg.wait_for_timeout(200)
        pg.evaluate("() => [...document.querySelectorAll('#pmModCats .pm-mod-kind')].find(e=>e.textContent==='弓類'||e.textContent==='弓类')?.click()")
        pg.wait_for_timeout(300)
        uniq_names = pg.evaluate("() => [...document.querySelectorAll('#pmModList .pm-mod-txt')].map(e=>e.textContent)")
        assert u_item['ntw'] in uniq_names, f'传奇繁体名缺失: {u_item["ntw"]} in {uniq_names[:10]}'
        assert u_item['n'] not in uniq_names, '繁体模式下仍有简体传奇名'
        pg.evaluate("() => closePlanModal()")
        pg.wait_for_timeout(150)

        # --- 3.5) 菜单切英文: 宝石/节点/职业换英文名, 按钮显示当前语言 EN ---
        pick_lang(pg, 'en')
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'en', '菜单选 en 后应为 en'
        assert pg.evaluate(f"() => window.__poeplan.GEMS[{json.dumps(gk, ensure_ascii=False)}].n") == gem_en, f'宝石未换英文: {pg.evaluate(f"() => window.__poeplan.GEMS[{json.dumps(gk, ensure_ascii=False)}].n")} != {gem_en}'
        assert pg.evaluate(f"() => window.__poeplan.TREE.nodes[{json.dumps(nk, ensure_ascii=False)}].n") == node_en, '节点未换英文'
        assert pg.evaluate(f"() => [...document.querySelectorAll('#classSel option')][{cls_idx}].textContent").startswith(cls_en), '职业下拉未换英文'
        assert pg.evaluate("() => document.getElementById('langBtn').textContent") == 'EN', 'EN 模式按钮应显示当前语言 EN'

        # --- 4) 切回简体恢复 ---
        pick_lang(pg, 'sc')
        assert pg.evaluate(f"() => window.__poeplan.GEMS[{json.dumps(gk, ensure_ascii=False)}].n") == gem_sc, '切回简体失败'

        # --- 5) 持久化: 繁体 + 刷新 ---
        pick_lang(pg, 'tc', 300)
        pg.reload()
        pg.wait_for_timeout(2200)
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'tc', '繁体未持久化'
        assert pg.evaluate(f"() => window.__poeplan.GEMS[{json.dumps(gk, ensure_ascii=False)}].n") == gem_tw, '刷新后繁体宝石名丢失'
        assert pg.evaluate(f"() => window.__poeplan.TREE.nodes[{json.dumps(nk, ensure_ascii=False)}].n") == node_tw, '刷新后繁体节点名丢失'
        assert pg.evaluate("() => document.getElementById('langBtn').textContent") == '繁', '按钮态未同步 (繁体应显示 繁)'
        # 天赋树 DOM 标签应为繁体 (boot 时 applyLang 先于渲染)
        label_hit = pg.evaluate(f"""() => {{
            const t=window.__poeplan.TREE.nodes[{json.dumps(nk, ensure_ascii=False)}];
            return document.body.textContent.includes({json.dumps(node_tw, ensure_ascii=False)});
        }}""")
        assert label_hit, '刷新后页面未渲染繁体节点名'

        # --- 6) 切回简体收尾 (菜单选 sc) ---
        pick_lang(pg, 'sc')
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'sc'

        assert not _errs, f'页面 JS 错误: {_errs}'
        b.close()
        print('I18N E2E PASS')

if __name__ == '__main__':
    try:
        main()
    except AssertionError as e:
        print('FAIL:', e)
        sys.exit(1)
    except Exception as e:
        import traceback; traceback.print_exc()
        sys.exit(2)
