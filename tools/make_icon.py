#!/usr/bin/env python3
"""앱 아이콘: 검정 바탕, 흰 차트 선, 끝점은 움직이는 현재가. 사용: python3 tools/make_icon.py"""
import math, pathlib, struct, zlib

OUT = pathlib.Path(__file__).parent.parent / "public" / "icons"
PTS = [(.19, .685), (.31, .545), (.41, .625), (.54, .405), (.64, .505), (.79, .315)]
HALF, DOT = .021, .046  # 선 두께의 절반, 끝점 반지름


def dist(x, y):
    best = math.dist((x, y), PTS[-1]) - DOT
    for (ax, ay), (bx, by) in zip(PTS, PTS[1:]):
        dx, dy = bx - ax, by - ay
        t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
        best = min(best, math.dist((x, y), (ax + t * dx, ay + t * dy)) - HALF)
    return best


def png(n):
    rows = b"".join(b"\0" + bytes(round(255 * max(0, min(1, .5 - dist((x + .5) / n, (y + .5) / n) * n))) for x in range(n)) for y in range(n))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 0, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")


for n in (180, 192, 512):
    (OUT / f"line-{n}.png").write_bytes(png(n))
