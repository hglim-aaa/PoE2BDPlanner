# -*- coding: utf-8 -*-
"""ECH 抓取通道: Edge 无头 + ECH 加密握手 + 阿里 DoH, 绕过 poe2db.tw 的 SNI 封锁.
注意: 必须用页面导航 (pg.goto) 而非 ctx.request —— request 不走浏览器 DoH/ECH 栈.

用法:
    from ech_fetch import EchFetcher
    with EchFetcher() as f:
        body = f.get(url)                    # 单个 (bytes)
        results = f.get_many(urls, concur=8) # 并发多个, 返回 {url: bytes|None}
"""
import asyncio
import os
import subprocess
import time

EDGE = r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
UDD = os.path.join(os.path.dirname(__file__), '.edge_ech_profile2')
PORT = 9223


class EchFetcher:
    def __init__(self, port=PORT):
        self.port = port
        self._proc = None

    def start(self):
        os.makedirs(UDD, exist_ok=True)
        self._proc = subprocess.Popen([
            EDGE, '--headless=new', f'--remote-debugging-port={self.port}',
            f'--user-data-dir={UDD}',
            '--dns-over-https-mode=secure',
            '--dns-over-https-templates=https://dns.alidns.com/dns-query',
            '--enable-features=EncryptedClientHello',
            '--no-first-run', '--disable-gpu', '--mute-audio', 'about:blank'],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(4)

    def stop(self):
        if self._proc:
            try:
                self._proc.terminate()
                self._proc.wait(timeout=10)
            except Exception:
                self._proc.kill()
            self._proc = None

    def __enter__(self):
        self.start()
        return self

    def __exit__(self, *a):
        self.stop()

    def get(self, url, timeout=30000):
        return self.get_many([url], timeout)[url]

    def get_many(self, urls, timeout=30000, concur=8):
        """并发抓取(页面导航), 返回 {url: bytes|None}"""
        return asyncio.run(self._fetch_many(urls, timeout, concur))

    async def _fetch_many(self, urls, timeout, concur):
        from playwright.async_api import async_playwright
        out = {u: None for u in urls}
        queue = asyncio.Queue()
        for u in urls:
            queue.put_nowait(u)

        async def worker(ctx, wid):
            pg = await ctx.new_page()
            try:
                while not queue.empty():
                    url = queue.get_nowait()
                    try:
                        resp = await pg.goto(url, timeout=timeout, wait_until='commit')
                        if resp and resp.status == 200:
                            try:
                                out[url] = await resp.body()
                            except Exception as e:
                                print(f'  [w{wid}] body ERR {url[-40:]}: {str(e)[:80]}')
                        else:
                            print(f'  [w{wid}] status {resp.status if resp else None} {url[-40:]}')
                    except Exception as e:
                        print(f'  [w{wid}] goto ERR {url[-40:]}: {str(e)[:80]}')
                    finally:
                        queue.task_done()
            finally:
                await pg.close()

        async with async_playwright() as p:
            browser = await p.chromium.connect_over_cdp(f'http://127.0.0.1:{self.port}')
            ctx = browser.contexts[0]
            await asyncio.gather(*(worker(ctx, i) for i in range(min(concur, len(urls)))))

        return out


if __name__ == '__main__':
    with EchFetcher() as f:
        b = f.get('https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/LightningBoltSkillStaff.webp')
        print('test:', len(b) if b else 'FAIL')
