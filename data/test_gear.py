# -*- coding: utf-8 -*-
"""装备与技能弹窗 (v0.9.0) 端到端测试:
弹窗开合/页签切换 / 方案增删复制粘贴 / 等级区间 / 纸娃娃槽位笔记 /
技能添加(选择窗口) / 辅助宝石挂载 / 存档持久化 / 官方 inventory_slots 导出 / 导入还原
"""
import json, re, sys
from playwright.sync_api import sync_playwright

BASE_URL = 'http://localhost:8642/index.html'

BLOCK_JS = """
const _of = window.fetch ? window.fetch.bind(window) : null;
window.fetch = (u, o) => {
    const s = String(u);
    if (s.includes('raw.githubusercontent') || s.includes('jsdelivr')) return Promise.reject(new Error('blocked'));
    return _of ? _of(u, o) : Promise.reject(new Error('no-fetch'));
};
"""

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': 1600, 'height': 950})
        pg.add_init_script(BLOCK_JS)
        _errs = []
        pg.on('pageerror', lambda e: _errs.append(str(e)))
        pg.goto(BASE_URL)
        pg.evaluate('() => localStorage.clear()')
        pg.reload()
        pg.wait_for_timeout(2000)

        # --- 1) 默认状态 ---
        assert pg.evaluate('() => typeof window.__poeplan === "object"'), 'poeplan 未初始化'
        s0 = pg.evaluate('() => window.__poeplan.state()')
        assert isinstance(s0.get('gearSchemes'), list) and s0['gearSchemes'][0]['slots'] == {}, '默认装备方案缺失'
        assert isinstance(s0.get('skillPlans'), list), '默认技能方案缺失'
        sub = pg.evaluate("() => document.getElementById('planSub').textContent")
        assert '技能' in sub and '装备' in sub, f'侧栏摘要异常: {sub}'

        # --- 2) 打开装备弹窗 + 纸娃娃槽位 (单武器组 10 槽) ---
        pg.click('#btnOpenGear')
        pg.wait_for_timeout(300)
        assert pg.evaluate("() => !document.getElementById('planModal').hidden"), '装备弹窗未打开'
        slots = pg.evaluate("() => document.querySelectorAll('#pmDoll .pm-slot').length")
        assert slots == 10, f'纸娃娃槽位数量: {slots}'
        title = pg.evaluate("() => document.getElementById('pmTitle').textContent")
        assert title == '装备方案', f'弹窗标题: {title}'

        # --- 3) 点击胸甲槽填写笔记 ---
        def slot_by_label(label):
            return pg.evaluate(f"""() => {{
                const els=[...document.querySelectorAll('#pmDoll .pm-slot')];
                const el=els.find(e=>e.querySelector('.pm-slot-label').textContent==='{label}');
                el.click();
                return !document.getElementById('pmGearEditor').hidden;
            }}""")
        assert slot_by_label('胸甲'), '点击胸甲槽未打开编辑器'
        pg.fill('#pmGeTxt', '高ES基底; 生命/护盾/抗性; 传奇: 某某之冠')
        pg.evaluate("() => document.activeElement && document.activeElement.blur()")
        pg.wait_for_timeout(250)
        assert slot_by_label('武器 Ⅰ'), '点击武器槽未打开编辑器'
        pg.fill('#pmGeTxt', '双手杖: 高点伤+施法速度')
        pg.evaluate("() => document.activeElement && document.activeElement.blur()")
        pg.wait_for_timeout(250)
        st = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots")
        assert 'BodyArmour1' in st and '高点伤' in st.get('Weapon1', ''), f'槽位笔记未保存: {list(st)}'
        filled = pg.evaluate("() => document.querySelectorAll('#pmDoll .pm-slot.filled').length")
        assert filled == 2, f'点亮槽位数: {filled}'
        # 编辑器保持打开 → 覆盖保存
        pg.fill('#pmGeTxt', '双手杖: 高点伤')
        pg.evaluate("() => document.activeElement && document.activeElement.blur()")
        pg.wait_for_timeout(250)
        st = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots")
        assert st['Weapon1'] == '双手杖: 高点伤', '编辑器覆盖保存失败'

        # --- 3b) 武器组 Ⅰ/Ⅱ 切换 (两组笔记独立保存) ---
        assert pg.evaluate("() => document.querySelector('#pmGearScene .pm-wset.on').dataset.ws") == '1', '默认武器组应为 Ⅰ'
        pg.click("#pmGearScene .pm-wset[data-ws='2']")
        pg.wait_for_timeout(200)
        labels2 = pg.evaluate("() => [...document.querySelectorAll('#pmDoll .pm-slot .pm-slot-label')].map(e=>e.textContent)")
        assert '武器 Ⅱ' in labels2 and '武器 Ⅰ' not in labels2, f'武器组Ⅱ未切换: {labels2}'
        assert pg.evaluate("() => document.querySelectorAll('#pmDoll .pm-slot.filled').length") == 1, '武器组Ⅱ应仅剩胸甲点亮(固定槽)'
        assert pg.evaluate("() => document.querySelectorAll('#pmGearScene .pm-wset-btns .pm-wset.has').length") == 1, '仅武器组Ⅰ应带 ✓ 角标'
        assert slot_by_label('武器 Ⅱ'), '点击武器Ⅱ槽未打开编辑器'
        pg.fill('#pmGeTxt', '单手剑+盾')
        pg.evaluate("() => document.activeElement && document.activeElement.blur()")
        pg.wait_for_timeout(250)
        pg.click("#pmGearScene .pm-wset[data-ws='1']")
        pg.wait_for_timeout(200)
        st = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots")
        assert st.get('Weapon2') == '单手剑+盾' and st.get('Weapon1'), f'两组武器笔记应独立保存: {list(st)}'
        assert pg.evaluate("() => document.querySelectorAll('#pmDoll .pm-slot.filled').length") == 2, '切回Ⅰ后点亮槽位数异常'

        # --- 4) 方案管理: 添加 / 复制 / 粘贴 / 删除 ---
        pg.click('#pmSchemeAdd')
        pg.wait_for_timeout(200)
        s2 = pg.evaluate('() => window.__poeplan.state()')
        assert len(s2['gearSchemes']) == 2 and s2['gearActive'] == 1, '添加装备方案失败'
        # 切回方案0, 复制 → 粘贴为新方案 (追加第3套)
        pg.evaluate("() => { S.gearActive = 0; renderPlanModal(); }")
        pg.click('#pmSchemeCopy')
        pg.click('#pmSchemePaste')
        pg.wait_for_timeout(200)
        s3 = pg.evaluate('() => window.__poeplan.state().gearSchemes')
        last = s3[-1]
        assert last.get('slots', {}).get('Weapon1', '').startswith('双手杖'), f'装备方案复制粘贴失败: {last.get("slots")}'
        # 删除多余的, 留 2 套
        pg.click('#pmSchemeDel')
        pg.wait_for_timeout(150)
        assert len(pg.evaluate('() => window.__poeplan.state().gearSchemes')) == 2, '删除方案失败'

        # --- 5) 切技能页签: 添加技能 (选择窗口) ---
        pg.evaluate("() => { const t=[...document.querySelectorAll('.pm-navtab')].find(b=>b.dataset.tab==='skill'); t.click(); }")
        pg.wait_for_timeout(300)
        title = pg.evaluate("() => document.getElementById('pmTitle').textContent")
        assert title == '技能方案', f'技能页签标题: {title}'
        pg.click('#pmAddActive')
        pg.wait_for_timeout(300)
        assert pg.evaluate("() => !document.getElementById('pmPickerScene').hidden"), '选择窗口未出现'
        cats = pg.evaluate("() => [...document.querySelectorAll('#pmCats .pm-cat')].map(e=>e.textContent)")
        assert '弓' in ''.join(cats) and '锤' in ''.join(cats), f'分类侧栏缺失: {cats}'
        badges = pg.evaluate("() => [...document.querySelectorAll('.pm-tier-badge')].map(e=>e.textContent)")
        assert any(x in badges for x in ('I', 'III', 'V')), f'等阶徽章缺失: {badges[:8]}'
        # 搜索过滤
        pg.fill('#pmSearch', '雷霆')
        pg.wait_for_timeout(250)
        names = pg.evaluate("() => [...document.querySelectorAll('.gemc .gemc-name')].map(e=>e.textContent)")
        assert names and all('雷霆' in n for n in names), f'搜索过滤异常: {names[:6]}'
        pg.fill('#pmSearch', '')
        pg.wait_for_timeout(250)
        # 点击分类: 弓
        pg.evaluate("() => { const c=[...document.querySelectorAll('#pmCats .pm-cat')].find(e=>e.textContent.includes('弓')); c.click(); }")
        pg.wait_for_timeout(250)
        # 选第一颗弓类宝石
        picked = pg.evaluate("""() => {
            const c=document.querySelector('#pmTierGrid .gemc');
            const n=c.querySelector('.gemc-name').textContent;
            c.click();
            return n;
        }""")
        pg.wait_for_timeout(300)
        assert pg.evaluate("() => !document.getElementById('pmPickerScene').hidden") is False, '选完后应回到管理场景'
        gems = pg.evaluate("() => window.__poeplan.state().skillPlans[0].gems")
        assert len(gems) == 1, f'技能未加入: {gems}'

        # --- 6) 辅助宝石: 推荐 + 所有 + 挂载/移除 ---
        pg.evaluate("() => { PM.sel = 0; renderPlanModal(); }")
        pg.wait_for_timeout(250)
        sup_html = pg.evaluate("() => document.getElementById('pmSupPane').textContent")
        assert '推荐' in sup_html and '所有宝石' in sup_html, f'辅助页签缺失: {sup_html[:60]}'
        rec_n = pg.evaluate("() => document.querySelectorAll('#pmSupGrid .pm-supc').length")
        assert rec_n > 0, '推荐辅助为空'
        pg.evaluate("() => { document.querySelector('#pmSupGrid .pm-supc').click(); }")
        pg.wait_for_timeout(200)
        row = pg.evaluate("() => window.__poeplan.state().skillPlans[0].gems[0]")
        assert len(row.get('sup', [])) == 1, f'辅助未挂载: {row}'
        chips = pg.evaluate("() => document.querySelectorAll('#pmEquipped .pm-sup-chip').length")
        assert chips == 1, f'辅助芯片未显示: {chips}'
        pg.evaluate("() => { document.querySelector('#pmSupGrid .pm-supc.added').click(); }")
        pg.wait_for_timeout(200)
        row = pg.evaluate("() => window.__poeplan.state().skillPlans[0].gems[0]")
        assert len(row.get('sup', [])) == 0, f'辅助未卸下: {row}'
        pg.evaluate("() => { document.querySelector('#pmSupGrid .pm-supc').click(); }")   # 重新挂回
        pg.wait_for_timeout(150)

        # --- 7) 关闭弹窗 + 持久化 ---
        pg.click('#pmClose')
        pg.wait_for_timeout(150)
        assert pg.evaluate("() => document.getElementById('planModal').hidden"), '弹窗未关闭'
        pg.reload(); pg.wait_for_timeout(2000)
        s4 = pg.evaluate('() => window.__poeplan.state()')
        assert len(s4['gearSchemes']) == 2 and 'BodyArmour1' in s4['gearSchemes'][0]['slots'], '刷新后装备方案丢失'
        assert len(s4['skillPlans'][0]['gems']) == 1 and s4['skillPlans'][0]['gems'][0]['sup'], '刷新后技能/辅助丢失'

        # --- 8) 导出: 官方 inventory_slots schema ---
        pg.evaluate('() => { window.__exp = buildExportObj(); }')
        exp = pg.evaluate('() => window.__exp')
        inv = exp.get('inventory_slots')
        assert isinstance(inv, list) and len(inv) >= 2, f'inventory_slots 缺失: {inv}'
        valid_ids = {'Weapon1', 'Offhand1', 'Weapon2', 'Offhand2', 'Helm1', 'BodyArmour1',
                     'Gloves1', 'Boots1', 'Amulet1', 'Ring1', 'Ring2', 'Belt1'}
        for it in inv:
            assert it['inventory_id'] in valid_ids, f'非法 inventory_id: {it}'
            assert it.get('additional_text', '').strip(), f'笔记为空: {it}'
            assert isinstance(it.get('level_interval'), list) and len(it['level_interval']) == 2
            extra = set(it.keys()) - {'inventory_id', 'slot_x', 'slot_y', 'level_interval', 'unique_name', 'additional_text'}
            assert not extra, f'不合官方 schema 的字段: {extra}'
        skills = exp.get('skills') or []
        assert skills and skills[0].get('support_skills'), '技能导出缺辅助'

        # --- 9) 导入还原 ---
        pg.evaluate("""() => {
            doImport({
                name: '导入测试',
                passives: [], skills: [],
                inventory_slots: [
                    { inventory_id: 'Helm1', level_interval: [30, 100], additional_text: '高ES+抗性三件套' },
                    { inventory_id: 'Ring1', level_interval: [30, 100], unique_name: "Kalandra's Touch", additional_text: '双倍戒指' },
                    { inventory_id: 'Weapon1', additional_text: '无限流武器' },
                ],
            });
        }""")
        pg.wait_for_timeout(300)
        s5 = pg.evaluate('() => window.__poeplan.state()')
        g = s5['gearSchemes'][0]
        assert s5['gearSchemes'][0]['name'] == '导入装备' and '高ES' in g['slots']['Helm1'], '导入还原失败'
        # v0.9.18: 传奇名转结构化引用 → 按当前语言显示 (sc → 中文名), 切英文可跟随
        assert '卡兰德之触' in g['slots']['Ring1'] or '传奇: Kalandra' in g['slots']['Ring1'], f"unique_name 未转文本: {g['slots']['Ring1']!r}"
        ring_ref = (g.get('iref') or {}).get('Ring1') or []
        assert any(r.get('k') == 'uq' for r in ring_ref), f'导入传奇未建引用: {ring_ref}'
        assert g['min'] == 30 and g['max'] == 100
        assert '[Lv.' not in g['slots']['Weapon1']

        # --- 10) 旧存档迁移 ---
        pg.evaluate("""() => {
            const raw = JSON.parse(localStorage.getItem('poe2plan_v5'));
            delete raw.gearSchemes; delete raw.gearActive;
            localStorage.setItem('poe2plan_v5', JSON.stringify(raw));
        }""")
        pg.reload(); pg.wait_for_timeout(2000)
        s6 = pg.evaluate('() => window.__poeplan.state()')
        assert isinstance(s6['gearSchemes'], list) and len(s6['gearSchemes']) == 1 and s6['gearSchemes'][0]['slots'] == {}, '旧存档迁移失败'

        # --- 11) 宝石图标资源可达 (用磁盘上真实存在的图标文件) ---
        import os as _os
        gem_dir = _os.path.join(_os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))), 'assets', 'gems')
        gem_file = sorted(_os.listdir(gem_dir))[0]
        pg.evaluate("""(f) => {
            window.__imgTest = new Promise(res => {
                const img = new Image();
                img.onload = () => res('ok');
                img.onerror = () => res('err');
                img.src = 'assets/gems/' + f;
            });
        }""", gem_file)
        imgres = pg.evaluate("() => window.__imgTest")
        assert imgres == 'ok', f'宝石图标资源加载失败: {gem_file}'

        # --- 12) 咒符槽 ×3 + 药剂槽 (腰带下功能槽位, 笔记独立保存) ---
        pg.click('#btnOpenGear')
        pg.wait_for_timeout(300)
        def flask_by_label(label):
            return pg.evaluate(f"""() => {{
                const els=[...document.querySelectorAll('#pmFlaskRow .pm-flask')];
                const el=els.find(e=>e.querySelector('.pm-slot-label').textContent==='{label}');
                el.click();
                return !document.getElementById('pmGearEditor').hidden;
            }}""")
        nf = pg.evaluate("() => document.querySelectorAll('#pmFlaskRow .pm-flask').length")
        assert nf == 5, f'药剂/咒符槽位数量: {nf}'
        assert pg.evaluate("() => [...document.querySelectorAll('#pmFlaskRow .pm-flask .pm-slot-label')].filter(e=>e.textContent.includes('咒符')).length") == 3, '应有 3 个咒符槽'
        assert flask_by_label('咒符 Ⅰ'), '点击咒符Ⅰ未打开编辑器'
        pg.fill('#pmGeTxt', '冰冻抗性咒符')
        pg.evaluate("() => document.activeElement && document.activeElement.blur()")
        pg.wait_for_timeout(250)
        assert flask_by_label('魔力药剂'), '点击魔力药剂未打开编辑器'
        pg.fill('#pmGeTxt', '瞬回魔力')
        pg.evaluate("() => document.activeElement && document.activeElement.blur()")
        pg.wait_for_timeout(250)
        st = pg.evaluate("() => window.__poeplan.state().gearSchemes[0].slots")
        assert '冰冻抗性' in st.get('Charm1', '') and '瞬回' in st.get('ManaFlask1', ''), f'咒符/药剂笔记未保存: {list(st)} errs={_errs} title={pg.evaluate("() => document.getElementById(\"pmGeTitle\").textContent")} active={pg.evaluate("() => JSON.stringify({a:window.__poeplan.state().gearActive, n:window.__poeplan.state().gearSchemes.length})")}'
        assert pg.evaluate("() => document.querySelectorAll('#pmFlaskRow .pm-flask.filled').length") == 2, '咒符/药剂点亮数异常'

        # --- 13) 词缀面板层级菜单 (槽位→分类→前缀/后缀→档位) ---
        # 13a) 咒符槽: 单分类 → 无分类 chips, 有 前缀/后缀 分节
        assert flask_by_label('咒符 Ⅰ'), '重开咒符编辑器失败'
        pg.click('#pmGeModBtn')
        pg.wait_for_timeout(400)
        assert pg.evaluate("() => !document.getElementById('pmModPanel').hidden"), '词缀面板未打开'
        assert pg.evaluate("() => document.getElementById('pmModKinds').textContent") == '', '咒符槽不应有类别页签'
        assert pg.evaluate("() => document.getElementById('pmModCats').textContent") == '', '咒符槽不应有分类 chips'
        secs = pg.evaluate("() => [...document.querySelectorAll('#pmModList .pm-mod-sec .pm-mod-badge')].map(e=>e.textContent)")
        assert any('前缀' in s or '后缀' in s for s in secs), f'咒符词缀缺前缀/后缀分节: {secs}'
        # 13b) 武器槽: 单手/双手 → 武器类型 → 分类分节
        pg.evaluate("() => { document.getElementById('pmModPanel').hidden = true; }")
        assert slot_by_label('武器 Ⅰ'), '点击武器槽重开编辑器失败'
        pg.click('#pmGeModBtn')
        pg.wait_for_timeout(400)
        kinds = pg.evaluate("() => [...document.querySelectorAll('#pmModKinds .pm-mod-kind')].map(e=>e.textContent)")
        assert '单手武器' in kinds and '双手武器' in kinds, f'武器槽类别页签: {kinds}'
        pg.evaluate("() => [...document.querySelectorAll('#pmModKinds .pm-mod-kind')].find(e=>e.textContent==='单手武器').click()")
        pg.wait_for_timeout(250)
        cats = pg.evaluate("() => [...document.querySelectorAll('#pmModCats .pm-mod-kind')].map(e=>e.textContent)")
        assert '匕首' in cats and '单手剑' in cats and '魔符' in cats, f'单手武器分类缺失: {cats}'
        pg.evaluate("() => [...document.querySelectorAll('#pmModCats .pm-mod-kind')].find(e=>e.textContent==='单手剑').click()")
        pg.wait_for_timeout(250)
        sec_cats = pg.evaluate("() => [...document.querySelectorAll('#pmModList .pm-mod-sec-cat')].map(e=>e.textContent)")
        assert sec_cats and all(c == '单手剑' for c in sec_cats), f'分节应全为单手剑: {sec_cats[:4]}'
        # 13c) 后缀过滤 + 词缀直显 + T 阶切换换数值区间 + 点击插入笔记
        pg.evaluate("() => [...document.querySelectorAll('#pmModGens .pm-mod-kind')].find(e=>e.textContent==='后缀').click()")
        pg.wait_for_timeout(250)
        secs2 = pg.evaluate("() => [...document.querySelectorAll('#pmModList .pm-mod-sec .pm-mod-badge')].map(e=>e.textContent)")
        assert secs2 and all(s == '后缀' for s in secs2), f'后缀过滤后仍含其他分节: {secs2[:4]}'
        rowinfo = pg.evaluate("""() => {
            const f=document.querySelector('#pmModList .pm-mod-fam');
            if (!f) return null;
            const row=f.querySelector('.pm-mod-row');
            const chips=[...f.querySelectorAll('.pm-mod-tchip')];
            return {txt: row.dataset.txt, lv: row.querySelector('.pm-mod-lv').textContent,
                    chips: chips.length, txtShown: row.querySelector('.pm-mod-txt').textContent};
        }""")
        assert rowinfo and rowinfo['chips'] > 1 and rowinfo['txt'] == rowinfo['txtShown'], f'词缀直显异常: {rowinfo}'
        # 默认应选中 T1 (最高阶, 数值最好); 点最后一个 chip (最低阶) → 文本与 Lv 应同步变化
        labels = pg.evaluate("() => [...document.querySelectorAll('#pmModList .pm-mod-fam')[0].querySelectorAll('.pm-mod-tchip')].map(e=>e.textContent)")
        assert labels[0] == 'T1' and labels[-1] == f'T{len(labels)}', f'T 阶标号应倒序 (T1 最高在前): {labels[:3]}...{labels[-2:]}'
        pg.evaluate("() => { const cs=[...document.querySelectorAll('#pmModList .pm-mod-fam')[0].querySelectorAll('.pm-mod-tchip')]; cs[cs.length-1].click(); }")
        pg.wait_for_timeout(200)
        after = pg.evaluate("""() => {
            const f=document.querySelector('#pmModList .pm-mod-fam');
            const row=f.querySelector('.pm-mod-row');
            return {txt: row.dataset.txt, lv: row.querySelector('.pm-mod-lv').textContent,
                    onLabel: f.querySelector('.pm-mod-tchip.on').textContent};
        }""")
        assert after['txt'] != rowinfo['txt'] and after['lv'] != rowinfo['lv'] and after['onLabel'] != 'T1', \
            f'切换 T 阶未换数值区间: {rowinfo["txt"]} -> {after["txt"]} on={after["onLabel"]}'
        pg.evaluate("() => { document.querySelector('#pmModList .pm-mod-fam .pm-mod-row').click(); }")
        pg.wait_for_timeout(200)
        assert after['txt'] in pg.input_value('#pmGeTxt'), '点击词缀未插入笔记'
        pg.evaluate("() => { document.getElementById('pmModPanel').hidden = true; }")
        pg.evaluate("() => { document.getElementById('pmGearEditor').hidden = true; }")

        # --- 14) 辅助宝石按切割等级 Ⅰ-Ⅴ 分组 ---
        pg.evaluate("() => document.activeElement && document.activeElement.blur()")
        pg.wait_for_timeout(150)
        pg.evaluate("() => { const t=[...document.querySelectorAll('.pm-navtab')].find(b=>b.dataset.tab==='skill'); t.click(); }")
        pg.wait_for_timeout(250)
        pg.evaluate("""() => {
            const sp = curSP();
            if (!(sp.gems || []).length) {
                const k = Object.keys(GEMS).find(k => GEMS[k].t === 'active' && !/\\[DNT/i.test(GEMS[k].n));
                sp.gems.push({ id: k, sup: [] });
            }
            PM.sel = 0; renderPlanModal();
        }""")
        pg.wait_for_timeout(250)
        tabs14 = pg.evaluate("() => [...document.querySelectorAll('#pmSupPane .pm-sup-tab')].map(e=>e.dataset.t)")
        assert 'all' in tabs14, f'辅助页签缺失: {tabs14} pane={pg.evaluate("() => document.getElementById(\"pmSupPane\").innerHTML.slice(0,120)")}'
        pg.evaluate("() => { [...document.querySelectorAll('#pmSupPane .pm-sup-tab')].find(b=>b.dataset.t==='all').click(); }")
        pg.wait_for_timeout(300)
        grps = pg.evaluate("() => [...document.querySelectorAll('#pmSupGrid .pm-sup-grp')].map(e=>e.textContent)")
        assert '切割等级 Ⅰ' in grps and '切割等级 Ⅴ' in grps, f'切割等级分组缺失: {grps}'
        assert '血统 / 特殊' in grps, f'血统/特殊分组缺失: {grps}'
        assert pg.evaluate("() => document.querySelectorAll('#pmSupGrid .pm-supc').length") > 100, '分组后宝石数量异常'

        b.close()
        print('GEAR E2E PASS')

if __name__ == '__main__':
    try:
        main()
    except AssertionError as e:
        print('FAIL:', e)
        sys.exit(1)
    except Exception as e:
        import traceback; traceback.print_exc()
        sys.exit(2)
