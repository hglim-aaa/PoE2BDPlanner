# -*- coding: utf-8 -*-
"""v0.9.10 基底/传奇参考面板 E2E:
面板开关/双按钮互斥 / kind-cat 层级 / 传奇分节+基底分节 /
点击基底插入笔记 / 点击传奇插入笔记+授予技能自动加入对应等级技能方案 /
搜索过滤 / 重复点击去重 / 等级区间定位 / 词缀面板仍可用
"""
import json, os, sys
from playwright.sync_api import sync_playwright

BASE_URL = 'http://localhost:8642/index.html'
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bases_cn.json')

def main():
    bases = json.load(open(DATA, encoding='utf-8'))
    bows = bases['slots']['weapon2h']['弓类']
    u_with_grant = next(u for u in bows['uniques'] if u['grant'])
    u_no_grant = next((u for u in bows['uniques'] if not u['grant']), u_with_grant)
    base0 = bows['bases'][0]
    gr_n = [k for k in u_with_grant['grant']][0]
    print('sample unique:', u_with_grant['n'], '| grant keys:', len(u_with_grant['grant']), '| base:', base0['n'])

    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': 1600, 'height': 950})
        _errs = []
        pg.on('pageerror', lambda e: _errs.append(str(e)))
        pg.goto(BASE_URL)
        pg.evaluate('() => localStorage.clear()')
        pg.reload()
        pg.wait_for_timeout(2000)

        # --- 1) 打开装备弹窗 → 武器Ⅰ槽 → 基底按钮 ---
        pg.click('#btnOpenGear')
        pg.wait_for_timeout(300)
        pg.evaluate("""() => {
            const els=[...document.querySelectorAll('#pmDoll .pm-slot')];
            els.find(e=>e.querySelector('.pm-slot-label').textContent==='武器 Ⅰ').click();
        }""")
        pg.wait_for_timeout(200)
        pg.click('#pmGeBaseBtn')
        pg.wait_for_timeout(600)
        assert pg.evaluate("() => !document.getElementById('pmModPanel').hidden"), '基底面板未打开'
        assert pg.evaluate("() => document.getElementById('pmGeBaseBtn').classList.contains('on')"), '基底按钮无 on 态'
        # 武器槽 → kind 页签应出现 (武器数据在 BASES 里)
        kinds = pg.evaluate("() => [...document.querySelectorAll('#pmModKinds .pm-mod-kind')].map(e=>e.textContent)")
        assert '单手武器' in kinds and '双手武器' in kinds, f'基底面板 kind 页签缺失: {kinds}'
        pg.evaluate("() => [...document.querySelectorAll('#pmModKinds .pm-mod-kind')].find(e=>e.textContent==='双手武器').click()")
        pg.wait_for_timeout(250)
        cats = pg.evaluate("() => [...document.querySelectorAll('#pmModCats .pm-mod-kind')].map(e=>e.textContent)")
        assert '弓类' in cats and '战弩' in cats, f'双手武器分类缺失: {cats}'
        pg.evaluate("() => [...document.querySelectorAll('#pmModCats .pm-mod-kind')].find(e=>e.textContent==='弓类').click()")
        pg.wait_for_timeout(250)
        secs = pg.evaluate("() => [...document.querySelectorAll('#pmModList .pm-mod-sec .pm-mod-badge')].map(e=>e.textContent)")
        assert '传奇' in secs and '基底' in secs, f'弓类缺 传奇/基底 分节: {secs}'

        # --- 2) 点击基底 → 笔记插入基底名 ---
        pg.evaluate(f"""() => {{
            const row=[...document.querySelectorAll('#pmModList .pm-mod-row[data-txt]')]
                .find(r=>r.dataset.txt==='{base0['n']}');
            row.click();
        }}""")
        pg.wait_for_timeout(200)
        note = pg.input_value('#pmGeTxt')
        assert base0['n'] in note, f'基底未插入笔记: {note!r}'

        # --- 3) 点击带授予技能的传奇 → 笔记插入 + 技能自动加入 plan0 (装备 Lv1-100 → 覆盖 min=1 的方案) ---
        pg.evaluate(f"""() => {{
            const want={json.dumps(u_with_grant['n'], ensure_ascii=False)};
            const row=[...document.querySelectorAll('#pmModList [data-uk]')]
                .find(e=>e.querySelector('.pm-mod-txt').textContent===want);
            row.querySelector('.pm-mod-row').click();
        }}""")
        pg.wait_for_timeout(300)
        note = pg.input_value('#pmGeTxt')
        assert f'传奇: {u_with_grant["n"]}' in note, f'传奇未插入笔记: {note!r}'
        plans = pg.evaluate('() => window.__poeplan.state().skillPlans')
        target = next(sp for sp in plans if sp['min'] <= 1 <= sp['max'])
        ids = [g['id'] for g in target['gems']]
        hit = [k for k in u_with_grant['grant'] if k in ids]
        assert hit, f'授予技能未加入技能方案: grants={u_with_grant["grant"]} ids={ids[:8]} errs={_errs}'

        # --- 4) 重复点击去重: 笔记不重复, 技能不重复 ---
        n_gem_before = len(target['gems'])
        pg.evaluate(f"""() => {{
            const want={json.dumps(u_with_grant['n'], ensure_ascii=False)};
            [...document.querySelectorAll('#pmModList [data-uk]')].find(e=>e.querySelector('.pm-mod-txt').textContent===want)
                .querySelector('.pm-mod-row').click();
        }}""")
        pg.wait_for_timeout(200)
        note2 = pg.input_value('#pmGeTxt')
        assert note2.count(u_with_grant['n']) == 1, f'重复插入笔记: {note2!r}'
        ids2 = [g['id'] for g in pg.evaluate('() => window.__poeplan.state().skillPlans')[
            pg.evaluate('() => window.__poeplan.state().skillPlans.indexOf(window.__poeplan.state().skillPlans.find(sp=>sp.min<=1&&1<=sp.max))')]['gems']]
        assert len(ids2) == n_gem_before, f'重复加技能: {ids2}'

        # --- 5) 等级区间定位: 装备方案 Lv65-100 → 授予技能应落入覆盖 65 的方案 (终局) ---
        pg.evaluate("() => { const gs=S.gearSchemes[S.gearActive]; gs.min=65; gs.max=100; renderPlanModal(); }")
        pg.wait_for_timeout(200)
        # 先移除已加的, 便于断言新落点
        pg.evaluate(f"""() => {{
            const ks={json.dumps(u_with_grant['grant'], ensure_ascii=False)};
            for (const sp of S.skillPlans) sp.gems = (sp.gems||[]).filter(g=>!ks.includes(g.id));
            renderPlanModal();
        }}""")
        pg.evaluate(f"""() => {{
            const want={json.dumps(u_with_grant['n'], ensure_ascii=False)};
            [...document.querySelectorAll('#pmModList [data-uk]')].find(e=>e.querySelector('.pm-mod-txt').textContent===want)
                .querySelector('.pm-mod-row').click();
        }}""")
        pg.wait_for_timeout(300)
        plans3 = pg.evaluate('() => window.__poeplan.state().skillPlans')
        target65 = next(sp for sp in plans3 if sp['min'] <= 65 <= sp['max'])
        ids65 = [g['id'] for g in target65['gems']]
        assert any(k in ids65 for k in u_with_grant['grant']), f'授予技能未落入 Lv65 方案: ids={ids65[:8]}'
        other = [sp for sp in plans3 if sp is not target65]
        assert not any(g['id'] in u_with_grant['grant'] for sp in other for g in sp.get('gems', [])), '技能落到其他方案'

        # --- 5b) 等级落在方案区间空洞 (50: 第三章30-42 / 终局60-100) → 兜底落入最后一个 min<=50 的方案 ---
        pg.evaluate(f"""() => {{
            const ks={json.dumps(u_with_grant['grant'], ensure_ascii=False)};
            for (const sp of S.skillPlans) sp.gems = (sp.gems||[]).filter(g=>!ks.includes(g.id));
            const gs=S.gearSchemes[S.gearActive]; gs.min=50; gs.max=100;
            renderPlanModal();
        }}""")
        pg.wait_for_timeout(200)
        pg.evaluate(f"""() => {{
            const want={json.dumps(u_with_grant['n'], ensure_ascii=False)};
            [...document.querySelectorAll('#pmModList [data-uk]')].find(e=>e.querySelector('.pm-mod-txt').textContent===want)
                .querySelector('.pm-mod-row').click();
        }}""")
        pg.wait_for_timeout(300)
        plans4 = pg.evaluate('() => window.__poeplan.state().skillPlans')
        fb = [sp for sp in plans4 if sp['min'] <= 50]
        last = fb[-1]
        assert any(g['id'] in u_with_grant['grant'] for g in last.get('gems', [])), \
            f'空洞兜底失败: 期望落入 {last["name"]}, plans={[ (sp["name"], [g["id"] for g in sp.get("gems",[])]) for sp in plans4 ]}'
        # 还原装备方案等级
        pg.evaluate("() => { const gs=S.gearSchemes[S.gearActive]; gs.min=1; gs.max=100; }")

        # --- 6) 搜索过滤 ---
        pg.fill('#pmModSearch', u_with_grant['n'][:4])
        pg.wait_for_timeout(250)
        names = pg.evaluate("() => [...document.querySelectorAll('#pmModList .pm-mod-row .pm-mod-txt')].map(e=>e.textContent)")
        assert names and all(u_with_grant['n'][:4] in n for n in names), f'搜索过滤异常: {names[:6]}'
        pg.fill('#pmModSearch', '不存在的装备xyz')
        pg.wait_for_timeout(250)
        assert '没有匹配的装备' in pg.evaluate("() => document.getElementById('pmModList').textContent"), '空态缺失'
        pg.fill('#pmModSearch', '')
        pg.wait_for_timeout(250)

        # --- 7) 面板互斥/切换: 基底→再点基底关闭; 词缀打开后基底 on 消失, 词缀内容正常 ---
        pg.click('#pmGeBaseBtn')
        pg.wait_for_timeout(200)
        assert pg.evaluate("() => document.getElementById('pmModPanel').hidden"), '再点基底应关闭面板'
        pg.click('#pmGeModBtn')
        pg.wait_for_timeout(400)
        assert pg.evaluate("() => document.getElementById('pmGeModBtn').classList.contains('on')"), '词缀按钮无 on 态'
        assert pg.evaluate("() => document.getElementById('pmGeBaseBtn').classList.contains('on')") is False, '切换后基底 on 未清除'
        assert pg.evaluate("() => !document.getElementById('pmModPanel').hidden"), '词缀面板未打开'
        # 词缀模式 kind 沿用武器槽 → 应有分节; 再切回基底确认恢复
        secs2 = pg.evaluate("() => [...document.querySelectorAll('#pmModList .pm-mod-sec .pm-mod-badge')].map(e=>e.textContent)")
        assert any(('前缀' in s or '后缀' in s) for s in secs2), f'词缀面板分节异常: {secs2}'
        pg.click('#pmGeBaseBtn')
        pg.wait_for_timeout(300)
        secs3 = pg.evaluate("() => [...document.querySelectorAll('#pmModList .pm-mod-sec .pm-mod-badge')].map(e=>e.textContent)")
        assert '传奇' in secs3, f'切回基底模式失败: {secs3}'
        pg.click('#pmGeBaseBtn')
        pg.wait_for_timeout(150)
        # --- 8) 头盔槽位: v0.9.20 起多一个「符文」kind 页签 (头盔可插槽符文), 无分类 chips, 列表默认基底 kind ---
        pg.evaluate("""() => {
            const els=[...document.querySelectorAll('#pmDoll .pm-slot')];
            els.find(e=>e.querySelector('.pm-slot-label').textContent==='头盔').click();
        }""")
        pg.wait_for_timeout(200)
        pg.click('#pmGeBaseBtn')
        pg.wait_for_timeout(500)
        assert '符文' in pg.evaluate("() => document.getElementById('pmModKinds').textContent"), '头盔槽应有符文 kind 页签'
        assert pg.evaluate("() => document.getElementById('pmModCats').textContent") == '', '头盔槽不应有分类 chips'
        n_rows = pg.evaluate("() => document.querySelectorAll('#pmModList .pm-mod-row').length")
        assert n_rows > 10, f'头盔基底/传奇条目过少: {n_rows}'
        # 头盔传奇应有授予技能标注 (数据里头盔传奇多带精魂技能)
        n_grant = pg.evaluate("() => document.querySelectorAll('#pmModList .pm-mod-grant').length")
        assert n_grant > 0, '头盔传奇无授予技能标注'

        assert not _errs, f'页面 JS 错误: {_errs}'
        b.close()
        print('BASES E2E PASS')

if __name__ == '__main__':
    try:
        main()
    except AssertionError as e:
        print('FAIL:', e)
        sys.exit(1)
    except Exception as e:
        import traceback; traceback.print_exc()
        sys.exit(2)
