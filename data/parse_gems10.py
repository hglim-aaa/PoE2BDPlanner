# -*- coding: utf-8 -*-
"""1.0 Conquerors 新宝石解析 (dry-run): 从已抓详情页提取元数据, 输出统计报告.
用法: python parse_gems10.py [--write]  (--write 才会写入 gems.json 等数据文件)"""
import json, os, re, sys, io

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

LIST = json.load(open('raw_assets/gems10_new_list.json', encoding='utf-8'))
OUT = os.path.join(HERE, 'raw_assets', 'gems10')

def strip_tags(s):
    s = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', s, flags=re.S)
    s = re.sub(r'<br\s*/?>', '\n', s)
    s = re.sub(r'</(div|p|tr|li|h\d)>', '\n', s)
    s = re.sub(r'<[^>]+>', '', s)
    return s.replace('&nbsp;', ' ').replace('&amp;', '&').replace('&#39;', "'").replace('&quot;', '"')

def parse_detail(path):
    html = open(path, encoding='utf-8').read()
    m = re.search(r'<div class="itemHeader.*?<div class="content">(.*?)(?:<div class="(?:gemDesc|footer)|</div>\s*<div class="gem)', html, re.S)
    if not m:
        m = re.search(r'<div class="itemHeader.*?<div class="content">(.*?)</div>\s*</div>', html, re.S)
    if not m:
        return None
    seg = m.group(0)
    header = seg[:seg.find('<div class="content">')]
    content = seg[seg.find('<div class="content">'):]

    # 名称: itemHeader 第一个 .itemName 下的 .lc
    nm = re.search(r'<div class="itemName">\s*<span class="lc">(.*?)</span>', header, re.S)
    name = strip_tags(nm.group(1)).strip() if nm else ''
    # 图标
    ic = re.search(r'gemSkill" src="([^"]+)"', header)
    # typeLine
    tl = re.search(r'class="itemName typeLine">\s*<span class="lc">(.*?)</span>', header, re.S)
    typeline = strip_tags(tl.group(1)).strip() if tl else ''
    # content 文本行
    text = strip_tags(content)
    lines = [l.strip() for l in text.split('\n') if l.strip()]
    # Tier
    tier = None
    tm = re.search(r'\bTier:\s*\n?(\d+)', text) or re.search(r'Tier:</span>\s*<[^>]+>(\d+)', content)
    if tm: tier = int(tm.group(1))
    # 属性需求 (us 页: Requires: Level 90, 86 Str, 86 Dex)
    attrs = set()
    for kw in ('Str', 'Dex', 'Int'):
        if re.search(r'\b' + kw + r'\b', text): attrs.add(kw)
    # 词条 keywords (第一 property 行 + typeLine)
    kws = [strip_tags(k).strip() for k in re.findall(r'KeywordPopups[^>]*>([^<]+)</span>', seg)]
    # 描述: 数值属性行之后的自由文本行 (排除消耗/需求/数值冒号行) —— 原样整段保留, 与现有 gem_desc 提取一致
    desc = '\n'.join(lines)
    return {'name': name, 'typeline': typeline, 'tier': tier, 'attrs': sorted(attrs),
            'kws': kws, 'icon': ic.group(1) if ic else '', 'desc': desc}

def main():
    n_ok = n_fail = 0
    report = []
    for it in LIST:
        slug = it['slug']
        cn_p = os.path.join(OUT, f'{slug}.cn.html')
        us_p = os.path.join(OUT, f'{slug}.us.html')
        c = parse_detail(cn_p) if os.path.exists(cn_p) else None
        u = parse_detail(us_p) if os.path.exists(us_p) else None
        if not c or not u:
            n_fail += 1
            report.append((slug, 'MISS_PAGE'))
            continue
        n_ok += 1
        typeline = u['typeline'] or c['typeline']
        kind = 'support' if 'support' in typeline.lower() else 'active'
        # 精魂: us typeLine 或内容含 Spirit / cn 含 精魂
        if re.search(r'\bSpirit\b', u['typeline'], re.I) or '精魂' in c['desc'] or '精魂' in c['name']:
            kind = 'spirit'
        report.append((slug, f"kind={kind} tier={u['tier']} typeline={typeline!r} cn={c['name']!r} attrs={u['attrs']} kws={u['kws'][:6]}"))
    from collections import Counter
    kinds = Counter(r[1].split(' ')[0].split('=')[1] for r in report if r[1] != 'MISS_PAGE')
    print(f'解析成功 {n_ok}, 失败 {n_fail}, 类型分布 {dict(kinds)}')
    for r in report[:40]:
        print(' ', r[0], '|', r[1][:150])

if __name__ == '__main__':
    main()
