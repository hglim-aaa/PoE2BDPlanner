# -*- coding: utf-8 -*-
"""v0.9.15 e2e: PoB2 XML 导入 (忍者网 PoB 另存文件) → 天赋/技能/装备/珠宝全量还原"""
import threading, http.server, socketserver, sys, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
PORT = 8650

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)
    def log_message(self, *a): pass

srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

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
    pg.wait_for_timeout(2600)   # 等 JEWELS/BASES 数据就绪

    XML = open(os.path.join(ROOT, 'data', 'sample_pob.xml'), encoding='utf-8').read()

    # ---- 1) pobXmlToObj: 结构核对 ----
    obj = pg.evaluate("(xml) => window.__poeplan.pobXmlToObj(xml, '古灵旋风.xml')", XML)
    assert len(obj['passives']) == 203, f"passives {len(obj['passives'])} != 203 (155+24+24)"
    ws1 = [x for x in obj['passives'] if x.get('weapon_set') == 1]
    ws2 = [x for x in obj['passives'] if x.get('weapon_set') == 2]
    assert len(ws1) == 24 and len(ws2) == 24, f"武器组 {len(ws1)}/{len(ws2)} != 24/24"
    assert obj.get('ascendancy') == 'Mercenary3', f"升华匹配: {obj.get('ascendancy')}"
    assert len(obj['skills']) == 15, f"主动技能 {len(obj['skills'])} != 15"
    sup_with_first = [x for x in obj['skills'] if x.get('support_skills')]
    assert sup_with_first, "无任何主技能带辅助宝石"
    assert len(obj.get('inventory_slots') or []) == 16, f"装备槽 {len(obj.get('inventory_slots') or [])} != 16"
    slots_ids = {s['inventory_id'] for s in obj['inventory_slots']}
    for need in ('Weapon1', 'Weapon2', 'Offhand2', 'Helm1', 'BodyArmour1', 'Gloves1', 'Boots1', 'Amulet1', 'Ring1', 'Ring2', 'Belt1', 'LifeFlask1', 'Charm1'):
        assert need in slots_ids, f"缺槽位 {need}: {slots_ids}"
    helm = next(s for s in obj['inventory_slots'] if s['inventory_id'] == 'Helm1')
    assert helm['additional_text'] and '\n' in helm['additional_text'], f"头盔笔记过短: {helm['additional_text'][:80]}"
    assert len(obj.get('jewels') or {}) == 3, f"珠宝 {len(obj.get('jewels') or {})} != 3"
    jlost = [jw for jw in obj['jewels'].values() if jw.get('t') == 'lost']
    assert len(jlost) == 1 and jlost[0].get('base') == 'Emerald', f"失落珠宝: {jlost}"
    assert all('PoB导入' in jw.get('note', '') for jw in obj['jewels'].values()), "珠宝 note 缺 PoB导入 标记"
    assert obj['name'] == '古灵旋风', f"name: {obj['name']}"
    # v0.9.21: <Tree><Sockets> nodeId↔itemId 精确落位 (Socket 顺序与物品顺序故意不一致时不许错位)
    assert obj['jewels']['61834'].get('jn') == 'Phoenix Wound', f"61834 珠宝错位: {obj['jewels']['61834'].get('jn')}"
    assert obj['jewels']['60735'].get('jn') == 'Heart of the Well', f"60735 珠宝错位: {obj['jewels']['60735'].get('jn')}"
    assert obj['jewels']['32763'].get('jn') == 'Rapture Joy', f"32763 珠宝错位: {obj['jewels']['32763'].get('jn')}"

    # ---- 2) doImport 全量还原 ----
    pg.evaluate("(o) => window.__poeplan.doImport(o)", obj)
    pg.wait_for_timeout(400)
    S = pg.evaluate("() => window.__poeplan.state()")
    assert len(S['stages']) == 1 and S['stages'][0]['min'] == 1 and S['stages'][0]['max'] == 100, f"阶段: {S['stages']}"
    st = S['stages'][0]
    # 1.0 树重做后, 0.5 PoB 码中的部分节点已不存在 (游戏本身给全量洗点) — 断言改为动态语义:
    # 导入数 = 源码中存在于当前树的非升华、非武器组节点数
    tree = __import__('json').load(open(os.path.join(ROOT, 'data', 'tree.json'), encoding='utf-8'))
    tnodes = tree['nodes']
    expect_nodes = sum(1 for x in obj['passives']
                       if str(x['id']) in tnodes
                       and not tnodes[str(x['id'])].get('a')
                       and not x.get('weapon_set'))
    assert len(st['nodes']) == expect_nodes, \
        f"天赋点 {len(st['nodes'])} != 动态期望 {expect_nodes} (源 {len(obj['passives'])}, 1.0 树存活)"
    ws1n = sum(1 for v in (st.get('wset') or {}).values() if v == 1)
    ws2n = sum(1 for v in (st.get('wset') or {}).values() if v == 2)
    assert ws1n == 24 and ws2n == 24, f"导入后武器组 {ws1n}/{ws2n} != 24/24"
    assert S['ascId'] == 'Mercenary3', f"ascId: {S['ascId']}"
    assert st['asc'], "升华节点未点亮"
    assert len(S['skillPlans']) == 1, f"技能方案数: {len(S['skillPlans'])}"
    assert len(S['skillPlans'][0]['gems']) == 15, f"技能 {len(S['skillPlans'][0]['gems'])} != 15"
    n_sup = sum(len(g.get('sup') or []) for g in S['skillPlans'][0]['gems'])
    assert n_sup > 0, f"辅助宝石未还原: {n_sup}"
    gs = S['gearSchemes'][0]
    assert 'Helm1' in gs['slots'] and 'Ring1' in gs['slots'], f"装备方案槽: {list(gs['slots'])}"
    assert 'Heart of the Well' not in gs['slots'].get('Helm1', ''), "珠宝不应混入装备槽"
    # 头盔笔记含词缀文本
    assert 'increased' in gs['slots']['Helm1'] or '%' in gs['slots']['Helm1'], f"头盔笔记缺词缀: {gs['slots']['Helm1'][:100]}"
    # 珠宝还原 (仅保留已分配珠宝孔)
    assert len(S['jewels']) == 3, f"导入后珠宝 {len(S['jewels'])} != 3: {S['jewels']}"
    lost = [jw for jw in S['jewels'].values() if jw.get('t') == 'lost']
    assert len(lost) == 1 and lost[0].get('base') == 'Emerald', f"失落珠宝还原: {lost}"
    # v0.9.22+: 纯净导出 — ia=1 的自动重建备注 (PoB导入/Rapture Joy) 与词缀行重复, 不再写入; 词缀行正常导出
    note = pg.evaluate("""() => jewelNote(Object.values(window.__poeplan.state().jewels).find(j => j.t === 'lost'))""")
    assert 'PoB导入' not in note and '建议插入: 失落珠宝' in note and '词缀:' in note, f"jewelNote: {note[:120]}"

    # 树上目视: 天赋已点亮 (frame 图为 Allocated 状态) + .build JSON 通道回归 (importBuildText 不破坏旧路径) ----
    alloc_cnt = pg.evaluate("""() => [...document.querySelectorAll('#treeSvg image')].filter(im => /Allocated\\.png/.test(im.getAttribute('href') || '')).length""")
    assert alloc_cnt >= 30, f"树渲染点亮框数 {alloc_cnt} < 30 (仅 Notable/Keystone/升华有框)"
    ex_obj = pg.evaluate("() => window.__poeplan.buildExportObj()")
    assert ex_obj['passives'], "导出 obj 无 passives"
    pg.evaluate("(o) => window.__poeplan.importBuildText(JSON.stringify(o))", ex_obj)
    pg.wait_for_timeout(300)
    S2 = pg.evaluate("() => window.__poeplan.state()")
    assert len(S2['stages'][0]['nodes']) == expect_nodes, f".build 通道往返天赋 {len(S2['stages'][0]['nodes'])} != {expect_nodes}"
    assert len(S2['skillPlans'][0]['gems']) == 15, f".build 通道往返技能 {len(S2['skillPlans'][0]['gems'])}"

    assert not errs, f"页面报错: {errs[:3]}"
    print("POB E2E PASS")
    b.close()
srv.shutdown()
