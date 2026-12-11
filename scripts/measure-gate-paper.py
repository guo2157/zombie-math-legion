#!/usr/bin/env python3
"""Measure the gate paper on a screenshot: bounding box of near-white pixels.

Why pixels and not a vision model: "the sign is above the soldiers" is a claim about geometry,
and the reliable way to check a claim about geometry is to count the pixels of the paper colour
(253,248,238) and see where they sit vertically. A vision model will happily describe a
crossbeam that is not there.

Usage:  python3 scripts/measure-gate-paper.py docs/evidence/phase5/gate-after-390x844.png
Output: JSON with the paper bbox in CSS px (screenshot is 2x DPR) and as a fraction of height.

No third-party packages: PNG is decoded with zlib + the five standard filters.
"""

import json
import struct
import sys
import zlib

PAPER = (253, 248, 238)
TOL = 26


def decode(path):
    data = open(path, 'rb').read()
    assert data[:8] == b'\x89PNG\r\n\x1a\n', 'not a png'
    pos, idat, w = 8, b'', None
    while pos < len(data):
        (length,) = struct.unpack('>I', data[pos:pos + 4])
        kind = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + length]
        if kind == b'IHDR':
            w, h, depth, color, _, _, interlace = struct.unpack('>IIBBBBB', chunk)
            assert depth == 8 and color in (2, 6) and interlace == 0, 'unsupported png'
            channels = 3 if color == 2 else 4
        elif kind == b'IDAT':
            idat += chunk
        elif kind == b'IEND':
            break
        pos += 12 + length
    raw = zlib.decompress(idat)
    stride = w * channels
    out = bytearray(w * h * channels)
    prev = bytearray(stride)
    for y in range(h):
        f = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        if f == 1:
            for i in range(channels, stride):
                line[i] = (line[i] + line[i - channels]) & 0xFF
        elif f == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 0xFF
        elif f == 3:
            for i in range(stride):
                left = line[i - channels] if i >= channels else 0
                line[i] = (line[i] + ((left + prev[i]) >> 1)) & 0xFF
        elif f == 4:
            for i in range(stride):
                a = line[i - channels] if i >= channels else 0
                b = prev[i]
                c = prev[i - channels] if i >= channels else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pred = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                line[i] = (line[i] + pred) & 0xFF
        out[y * stride:(y + 1) * stride] = line
        prev = line
    return w, h, channels, out


def main(path):
    w, h, ch, px = decode(path)
    xs, ys, count = [], [], 0
    for y in range(h):
        row = y * w * ch
        for x in range(w):
            i = row + x * ch
            r, g, b = px[i], px[i + 1], px[i + 2]
            if abs(r - PAPER[0]) <= TOL and abs(g - PAPER[1]) <= TOL and abs(b - PAPER[2]) <= TOL:
                count += 1
                xs.append(x)
                ys.append(y)
    if not count:
        print(json.dumps({'file': path, 'paper_px': 0}))
        return
    dpr = 2
    box = {
        'file': path,
        'image_px': [w, h],
        'paper_px': count,
        'bbox_css': {
            'x': [min(xs) / dpr, max(xs) / dpr],
            'y': [min(ys) / dpr, max(ys) / dpr],
            'w': (max(xs) - min(xs)) / dpr,
            'h': (max(ys) - min(ys)) / dpr,
        },
        'bbox_fraction_of_height': [round(min(ys) / h, 4), round(max(ys) / h, 4)],
    }
    print(json.dumps(box, indent=1))


if __name__ == '__main__':
    main(sys.argv[1])
