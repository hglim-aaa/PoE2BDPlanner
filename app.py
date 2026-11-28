# -*- coding: utf-8 -*-
"""PoE2 BD 规划器 桌面启动器
exe 需与应用文件放同一目录 (index.html / js / style.css / data / assets)
"""
import sys
import os
import webview


def app_dir():
    if getattr(sys, 'frozen', False):        # PyInstaller 打包后
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))


def main():
    index = os.path.join(app_dir(), 'index.html')
    if not os.path.isfile(index):
        # 找不到页面时弹一个原生提示窗口, 避免闪退
        webview.create_window('PoE2 BD 规划器',
                              html='<h2 style="font-family:sans-serif">未找到 index.html，'
                                   '请将本程序放在规划器文件夹内运行。</h2>',
                              width=420, height=180)
        webview.start()
        return
    webview.create_window('PoE2 BD 规划器', index,
                          width=1600, height=950, min_size=(1100, 760))
    webview.start()


if __name__ == '__main__':
    main()
