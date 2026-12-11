# -*- coding: utf-8 -*-
"""PoE2 BD 规划器 桌面启动器
exe 需与应用文件放同一目录 (index.html / js / style.css / data / assets)
"""
import sys
import os
import base64
import webview


def app_dir():
    if getattr(sys, 'frozen', False):        # PyInstaller 打包后
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))


class Api:
    """js_api: 网页端通过 window.pywebview.api 调用, 补足 WebView2 不支持的下载功能"""

    def save_build(self, name, data_b64):
        """导出 .build: 弹原生保存对话框, 数据经 base64 传输"""
        win = webview.windows[0] if webview.windows else None
        if not win:
            return 'cancelled'
        path = win.create_file_dialog(
            webview.SAVE_DIALOG,
            save_filename=name,
            file_types=('BD 方案 (*.build)', '所有文件 (*.*)'),
        )
        if not path:
            return 'cancelled'
        p = path if isinstance(path, str) else path[0]
        with open(p, 'wb') as f:
            f.write(base64.b64decode(data_b64))
        return p

    def read_file_b64(self, ext):
        """导入: 弹原生打开对话框, 返回 base64 内容 (WebView2 file input 兼容兜底)"""
        win = webview.windows[0] if webview.windows else None
        if not win:
            return None
        if ext == 'build':
            ftypes = ('BUILD (*.build)', 'PoB XML (*.xml)', '所有文件 (*.*)')
        else:
            ftypes = (f'{ext.upper()} (*.{ext})', '所有文件 (*.*)')
        path = win.create_file_dialog(
            webview.OPEN_DIALOG,
            allow_multiple=False,
            file_types=ftypes,
        )
        if not path:
            return None
        p = path[0] if isinstance(path, (list, tuple)) else path
        with open(p, 'rb') as f:
            return base64.b64encode(f.read()).decode('ascii')

    def open_url(self, url):
        """更新自检: 用系统默认浏览器打开发布页 (WebView2 内 window.open 受限)"""
        import re
        import webbrowser
        url = str(url or '')
        if not re.match(r'^https?://', url):
            return 'blocked'
        webbrowser.open(url)
        return 'ok'


def main():
    index = os.path.join(app_dir(), 'index.html')
    api = Api()
    if not os.path.isfile(index):
        # 找不到页面时弹一个原生提示窗口, 避免闪退
        webview.create_window('PoE2 BD 规划器',
                              html='<h2 style="font-family:sans-serif">未找到 index.html，'
                                   '请将本程序放在规划器文件夹内运行。</h2>',
                              width=420, height=180, js_api=api)
        webview.start()
        return
    webview.create_window('PoE2 BD 规划器', index,
                          width=1600, height=950, min_size=(1100, 760),
                          js_api=api)
    webview.start()


if __name__ == '__main__':
    main()
