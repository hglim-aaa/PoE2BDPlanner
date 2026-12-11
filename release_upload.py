# -*- coding: utf-8 -*-
"""GitHub Release 上传: v0.9.14 + win64 zip 资产
凭据经 git credential fill 在进程内获取, 不打印任何秘密。
"""
import json, subprocess, sys, urllib.request, os

REPO = 'hglim-aaa/PoE2BDPlanner'
TAG = 'v0.9.14'
ZIP = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), f'PoE2BDPlanner-win64-{TAG}.zip')
PROXY = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')

def token():
    out = subprocess.run(['git', 'credential', 'fill'], input='protocol=https\nhost=github.com\n\n',
                         capture_output=True, text=True, check=True).stdout
    for line in out.splitlines():
        if line.startswith('password='):
            return line.split('=', 1)[1]
    raise SystemExit('未找到 github.com 存储凭据')

def req(url, tok, method='GET', data=None, headers=None, timeout=120):
    h = {'Authorization': f'token {tok}', 'User-Agent': 'poe2-planner-uploader', 'Accept': 'application/vnd.github+json'}
    if headers:
        h.update(headers)
    r = urllib.request.Request(url, data=data, method=method, headers=h)
    return urllib.request.urlopen(r, timeout=timeout)

tok = token()
print('token: OK (不显示)')

# 1) 查已有 release
rel = None
with req(f'https://api.github.com/repos/{REPO}/releases?per_page=20', tok) as f:
    for r in json.load(f):
        if r['tag_name'] == TAG:
            rel = r
            break

if rel is None:
    body = ('## v0.9.14 珠宝规划体系\n\n'
            '- 珠宝规划完整通道: 传奇/失落/稀有珠宝 + 词缀写入 .build additional_text, 游戏内悬停珠宝孔可见\n'
            '- 珠宝右键菜单分层: 传奇(悲歌/不朽之恨分支/可控变形/无根之源核心绑定/力抗/泉井词缀池) / 失落(红玉·翡翠·蓝玉·宝钻四基底) / 稀有\n'
            '- 词缀池前缀/后缀过滤按钮 (与装备词缀面板同款)\n'
            '- 失落珠宝新增「将范围升级为极大型」前缀 (半径500 → 超大盘1500)\n'
            '- 装备方案选带技能装备 → 自动加入对应等级技能方案; 基底/传奇装备参考面板\n\n'
            '更新方式: 覆盖解压后运行 PoE2BDPlanner.exe\n')
    payload = json.dumps({'tag_name': TAG, 'target_commitish': 'main', 'name': TAG,
                          'body': body, 'draft': False, 'prerelease': False}).encode()
    with req(f'https://api.github.com/repos/{REPO}/releases', tok, 'POST', payload, {'Content-Type': 'application/json'}) as f:
        rel = json.load(f)
    print(f'release 已创建: {rel["html_url"]} (tag {TAG} @ main)')
else:
    print(f'release 已存在: {rel["html_url"]}')

rid = rel['id']
existing = {a['name']: a for a in rel.get('assets', [])}

# 2) 上传 zip (已存在同名则跳过)
name = os.path.basename(ZIP)
size = os.path.getsize(ZIP)
print(f'zip: {name} {size/1048576:.1f} MB')
if name in existing:
    print('同名资产已存在, 跳过上传:', existing[name]['browser_download_url'])
else:
    data = open(ZIP, 'rb').read()
    up = f'https://uploads.github.com/repos/{REPO}/releases/{rid}/assets?name={name}'
    with req(up, tok, 'POST', data, {'Content-Type': 'application/zip'}, timeout=900) as f:
        asset = json.load(f)
    print('上传完成:', asset['browser_download_url'], f"({asset['size']/1048576:.1f} MB, state={asset['state']})")

# 3) 复核
with req(f'https://api.github.com/repos/{REPO}/releases/tags/{TAG}', tok) as f:
    r = json.load(f)
print(f'复核: tag={r["tag_name"]} assets={[a["name"] for a in r["assets"]]}')
print('下载页:', r['html_url'])
