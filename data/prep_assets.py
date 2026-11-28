# -*- coding: utf-8 -*-
"""从精灵图切片: icons / frames / mastery effects -> assets/"""
import json, os
from PIL import Image

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BASE)
A = os.path.join(ROOT, 'assets')

for sub in ('icons', 'frames', 'mastery'):
    os.makedirs(os.path.join(A, sub), exist_ok=True)

amap = json.load(open(os.path.join(BASE, 'assets_map.json'), encoding='utf-8'))

def slice_sheet(webp, js, prefix, outdir, mapping):
    img = Image.open(os.path.join(BASE, 'raw_assets', webp)).convert('RGBA')
    meta = js['meta']
    scale = 1.0
    # meta.scale = '0.5' 表示精灵图相对游戏原尺寸缩小; json 帧坐标即本图坐标
    n = 0
    for name, key in mapping.items():
        fr = js['frames'].get(key)
        if not fr:
            continue
        f = fr['frame']
        crop = img.crop((f['x'], f['y'], f['x'] + f['w'], f['y'] + f['h']))
        crop.save(os.path.join(outdir, name + '.png'))
        n += 1
    print(f'{prefix}: {n}/{len(mapping)}')

slice_sheet('skills.webp', json.load(open(os.path.join(BASE, 'raw_assets/skills.json'), encoding='utf-8')),
            'icons', os.path.join(A, 'icons'), amap['iconFrames'])
slice_sheet('frame.webp', json.load(open(os.path.join(BASE, 'raw_assets/frame.json'), encoding='utf-8')),
            'frames', os.path.join(A, 'frames'),
            {k.split(':', 1)[1]: k for k in json.load(open(os.path.join(BASE, 'raw_assets/frame.json'), encoding='utf-8'))['frames']})
slice_sheet('mastery-effect-active.webp', json.load(open(os.path.join(BASE, 'raw_assets/mastery-effect-active.json'), encoding='utf-8')),
            'mastery', os.path.join(A, 'mastery'),
            {k.split(':', 1)[1].split('/')[-1][:-4]: k for k in json.load(open(os.path.join(BASE, 'raw_assets/mastery-effect-active.json'), encoding='utf-8'))['frames']})
print('DONE')
