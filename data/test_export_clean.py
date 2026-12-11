# -*- coding: utf-8 -*-
# v0.9.22 回归: 导出纯净文本 (无机器标记/无内部标签/符文本地化) + 珠宝往返还原 + 重启后导出补载数据
# 背景: 游戏对 additional_text 原样显示 ({} 会被官方 markup 解析器干扰) 且约 300 字符截断;
#       v0.9.21 及以前的导出带 [jwu]/[jxa]/{enchant}{rune} 标记且珠宝「词缀+词缀备注」重复两遍,
#       泉井之心等传奇珠宝词缀行超长; 重启应用后直接导出时 JEWELS 未加载 → affText 返回空 → 词缀行静默丢失。
import json, sys
sys.path.insert(0, __file__.rsplit('/', 1)[0] if '/' in __file__ else '.')
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8642/index.html'

# 构造 .build 兼容 obj: 传奇珠宝 / 失落珠宝 / 稀有珠宝 / 带标签+英文符文名的装备
OBJ = {
    "name": "导出纯净测试",
    "ascendancy": "Monk2",
    "passives": ["jewel_slot1961", "jewel_slot1976", "jewel_slot1979"],
    "jewels": {
        "61834": {"t": "", "s": 0, "uq": "Heart_of_the_Well", "jn": "Heart of the Well", "jb": "Diamond",
                  "affs": [{"src": "Heart_of_the_Well", "i": 65}, {"src": "Heart_of_the_Well", "i": 10},
                           {"src": "Heart_of_the_Well", "i": 11}, {"src": "Heart_of_the_Well", "i": 56}], "ia": 1},
        "32763": {"t": "lost", "s": 3, "base": "Sapphire", "jn": "Phoenix Eye", "jb": "Time-Lost Sapphire",
                  "affs": [{"src": "lost_Sapphire", "i": 3}, {"src": "lost_Sapphire", "i": 15},
                           {"src": "lost_Sapphire", "i": 4}, {"src": "lost_Sapphire", "i": 26},
                           {"src": "lost_Sapphire", "i": 2}], "ia": 1},
        "21984": {"t": "", "s": 0, "jn": "Maelstrom Lens", "jb": "Sapphire",
                  "affs": [{"src": "mods", "i": 99}, {"src": "mods", "i": 135}], "ia": 1},
    },
    "inventory_slots": [
        {"inventory_id": "Weapon1", "level_interval": [1, 100],
         "additional_text": "RARE · Pain Bane (Sinister Quarterstaff · 邪恶节杖)\n插槽: S S\n符文: Desert Rune\n"
                            "{enchant}{rune}羁绊: 护甲: +45 生命上限\n{enchant}护甲、闪避和能量护盾提高 20%\n+473 命中值"},
    ],
}

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1200, 'height': 800})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(BASE)
    pg.evaluate("() => localStorage.clear()")
    pg.reload(); pg.wait_for_timeout(2200)

    # --- 1) 导入 → 导出: 纯净文本断言 ---
    exp = pg.evaluate(f"async () => {{ await window.__poeplan.doImport(JSON.parse({json.dumps(json.dumps(OBJ), ensure_ascii=False)})); return window.__poeplan.buildExportObj(); }}")
    all_text = []
    for pt in exp.get('passives', []):
        all_text.append(pt.get('additional_text') or '')
    for it in exp.get('inventory_slots', []):
        all_text.append(it.get('additional_text') or '')
    joined = '\n'.join(all_text)
    for bad in ['[jxa', '[jwu', '[jwv', '[jwf', '[mc ', '[fn]', '{enchant}', '{rune}']:
        assert bad not in joined, f'导出仍含机器标记 {bad}'
    # 珠宝文本不再重复词缀 (备注块已并入词缀行)
    for pt in exp['passives']:
        at = pt.get('additional_text') or ''
        if '词缀' in at:
            n = at.count('词缀:')
            assert at.count('移动速度提高') <= 1 and at.count('范围内的小型天赋效果提高') <= 1, f'词缀仍重复: {at}'
    # 长度健康 (游戏约 300 字符截断)
    for pt in exp['passives']:
        at = pt.get('additional_text') or ''
        assert len(at) <= 300, f'珠宝文本超长 {len(at)}: {pt["id"]}'
    # 珠宝词缀行存在 (泉井之心 4 条 / 凤凰之眼 5 条)
    jtexts = {pt['id']: (pt.get('additional_text') or '') for pt in exp['passives']}
    assert jtexts['jewel_slot1961'].count('词缀:') == 4, f"泉井之心词缀行: {jtexts['jewel_slot1961']!r}"
    assert '传奇珠宝: 泉井之心' in jtexts['jewel_slot1961'], f"传奇名行: {jtexts['jewel_slot1961']!r}"
    assert jtexts['jewel_slot1976'].count('词缀:') == 5, f"凤凰之眼词缀行: {jtexts['jewel_slot1976']!r}"
    assert '建议插入: 失落珠宝·失落的蓝玉 · 超大盘 (半径1050)' in jtexts['jewel_slot1976'], f"建议插入行: {jtexts['jewel_slot1976']!r}"
    assert jtexts['jewel_slot1979'].count('词缀:') == 2, f"稀有珠宝词缀行: {jtexts['jewel_slot1979']!r}"
    # 装备: 标签已剥 + 符文名本地化
    w = next(it for it in exp['inventory_slots'] if it['inventory_id'] == 'Weapon1')['additional_text']
    assert '符文: 沙漠符文' in w and '{enchant}' not in w, f'装备导出未清理: {w!r}'
    assert '羁绊: 护甲: +45 生命上限' in w, f'羁绊前缀保留: {w!r}'
    print('PASS 1 导出纯净文本 + 符文本地化')

    # --- 2) 往返: 导出 → 再导入 → 珠宝结构化还原 ---
    rt = pg.evaluate(f"""async () => {{
        const exp = JSON.parse({json.dumps(json.dumps(exp, ensure_ascii=False))});
        await window.__poeplan.doImport(exp);
        const out = {{}};
        for (const [pid, jw] of Object.entries(window.__poeplan.state().jewels || {{}}))
            out[pid] = {{t: jw.t, s: jw.s, base: jw.base, uq: jw.uq, affs: (jw.affs || []).map(a => a.src + ':' + a.i)}};
        const gs = (window.__poeplan.state().gearSchemes || [])[0];
        out._w = gs && gs.slots && gs.slots.Weapon1 || '';
        return out;
    }}""")
    assert rt['61834']['uq'] == 'Heart_of_the_Well', f"泉井之心 uq 未还原: {rt['61834']}"
    assert rt['61834']['affs'] == ['Heart_of_the_Well:65', 'Heart_of_the_Well:10', 'Heart_of_the_Well:11', 'Heart_of_the_Well:56'], f"泉井之心词缀: {rt['61834']['affs']}"
    assert rt['32763']['t'] == 'lost' and rt['32763']['base'] == 'Sapphire' and rt['32763']['s'] == 3, f"凤凰之眼: {rt['32763']}"
    assert rt['32763']['affs'][-1] == 'lost_Sapphire:2', f"凤凰之眼升级极大型行未还原: {rt['32763']['affs']}"
    assert rt['21984']['affs'] == ['mods:99', 'mods:135'], f"稀有珠宝词缀: {rt['21984']['affs']}"
    assert '符文: 沙漠符文' in rt['_w'] or '符文: Desert Rune' in rt['_w'], f"装备往返: {rt['_w']!r}"
    print('PASS 2 珠宝/装备往返还原 (含跨行词缀骨架归一)')

    # --- 3) 重启场景: 刷新页面 (JEWELS=null) → 导入 → 直接导出 → 词缀行不丢 ---
    pg.reload(); pg.wait_for_timeout(2200)
    assert pg.evaluate("() => window.__poeplan.JEWELS() === null"), '刷新后 JEWELS 应为 null'
    st = pg.evaluate(f"""async () => {{
        await window.__poeplan.doImport(JSON.parse({json.dumps(json.dumps(OBJ), ensure_ascii=False)}));
        await doExport('t');   // 页面全局函数 (走补载逻辑)
        const ok = window.__poeplan.JEWELS() !== null;
        const exp2 = window.__poeplan.buildExportObj();
        const j61 = (exp2.passives || []).find(p_ => p_.id === 'jewel_slot1961');
        return {{jewelsLoaded: ok, note: j61 && j61.additional_text || ''}};
    }}""")
    assert st['jewelsLoaded'], 'doExport 未补载 JEWELS'
    assert st['note'].count('词缀:') == 4, f"重启后导出词缀行丢失: {st['note']!r}"
    print('PASS 3 重启后直接导出: 数据自动补载, 词缀行完整')

    b.close()

print('errs:', errs[:3])
assert not errs, f'页面 JS 错误: {errs[:3]}'
print('ALL PASS: test_export_clean')
