# -*- coding: utf-8 -*-
"""1.0 之后新版本更新管线: 一键重建宝石武器分类/等阶/精魂归属
用法:
  python update_gems.py            # 联网抓 poe2db 最新页面 + 全流程重建
  python update_gems.py --offline  # 复用已有 raw HTML 重跑 (调试用)
  python update_gems.py --verify   # 重建后跑 Playwright 面板对照验证 (需本地服务器 8642)

流程: 抓取 Skill_Gems / Spirit_Gems → 解析 Gemcutting tab → fix_authority10 重建分类 → 同步 data.js
新增宝石只要出现在两个 Gemcutting tab 里就会自动收录 (en 匹配); 网页漏收的往 fix_authority10.py 的
SUPPLEMENT 段加一行; 全新武器类型需同步改 fix_authority10.py CAT_MAP 和 js/app.js GC_META/pmCats。
"""
import io, re, sys, json, os, subprocess
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

OFFLINE = '--offline' in sys.argv
DO_VERIFY = '--verify' in sys.argv
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw_assets')

CAT_MAP = {'秘术':'occult','弓':'bow','锤':'mace','元素':'elemental','战矛':'spear','战弩':'crossbow','节杖':'quarterstaff','原始':'primal'}

PAGES = [
    ('https://poe2db.tw/cn/Skill_Gems',  os.path.join(RAW, 'poe2db_cn_Skill_Gems.html')),
    ('https://poe2db.tw/cn/Spirit_Gems', os.path.join(RAW, 'poe2db_Spirit_Gems.html')),
]

def fetch():
    sys.path.insert(0, HERE)
    from ech_fetch import EchFetcher
    with EchFetcher() as f:
        for url, path in PAGES:
            b = f.get(url)
            if not b:
                print(f'!! 抓取失败: {url} (保留旧文件继续)'); continue
            open(path, 'wb').write(b)
            print(f'抓取 {url} -> {len(b)} 字节')

def parse_gc(html, tabid):
    """解析 Gemcutting tab: <武器, 等阶, [(slug, 名字)...]>"""
    i = html.find(f'id="{tabid}"')
    if i < 0:
        raise RuntimeError(f'页面中找不到 tab: {tabid} (页面可能改版)')
    seg = html[i:]
    j = seg.find('id="TierLevel"')
    seg = seg[:j] if j > 0 else seg[:600000]
    out = []
    for r in seg.split('<tr>')[1:]:
        wm = re.search(r'>(秘术|弓|锤|元素|战矛|战弩|节杖|原始)</a>', r)
        if not wm: continue
        wcn = wm.group(1)
        tm = re.search(r'<td>\s*(\d+)\s*</td>', r)
        if not tm: continue
        tier = int(tm.group(1))
        gems = []
        for fm in re.finditer(r'<figure.*?</figure>', r, re.S):
            fig = fm.group(0)
            nm = re.search(r'<figcaption>\s*<a[^>]*>([^<]+)</a>', fig)
            slug = re.search(r'<a href="([A-Za-z0-9_()%-]+)"', fig)
            if nm and slug:
                gems.append((slug.group(1), nm.group(1).strip()))
        out.append((wcn, tier, gems))
    return out

def main():
    if not OFFLINE:
        fetch()
    else:
        print('--offline: 复用已有 raw HTML')

    kh = open(PAGES[0][1], encoding='utf-8').read()
    sh = open(PAGES[1][1], encoding='utf-8').read()
    sk = parse_gc(kh, 'SkillGemsGemcutting')
    sp = parse_gc(sh, 'SpiritGemsGemcutting')
    n_sk = sum(len(g) for _, _, g in sk)
    n_sp = sum(len(g) for _, _, g in sp)
    print(f'解析: 主动 {len(sk)} 行/{n_sk} 条, 精魂 {len(sp)} 行/{n_sp} 条')
    json.dump([[w, t, gs] for w, t, gs in sk], open(os.path.join(RAW, 'skill_gc_parsed.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    json.dump([[w, t, gs] for w, t, gs in sp], open(os.path.join(RAW, 'spirit_gc_parsed.json'), 'w', encoding='utf-8'), ensure_ascii=False)

    # 与上次解析对比, 报告新增/移除
    for name, cur, prev_fn in (('主动', sk, 'skill_gc_parsed.prev.json'), ('精魂', sp, 'spirit_gc_parsed.prev.json')):
        prev_path = os.path.join(RAW, prev_fn)
        if os.path.exists(prev_path):
            prev = json.load(open(prev_path, encoding='utf-8'))
            prev_names = {n for _, _, gs in prev for _, n in gs}
            cur_names = {n for _, _, gs in cur for _, n in gs}
            added = cur_names - prev_names
            removed = prev_names - cur_names
            if added: print(f'  [新增 {name}] {sorted(added)}')
            if removed: print(f'  [移除 {name}] {sorted(removed)}')
            if not added and not removed: print(f'  {name}: 无变化')
        json.dump(cur, open(prev_path, 'w', encoding='utf-8'), ensure_ascii=False)

    # 重建分类
    r = subprocess.run([sys.executable, os.path.join(HERE, 'fix_authority10.py')], capture_output=True, text=True, encoding='utf-8')
    print(r.stdout[-3000:] if r.stdout else '')
    if r.returncode != 0:
        print('!! fix_authority10 失败:', r.stderr[-2000:]); sys.exit(1)

    # 同步 data.js
    gems = json.load(open(os.path.join(HERE, 'gems.json'), encoding='utf-8'))
    dj = os.path.join(HERE, 'data.js')
    src = open(dj, encoding='utf-8').read()
    m = re.search(r'gems\s*:\s*', src)
    dec = json.JSONDecoder()
    _, end = dec.raw_decode(src[m.end():])
    src = src[:m.end()] + json.dumps(gems, ensure_ascii=False, separators=(',', ':')) + src[m.end() + end:]
    open(dj, 'w', encoding='utf-8').write(src)
    n_act = sum(1 for g in gems.values() if g.get('t') == 'active' and g.get('gc'))
    n_spg = sum(1 for g in gems.values() if g.get('t') == 'spirit' and g.get('gc'))
    print(f'data.js 同步完成: gems={len(gems)}, active+gc={n_act}, spirit+gc={n_spg}')

    if DO_VERIFY:
        r = subprocess.run([sys.executable, os.path.join(HERE, 'verify_authority.py')], capture_output=True, text=True, encoding='utf-8')
        print(r.stdout[-2000:])
        if 'PASS' not in r.stdout:
            print('!! 验证未通过, 请人工检查'); sys.exit(1)
    print('\n完成。后续: 手动升版本号(index.html/version.json/app.js APP_VERSION) → 测试 → 提交推送 → 打包')

if __name__ == '__main__':
    main()
