# -*- coding: utf-8 -*-
"""离线解码 PoE2 官方天赋树 URL token (来自 poe.ninja /poe2/passive-skill-tree/M8TT... 链接)"""
import base64, zlib

TOKEN = ('M8TTY6wkC4y9Wc2NPTacfejax3gNY5b3vowbXtuttYpW88dsAc2tvBpMfkV38setReAfC7MEob4EN2rfiU76PeTxpyXJ8K3XBLVpj1k2wtV5eeZDLmKosgJsQ2gcd9SJNomW73A8SDtXuC2FrAbfBSz63JvaATtWtQa9kPw6w75MoFB2fo2CANq5mEPBeBc1bi7tPgvfQjs53mXheArLpWKpKwok7nLDFSJ7o98yxEjGbVoFnCGF9tp1jB5pWAFTrncDDnLQyWmCo7yx1kwHqFn9jVzqL4sTpaMjP192KxWMv1AJK9m5FmswPc16FGEUDiMPfKVyEKL61Uv5gEZK5TbLGcgBnULWnbWzDAKptMDN63GWeoaywRXnEQgPLSAsF7pUbVJ8jsrxkgVgD2E3kjZZ6EijE9YqxTwVw5Dko6xPS6nCkGfYVML6WBRMGq5yiwsvXfxNysUjDwHbSszdDc967cZKsp3f2QYGN6ZZjvNy9vTzC6Snb7ARjoonfNUgdxQaP1xEEPonQR3Js5cZKDxi2aMGkfEEAd1UFKA9fE934wUPxJ1V9baWkzq4CxrGK4Nrx3VCzs97vU6gRhscW6rUmpaYbdmZjPggnLMpzkE8crLfgMUHFA9qoXjbVmJGhASXFU2HoNvtLuPdUHmD1BNF3YDB2nZ2HpPfYDUGaASkjsdZz828EG93cvPhmH282gQFWKrsoVcMiWoz7EK1vsraSK1owAEXPUx4VUJNzmLJeGn37K5pB4U5z6RzHrdBipKaECR9sro9WNYjynw3W6piLvhUY8cRxuDroFqb5jaZosFvcTMkHEDLhWaQUL1qkMvczA87ECYdUiKa9SyVL67eNm11zn2PgZPF2YHiZoviAd9qH22iLoJ5imRfbCqwA2rFj6jaZZNSCstBgwAcWzj5riy2sLe7RzuoifegwmZtRY7pKodCN6z5iXKd3g7Ar95pnJ9wXsfcsdi9WnqPwdvbeoQyNu6vCt3ctMS1vQLgWDzvvHQ1ax6vUjAR3t73nhT6g23H2ZXNGKsDTNWk5D5T3oDBESFhcNK7WXdcXvdevZNhpGAwWgWpM8VNrWokshUad4kRMv3C3dgzZ81Pn1xuq9VDHYWQA4vwi')

s = TOKEN.replace('-', '+').replace('_', '/')
s += '=' * (-len(s) % 4)
data = base64.b64decode(s)
print('decoded bytes:', len(data), 'head:', data[:8].hex())

for wb in (-15, 15, 47):
    try:
        out = zlib.decompress(data, wb)
        print(f'inflate OK wbits={wb}, len={len(out)}')
        txt = out.decode('utf-8', 'replace')
        print(txt[:400])
        print('...')
        print(txt[-120:])
        break
    except Exception as e:
        print(f'wbits={wb}: {e}')
