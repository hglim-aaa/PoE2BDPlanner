# -*- coding: utf-8 -*-
"""v0.9.17 词缀语言跟随 E2E:
装备笔记插入词缀 (iref) → 繁体不变 / 英文换 te / 切回简体还原;
基底插入 → 三态跟随; 传奇插入 → 前缀+名称跟随;
珠宝词缀池 EN 显示 de / jewelNote 导出英文词缀
"""
import json

def pick_lang(pg, lang, wait=400):
    """v0.9.23 语言切换为三选菜单: 点按钮 → 点菜单项"""
    pg.click('#langBtn')
    pg.wait_for_timeout(120)
    pg.evaluate(f"() => document.querySelector(\'#langMenu [data-l={lang}]\').click()")
    pg.wait_for_timeout(wait)

import os
import sys
from playwright.sync_api import sync_playwright

BASE_URL = 'http://localhost:8642/index.html'
DATA = os.path.dirname(os.path.abspath(__file__))


def main():
    mods = json.load(open(os.path.join(DATA, 'mods_cn.json'), encoding='utf-8'))
    bases = json.load(open(os.path.join(DATA, 'bases_cn.json'), encoding='utf-8'))

    def tier_texts(kind, cat, fam, i):
        t = mods['slots'][kind][cat][fam]['tiers'][i]
        return t['t'], t.get('te')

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

        # --- 1) 简体: 装备槽插入词缀 (记录 iref) ---
        pg.click('#btnOpenGear')
        pg.wait_for_timeout(300)
        pg.evaluate("""() => {
            const el=[...document.querySelectorAll('#pmDoll .pm-slot')].find(e=>e.querySelector('.pm-slot-label').textContent.includes('武器 Ⅰ'));
            el.click();
        }""")
        pg.wait_for_timeout(150)
        pg.click('#pmGeModBtn')
        pg.wait_for_timeout(400)
        pg.evaluate("() => [...document.querySelectorAll('#pmModKinds .pm-mod-kind')].find(e=>e.textContent==='单手武器').click()")
        pg.wait_for_timeout(200)
        pg.evaluate("() => [...document.querySelectorAll('#pmModCats .pm-mod-kind')].find(e=>e.textContent==='单手剑').click()")
        pg.wait_for_timeout(300)
        pg.evaluate("() => document.querySelector('#pmModList .pm-mod-fam .pm-mod-row').click()")
        pg.wait_for_timeout(150)
        txt_sc = pg.input_value('#pmGeTxt')
        ref = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].iref['Weapon1'][0]")
        assert ref['k'] == 'mod' and ref['txt'] == txt_sc, f'iref 未记录: {ref}'
        t_sc, t_en = tier_texts(ref['kind'], ref['cat'], ref['fam'], ref['i'])
        assert txt_sc == t_sc, f'插入文本应=当前阶简体: {txt_sc} != {t_sc}'
        pg.evaluate("() => document.getElementById('pmGeClose').click()")
        pg.evaluate("() => closePlanModal()")
        pg.wait_for_timeout(150)

        # --- 2) 切繁体: 词缀无繁体 → 保持简体原文 ---
        pick_lang(pg, 'tc')
        txt_tc = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Weapon1']")
        assert txt_tc == txt_sc, f'繁体词缀应保持原文: {txt_tc} != {txt_sc}'

        # --- 3) 切英文: 词缀 → te ---
        pick_lang(pg, 'en')
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'en'
        txt_en = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Weapon1']")
        assert t_en and txt_en == t_en, f'英文词缀未切换: {txt_en} != {t_en}'

        # --- 4) 珠宝词缀池 EN: 分配珠宝孔 → 打开词缀选择 → 行文本为英文 ---
        jw = pg.evaluate("""() => {
            const pid = Object.keys(window.__poeplan.TREE.nodes).find(k => window.__poeplan.TREE.nodes[k].j);
            const S = window.__poeplan.state();
            if (!S.stages[0].nodes.includes(pid)) S.stages[0].nodes.push(pid);
            S.jewels[pid] = { t: '', affs: [{ src: 'mods', i: 0 }] };
            window.__poeplan.refreshTreeVisual();
            openJewelPool(pid, 'mods');
            return pid;
        }""")
        pg.wait_for_timeout(500)
        jrow_en = pg.evaluate("() => document.querySelector('#jwnUqList .jwn-uq .jwn-uq-mods')?.textContent || ''")
        jde = pg.evaluate("() => window.__poeplan.JEWELS().mods[0].de.join(' / ')")
        assert jrow_en == jde, f'珠宝词缀池 EN 行异常: {jrow_en!r} != {jde!r}'
        # jewelNote 导出: additional_text 含英文词缀
        exp = pg.evaluate("() => window.__poeplan.buildExportObj()")
        jnote = next((p_['additional_text'] for p_ in exp.get('passives', [])
                      if p_.get('additional_text') and '词缀:' in p_['additional_text']), '')   # v0.9.22: 纯净导出无 [jxa] 标记
        assert jde.split(' / ')[0] in jnote, f'导出 jewelNote 未用英文词缀: {jnote!r}'
        pg.evaluate("() => { document.getElementById('jwnClose').click(); }")
        pg.wait_for_timeout(150)

        # --- 5) 切回简体: 词缀还原 ---
        pick_lang(pg, 'sc')
        txt_sc2 = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Weapon1']")
        assert txt_sc2 == txt_sc, f'切回简体词缀未还原: {txt_sc2} != {txt_sc}'

        # --- 6) 基底插入 → 三态跟随 ---
        pg.click('#btnOpenGear')
        pg.wait_for_timeout(300)
        pg.evaluate("""() => {
            const el=[...document.querySelectorAll('#pmDoll .pm-slot')].find(e=>e.querySelector('.pm-slot-label').textContent.includes('头盔'));
            el.click();
        }""")
        pg.wait_for_timeout(150)
        pg.click('#pmGeBaseBtn')
        pg.wait_for_timeout(600)
        pg.evaluate("() => [...document.querySelectorAll('#pmModKinds .pm-mod-kind')].find(e=>e.textContent==='头盔'||e.textContent==='頭盔')?.click()")
        pg.wait_for_timeout(200)
        pg.evaluate("() => document.querySelector('#pmModList .pm-mod-fam[data-bk] .pm-mod-row')?.click()")
        pg.wait_for_timeout(150)
        helm_sc = pg.input_value('#pmGeTxt')
        bref = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].iref['Helm1'][0]")
        assert bref['k'] == 'base' and bref['txt'] in helm_sc, f'基底 iref 未记录: {bref}'
        bit = bases['slots'][bref['kind']][bref['cat']]['bases'][bref['i']]
        assert bit['n'] in helm_sc
        pg.evaluate("() => document.getElementById('pmGeClose').click()")
        pg.evaluate("() => closePlanModal()")
        pg.wait_for_timeout(150)
        # 繁体
        pick_lang(pg, 'tc')
        helm_tc = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Helm1']")
        exp_tc = bit.get('ntw') or bit['n']
        assert exp_tc in helm_tc and bit['n'] not in helm_tc, f'基底繁体未跟随: {helm_tc} 期望 {exp_tc}'
        # 英文
        pick_lang(pg, 'en')
        helm_en = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Helm1']")
        exp_en = bit.get('en') or bit['n']
        assert exp_en in helm_en, f'基底英文未跟随: {helm_en} 期望 {exp_en}'
        # 切回简体
        pick_lang(pg, 'sc')
        helm_sc2 = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Helm1']")
        assert bit['n'] in helm_sc2, f'基底切回简体未还原: {helm_sc2}'

        # --- 7) 持久化: 刷新后 iref 仍在, 再切英文仍生效 ---
        pg.reload()
        pg.wait_for_timeout(2200)
        iref_kept = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].iref")
        assert iref_kept and iref_kept.get('Weapon1'), f'iref 未持久化: {iref_kept}'
        pick_lang(pg, 'en')
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'en'
        helm_en2 = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Helm1']")
        assert (bit.get('en') or bit['n']) in helm_en2, f'刷新后英文跟随失效: {helm_en2}'
        pick_lang(pg, 'sc')
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'sc'

        assert not _errs, f'页面 JS 错误: {_errs}'
        b.close()
        print('LANG-NOTES E2E PASS')


if __name__ == '__main__':
    try:
        main()
    except AssertionError as e:
        print('FAIL:', e)
        sys.exit(1)
    except Exception as e:
        import traceback; traceback.print_exc()
        sys.exit(2)
