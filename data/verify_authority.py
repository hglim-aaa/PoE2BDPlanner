# -*- coding: utf-8 -*-
"""v0.9.9 验证: 面板渲染逐条对照 poe2db 权威 Gemcutting 表"""
import asyncio, io, sys, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

sp = json.load(open('raw_assets/spirit_gc_parsed.json', encoding='utf-8'))
sk = json.load(open('raw_assets/skill_gc_parsed.json', encoding='utf-8'))
W2C = {'秘术':'occult','弓':'bow','锤':'mace','元素':'elemental','战矛':'spear','战弩':'crossbow','节杖':'quarterstaff','原始':'primal'}
ROMAN_A = {1:'I',3:'III',5:'V',7:'VII',9:'IX',11:'XI',13:'XIII'}
ROMAN_S = {4:'IV', 8:'VIII', 14:'XIV'}

JS2 = '''([cat, sub]) => {
  openPmPicker('active', null);
  PM.cat = cat; PM.sub = sub; renderPmPicker();
  const out = {};
  document.querySelectorAll('.pm-tier').forEach(row => {
    const b = row.querySelector('.pm-tier-badge').textContent.trim();
    out[b] = [...row.querySelectorAll('.gemc-name')].map(x => x.textContent.trim());
  });
  return out;
}'''

async def main():
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        pg = await b.new_page(viewport={'width': 1100, 'height': 850})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8642/index.html', wait_until='load')
        await pg.wait_for_timeout(1500)

        print('=== 主动面板 vs 权威表 ===')
        ok = True
        for wcn, tier, gs in sk:
            cat = W2C.get(wcn, wcn)
            tiers = await pg.evaluate(JS2, [cat, 'active'])
            got = tiers.get(ROMAN_A[tier], [])
            want = [n for _, n in gs]
            miss = [n for n in want if n not in got]
            if miss:
                print(f'  X {wcn} T{tier}: 缺 {miss} (面板: {got})')
                ok = False
        print('  主动面板: 全部命中 OK' if ok else '  主动面板: 有缺失 FAIL')

        print('=== 精魂面板 vs 权威表 ===')
        ok2 = True
        for wcn, tier, gs in sp:
            cat = W2C.get(wcn, wcn)
            tiers = await pg.evaluate(JS2, [cat, 'spirit'])
            got = tiers.get(ROMAN_S[tier], [])
            want = [n for _, n in gs]
            miss = [n for n in want if n not in got]
            if miss:
                print(f'  X {wcn} T{tier}: 缺 {miss} (面板: {got})')
                ok2 = False
        print('  精魂面板: 全部命中 OK' if ok2 else '  精魂面板: 有缺失 FAIL')

        r = await pg.evaluate(JS2, ['all', 'active'])
        allnames = [n for arrs in r.values() for n in arrs]
        bad = [n for n in ('灰烬之捷','寒冰之捷','闪电之捷','荒芜之捷','赤血之捷','凋零姿态','恐怖战旗','盛怒','大法师','幻影射手','钢铁看守','岩浆屏障','战旗','闪现','屏障咒言','元素祈求','风舞者','弹幕','三位一体','永恒狂怒') if n in allnames]
        print('主动面板精魂残留:', bad if bad else '无 OK')
        dots = [b for b in r if b == '·']
        print('主动 all 「·」组:', '存在 FAIL' if dots else '无 OK')
        print('页面错误:', errs if errs else '无')
        await b.close()
        good = ok and ok2 and not errs and not bad and not dots
        print('总体:', 'PASS' if good else 'FAIL')

asyncio.run(main())
