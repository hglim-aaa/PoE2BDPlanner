# -*- coding: utf-8 -*-
"""赛季数据包打包器 (v0.9.24, 借鉴踩蘑菇 planner 的按赛季数据源结构)

用法:
  python make_season.py --id 0.3 --name "0.3 先驱"
  python make_season.py --id 0.3 --remove        # 从清单移除 (数据包目录保留)

产物:
  data/seasons/<id>/data.js   JSONP: window.__POE2_SEASON_PACK = {id, name, data:{tree,gems,ids,cats}}
  data/seasons.js             清单: window.__POE2_SEASONS = [...], 内置赛季置顶

新赛季发布流程:
  1. 用 prep.py 等脚本把新版本数据生成到 data/tree.json / gems.json / maxroll_ids.json / gemcats.json
  2. 先切回内置赛季视角, 把当前根数据打包成上赛季: python make_season.py --id <旧赛季> --name <旧赛季名>
  3. 再刷新根数据为本赛季 (prep.py), 清单里内置赛季即为本赛季
"""
import argparse, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # poe2-planner/
DATA = os.path.join(ROOT, 'data')
MANIFEST = os.path.join(DATA, 'seasons.js')

MANIFEST_HEADER = '/* 赛季数据源清单 (自动生成于 make_season.py) — 内置赛季=根 data/*.json, 其余为 data/seasons/<id>/data.js 数据包 */\n'


def read_json(name):
    p = os.path.join(DATA, name)
    if not os.path.exists(p):
        sys.exit(f'缺少 {name}: 先运行 prep.py 生成根数据')
    with open(p, encoding='utf-8') as f:
        return json.load(f)


def load_manifest():
    if not os.path.exists(MANIFEST):
        return []
    txt = open(MANIFEST, encoding='utf-8').read()
    m = re.search(r'window\.__POE2_SEASONS\s*=\s*(\[.*?\]);?\s*$', txt, re.S)
    if not m:
        return []
    try:
        return json.loads(m.group(1))
    except Exception:
        sys.exit('seasons.js 清单解析失败, 请手工修复或删除后重跑')


BUILTIN = {'id': '', 'name': '内置数据', 'builtin': True}


def save_manifest(packs):
    """内置赛季永远置顶, 数据包按 id 排序"""
    body = [BUILTIN] + sorted(packs, key=lambda s: str(s.get('id')))
    with open(MANIFEST, 'w', encoding='utf-8', newline='\n') as f:
        f.write(MANIFEST_HEADER)
        f.write('window.__POE2_SEASONS = ')
        f.write(json.dumps(body, ensure_ascii=False, indent=1))
        f.write(';\n')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--id', required=True, help='赛季 id, 如 0.3 / s20260312')
    ap.add_argument('--name', help='赛季显示名, 如 "0.3 先驱"')
    ap.add_argument('--remove', action='store_true', help='仅从清单移除该赛季')
    a = ap.parse_args()
    sid = a.id.strip()

    # save_manifest 会自动置顶内置项, 这里只保留数据包 (过滤旧清单里误留的内置条目)
    lst = [s for s in load_manifest() if not s.get('builtin') and s.get('id') != sid]

    if a.remove:
        save_manifest(lst)
        print(f'已从清单移除赛季 {sid} (数据包目录未删除)')
        return

    if not a.name:
        sys.exit('--name 必填, 如 --name "0.3 先驱"')

    pack_dir = os.path.join(DATA, 'seasons', sid)
    os.makedirs(pack_dir, exist_ok=True)
    pack = {
        'id': sid,
        'name': a.name,
        'data': {
            'tree': read_json('tree.json'),
            'gems': read_json('gems.json'),
            'ids': read_json('maxroll_ids.json'),
            'cats': read_json('gemcats.json'),
        },
    }
    out = os.path.join(pack_dir, 'data.js')
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        f.write('/* 赛季数据包 ' + sid + ' (自动生成于 make_season.py) — file:// 与 http 均可用 JSONP 加载 */\n')
        f.write('window.__POE2_SEASON_PACK = ')
        f.write(json.dumps(pack, ensure_ascii=False, separators=(',', ':')))
        f.write(';\n')

    entry = {'id': sid, 'name': a.name, 'pack': f'data/seasons/{sid}/data.js'}
    # 赛季专属素材可选: data/seasons/<id>/assets/ 存在则覆盖根 assets 路径 (新节点图标/职业背景等)
    if os.path.isdir(os.path.join(pack_dir, 'assets')):
        entry['assets'] = f'data/seasons/{sid}/assets/'
    size_mb = os.path.getsize(out) / 1048576
    save_manifest(lst + [entry])
    print(f'赛季数据包已生成: {out} ({size_mb:.2f} MB), 清单共 {len(lst) + 2} 个赛季 (含内置)')


if __name__ == '__main__':
    main()
