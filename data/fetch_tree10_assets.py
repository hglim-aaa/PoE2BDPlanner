# -*- coding: utf-8 -*-
"""1.0 天赋树素材管线: 下载编年史图集 -> 裁切节点图标/边框 -> 补 mastery 底纹.

产物:
  assets/icons/<name>.png   新增节点图标 (从 skills.webp 图集裁切)
  assets/frames/<name>.png  新增边框     (从 frame.webp 图集裁切)
  assets/mastery/<name>.png 新增专精底纹 (CDN 单文件直取)
"""
import json
import os
import sys
import time
from io import BytesIO

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)
ROOT = os.path.dirname(HERE)

BASE = 'https://poe2db.tw/data/passive-skill-tree/1.0/assets/'
CDN = 'https://cdn.poe2db.tw/image/'


def basename(path):
    return path.replace('\\', '/').rsplit('/', 1)[-1].rsplit('.', 1)[0] if path else ''


def main():
    from PIL import Image
    sys.path.insert(0, HERE)
    from ech_fetch import EchFetcher

    us = json.load(open('tree10_us.json', encoding='utf-8'))
    sprites = us.get('sprites') or {}

    icon_dir = os.path.join(ROOT, 'assets', 'icons')
    frame_dir = os.path.join(ROOT, 'assets', 'frames')
    mastery_dir = os.path.join(ROOT, 'assets', 'mastery')
    for d in (icon_dir, frame_dir, mastery_dir):
        os.makedirs(d, exist_ok=True)
    have_icons = set(os.listdir(icon_dir))
    have_frames = set(os.listdir(frame_dir))
    have_me = set(os.listdir(mastery_dir))

    # 需要的图标名 (非 mastery 节点) / 边框名 / 专精底纹
    need_icons, need_frames, need_me = set(), set(), set()
    for n in us['nodes'].values():
        if n.get('isMastery'):
            aei = n.get('activeEffectImage')
            if aei:
                need_me.add(aei)
        elif n.get('icon'):
            need_icons.add(basename(n['icon']))
    for sheet in sprites.values():
        for ver in sheet.values():
            for art in ver.get('coords') or {}:
                b = basename(art)
                if art.lower().startswith('art/2dart/skillicons') or '/passives/' in art:
                    need_icons.add(b)
                if 'frame' in art.lower() or 'frame' in b.lower():
                    need_frames.add(b)

    todo_icons = sorted(i for i in need_icons if i + '.png' not in have_icons)
    todo_frames = sorted(f for f in need_frames if f + '.png' not in have_frames)
    todo_me = sorted(m for m in need_me if basename(m) + '.png' not in have_me)
    print(f'待裁图标 {len(todo_icons)}, 边框 {len(todo_frames)}, 底纹 {len(todo_me)}')
    if not (todo_icons or todo_frames or todo_me):
        print('素材已齐全'); return

    with EchFetcher() as f:
        # 1) 图集: 裁 icon + frame
        atlases = {}
        for sheet in sprites.values():
            for ver in sheet.values():
                fn = ver.get('filename') or ''
                if not fn:
                    continue
                acc = atlases.setdefault(fn, {'w': ver.get('w'), 'h': ver.get('h'), 'coords': {}})
                acc['coords'].update(ver.get('coords') or {})
        imgs = {}
        for fn, ver in atlases.items():
            url = 'https://poe2db.tw' + fn if fn.startswith('/') else fn
            b = None
            for _ in range(4):
                b = f.get(url)
                if b:
                    break
                time.sleep(5)
            if not b:
                print(f'[warn] 图集下载失败: {url}')
                continue
            imgs[fn] = Image.open(BytesIO(b))
            print(f'图集 {fn} ({ver.get("w")}x{ver.get("h")}) -> {len(b)//1024}KB')

        cut_icons = cut_frames = 0
        for fn, ver in atlases.items():
            if fn not in imgs:
                continue
            im = imgs[fn]
            for art, c in (ver.get('coords') or {}).items():
                b = basename(art)
                target = None
                if b in todo_icons:
                    target = os.path.join(icon_dir, b + '.png')
                elif b in todo_frames:
                    target = os.path.join(frame_dir, b + '.png')
                if not target:
                    continue
                try:
                    crop = im.crop((c['x'], c['y'], c['x'] + c['w'], c['y'] + c['h']))
                    crop.save(target)
                    if target.startswith(icon_dir):
                        cut_icons += 1
                    else:
                        cut_frames += 1
                except Exception as e:
                    print(f'[warn] 裁切失败 {b}: {e}')
        print(f'裁切完成: 图标 {cut_icons}, 边框 {cut_frames}')

        # 2) 专精底纹: CDN 单文件直取
        got_me = 0
        todo = [(m, CDN + m) for m in todo_me]
        results = f.get_many([u for _, u in todo], concur=6) if todo else {}
        for path, url in todo:
            b = results.get(url)
            if not b:
                continue
            try:
                Image.open(BytesIO(b)).save(os.path.join(mastery_dir, basename(path) + '.png'))
                got_me += 1
            except Exception as e:
                print(f'[warn] 底纹 {basename(path)}: {e}')
        print(f'底纹补齐 {got_me}/{len(todo_me)}')

    # 3) 报告剩余缺口
    have_icons = set(os.listdir(icon_dir))
    still = sorted(i for i in need_icons if i + '.png' not in have_icons)
    if still:
        print(f'图标仍缺 {len(still)}: {still[:8]}...')


if __name__ == '__main__':
    main()
