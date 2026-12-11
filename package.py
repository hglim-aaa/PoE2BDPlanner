# -*- coding: utf-8 -*-
"""PoE2 BD 规划器 win64 打包脚本
生成 ../PoE2BDPlanner-win64-v{VER}.zip, 布局与 v0.9.9 一致:
  PoE2BDPlanner-win64/
    PoE2BDPlanner.exe   (dist/ 下的 pywebview 启动器, 与版本无关, 复用)
    app.py  index.html  style.css  version.json
    js/app.js
    data/  (仅运行时文件: app.js fetch 的 json/js)
    assets/ (全部: icons/bg/frames/gems/mastery)
"""
import json, os, zipfile, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
VER = json.load(open(os.path.join(ROOT, 'version.json'), encoding='utf-8'))['version']

RUNTIME_DATA = [
    'data.js', 'tree.json', 'gems.json', 'gemcats.json', 'gems_icons.js',
    'maxroll_ids.json', 'maxroll_ids.js', 'mods_cn.json', 'mods_cn.js',
    'bases_cn.json', 'bases_cn.js', 'jewels_cn.json', 'jewels_cn.js',
    'runes_cn.json', 'runes_cn.js',
    'seasons.js',   # v0.9.24 赛季数据源清单; data/seasons/<id>/ 数据包整目录打包 (若有)
]
OPTIONAL_DATA = [
    'gem_desc.json', 'gem_desc.js',   # v0.9.25 辅助宝石效果描述 (fetch_gem_desc.py 产物, 未生成则跳过)
]

out_zip = os.path.join(os.path.dirname(ROOT), f'PoE2BDPlanner-win64-v{VER}.zip')
exe = os.path.join(ROOT, 'dist', 'PoE2BDPlanner.exe')
assert os.path.isfile(exe), '缺少 dist/PoE2BDPlanner.exe'

total = 0
with zipfile.ZipFile(out_zip, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    def add(src, arc):
        global total
        z.write(src, arc)
        total += os.path.getsize(src)
    base = f'PoE2BDPlanner-win64'
    add(exe, f'{base}/PoE2BDPlanner.exe')
    add(os.path.join(ROOT, 'app.py'), f'{base}/app.py')
    add(os.path.join(ROOT, 'index.html'), f'{base}/index.html')
    add(os.path.join(ROOT, 'style.css'), f'{base}/style.css')
    add(os.path.join(ROOT, 'version.json'), f'{base}/version.json')
    add(os.path.join(ROOT, 'js', 'app.js'), f'{base}/js/app.js')
    for f in RUNTIME_DATA:
        p = os.path.join(ROOT, 'data', f)
        assert os.path.isfile(p), f'缺少 data/{f}'
        add(p, f'{base}/data/{f}')
    for f in OPTIONAL_DATA:
        p = os.path.join(ROOT, 'data', f)
        if os.path.isfile(p):
            add(p, f'{base}/data/{f}')
    seasons_dir = os.path.join(ROOT, 'data', 'seasons')
    if os.path.isdir(seasons_dir):   # 赛季数据包 (make_season.py 产物)
        for dirpath, dirnames, filenames in os.walk(seasons_dir):
            for fn in filenames:
                p = os.path.join(dirpath, fn)
                add(p, os.path.join(base, 'data', 'seasons', os.path.relpath(p, seasons_dir)))
    for dirpath, dirnames, filenames in os.walk(os.path.join(ROOT, 'assets')):
        for fn in filenames:
            p = os.path.join(dirpath, fn)
            arc = os.path.join(base, 'assets', os.path.relpath(p, os.path.join(ROOT, 'assets')))
            add(p, arc)

size = os.path.getsize(out_zip)
print(f'打包完成: {out_zip}')
print(f'源文件总大小 {total/1048576:.1f} MB -> 压缩后 {size/1048576:.1f} MB, 版本 v{VER}')
