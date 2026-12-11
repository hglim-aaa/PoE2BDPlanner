# -*- coding: utf-8 -*-
"""1.0 宝石说明全量重建: 抓 poe2db 详情页 (非 legacy 全部宝石) → gem_desc.json / gem_desc.js
数据源: raw_assets/gems10_official.json (1.0 三页解析, slug 可直构详情 URL)
说明组成: 类型标签行 + 类别 + 需求 + secDescrText(说明) + explicitMod(数值效果)
用法: python fetch_gem_desc10.py [--write]
"""
import json, re, sys, io, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
WRITE = '--write' in sys.argv

def strip_tags(s):
    s = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', s, flags=re.S)
    s = re.sub(r'<br\s*/?>', '\n', s)
    s = re.sub(r'</(div|p|tr|li|h\d)>', '\n', s)
    s = re.sub(r'<[^>]+>', '', s)
    return s.replace('&nbsp;', ' ').replace('&amp;', '&').replace('&lt;', '<') \
            .replace('&gt;', '>').replace('&quot;', '"').replace('&#39;', "'")

def parse_desc(html):
    """详情页 → 简体说明文本 (类型/类别/需求/说明/效果)"""
    # 限定在物品弹层内 (第一个 itemBody/content 区), 避免抓到页面其他部分
    m = re.search(r'class="itemHeader.*?(?=<div class="itemFooter|<div class="gemGrade|<h2|</article)', html, re.S)
    seg = m.group(0) if m else html
    lines = []
    # 类型标签行: gem_tags (攻击, 近战, 物理)
    tm = re.search(r'<div class="gem_tags[^"]*">(.*?)</div>', seg, re.S)
    if tm:
        t = re.sub(r'\s*,\s*', ',', strip_tags(tm.group(1)).replace('\n', ','))
        t = re.sub(r',{2,}', ',', t).strip(' ,')
        if t: lines.append(t)
    # 属性行 (类别: 血怒 / 印记 等) + 需求行
    for pm in re.finditer(r'<div class="(?:property|requirements)">.*?</div>', seg, re.S):
        t = strip_tags(pm.group(0)).replace('\n', ' ').strip()
        t = re.sub(r'\s+', ' ', t)
        if t and t not in lines:
            lines.append(t)
    # 说明 + 数值效果
    for dm in re.finditer(r'<div class="(secDescrText|explicitMod)"[^>]*>(.*?)</div>', seg, re.S):
        t = strip_tags(dm.group(2)).replace('\n', ' ').strip()
        t = re.sub(r'\s+', ' ', t)
        if t: lines.append(t)
    return '\n'.join(lines)

def main():
    off = json.load(open('raw_assets/gems10_official.json', encoding='utf-8'))
    gems = json.load(open('gems.json', encoding='utf-8'))
    def norm(s):
        return re.sub(r'[^a-z0-9]', '', (s or '').lower())
    # 目标: 非 legacy 宝石 (active/spirit/support) → 详情 slug
    en_idx = {}
    for k, g in gems.items():
        if g.get('lg') or g['t'] not in ('active', 'spirit', 'support'):
            continue
        if g.get('en'):
            en_idx.setdefault(norm(g['en']), k)
    rows = []
    seen = set()
    for typ in ('skill', 'support', 'spirit'):
        for r in off[typ]:
            if not r['en'] or re.search(r'\[DNT', r['name']):
                continue
            gid = en_idx.get(norm(r['en']))
            if not gid or gid in seen:
                continue
            seen.add(gid)
            rows.append((gid, r['slug']))
    print(f'待抓详情: {len(rows)} 个宝石')
    from ech_fetch import EchFetcher
    urls = {f'https://poe2db.tw/cn/{slug}': gid for gid, slug in rows}
    out = {}
    with EchFetcher() as f:
        # 分批 (get_many 一次并发全部会占内存, 按 200/批)
        items = list(urls.items())
        for i in range(0, len(items), 200):
            batch = dict(items[i:i + 200])
            res = f.get_many(list(batch.keys()), timeout=45000)
            ok = sum(1 for v in res.values() if v)
            print(f'  批 {i // 200 + 1}: ok={ok}/{len(batch)}')
            for url, body in res.items():
                if not body:
                    continue
                gid = batch[url]
                html = body.decode('utf-8', errors='ignore') if isinstance(body, bytes) else body
                d = parse_desc(html)
                if d:
                    out[gid] = {'d': d}
    print(f'成功解析说明: {len(out)}')
    if WRITE:
        json.dump(out, open('gem_desc.json', 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=0)
        with open('gem_desc.js', 'w', encoding='utf-8', newline='\n') as fh:
            fh.write('/* 宝石效果说明 (自动生成于 fetch_gem_desc10.py, 1.0 poe2db 详情页) — file:// JSONP 兜底 */\n')
            fh.write('window.__POE2_GEM_DESC = ')
            fh.write(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
            fh.write(';\n')
        print('已写入 gem_desc.json / gem_desc.js')
        # 覆盖率报告
        have = sum(1 for k, g in gems.items() if not g.get('lg') and g['t'] in ('active', 'spirit', 'support') and k in out)
        total = sum(1 for g in gems.values() if not g.get('lg') and g['t'] in ('active', 'spirit', 'support'))
        print(f'覆盖率: {have}/{total}')
    else:
        print('(dry-run; 加 --write 落盘)')
        for k, v in list(out.items())[:3]:
            print(' ', k.rsplit('/', 1)[-1], '→', json.dumps(v, ensure_ascii=False)[:150])

if __name__ == '__main__':
    main()
