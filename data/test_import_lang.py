# -*- coding: utf-8 -*-
"""v0.9.18 导入备注语言跟随 E2E:
PoB XML 导入 → 装备笔记英文词缀/基底头 → sc 模式立即转中文, 切 EN 换回英文;
PoB 珠宝英文词缀行 → 结构化 affs 引用 (note 不再堆原文), jewelNote 导出跟随语言
"""
import json
def pick_lang(pg, lang, wait=400):
    """v0.9.23 语言切换为三选菜单: 点按钮 → 点菜单项"""
    pg.click('#langBtn')
    pg.wait_for_timeout(120)
    pg.evaluate(f"() => document.querySelector(\'#langMenu [data-l={lang}]\').click()")
    pg.wait_for_timeout(wait)

import os
import re
import sys
from playwright.sync_api import sync_playwright

BASE_URL = 'http://localhost:8642/index.html'
DATA = os.path.dirname(os.path.abspath(__file__))

# PoB 物品文本 (英文, 与真实 PoB 导出同构: Rarity/名称/基底/词缀)
HELM_ITEM = """Rarity: RARE
Grim Visage
Hewn Mask
--------
Evasion Rating: 236 (augmented)
--------
+32 to Dexterity
+7% to Fire Resistance
"""
JEWEL_ITEM = """Rarity: MAGIC
Ruby
Ruby
--------
12% increased Accuracy Rating
"""


def _groups(s):
    return re.findall(r'\([^()]*\d[^()]*\)|\d+(?:\.\d+)?', s or '')


def imp(tpl, orig):
    '''impModText 复刻: 原文数值按位置填入模板'''
    og, tg = _groups(orig), _groups(tpl)
    if not og or len(og) != len(tg):
        return tpl
    out = tpl
    for i, tok in enumerate(tg):
        at = out.index(tok)
        out = out[:at] + og[i] + out[at + len(tok):]
    return out


def main():
    mods = json.load(open(os.path.join(DATA, 'mods_cn.json'), encoding='utf-8'))
    jewels = json.load(open(os.path.join(DATA, 'jewels_cn.json'), encoding='utf-8'))
    tree = json.load(open(os.path.join(DATA, 'tree.json'), encoding='utf-8'))

    # 取测试样本词缀的期望值 (最高阶, 与骨架匹配取最高阶一致)
    dex_t = dex_te = None
    for fd in mods['slots']['helm']['头盔'].values():
        for t in fd.get('tiers', []):
            if t.get('te') and 'to Dexterity' in t['te'] and '+' in t['te']:
                dex_t, dex_te = t['t'], t['te']   # 不断覆盖 → 循环结束即该族最高阶
        if dex_t and any('to Dexterity' in (tt.get('te') or '') for tt in fd.get('tiers', [])):
            break
    assert dex_t and dex_te, '没找到 +敏捷 头盔词缀'
    jrow = next(r for r in jewels['mods'] if 'Accuracy Rating' in ' '.join(r.get('de') or []))
    j_de = jrow['de'][0]
    j_t = jrow['d'][0]

    xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="100" className="Ranger" ascendClassName="Deadeye"/>
  <Items>
    <ItemSet name="Default">
      <Slot name="helmet" itemId="1"/>
      <SocketIdURL nodeId="{treeJewelNode(tree)}"/>
    </ItemSet>
    <Item id="1">{HELM_ITEM}</Item>
    <Item id="2">{JEWEL_ITEM}</Item>
  </Items>
</PathOfBuilding2>"""

    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': 1600, 'height': 950})
        _errs = []
        pg.on('pageerror', lambda e: _errs.append(str(e)))
        pg.goto(BASE_URL)
        pg.evaluate('() => localStorage.clear()')
        pg.reload()
        pg.wait_for_timeout(2200)
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'sc'

        # --- 1) PoB XML 导入 (sc 模式): 装备笔记命中的英文词缀立即转中文 ---
        jpid = pg.evaluate(f"""async () => {{
            const obj = await window.__poeplan.pobXmlToObj({xml!r}, 'import-test');
            const pid0 = Object.keys(obj.jewels || {{}})[0];
            obj.passives = [{{ id: pid0, level_interval: [1, 100] }}];   // 测试 XML 无 Tree URL → 手动分配珠宝孔
            await window.__poeplan.doImport(obj);
            return pid0;
        }}""")
        pg.wait_for_timeout(500)
        assert jpid, 'PoB 珠宝未配对到珠宝孔'
        helm = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Helm1']")
        assert '凿制之面' in helm, f'PoB 物品头基底中文名缺失: {helm!r}'
        assert 'Hewn Mask' in helm, f'PoB 物品头英文基底缺失: {helm!r}'
        exp_sc = imp(dex_t, '+32 to Dexterity')
        assert exp_sc in helm and dex_t not in helm, f'英文词缀未转中文(数值保留): {helm!r} (期望 {exp_sc})'
        assert '闪避值: 236' in helm, f'面板数值行未翻译: {helm!r}'
        iref = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].iref")
        kinds = {r['k'] for rs in iref.values() for r in rs} if iref else set()
        assert 'mod' in kinds and 'pobhdr' in kinds, f'iref 类型缺失: {iref}'
        # 珠宝: PoB 词缀行 → 结构化 affs (不再堆原文)
        jw = pg.evaluate(f"() => window.__poeplan.state().jewels[{json.dumps(jpid)}]")
        assert jw and jw.get('affs') and jw['affs'][0]['src'] == 'mods', f'PoB 珠宝词缀未转引用: {jw}'
        assert '词缀(PoB原文)' not in (jw.get('note') or ''), f'珠宝 note 仍堆 PoB 原文: {jw["note"]!r}'

        # --- 2) 切英文: 装备词缀/物品头/珠宝导出说明 → 英文 ---
        pick_lang(pg, 'en')
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'en'
        helm_en = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Helm1']")
        exp_en = imp(dex_te, '+32 to Dexterity')
        assert exp_en in helm_en and dex_te not in helm_en, f'英文词缀未跟随(数值保留): {helm_en!r} (期望 {exp_en})'
        assert 'Hewn Mask' in helm_en, f'物品头英文基底缺失: {helm_en!r}'
        exp = pg.evaluate("() => window.__poeplan.buildExportObj()")
        jnote = next((p_['additional_text'] for p_ in exp.get('passives', [])
                      if p_.get('additional_text') and '词缀:' in p_['additional_text']), '')   # v0.9.22: 纯净导出无 [jxa] 标记, 以词缀行定位
        assert j_de in jnote, f'导出珠宝说明未用英文: {jnote!r} (期望 {j_de})'
        jw_en = pg.evaluate(f"() => window.__poeplan.state().jewels[{json.dumps(jpid)}]")
        assert j_de in (jw_en.get('note') or ''), f'珠宝备注英文未重建: {jw_en.get("note")!r}'

        # --- 3) 切回简体还原 ---
        pick_lang(pg, 'sc')
        helm_sc = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Helm1']")
        assert exp_sc in helm_sc, f'切回简体未还原: {helm_sc!r}'
        jw2 = pg.evaluate(f"() => window.__poeplan.state().jewels[{json.dumps(jpid)}]")
        assert j_t in (jw2.get('note') or ''), f'珠宝备注简体未重建: {jw2.get("note")!r}'

        assert not _errs, f'页面 JS 错误: {_errs}'
        b.close()
        print('IMPORT-LANG E2E PASS')


def treeJewelNode(tree):
    for k, v in tree['nodes'].items():
        if v.get('j'):
            return k
    return ''


if __name__ == '__main__':
    try:
        main()
    except AssertionError as e:
        print('FAIL:', e)
        sys.exit(1)
    except Exception as e:
        import traceback; traceback.print_exc()
        sys.exit(2)
