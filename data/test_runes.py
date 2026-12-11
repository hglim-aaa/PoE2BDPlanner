# -*- coding: utf-8 -*-
"""v0.9.20 E2E: 符文/灵魂核心/雕像词缀面板与导入翻译 + 卡古兰技能独立分类 + META宝石插入主动技能"""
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

# .build 风格导入: 武器笔记 = 符文名行 + 羁绊词缀行 + 普通词缀行
BUILD_OBJ = {
    'name': 'rune-test',
    'skills': [],
    'passives': [],
    'inventory_slots': [
        {
            'inventory_id': 'Weapon1',
            'level_interval': [1, 100],
            'additional_text': 'Desert Rune\nBonded: 30% increased Ignite Magnitude\n+14% to Fire Resistance',
        },
    ],
}


def main():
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

        # ---- 1) 卡古兰分类: 运行时赋 gc + GC_META 三语 label + 选择器页签 ----
        kg = pg.evaluate("() => Object.values(GEMS).filter(g => (g.gc || []).includes('kalguur')).length")
        assert kg >= 25, f'卡古兰技能赋分类数量不足: {kg}'
        lab = pg.evaluate("() => (GC_META.kalguur || {}).label")
        assert lab == '卡古兰', f'卡古兰分类 label: {lab}'
        pg.evaluate("() => { openPlanModal('skill'); document.getElementById('pmAddActive').click(); }")
        pg.wait_for_timeout(300)
        tabs = pg.evaluate("() => [...document.querySelectorAll('#pmCats .pm-cat')].map(e => e.textContent)")
        assert any('卡古兰' in t for t in tabs), f'选择器无卡古兰页签: {tabs}'
        n_cards = pg.evaluate("""() => {
            const t = [...document.querySelectorAll('#pmCats .pm-cat')].find(e => e.textContent.includes('卡古兰'));
            t.click();
            return document.querySelectorAll('#pmGrid .gemc, #pmPickGrid .gemc, .pm-tier .gemc').length;
        }""")
        pg.wait_for_timeout(200)
        n_cards = pg.evaluate("() => [...document.querySelectorAll('#planModal .gemc')].length")
        assert n_cards >= 20, f'卡古兰分类下宝石卡不足: {n_cards}'
        pg.evaluate("() => { closePlanModal(); }")

        # ---- 2) RUNES 数据加载 + 单元匹配 ----
        rn = pg.evaluate("async () => { await ensureRunes(); return RUNES.runes.length; }")
        assert rn >= 230, f'RUNES 条目数: {rn}'
        assert pg.evaluate("() => modKindOf('Weapon1').includes('rune') && !modKindOf('Charm1').includes('rune') && !modKindOf('Amulet1').includes('rune')"), \
            'modKindOf 符文插槽判定错误'
        r = pg.evaluate("() => matchNoteLine('Desert Rune', ['weapon1h']) || {}")
        assert r.get('k') == 'rname' and r.get('ri', -1) >= 0, f'符文名行匹配: {r}'
        r = pg.evaluate("() => matchNoteLine('30% increased Ignite Magnitude', ['weapon1h'], true) || {}")
        assert r.get('k') == 'rune', f'羁绊词缀匹配: {r}'
        r = pg.evaluate("() => matchNoteLine('Allies in your Presence deal 12 to 18 added Attack Physical Damage', ['helm']) || {}")
        assert r.get('k') == 'rune', f'雕像词缀兜底匹配: {r}'

        # refText: 简中 → 羁绊前缀; 英文 → Bonded 前缀
        rt = pg.evaluate("""() => {
            const ref = matchNoteLine('30% increased Ignite Magnitude', ['weapon1h'], true);
            ref.bonded = true;
            const sc = refText(ref);
            window.__testRuneRef = ref;
            return sc;
        }""")
        assert '羁绊' in rt and '点燃强度提高' in rt, f'羁绊词缀简中文本: {rt}'
        rt_en = pg.evaluate("""() => {
            window.__langSave = S.lang; S.lang = 'en';
            const t = refText(window.__testRuneRef);
            S.lang = window.__langSave;
            return t;
        }""")
        assert rt_en.strip() == 'Bonded: 30% increased Ignite Magnitude', f'羁绊词缀英文文本: {rt_en}'
        rn_sc = pg.evaluate("() => refText({ k: 'rname', ri: matchNoteLine('Desert Rune', []).ri })")
        assert rn_sc == '沙漠符文', f'符文名简中: {rn_sc}'
        rn_en = pg.evaluate("""() => {
            window.__langSave = S.lang; S.lang = 'en';
            const t = refText({ k: 'rname', ri: matchNoteLine('Desert Rune', []).ri });
            S.lang = window.__langSave;
            return t;
        }""")
        assert rn_en == 'Desert Rune', f'符文名英文: {rn_en}'

        # ---- 3) 符文面板渲染 + 插入笔记 (名行 + 词缀行, 含结构化引用) ----
        ok = pg.evaluate("""() => {
            pmBase.kind = 'rune'; pmBase.rcat = null; pmBase.kw = '';
            renderPmBases();
            const secs = [...document.querySelectorAll('#pmModList .pm-mod-sec-cat')].map(e => e.textContent);
            const names = document.querySelectorAll('#pmModList [data-rn]').length;
            const mods = document.querySelectorAll('#pmModList [data-rm]').length;
            document.querySelector('#pmModList [data-rn]').click();
            const bdRow = [...document.querySelectorAll('#pmModList [data-rm]')]
              .find(e => e.textContent.includes('羁绊') || e.textContent.includes('Bonded:'));
            const bdTxt = bdRow ? bdRow.querySelector('.pm-mod-txt').textContent : '';
            (bdRow || document.querySelector('#pmModList [data-rm]')).click();
            return { secs, names, mods, bdTxt, note: document.getElementById('pmGeTxt').value };
        }""")
        assert '符文' in ''.join(ok['secs']), f'符文面板分区: {ok["secs"]}'
        assert ok['names'] >= 50 and ok['mods'] >= 100, f'符文面板行数: {ok["names"]}/{ok["mods"]}'
        assert '沙漠符文' in ok['note'], f'名行未插入: {ok["note"]!r}'
        assert ok['bdTxt'] and ok['bdTxt'] in ok['note'], f'词缀行未插入: {ok["bdTxt"]!r} / {ok["note"]!r}'

        # ---- 4) .build 导入: 符文名/羁绊/普通词缀行 → 引用 + 立即翻译 ----
        pg.evaluate(f"""async () => {{
            await window.__poeplan.doImport({json.dumps(BUILD_OBJ)});
        }}""")
        pg.wait_for_timeout(600)
        helm = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Weapon1']")
        assert '沙漠符文' in helm, f'导入符文名未翻译: {helm!r}'
        assert '羁绊' in helm and '点燃强度提高' in helm, f'导入羁绊词缀未翻译: {helm!r}'
        assert '火焰抗性' in helm, f'导入普通词缀未翻译: {helm!r}'
        iref = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].iref['Weapon1'] || []")
        kinds = {r_['k'] for r_ in iref}
        assert {'rname', 'rune'} <= kinds, f'导入 iref 缺符文引用: {kinds}'
        # 切英文 → 原位还原英文
        pick_lang(pg, 'en')
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'en'
        helm_en = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Weapon1']")
        assert 'Desert Rune' in helm_en, f'英文模式符文名未还原: {helm_en!r}'
        assert 'Bonded: 30% increased Ignite Magnitude' in helm_en, f'英文模式羁绊未还原: {helm_en!r}'
        # 切回简体
        pick_lang(pg, 'sc')
        helm_sc = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots['Weapon1']")
        assert '沙漠符文' in helm_sc, f'切回简体符文名未还原: {helm_sc!r}'

        # ---- 5) META 宝石插入主动技能: chip + 辅助目标 + 导出扁平拆分 ----
        ids = pg.evaluate("""() => {
            const mid = Object.keys(GEMS).find(k => (GEMS[k].tags || []).includes('meta') && GEMS[k].t === 'active');
            const ins = Object.keys(GEMS).find(k => GEMS[k].t === 'active' && !(GEMS[k].tags || []).includes('meta'));
            const sup = Object.keys(GEMS).find(k => GEMS[k].t === 'support');
            return { mid, ins, sup };
        }""")
        pg.evaluate(f"""() => {{
            openPlanModal('skill');
            const sp = curSP();
            sp.gems.push({{ id: {ids['mid']!r}, sup: [] }});
            PM.sel = sp.gems.length - 1;
            renderPlanModal();
        }}""")
        pg.wait_for_timeout(250)
        assert pg.evaluate("() => !!document.querySelector('#pmEquipped [data-insadd]')"), 'META 行无插入按钮'
        assert pg.evaluate("() => document.querySelector('#pmEquipped .pm-eq-name').textContent.includes('META')"), 'META 行无标记'
        pg.evaluate(f"""() => {{
            const sp = curSP();
            const row = sp.gems[PM.sel];
            row.ins = {{ id: {ids['ins']!r}, sup: [{ids['sup']!r}] }};
            renderPlanModal();
        }}""")
        pg.wait_for_timeout(250)
        chip = pg.evaluate("() => (document.querySelector('#pmEquipped [data-ins]') || {}).textContent || ''")
        ins_n = pg.evaluate(f"() => GEMS[{ids['ins']!r}].n")
        assert ins_n in chip, f'插入技能 chip 未显示: {chip!r} (期望 {ins_n})'
        assert pg.evaluate("() => !!document.querySelector('#pmInsTgt')"), '辅助目标切换条未显示'
        pg.evaluate('() => document.querySelector("#pmInsTgt [data-g=\'meta\']").click()')
        assert pg.evaluate("() => PM.supTarget") == 'meta', '辅助目标未切到元宝石'
        pg.evaluate('() => document.querySelector("#pmInsTgt [data-g=\'ins\']").click()')
        assert pg.evaluate("() => PM.supTarget") == 'ins', '辅助目标未切到插入技能'
        ex = pg.evaluate("() => window.__poeplan.buildExportObj()")
        sks = ex.get('skills', [])
        sk_ids = [s['id'] for s in sks]
        assert ids['mid'] in sk_ids and ids['ins'] in sk_ids, f'导出 skills 缺条目: {sk_ids}'
        ins_entry = next(s for s in sks if s['id'] == ids['ins'])
        assert ins_entry.get('support_skills') == [ids['sup']], f'插入技能辅助未随导出: {ins_entry}'
        meta_entry = next(s for s in sks if s['id'] == ids['mid'])
        assert 'support_skills' not in meta_entry, f'META 本体辅助串进插入条目: {meta_entry}'
        # 移除插入技能
        pg.evaluate("() => document.querySelector('#pmEquipped [data-ins]').click()")
        pg.wait_for_timeout(200)
        assert pg.evaluate("""() => { const sp = curSP(); return !sp.gems[PM.sel].ins; }"""), '移除插入技能失败'
        assert ids['ins'] not in [s['id'] for s in pg.evaluate("() => window.__poeplan.buildExportObj().skills || []")], '移除后导出仍含插入条目'
        pg.evaluate("() => { closePlanModal(); }")

        # ---- 6) 切英文: 卡古兰页签 label 跟随 ----
        pick_lang(pg, 'en')
        assert pg.evaluate("() => window.__poeplan.state().lang") == 'en'
        lab_en = pg.evaluate("() => GC_META.kalguur.label")
        assert lab_en == 'Kalguur', f'卡古兰英文 label: {lab_en}'
        pg.click('#langBtn')
        pg.wait_for_timeout(300)

        assert not _errs, f'页面 JS 错误: {_errs[:3]}'
        b.close()
        print('RUNES E2E PASS')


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
