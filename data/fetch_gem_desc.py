# -*- coding: utf-8 -*-
"""抓取 poe2db 辅助宝石效果描述 (简/繁), 生成 data/gem_desc.json + gem_desc.js
数据源: raw_assets/cn_Support_Gems.html (本地缓存) + 主站 /tw/Support_gems + CDN hover 缓存
key  = gems.json 的宝石 metadata id (通过英文名归一匹配)
输出 = {metadataId: {d: 简体描述, dtw: 繁体描述}}
"""
import asyncio, json, os, re, sys, time

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BASE)
sys.path.insert(0, BASE)
from ech_fetch import EchFetcher

RAW = os.path.join(BASE, 'raw_assets')
OUT_JSON = os.path.join(BASE, 'gem_desc.json')
OUT_JS = os.path.join(BASE, 'gem_desc.js')

ROMAN = {'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5}


def parse_list(html, lang):
    """解析宝石列表页 → [{slug, name, en, hover}]"""
    rows = re.findall(
        r'<tr data-filters="([^"]*)"><td><a class="gem_\w+"[^>]*>.*?</a><td><a class="gem_\w+" data-hover="([^"]*)" href="/(?:cn|tw|us)/([^"]+)">([^<]+)</a>',
        html, re.S)
    out = []
    for filters, hover, slug, name in rows:
        # data-filters: '辅助 <关键词...> <英文名(含 I/II 后缀)>' — 英文段 = 首尾无中文的最后词组
        toks = filters.split()
        en_toks = [t for t in toks if not re.search(r'[\u4e00-\u9fff]', t)]
        en_toks = [t for t in en_toks if t != '辅助']
        en = ' '.join(en_toks)
        out.append({'slug': slug, 'name': name.strip(), 'en': en, 'hover': hover})
    return out


def hover_url_to_cdn(hover, lang):
    """data-hover 值 → CDN cache2 URL (仅 hash 形式可直取)"""
    if hover.startswith('https://cdn.poe2db.tw/'):
        return hover
    return None


def extract_desc(hover_html):
    """hover 弹层 HTML → 纯文本效果描述 (结构: div.GemPopup > .itemHeader 名称 + .content 效果)"""
    s = hover_html
    m = re.search(r'<div class="content">(.*?)</div>\s*(?:</div>|$)', s, re.S)
    if not m:
        m = re.search(r'item-popup--poe2.*?<div class="content">(.*?)$', s, re.S)
    body = m.group(1) if m else s
    # 去脚本样式
    body = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', body, flags=re.S)
    # 块级标签转换行
    body = re.sub(r'<br\s*/?>', '\n', body)
    body = re.sub(r'</(div|p|tr|li|h\d)>', '\n', body)
    body = re.sub(r'<[^>]+>', '', body)
    body = body.replace('&nbsp;', ' ').replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>').replace('&quot;', '"').replace('&#39;', "'").replace('&gt;', '>')
    lines = [ln.strip() for ln in body.split('\n')]
    lines = [ln for ln in lines if ln]
    return '\n'.join(lines)


def norm_en(en):
    """英文名归一: 小写去标点空格; 另产出去罗马后缀变体"""
    base = re.sub(r'[^a-z0-9]', '', en.lower())
    m = re.match(r'^(.*?)(i|ii|iii|iv|v)$', base)
    # 只在结尾恰为罗马数字且前面有内容时剥 (避免 'x' 误剥)
    alts = {base}
    if base.endswith('i') and len(base) > 2:
        for suf in ('iii', 'ii', 'iv', 'v', 'i'):
            if base.endswith(suf):
                alts.add(base[:-len(suf)])
    return alts


def build_gem_map():
    """en 名归一 → metadata id (gems.json)"""
    gems = json.load(open(os.path.join(BASE, 'gems.json'), encoding='utf-8'))
    m = {}
    for k, g in gems.items():
        if g.get('t') != 'support':
            continue
        for alt in norm_en(g.get('en') or ''):
            m.setdefault(alt, k)
    return m, gems


async def fetch_hovers(urls_map, concur=6, batch=60):
    """Edge ECH 栈内批量 fetch CDN hover 文本; urls_map: {cdn_url: key}
    关键绕封技巧 (v0.9.25): 主站 poe2db.tw 被限流时, 导航到 CDN 上的图片 URL 渲染页 —
    origin 即 cdn.poe2db.tw, 同域 fetch hover 缓存不需要 CORS 也不经过主站。"""
    results = {}
    async def run():
        from playwright.async_api import async_playwright
        with EchFetcher() as f:
            async with async_playwright() as p:
                br = await p.chromium.connect_over_cdp(f'http://127.0.0.1:{f.port}')
                ctx = br.contexts[0]
                pg = await ctx.new_page()
                # 落在 CDN 图片渲染页 (ECH 栈 + cdn origin)
                nav_ok = False
                for attempt in range(4):
                    try:
                        await pg.goto('https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/Support/WitheringTouchSupport.webp', timeout=40000)
                        nav_ok = True
                        break
                    except Exception as e:
                        print(f'[nav] 冷却重试 {attempt + 1}/4: {str(e)[:90]}')
                        await asyncio.sleep(60)
                if not nav_ok:
                    await pg.close()
                    return results
                urls = list(urls_map.keys())
                for i in range(0, len(urls), batch):
                    chunk = urls[i:i + batch]
                    got = await pg.evaluate("""async (urls) => {
                        const out = {};
                        for (const u of urls) {
                            try { const r = await fetch(u); out[u] = await r.text(); }
                            catch (e) { out[u] = null; }
                        }
                        return out;
                    }""", chunk)
                    for u, t in got.items():
                        if t: results[u] = t
                    print(f'[hover] {min(i + batch, len(urls))}/{len(urls)} ok={len(results)}', flush=True)
                    await asyncio.sleep(1)
                await pg.close()
    await run()
    return results


async def fetch_tw_list():
    """抓繁体列表页 (含冷却重试)"""
    cache = os.path.join(RAW, 'tw_Support_Gems.html')
    if os.path.exists(cache) and os.path.getsize(cache) > 100000:
        return open(cache, encoding='utf-8', errors='ignore').read()
    async def run():
        from playwright.async_api import async_playwright
        with EchFetcher() as f:
            async with async_playwright() as p:
                br = await p.chromium.connect_over_cdp(f'http://127.0.0.1:{f.port}')
                ctx = br.contexts[0]
                pg = await ctx.new_page()
                for attempt in range(1):   # 繁体为可选数据: 1 次尝试即可, 失败跳过 (简体主线不受影响)
                    try:
                        await pg.goto('https://poe2db.tw/tw/Support_gems', timeout=40000, wait_until='domcontentloaded')
                        html = await pg.content()
                        await pg.close()
                        with open(cache, 'w', encoding='utf-8') as fh:
                            fh.write(html)
                        return html
                    except Exception as e:
                        print(f'[tw] 冷却重试 {attempt + 1}/8: {str(e)[:90]}')
                        await asyncio.sleep(90)
                await pg.close()
        return None
    return await run()


def main():
    out = {}
    try:
        out = run_pipeline()
    finally:
        # 无论成败都写出文件 (空骨架也算有效: 避免 app 端 404 探测噪音; 数据后续重跑补齐)
        write_out(out)
    print(f'完成: {len(out)} 个宝石含描述 → gem_desc.json / gem_desc.js')
    if not out:
        print('本次未抓到数据 (主站限流等), 可稍后重跑本脚本全量重建')


def run_pipeline():
    cn_html = open(os.path.join(RAW, 'cn_Support_Gems.html'), encoding='utf-8', errors='ignore').read()
    cn_rows = parse_list(cn_html, 'cn')
    print(f'cn 列表解析: {len(cn_rows)} 个宝石')
    gem_map, gems = build_gem_map()
    print(f'gems.json 辅助宝石: {sum(1 for g in gems.values() if g.get("t")=="support")} 个')

    # en 归一匹配 → metadata id; hover hash 收集
    matched = {}
    for r in cn_rows:
        alts = norm_en(r['en'])
        gid = None
        for a in alts:
            if a in gem_map: gid = gem_map[a]; break
        if not gid: continue
        cdn = hover_url_to_cdn(r['hover'], 'cn')
        if cdn:
            matched.setdefault(gid, {})['cn_url'] = cdn
    print(f'en 匹配成功且有 cn hover hash: {len(matched)}')

    # 繁体: 需 tw 列表页 hash
    tw_html = None
    try:
        tw_html = asyncio.run(fetch_tw_list())
    except Exception as e:
        print('tw 列表抓取失败:', str(e)[:100])
    tw_matched = {}
    if tw_html:
        tw_rows = parse_list(tw_html, 'tw')
        for r in tw_rows:
            gid = None
            for a in norm_en(r['en']):
                if a in gem_map: gid = gem_map[a]; break
            if not gid: continue
            cdn = hover_url_to_cdn(r['hover'], 'tw')
            if cdn: tw_matched.setdefault(gid, {})['tw_url'] = cdn
        print(f'tw hover hash: {len(tw_matched)}')

    # 批量 fetch hover
    url2gid = {}
    for gid, d in matched.items(): url2gid[d['cn_url']] = (gid, 'd')
    for gid, d in tw_matched.items(): url2gid[d['tw_url']] = (gid, 'dtw')
    print(f'待抓 hover: {len(url2gid)}')
    fetched = {}
    if url2gid:
        try:
            fetched = asyncio.run(fetch_hovers(url2gid))
        except Exception as e:
            print('hover 批量抓取失败:', str(e)[:150])

    # 组装
    out = {}
    for url, (gid, field) in url2gid.items():
        t = fetched.get(url)
        if not t: continue
        desc = extract_desc(t)
        if not desc: continue
        out.setdefault(gid, {})[field] = desc
    if len(out) < len(matched) * 0.9:
        print(f'注意: 覆盖 {len(out)}/{len(matched)}, 可稍后重跑本脚本全量重建')
    return out


def write_out(out):
    json.dump(out, open(OUT_JSON, 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=0)
    with open(OUT_JS, 'w', encoding='utf-8', newline='\n') as f:
        f.write('/* 辅助宝石效果描述 (自动生成于 fetch_gem_desc.py) — file:// JSONP 兜底 */\n')
        f.write('window.__POE2_GEM_DESC = ')
        f.write(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
        f.write(';\n')


if __name__ == '__main__':
    main()
