# /// script
# dependencies = ["pillow==13.0.0", "numpy==2.5.5"]
# ///
"""Draw the full town at native resolution. Input: Tiled places. Output: Tiled JSON."""

import itertools
import json
import math
import random as r
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

assets = Path("packages/client/public/assets")
places = json.load(sys.stdin)
locations = {o["name"]: (o["x"] // 32, o["y"] // 32) for o in places}
r.seed(83)
R = r.randint
C = r.choice
ROWS = 88
AREA = 96 * ROWS
W, H = 96 * 32, ROWS * 32


def canvas(w, h, color=None):
    global im, d
    im = Image.new("RGBA", (w, h), color)
    d = ImageDraw.Draw(im)


def b(x, y, w, h, c):
    d.rectangle((x, y, x + w - 1, y + h - 1), "#" + c)


def p(x, y, c):
    d.point((x, y), "#" + c)


def e(x, y, w, h, c):
    d.ellipse((x - w, y - h, x + w, y + h), "#" + c)


def l(x, y, u, v, c, w=1):
    d.line((x, y, u, v), "#" + c, w)


def poly(points, c):
    d.polygon(points, "#" + c)


ink = "302537"
deep = "183742"
bark = "604039"
gold = "ffce70"
cream = "ffebac"


def pine(x, y, s=1, t=0):
    pal = [
        ["101d31", "153040", "214655", "3d6565", "71987a"],
        ["20263d", "263c52", "335364", "436777", "7c9a94"],
        ["1e2942", "243c4d", "345655", "557761", "90a26c"],
    ][t]

    def pt(u, v):
        return (round(x + u * s), round(y + v * s))

    e(x + 4, y, int(18 * s), int(6 * s), "456d45")
    for a, z, c in [(-4, 9, ink), (-3, 6, bark), (-2, 2, "b1623d")]:
        b(*pt(a, -34), max(1, int(z * s)), int(34 * s), c)
    for j, (v, w) in enumerate(
        [(-14, 22), (-26, 19), (-38, 16), (-49, 13), (-58, 9), (-65, 6)]
    ):
        for layer in range(4):
            base = v - layer * 3
            pts = [pt(0, v - 23)]
            for a in range(-w, w + 1, 2):
                q = abs(a) / w
                pts.append(
                    pt(
                        a * (1 - layer * 0.085),
                        base - 6 * q + R(-2, 2) - 2 * (a % 4 == 0),
                    )
                )
            poly(pts, pal[layer])
            if layer >= 2:
                for _ in range(w // 2):
                    a = R(-w + 2, 1)
                    h = int(base - abs(a) * 0.32 - R(1, 5))
                    l(*pt(a, h), *pt(a + 2, h - 2), pal[layer + 1], 1)
        poly(
            [
                pt(0, v - 21),
                pt(w * 0.8, v - 8),
                pt(3, v - 11),
                pt(6, v - 6),
                pt(0, v - 8),
            ],
            pal[2],
        )


def shrub(x, y, w=12):
    e(x, y, w + 1, w // 3 + 1, "395c43")
    for i in range(8):
        a = x + R(-w + 3, w - 3)
        f = y - R(2, 7)
        q = R(3, 6)
        e(a, f, q, q, "244d41")
        e(a, f - 2, q - 1, q - 1, "45753c")
        e(a - 1, f - 4, q - 2, 2, "75a043")
    for i in range(w):
        a = x + R(-w, w)
        f = y - R(3, 11)
        b(a, f, 2, 1, C(["a6bf50", "95ba44", "62893a", "32553f"]))


def flower(x, y):
    b(x, y - 3, 1, 4, "56723b")
    p(x + 1, y - 1, "3c703d")
    c = C(["fff4be", "fa8651", "ff6451", "ffb942", "fff6d1"])
    b(x - 1, y - 4, 3, 2, c)
    p(x, y - 5, c)
    p(x, y - 3, "f4af39")


def fence(x, y, end):
    for i in [0, 7]:
        b(x, y - 12 + i, end - x, 5, bark)
        b(x, y - 12 + i, end - x, 2, "cc834b")
        b(x, y - 12 + i, end - x, 1, "f1b265")
    for a in range(x, end + 1, 15):
        b(a, y - 16, 6, 17, ink)
        b(a + 1, y - 16, 4, 16, "b36b42")
        b(a + 1, y - 15, 2, 14, "df9351")
        b(a, y - 16, 5, 2, "ffca7a")
        p(a + 2, y - 11, ink)


def window(x, y, w, h):
    b(x - 3, y - 3, w + 6, h + 7, ink)
    b(x - 2, y - 2, w + 4, h + 5, "ab6442")
    b(x - 1, y - 1, w + 2, h + 2, "543443")
    for i, c in enumerate(["a94937", "eb7638", "ffab46", "ffd35f", "ffea8b"]):
        b(x, y + i * 3, w, h - i * 3, c)
    for a in range(1, w, 4):
        b(x + a, y + h - R(2, 6), 3, 6, "af5736")
    for a in range(0, w, 9):
        b(x + a, y, 2, h, "5b3537")
    b(x, y + 6, w, 2, "663337")
    b(x - 3, y + h, w + 6, 2, "ffcf86")
    b(x - 2, y + h + 2, w + 4, 2, bark)
    for a in [x + 3, x + w - 6]:
        b(a, y + 1, 2, 4, cream)


def lamp(x, y):
    e(x, y, 7, 2, "816141")
    b(x - 2, y - 30, 5, 30, ink)
    b(x - 1, y - 30, 1, 29, "88604b")
    b(x - 4, y - 6, 9, 6, ink)
    b(x - 5, y - 39, 11, 12, ink)
    b(x - 4, y - 38, 9, 9, "ff9a32")
    b(x - 3, y - 37, 7, 7, "ffe86e")
    b(x - 1, y - 36, 3, 5, "fff6bb")
    b(x, y - 39, 1, 11, "784335")
    poly([(x - 7, y - 39), (x, y - 46), (x + 7, y - 39)], ink)
    b(x - 6, y - 40, 12, 1, "b66543")


def table(x, y):
    e(x, y, 19, 6, "776840")
    for a in [-12, 11]:
        b(x + a, y - 12, 4, 14, ink)
    for j in [-14, -11, -8, -3]:
        b(x - 16, y + j, 33, 4, bark)
        b(x - 16, y + j, 33, 2, "df9053")
        b(x - 15, y + j, 31, 1, "ffc075")
    b(x - 6, y - 18, 4, 6, cream)
    p(x - 5, y - 18, ink)
    b(x + 5, y - 17, 5, 4, "c54836")


def cafe():
    canvas(420, 180)
    # cafe
    e(288, 157, 106, 16, "58773f")
    b(199, 83, 171, 76, ink)
    for i in range(14):
        y = 85 + 5 * i
        b(201, y, 167, 4, "387067" if i < 5 else "478878")
        b(201, y, 167, 1, "72ad87")
    for x in [202, 211, 256, 292, 355, 364]:
        b(x, 95, 4, 60, "f8bf73")
        b(x, 95, 1, 60, "a0573c")
    b(199, 148, 171, 10, "733b34")
    for x in range(201, 370, 8):
        b(x, 149, 6, 8, "ad5a3a")
        b(x, 149, 1, 7, "de8251")
    # chimney and steep tiled roof
    b(326, 27, 17, 49, ink)
    for y in range(28, 68, 4):
        for x in range(327, 342, 5):
            b(x, y, 4, 3, C(["963e36", "ce6740", "ad4b32"]))
    b(324, 24, 21, 6, ink)
    b(325, 25, 19, 3, "e99658")
    for x, y, w in [(335, 19, 4), (338, 14, 6), (343, 9, 6), (349, 5, 8), (355, 1, 9)]:
        e(x, y, w, 3, "d6cfaa")
    poly([(188, 98), (209, 45), (354, 45), (381, 98)], ink)
    for i in range(8):
        y = 45 + i * 6
        x = 210 - i * 3
        b(x - 1, y, 357 + i * 3 - x + 2, 7, "6b2c31")
        for a in range(x, 356 + i * 3, 8):
            b(a, y, 7, 5, C(["b44132", "be4936", "c85439", "a93d31", "d75939"]))
            b(a, y, 7, 1, "ea7442")
            p(a + 1, y + 2, "de6742")
        b(x - 1, y, 2, 6, "ff9f55")
    b(207, 42, 151, 4, ink)
    b(208, 42, 149, 2, "ff9950")
    b(187, 93, 194, 8, ink)
    b(188, 94, 192, 3, "f7934b")
    b(189, 97, 190, 2, "963e34")
    # roof sign
    font = {
        "R": "75567555",
        "U": "55555557",
        "S": "74471117",
        "T": "72222222",
        "P": "75574444",
        "O": "75555557",
        "F": "74474444",
        "C": "74444447",
        "A": "75575555",
        "E": "74474447",
    }

    def word(x, y, s, c):
        for j, ch in enumerate(s):
            if ch == " ":
                continue
            for k, row in enumerate(font[ch]):
                for i in range(3):
                    if int(row) & (4 >> i):
                        b(x + j * 8 + i * 2, y + k * 2, 2, 2, c)

    b(213, 61, 144, 30, ink)
    b(214, 62, 142, 27, "d6793f")
    b(215, 62, 140, 25, cream)
    b(217, 64, 136, 21, "24434b")
    for x in [221, 348]:
        e(x, 74, 2, 2, "ff9c41")
        p(x, 74, cream)
    word(230, 68, "RUSTPROOF CAFE", "b64433")
    word(230, 67, "RUSTPROOF CAFE", "ffe69a")
    for x, w in [(217, 35), (298, 53)]:
        window(x, 114, w, 26)
    b(263, 109, 24, 47, ink)
    b(265, 111, 20, 45, "bc4833")
    window(270, 115, 10, 19)
    b(267, 141, 16, 12, "883932")
    b(268, 142, 14, 9, "b64a32")
    e(281, 139, 1, 1, gold)
    for x, w in [(208, 51), (292, 66)]:
        for a in range(x, x + w, 6):
            c = "ffdd98" if (a - x) % 12 == 0 else "e35334"
            b(a, 100, 6, 10, c)
            e(a + 2, 110, 3, 3, ink)
            e(a + 2, 109, 3, 3, c)
            b(a, 101, 6, 2, cream if c == "ffdd98" else "ff8046")
    for i in range(4):
        b(254 - i * 2, 154 + i * 4, 42 + i * 4, 5, bark)
        b(254 - i * 2, 154 + i * 4, 42 + i * 4, 2, "efac62")
    for x in [211, 297, 342, 363]:
        b(x - 6, 146, 13, 11, ink)
        b(x - 5, 147, 11, 8, "b65431")
        b(x - 6, 146, 13, 2, "fb8951")
        shrub(x, 147, 6)
        for i in range(6):
            flower(x + R(-6, 6), R(138, 145))

    return im.crop((181, 0, 387, 172))


glyphs = {
    "A": "2557555",
    "B": "6556556",
    "C": "3444443",
    "D": "6555556",
    "E": "7446447",
    "F": "7446444",
    "G": "3445553",
    "H": "5557555",
    "I": "7222227",
    "J": "1111152",
    "K": "5556555",
    "L": "4444447",
    "M": "hrllhhh",
    "N": "hppljjh",
    "O": "2555552",
    "P": "6556444",
    "Q": "2555573",
    "R": "6556555",
    "S": "3442116",
    "T": "7222222",
    "U": "5555552",
    "V": "5555552",
    "W": "hhhhlla",
    "X": "5552555",
    "Y": "5552222",
    "Z": "7112447",
    " ": "0000000",
    "9": "7557111",
    "1": "2622227",
    "7": "7112222",
    ".": "0000002",
}


def plaque(x, y, text, color, scale=2):
    letters = [(5 if char in "MNW" else 3, glyphs[char]) for char in text]
    w = (sum(n + 1 for n, _ in letters) - 1) * scale
    a = x - w // 2
    h = 7 * scale
    b(a - 10, y - 6, w + 20, h + 14, ink)
    b(a - 9, y - 5, w + 18, h + 10, "de924b")
    b(a - 8, y - 4, w + 16, h + 8, color)
    for cx in [a - 5, a + w + 4]:
        e(cx, y + h // 2, 1, 1, cream)
    for n, rows in letters:
        for row, mask in enumerate(rows):
            for i in range(n):
                if int(mask, 36) & (1 << (n - 1 - i)):
                    b(a + i * scale, y + row * scale, scale, scale, "ffe5a4")
        a += (n + 1) * scale


def gable(x, baseline, width, body, roof, trim):
    for inset, c in [(0, ink), (2, roof), (6, trim), (8, body)]:
        z = width - inset
        poly([(x - z, baseline), (x, baseline - z), (x + z, baseline)], c)
    for y in range(baseline - width + 13, baseline, 5):
        width_at_y = width - (baseline - y) - 10
        b(x - width_at_y, y, 2 * width_at_y, 1, trim)


def clocktower():
    b(101, 20, 54, 69, ink)
    b(104, 21, 48, 68, "a35639")
    for y in range(22, 91, 5):
        for x in range(105 + y % 2 * 5, 149, 10):
            b(x, y, 9, 4, "be6540")
    for x in [104, 147]:
        b(x, 26, 5, 64, "e3a55c")
    gable(128, 32, 31, "376164", "254052", "568784")
    b(96, 32, 65, 5, ink)
    b(97, 32, 63, 2, gold)
    for r0, c in [(21, ink), (19, "d89b4b"), (17, "703b31"), (16, "ffefb8")]:
        e(128, 61, r0, r0, c)
    for j in range(12):
        theta = j * math.pi / 6
        e(
            128 + round(13 * math.sin(theta)),
            61 + round(13 * math.cos(theta)),
            1,
            1,
            bark,
        )
    l(128, 61, 134, 52, ink, 2)
    l(128, 61, 121, 58, ink, 2)
    e(128, 61, 2, 2, "a14a36")
    b(96, 86, 65, 7, ink)
    b(96, 86, 64, 3, "ebba7b")


def storefront_roof(key):
    if key == "market":
        # Stepped parapet and a cream cornice
        for i in range(4):
            w = 104 - i * 24
            y = 50 - i * 8
            b(128 - w, y, w * 2, 96 - y, ink)
            b(129 - w, y + 2, w * 2 - 2, 94 - y, "427867")
            b(128 - w, y + 2, 2 * w, 3, cream)
            b(128 - w, y + 5, 2 * w, 2, "28534d")
        for x in range(29, 226, 10):
            b(x, 91, 4, 6, "e3b16a")
        e(128, 46, 10, 9, ink)
        e(128, 46, 8, 7, "e75533")
        b(128, 36, 2, 6, bark)
        e(132, 38, 4, 2, "a8c54f")
    if key == "bakery":
        for a in [68, 188]:
            gable(a, 62, 30, "dca96e", "8e4338", bark)
            window(a - 8, 48, 16, 14)
        for j in range(3):
            e(192 + j * 6, 30 - j * 8, 4 + j, 4, "fff0c3")
    if key == "depot":
        b(18, 41, 221, 56, ink)
        b(20, 43, 217, 50, "497980")
        for f in range(46, 93, 6):
            b(20, f, 217, 2, "6d9392")
        b(17, 38, 222, 8, ink)
        b(18, 39, 220, 4, "f1ae56")
        for f in range(48, 95, 42):
            for a in range(26, 235, 9):
                e(a, f, 1, 1, cream)
    if key == "library":
        for a in [61, 195]:
            gable(a, 80, 27, "df9d5e", "754236", "79422d")
            window(a - 8, 66, 16, 16)
        b(45, 93, 166, 6, ink)
        b(45, 93, 166, 2, cream)
    if key == "town-hall":
        clocktower()
    if key == "boarding-house":
        for a in [60, 184]:
            window(a - 17, 53, 34, 26)
        b(24, 82, 207, 7, ink)
        b(24, 82, 207, 2, cream)
    if key == "radio-station":
        b(20, 62, 216, 39, "392c46")
        for a in range(23, 234, 5):
            ht = 6 + int(16 * (0.5 + 0.5 * math.sin(a * a)))
            b(a, 81 - ht // 2, 3, ht, "e38753" if a % 2 else "f7c578")
    if key == "post-office":
        b(115, 40, 26, 17, cream)
        l(115, 40, 128, 51, bark, 2)
        l(141, 40, 128, 51, bark, 2)
    if key == "sheriff-office":
        pts = []
        for j in range(12):
            t = j * math.pi / 6
            z = 16 if j % 2 == 0 else 9
            pts.append((128 + round(z * math.sin(t)), 44 + round(z * math.cos(t))))
        poly(pts, ink)
        e(128, 44, 9, 9, "ffc450")
        e(128, 44, 4, 4, bark)
    if key.startswith("house") or key == "inherited-house":
        num = 0 if key == "inherited-house" else int(key[-2:])
        if num in [1, 4, 7, 12, 15]:
            for x in [76, 180]:
                gable(x, 85, 24, "cf955e", "754133", bark)
                window(x - 7, 75, 14, 14)
        if num in [2, 6, 11, 14]:
            # Long stoop
            for x in range(52, 205, 9):
                b(x, 106, 9, 14, "3d6858" if x % 2 == 0 else "497963")
                b(x, 107, 2, 14, "68987c")
            b(51, 120, 155, 4, bark)
            b(51, 120, 155, 2, gold)
            for x in [55, 99, 154, 196]:
                b(x, 123, 5, 55, bark)
                b(x + 1, 123, 2, 55, cream)
        if num in [3, 5, 8, 9, 10, 16]:
            for x in [70, 164]:
                b(x, 114, 26, 48, "824436")
                b(x, 115, 25, 47, "ab6035")
                window(x + 5, 121, 15, 29)
                gable(x + 12, 119, 23, "91573c", "77413a", "583743")


def shelter(x, y):
    e(x, y, 48, 6, "986751")
    for a in [x - 44, x + 41]:
        b(a, y - 44, 4, 45, ink)
    b(x - 41, y - 40, 82, 34, "385561")
    for dx in [-39, -13, 13]:
        b(x + dx, y - 38, 24, 30, "739397")
        for v in [0, 6]:
            l(x + dx + 4 + v, y - 24, x + dx + 12 + v, y - 32, "9bb4ab", 2)
    b(x - 48, y - 46, 96, 9, ink)
    b(x - 46, y - 45, 92, 4, "b6533b")
    b(x - 30, y - 12, 60, 6, bark)
    b(x - 30, y - 12, 60, 2, "e1a156")
    b(x - 29, y - 6, 5, 7, ink)
    b(x + 25, y - 6, 5, 7, ink)
    plaque(x, y - 45, "BUS", deep, 1)
    b(x + 15, y - 36, 18, 20, cream)
    for j in range(5):
        b(x + 17, y - 32 + j * 3, 13, 1, bark)


def stall(x, y, c):
    e(x, y, 38, 6, "8f6047")
    for dx in [-32, 28]:
        b(x + dx, y - 42, 4, 43, ink)
        b(x + dx, y - 41, 2, 39, "c58956")
    b(x - 34, y - 42, 69, 16, ink)
    for i in range(8):
        a = x - 32 + i * 8
        color = cream if i % 2 else c
        b(a, y - 41, 8, 15, color)
        e(a + 3, y - 26, 4, 3, color)
    b(x - 33, y - 15, 66, 15, bark)
    for i in range(8):
        b(x - 31 + i * 8, y - 14, 7, 11, "c17944")
    for i in range(3):
        for j in range(10):
            a = x - 28 + i * 19 + R(0, 16)
            f = y - R(15, 22)
            e(a, f, 3, 3, bark)
            e(a, f - 1, 3, 2, ["dd4329", "ffc14b", "7da03d"][i])
    b(x - 34, y - 14, 68, 3, "f2ae5d")


def storefront(key):
    storefront_roof(key)
    signs = {
        "library": ("LIBRARY", "234653"),
        "town-hall": ("TOWN HALL", "28424c"),
        "market": ("BELLWETHER MARKET", "215445"),
        "bakery": ("ASHBY BAKERY", "963e34"),
        "post-office": ("POST OFFICE", "364569"),
        "sheriff-office": ("SHERIFF", "493544"),
        "radio-station": ("91.7 FM", "863747"),
        "depot": ("BUS DEPOT", "29444c"),
        "boarding-house": ("ROOMS", "513248"),
        "clinic": ("CLINIC", "276466"),
    }
    if key not in signs:
        return
    text, color = signs[key]
    if key in ("library", "town-hall", "boarding-house"):
        plaque(128, 108, text, color, 1)
    elif key == "clinic":
        plaque(128, 112, text, color, 1)
    else:
        plaque(128, 72, text, color)
    if key == "market":
        for a in [48, 181]:
            for j in range(3):
                b(a + j * 13, 168, 14, 13, bark)
                for i in range(8):
                    e(
                        a + j * 13 + R(2, 11),
                        R(163, 169),
                        2,
                        2,
                        C(["d9472c", "ffc44b", "82ac4d"]),
                    )
                b(a + j * 13, 170, 13, 3, "eda552")
                b(a + j * 13, 176, 13, 2, "bd7540")
    if key == "bakery":
        for a in [52, 164]:
            for j in range(4):
                e(a + 9 * j, 154, 5, 4, "9d4822")
                e(a + 9 * j, 153, 4, 3, "ed9736")
                l(a + 9 * j - 1, 153, a + 9 * j + 1, 151, cream)
    if key == "library":
        for a in [56, 166]:
            for row in (138, 150):
                for j in range(10):
                    ht = R(5, 10)
                    b(
                        a + 3 * j,
                        row - ht,
                        3,
                        ht,
                        C(["9c4936", "38545a", "993339", "8b7426", "3c795f"]),
                    )
                    b(a + 3 * j, row - 2, 2, 1, "e9ac57")
                b(a, row, 32, 2, bark)


def wagon(x, y, paint, trim, bus=False):
    # Curbside parking on the far side of Main.
    w = 102 if bus else 64
    e(x + w // 2, y, w // 2 + 6, 7, "504652")
    for a in [x + 12, x + w - 12]:
        e(a, y, 7, 7, ink)
        e(a, y, 4, 4, "706070")
        e(a, y, 2, 2, "c4af8e")
    top = y - (39 if bus else 27)
    b(x + 3, top, w - 7, y - top - 2, ink)
    b(x, top + 8, w, y - top - 9, ink)
    b(x + 4, top + 1, w - 9, y - top - 6, paint)
    b(x + 2, top + 10, w - 4, y - top - 14, paint)
    b(x + 6, top + 1, w - 13, 4, trim)
    for a in range(x + 6, x + w - 13, 13):
        b(a, top + 6, 12, 11, ink)
        b(a + 1, top + 7, 10, 9, "3e5c6a")
        b(a + 1, top + 7, 10, 2, "7fa2a1")
        l(a + 3, top + 14, a + 8, top + 9, "658f94", 2)
    b(x + 2, top + 18, w - 4, 2, trim)
    if bus:
        b(x + w - 25, top + 6, 13, 30, ink)
        for a in [x + w - 24, x + w - 18]:
            b(a, top + 7, 5, 23, "526b70")
        b(x + 8, y - 13, 52, 3, "874234")
    b(x + 1, y - 11, 4, 5, "e74c2d")
    b(x + w - 6, y - 12, 5, 4, "ffd85e")
    for a in [x - 1, x + w - 8]:
        b(a, y - 5, 9, 3, "dfc59e")


def street_details():
    for x in [1034, 1180, 1282, 1857, 2119, 2650, 2908]:
        if x in [1034, 1282, 1857, 2650]:
            shrub(x, 1266, 18)
            for j in range(14):
                flower(x + R(-14, 14), R(1257, 1264))
        else:
            lamp(x, 1285)
    for x in [1010, 1250, 1642, 1900, 2052, 2324, 2950]:
        # recycling bins
        b(x, 1260, 13, 17, ink)
        b(x + 1, 1261, 11, 15, "236057")
        b(x + 2, 1263, 2, 12, "478678")
        b(x - 1, 1259, 15, 3, "224348")
        b(x, 1258, 13, 2, "558772")
    for x in [970, 2710]:
        table(x, 1240)
    for x in [1168, 1675, 2015, 2566]:
        b(x, 1240, 16, 26, ink)
        b(x + 1, 1241, 14, 21, "9b4f2e")
        b(x + 2, 1242, 12, 18, "244143")
        for i in range(4):
            b(x + 4, 1245 + i * 3, R(5, 8), 1, cream)
        b(x + 3, 1262, 10, 5, "c59769")
    for x in [933, 2368, 2910]:
        b(x, 1251, 3, 40, ink)
        b(x + 1, 1251, 1, 38, "928981")
        e(x + 1, 1252, 8, 8, ink)
        e(x + 1, 1252, 7, 7, cream)
        e(x + 1, 1252, 6, 6, "bf4536")
        b(x - 3, 1251, 9, 2, cream)
    stall(1810, 1258, "3d785c")
    stall(1598, 1259, "ce5336")
    shelter(2440, 1265)
    wagon(1010, 1316, "a84d35", "ffe0a6")
    wagon(1720, 1316, "376a73", "9cc9ae")
    wagon(2478, 1316, "c35834", "ffbc61", True)
    wagon(2806, 1316, "b68a47", "ffdea5")
    for x in [990, 2694]:
        mailbox(x, 1272)
    for x in [1490, 1422]:
        for y in [1206, 1452]:
            shrub(x, y, 17)
            for _ in range(11):
                flower(x + R(-12, 12), y - R(0, 9))
    for x in [1010, 1720, 2478, 2806]:
        for tile in range((x + 16) // 32, (x + (102 if x == 2478 else 64) + 15) // 32):
            reserve(tile, 40, 1, 1)
    reserve(75, 39, 3, 1)
    reserve(49, 39, 2, 1)
    reserve(56, 39, 2, 1)
    for x in [1264, 1680]:
        table(x, 1373)
    for x, y in [(1331, 1270), (1550, 1244), (1354, 1432), (1552, 1432)]:
        b(x - 4, y - 22, 9, 24, bark)
        b(x - 3, y - 21, 6, 21, "be7448")
        e(x, y - 21, 12, 4, ink)
        e(x, y - 22, 11, 3, "cf7246")
        shrub(x, y - 22, 11)
        for j in range(11):
            flower(x + R(-10, 10), y - R(22, 29))


def stream_y(x):
    # From the plunge pool, skirt the high side of the orchard.
    return round(
        np.interp(
            x,
            [0, 310, 550, 765, 1030, 1370, 1580, 1850, 2020, 2170, 2230],
            [603, 552, 612, 552, 615, 673, 704, 670, 586, 473, 356],
        )
        + 9 * math.sin(x / 38)
        + 4 * math.sin(x / 13)
    )


def creek():
    for x in range(2230):
        y = stream_y(x)
        half = (
            26
            + round(6 * math.sin(x / 46) + 7 * math.sin(x / 124))
            + max(0, min(22, (x - 2060) // 5))
        )
        for edge, c in [
            (7, "778b40"),
            (5, "c89959"),
            (3, "70413a"),
            (1, "473846"),
            (0, "e4db94"),
            (-2, "7bcdab"),
            (-6, "3bafa8"),
            (-11, "298497"),
            (-16, "235e79"),
        ]:
            z = half + edge
            if z > 0:
                b(x, y - z, 1, 2 * z + 1, c)
        for i in range(2):
            if R(0, 3) == 0:
                b(
                    x,
                    y + R(-half + 5, half - 5),
                    R(2, 6),
                    1,
                    C(["5db7bc", "4e9eac", "c4e3bc"]),
                )
        if x % 32 == 16:
            for f in range((y - half) // 32, (y + half) // 32 + 1):
                if abs(f * 32 + 16 - y) <= half + 7:
                    water.add((x // 32, f))
                    blocked.add((x // 32, f))
            for f in range(y // 32 - 2, y // 32 + 3):
                clear.add((x // 32, f))
        if R(0, 11) == 0:
            a = y + (half + 6) * C([-1, 1])
            e(x, a, 5, 3, "435052")
            e(x - 1, a - 1, 4, 2, "869182")
            b(x - 2, a - 3, 3, 1, "c2ba88")
    for tile in [17, 45, 65]:
        x = tile * 32 + 16
        y = stream_y(x)
        for i in range((y - 60) // 32, (y + 60) // 32 + 1):
            blocked.discard((tile, i))
        for f in range(y - 60, y + 60, 6):
            b(x - 22, f, 45, 6, ink)
            b(x - 20, f, 41, 5, C(["ae6238", "c58852", "b66b3b"]))
            b(x - 19, f, 39, 1, "efb96b")
            b(x - 14, f + 3, R(6, 19), 1, "975638")
        for a in [x - 22, x + 19]:
            b(a, y - 64, 5, 124, bark)
            b(a, y - 64, 2, 124, "db8b53")
            for f in range(y - 60, y + 61, 24):
                b(a - 2, f - 9, 8, 11, ink)
                b(a - 1, f - 8, 6, 9, bark)
                e(a + 1, f - 9, 4, 3, ink)
                e(a + 1, f - 9, 3, 2, "ebb166")


def orchard(x, y, rows, cols):
    fence(x - 26, y - 48, x + cols * 46 - 6)
    for j in range(rows):
        for i in range(cols):
            a = x + i * 46 + (j % 2) * 7
            f = y + j * 49
            e(a, f, 19, 6, "5c843e")
            b(a - 4, f - 23, 9, 24, bark)
            b(a - 3, f - 22, 2, 22, "c77a3c")
            for dx, dy in [(0, -40), (-11, -30), (10, -28), (0, -25)]:
                for k, c in enumerate(["284840", "3a6937", "638d37", "91ac3f"]):
                    e(a + dx - k, f + dy - k * 3, 14 - k * 2, 13 - k * 2, c)
            for _ in range(9):
                u = a + R(-17, 17)
                v = f + R(-43, -20)
                e(u, v, 2, 2, "933a30")
                e(u, v - 1, 2, 2, "ed542a")
                p(u - 1, v - 2, "ffb750")
            blocked.add((a // 32, f // 32))
            clear.add((a // 32, f // 32 + 1))


def vegetable_plot(x, y):
    for row in range(3):
        for col in range(4):
            garden(x + col * 48, y + row * 38)
    fence(x - 5, y + 123, x + 188)
    reserve((x + 15) // 32, (y + 15) // 32, 6, 4)
    clear.update(
        (i, j)
        for i in range(x // 32 - 1, x // 32 + 7)
        for j in range(y // 32 - 1, y // 32 + 6)
    )


def logging_line():
    # The old dispatch line runs west from the trail fork into a clearing.
    # The last pole is broken. There is no wire to the phone.
    for x, y in [(1458, 432), (1419, 397), (1270, 347)]:
        e(x + 12, y, 17, 3, "435837")
        b(x - 4, y - 79, 8, 80, ink)
        b(x - 3, y - 78, 5, 78, "784939")
        b(x - 3, y - 73, 2, 68, "ad7541")
        b(x - 17, y - 73, 35, 6, ink)
        b(x - 16, y - 72, 33, 3, "ae7956")
        for side in (-11, 11):
            b(x + side - 2, y - 80, 5, 8, ink)
            b(x + side - 1, y - 79, 3, 5, "89ac99")
        b(x - 3, y - 24, 6, 5, cream)
        blocked.add((x // 32, y // 32))
    for x, y, u, v in [(1458, 432, 1419, 397), (1419, 397, 1270, 347)]:
        for a in range(u, x + 1):
            t = (a - u) / (x - u)
            h = round(v + (y - v) * t + 46 * t * (1 - t))
            for dx in (-11, 11):
                p(a + dx, h - 78, "2d3140")
    for i in range(19):
        b(1259 - i // 4, 268 + i, 1, 2, ink)
    x, y = center(40, 7)
    y -= 20
    e(x + 3, y, 32, 6, "3c5038")
    b(x - 22, y - 4, 45, 6, ink)
    b(x - 21, y - 4, 42, 3, "938068")
    b(x - 16, y - 64, 32, 60, ink)
    b(x - 14, y - 61, 28, 55, "a03c32")
    b(x - 13, y - 57, 24, 37, "39545b")
    b(x - 12, y - 51, 22, 3, "648682")
    for a in (-11, 8):
        b(x + a, y - 48, 3, 26, "567473")
        b(x + a, y - 19, 3, 12, "d35734")
    b(x - 8, y - 47, 16, 23, ink)
    b(x - 6, y - 45, 13, 19, "8e9186")
    e(x + 1, y - 38, 5, 5, "283241")
    for i in range(8):
        p(
            x + 1 + round(3 * math.cos(i * math.pi / 4)),
            y - 38 + round(3 * math.sin(i * math.pi / 4)),
            cream,
        )
    b(x - 8, y - 45, 4, 14, ink)
    b(x - 9, y - 46, 6, 5, ink)
    b(x - 9, y - 33, 6, 5, ink)
    b(x - 7, y - 41, 1, 8, "675669")
    l(x - 7, y - 28, x - 5, y - 20, ink)
    l(x - 5, y - 20, x + 2, y - 25, ink)
    b(x - 13, y - 18, 26, 3, "ee7440")
    b(x - 14, y - 60, 2, 55, "f47a49")
    b(x - 19, y - 68, 39, 8, ink)
    b(x - 18, y - 67, 37, 5, "ec6236")
    # Faded enamel and two screw holes where a label used to be.
    b(x - 12, y - 60, 24, 4, "a34738")
    for dx in (-10, 9):
        p(x + dx, y - 59, "d59968")
    reserve(40, 6, 1, 1)
    for a, f in [(x - 30, y - 4), (x + 23, y + 2), (x - 55, y + 12)]:
        shrub(a, f, 10)
        for k in range(5):
            flower(a + R(-10, 10), f + R(-5, 3))


def north_woods():
    # A shaded band of second growth separates the ridge from the last homes.
    rng = r.Random(49)
    for i in range(270):
        x = rng.randint(2250, 3060)
        y = rng.randint(555, 720)
        if abs(x - 2278) < 56 or (x // 32, y // 32) in clear:
            continue
        if i % 6 == 0:
            rocky_outcrop(x, y, rng.randint(14, 27), rng.randint(23, 36))
        else:
            shrub(x, y, rng.randint(8, 18))
    for x, y in [
        (2497, 474),
        (2724, 486),
        (2960, 407),
        (1577, 298),
        (1210, 355),
        (1356, 611),
    ]:
        if route_mask.getpixel((x, y)):
            continue
        for k in range(3):
            a = x + k * 16
            b(a - 6, y - 18, 13, 19, "3d3534")
            b(a - 4, y - 16, 8, 15, "774e3c")
            e(a, y - 17, 7, 4, ink)
            e(a, y - 18, 6, 3, "b47b50")
            e(a, y - 18, 3, 2, "8b593d")
            shrub(a + 4, y, 7)
    logging_line()


def mine_portal():
    for a in range(35, 230, 23):
        rocky_outcrop(a, 133 + abs(128 - a) // 3, 24, R(52, 79))
    for side in [-1, 1]:
        for row in range(2):
            for dx in [57, 82, 101]:
                rocky_outcrop(128 + side * dx, 168 - row * 32, R(15, 22), R(26, 48))
    b(85, 99, 87, 85, "171c29")
    for i in range(4):
        w = 42 - 6 * i
        f = 100 + 7 * i
        for a in [128 - w, 123 + w]:
            b(a, f, 6, 81 - i * 10, ["7c5037", "57383a", "432e36", "302532"][i])
        b(128 - w, f, w * 2, 6, ["89533c", "613e36", "412f37", "282534"][i])
    for a in [83, 163]:
        b(a, 101, 10, 79, bark)
        b(a, 101, 3, 77, "bc8151")
        b(a - 1, 146, 12, 7, "403942")
        p(a + 3, 150, cream)
    b(76, 94, 104, 10, ink)
    b(77, 95, 102, 7, "ae6941")
    b(77, 95, 102, 2, "dd9355")
    for dx in [-38, 38]:
        l(128 + dx, 130, 128 + dx // 2, 103, "95613e", 5)
    for j in range(5):
        w = 12 + j * 3
        b(128 - w, 160 + j * 7, w * 2, 4, "6c493a")
    for a in [-1, 1]:
        l(128 + 9 * a, 158, 128 + 18 * a, 191, "6e7370", 3)
    l(91, 135, 164, 149, ink, 9)
    l(91, 134, 164, 148, "9e673f", 6)
    l(92, 158, 163, 119, bark, 8)
    l(92, 157, 163, 118, "c28752", 4)
    plaque(128, 91, "NO ENTRY", "7b382a", 1)


def house(kind, index):
    canvas(256, 192)
    x = 128
    home = kind.startswith("house") or kind == "inherited-house"
    w = (68, 78, 62, 73)[index % 4] if home else 98
    wall, shadow, roof, bright = C(
        [
            ("c28453", "935239", "754043", "af5440"),
            ("659185", "3f6560", "973f34", "df6439"),
            ("d8984e", "a46544", "334452", "516470"),
            ("d2a667", "aa7658", "586247", "809158"),
            ("ac7463", "784d4b", "4e4055", "845867"),
        ]
    )
    if kind in ("house-03", "house-10", "house-14"):
        wall, shadow, roof, bright = "c79866", "805045", "245356", "4c8980"
    if kind in ("house-08", "house-12", "house-04"):
        wall, shadow, roof, bright = "b55039", "78393a", "344253", "63777a"
    if kind == "inherited-house":
        wall, shadow, roof, bright = "e5b465", "b06943", "31505a", "467776"
    if kind == "lighthouse":
        for j in range(4):
            z = 21 + j * 4
            b(x - z, 38 + j * 34, 2 * z, 36, ink)
            b(x - z + 3, 39 + j * 34, 2 * z - 6, 34, "efdbab" if j % 2 else "bd4832")
            b(x + z - 14, 39 + j * 34, 11, 34, "ae7755" if j % 2 else "862f32")
            window(124, 45 + j * 33, 7, 15)
        b(95, 35, 67, 6, ink)
        window(108, 13, 40, 21)
        poly([(99, 12), (128, 0), (157, 12)], "af4334")
        w = 36
    if kind == "mine":
        mine_portal()
        return im
    e(x, 173, w + 13, 12, "547044")
    top = 103 if home else 90
    if kind == "lighthouse":
        top = 137
    b(x - w, top, w * 2, 181 - top, ink)
    for y in range(top + 1, 177, 5):
        b(x - w + 2, y, w * 2 - 4, 5, shadow)
        b(x - w + 2, y, w * 2 - 4, 4, wall)
    for a in [x - w + 4, x + w - 8, x - 21, x + 17]:
        b(a, top, 5, 177 - top, bark)
        b(a, top, 3, 176 - top, cream)
    b(x - w, 169, w * 2, 10, bark)
    b(x - w, 170, 2 * w, 2, "dc9454")
    if kind != "lighthouse":
        b(x + w - 34, 41, 16, 60, ink)
        for j in range(10):
            b(x + w - 33, 43 + j * 5, 14, 4, "b45136")
        b(x + w - 37, 38, 22, 6, bark)
        b(x + w - 37, 38, 22, 2, "ef9551")
        for j in range(9):
            z = w + 7 - (8 - j) * 3
            y = top - 54 + j * 6
            b(x - z, y, 2 * z, 7, ink)
            for a in range(x - z + 2, x + z - 3, 7):
                b(a, y, min(6, x + z - a - 1), 5, roof)
                b(a, y, 5, R(1, 3), bright)
            b(x - z, y, 2, 6, "ce7f47")
        b(x - w - 8, top, 2 * w + 16, 8, ink)
        b(x - w - 7, top + 1, 2 * w + 14, 3, bright)
        if kind in ("house-02", "house-06", "house-11", "house-14"):
            mill_roof(x, w, top, roof, bright)
        elif home or kind in ["library", "town-hall", "boarding-house", "gatehouse"]:
            a = (
                x
                if not home
                or kind in ("house-01", "house-04", "house-07", "house-12", "house-15")
                else x + [0, -30, 27][index % 3]
            )
            for size, c in [(44, ink), (40, bright), (36, bark), (31, wall)]:
                poly([(a - size, top + 5), (a, top + 5 - size), (a + size, top + 5)], c)
            if kind == "town-hall":
                e(x, top - 10, 13, 13, ink)
                e(x, top - 10, 11, 11, cream)
                l(x, top - 10, x, top - 18, ink, 2)
                l(x, top - 10, x + 5, top - 7, ink, 2)
            else:
                window(a - 7, top - 14, 15, 17)
        if kind == "observatory":
            e(x, 70, 56, 54, ink)
            e(x, 70, 54, 52, "577884")
            e(x - 10, 70, 40, 50, "80aca8")
            for dx in [-37, -21, 0, 21, 37]:
                for h in range(20, 69):
                    z = math.sqrt(1 - ((h - 70) / 52) ** 2)
                    u = round(x + dx * z)
                    b(u, h, 2, 1, "446577")
                    p(u - 1, h, "9abbb0")
            b(71, 69, 116, 28, deep)
            for h in (71, 78, 86, 94):
                b(72, h, 114, 5, "365665")
                b(72, h, 113, 1, "718580")
                for u in range(76, 186, 12):
                    p(u, h + 3, "c39d60")
            l(x, 49, 181, 15, ink, 15)
            l(x, 47, 181, 13, "cc9a66", 9)
            l(x - 2, 44, 179, 10, "ffe0a3", 2)
            l(175, 5, 186, 21, ink, 6)
            l(176, 5, 187, 20, "968b71", 2)
        if kind == "radio-station":
            l(128, 5, 110, 52, ink, 3)
            l(128, 5, 146, 52, ink, 3)
            b(126, 5, 4, 49, "ee823f")
            e(128, 6, 5, 5, "fc553a")
            p(128, 5, cream)
        for side in [-1, 1]:
            a = x + side * (w // 2 + 6)
            window(a - 13, 126, 27, 32)
            if not home:
                window(a - 19, 119, 38, 39)
            if kind in ["market", "bakery", "post-office", "depot"]:
                for offset in range(-26, 26, 6):
                    c = cream if offset % 12 == 4 else bright
                    b(a + offset, 101, 6, 17, c)
                    e(a + offset + 2, 118, 3, 3, c)
            if kind in ["library", "town-hall", "sheriff-office"]:
                for h in [-25, 21]:
                    b(a + h, 102, 7, 70, bark)
                    b(a + h, 103, 5, 67, cream)
            if home:
                b(a - 16, 156, 32, 8, bark)
                b(a - 16, 155, 32, 3, "cc643d")
                for _ in range(10):
                    flower(a + R(-14, 14), R(151, 156))
        if kind == "clinic":
            b(108, 60, 40, 42, cream)
            b(121, 64, 14, 34, "c44131")
            b(111, 74, 34, 14, "c44131")
    b(113, 128, 31, 52, ink)
    b(116, 131, 25, 48, roof)
    window(121, 135, 15, 18)
    b(119, 161, 18, 12, bright)
    e(136, 160, 2, 2, gold)
    for i in range(3):
        b(107 - 3 * i, 177 + 4 * i, 43 + 6 * i, 5, bark)
        b(107 - 3 * i, 177 + 4 * i, 43 + 6 * i, 2, "e6a566")
    for a in [128 - w, 128 + w]:
        shrub(a, 181, 14)
        for _ in range(9):
            flower(a + R(-10, 10), R(171, 179))
    storefront(kind)
    return im


def center(x, y):
    return x * 32 + 16, y * 32 + 16


def shore(y):
    bank = (
        490
        + 44 * math.sin(y / 95)
        + 13 * math.sin(y / 32)
        + 5 * math.sin(y / 7)
        - max(0, 1230 - y) * 2.3
        + min(540, max(0, y - 1740)) * 0.43
    )
    v = y - 1271
    bay = (
        519
        + 12 * math.sin(v / 24)
        + 6 * math.sin(v / 10)
        + 2 * math.sin(v / 4)
        + max(0, 87 - v) * 0.60
        - max(0, v - 235) * 0.43
    )
    weight = max(0, min(1, (y - 1230) / 80, (1690 - y) / 115))
    return round(bank + (bay - bank) * weight)


def rocky_outcrop(x, y, w, h):
    poly(
        [
            (x - w, y - 6),
            (x - w + 5, y - h + 6),
            (x - w // 3, y - h),
            (x + w - 5, y - h + 3),
            (x + w, y - 8),
            (x + w - 7, y),
            (x - w // 2, y + 2),
        ],
        "303345",
    )
    poly(
        [
            (x - w + 2, y - 8),
            (x - w + 7, y - h + 6),
            (x + 2, y - h + 3),
            (x + 6, y - 9),
            (x - w // 2, y - 1),
        ],
        "555762",
    )
    poly(
        [
            (x + 6, y - 9),
            (x + 2, y - h + 3),
            (x + w - 6, y - h + 5),
            (x + w - 3, y - 9),
            (x + w - 7, y - 3),
        ],
        "424352",
    )
    poly(
        [
            (x - w + 6, y - h + 7),
            (x - w // 3, y - h + 1),
            (x + w - 5, y - h + 4),
            (x + 5, y - h + 11),
            (x - w + 5, y - h + 10),
        ],
        "88908a",
    )
    l(x - w + 6, y - h + 7, x - w // 3, y - h + 1, "b5af8d", 2)
    for j in range(7):
        u = x + R(-w + 6, w - 6)
        b(u, y - h + R(3, 8), R(2, 6), R(2, 6), C(["48634c", "64824c", "82934b"]))
    for j in range(3):
        u = x + R(-w + 6, w - 6)
        b(u, y - h + 12, 2, R(3, max(4, h - 16)), "363847")


def falls_detail(x, y):
    # Broken basalt shelves and the outflow into the creek.
    for row in range(4):
        for side in [-1, 1]:
            for offset in [100, 68, 43]:
                rocky_outcrop(
                    x + side * offset + R(-5, 5),
                    y - 156 + row * 29 + R(-9, 9),
                    R(19, 26),
                    R(31, 52),
                )
    for side in (-1, 1):
        shrub(x + side * 61, y - 183, 17)
        for j in range(12):
            u = x + side * R(25, 38)
            f = y - R(153, 205)
            b(u, f, 2, R(20, 82), C(["73c9cf", "d2f0de", "a1dedc"]))
    for j in range(100):
        a = x + R(-74, 74)
        f = y - 56 + R(-30, 30)
        if ((a - x) / 73) ** 2 + ((f - y + 56) / 29) ** 2 < 1:
            b(a, f, R(2, 10), 1, C(["89daba", "329eaa", "b1e8d4"]))
    for f in range(28):
        a = x - 38 - f // 2
        b(a - 15, y - 35 + f, 29, 1, "3bafa8")
        b(a - 9, y - 35 + f, 18, 1, "298497")
        b(a + R(-13, 5), y - 35 + f, R(2, 7), 1, "88daca")
    for a, f in [(-76, -21), (-31, -10), (66, -18), (85, -32), (-90, -43)]:
        rocky_outcrop(x + a, y + f, 15, 20)
    for j in range(95):
        a = x + R(-45, 45)
        f = y + R(-76, -45)
        e(a, f, R(1, 5), R(1, 3), C(["b2e6d8", "f5ffeb", "d3f7e8"]))
        p(a + R(-4, 4), f - R(2, 22), cream)


def wharf_terrace():
    # Leave the doorway and the path down to the boats open.
    for x, y, w, h in [(552, 1489, 104, 57), (741, 1450, 107, 34)]:
        b(x - 2, y - 2, w + 4, h + 6, "5f503b")
        for j in range(0, h, 6):
            b(x, y + j, w, 6, "794733")
            b(x, y + j, w, 5, ["b96e43", "c4834e", "b37341"][j // 6 % 3])
            b(x, y + j, w, 1, "e9ac68")
            for u in range(x + (j * 4) % 37, x + w, 37):
                b(u, y + j, 1, 5, bark)
                p(u + 2, y + j + 2, ink)
        for u in [x, x + w - 4]:
            b(u, y - 6, 5, h + 10, ink)
            b(u + 1, y - 5, 3, h + 7, "c18148")
            b(u + 1, y - 5, 1, h + 6, "edb266")
    for x, y, c in [(584, 1528, "b84c33"), (813, 1472, "397569")]:
        e(x + 4, y + 3, 21, 6, "825039")
        for dx in [-18, 12]:
            b(x + dx, y - 5, 7, 9, bark)
            b(x + dx, y - 6, 7, 4, "ecae65")
        e(x, y - 3, 13, 6, bark)
        e(x, y - 5, 13, 5, "f0bc76")
        b(x - 1, y - 28, 3, 24, bark)
        for j in range(8):
            a = x - 24 + 6 * j
            poly([(x, y - 38), (a, y - 23), (a + 6, y - 23)], c if j % 2 else cream)
            e(a + 3, y - 23, 3, 2, c if j % 2 else cream)
        e(x, y - 38, 2, 2, bark)
        reserve(x // 32, y // 32, 1, 1)
    for x, y in [(550, 1547), (654, 1547), (846, 1484)]:
        b(x - 6, y - 9, 13, 10, bark)
        b(x - 5, y - 9, 11, 8, "b86a3a")
        shrub(x, y - 10, 8)
        for u in (-6, 0, 5):
            flower(x + u, y - 12)


def mailbox(x, y):
    e(x, y, 8, 3, "698043")
    b(x - 2, y - 19, 5, 20, ink)
    b(x - 1, y - 17, 2, 17, "c47c4b")
    b(x - 7, y - 22, 16, 10, ink)
    b(x - 6, y - 21, 14, 8, "416370")
    b(x - 5, y - 21, 12, 2, "81ada5")
    b(x - 6, y - 19, 5, 6, deep)
    b(x + 3, y - 26, 2, 10, "c03732")
    b(x + 3, y - 26, 6, 4, "fc6541")
    p(x + 3, y - 17, cream)


def woodpile(x, y):
    e(x, y, 19, 5, "56673a")
    for row in range(3):
        for col in range(4 - row):
            a = x - 16 + row * 4 + col * 8
            f = y - row * 6
            b(a, f - 7, 12, 8, ink)
            b(a, f - 6, 11, 6, bark)
            b(a, f - 6, 10, 2, "bd6942")
            e(a + 9, f - 3, 4, 4, ink)
            e(a + 9, f - 3, 3, 3, "e59a56")
            e(a + 9, f - 3, 1, 1, "995235")


def garden(x, y):
    b(x - 2, y - 2, 49, 35, "698044")
    for j in range(3):
        b(x, y + 10 * j, 45, 9, "885036")
        for k in range(5):
            u = x + 4 + 9 * k
            f = y + 10 * j
            e(u, f + 4, 4, 2, bark)
            e(u, f, 4, 3, "375f39")
            e(u - 1, f - 2, 3, 2, "7ea532")
            e(u + 2, f, 2, 2, C(["d0482b", "fe743d", "bbca4a"]))
            p(u + 2, f - 1, gold)


def yard(key, x, y):
    # The front garden sits inside the house's fence, leaving a central gate.
    number = 0 if key == "inherited-house" else int(key.split("-")[-1])
    if number % 3 != 2:
        mailbox(x + (32 if number % 2 else -32), y + 22)
    if number % 3 == 0:
        woodpile(x - 83, y - 28)
    elif number % 3 == 1:
        garden(x + 44, y + 21)
    else:
        table(x - 60, y + 38)
    if number == 0:
        # The family clothesline, orchard and an overgrown vegetable bed.
        garden(x + 62, y + 42)
        for u in [x - 136, x - 80]:
            b(u, y - 55, 4, 46, bark)
            b(u, y - 54, 1, 45, "d99553")
        l(x - 134, y - 51, x - 107, y - 48, "704137")
        l(x - 107, y - 48, x - 78, y - 51, "704137")
        for dx, dy, c in [
            (-130, -50, "ffedb3"),
            (-114, -48, "d75537"),
            (-99, -49, "efc771"),
        ]:
            b(x + dx, y + dy, 12, 13, bark)
            b(x + dx, y + dy, 11, 12, c)
            b(x + dx + 2, y + dy - 1, 1, 3, ink)
            b(x + dx + 8, y + dy - 1, 1, 3, ink)
        for i in range(7):
            a = x + R(-14, 14)
            f = y + R(10, 49)
            e(a, f, 5, 2, "be8c57")
            e(a, f - 1, 5, 2, "f9da9a")
        for i in range(17):
            a = x + C([-1, 1]) * R(54, 122)
            f = y + R(49, 78)
            shrub(a, f)
            for _ in range(7):
                flower(a + R(-9, 9), f + R(-4, 2))


def overcast(source):
    # Work in strips so a full atlas doesn't need several full-size float buffers.
    result = source.copy()
    for y in range(0, source.height, 128):
        patch = source.crop((0, y, source.width, min(y + 128, source.height)))
        rgba = np.array(patch)
        red, green, blue = rgba[:, :, :3].astype(np.float32).transpose(2, 0, 1)
        tone = red * 0.27 + green * 0.58 + blue * 0.15
        moss = np.clip((green - red + 4) / 32, 0, 1) * np.clip(
            (green - blue) / 45, 0, 1
        )
        lit = np.clip((red - 235) / 20, 0, 1) * np.clip((red - blue) / 85, 0, 1)
        for i, (channel, gain, black, foliage) in enumerate(
            [(red, 0.72, 3, -0.22), (green, 0.76, 7, -0.10), (blue, 0.84, 14, 0.06)]
        ):
            value = (
                (channel * 0.74 + tone * 0.26) * gain + black + moss * tone * foliage
            )
            rgba[:, :, i] = np.clip(value + (channel - value) * lit, 0, 255)
        result.paste(Image.fromarray(rgba), (0, y))
    return result


def roadside_water():
    # Shallow ruts reflect the pale sky and a broken line of evergreens.
    rng = r.Random(211)
    for x, y, w in [
        (1055, 2183, 15),
        (785, 1994, 10),
        (772, 1500, 11),
        (640, 1474, 12),
        (1090, 1359, 30),
        (1660, 1359, 19),
        (2084, 1303, 27),
        (2282, 1360, 12),
        (2692, 1359, 39),
        (2988, 1303, 23),
        (1394, 489, 8),
        (2033, 965, 11),
    ]:
        for j in range(-3, 4):
            span = round(w * (1 - j * j / 14))
            a = x - span + rng.randrange(-3, 4)
            b(a, y + j, 2 * span, 1, "425564" if j < 0 else "748893")
            if j in (-1, 1, 3):
                b(a + 3, y + j, span, 1, "a0adb0" if j == 3 else "677c88")
            if j in (0, 1):
                b(x + w // 3, y + j, span // 2, 1, "b4bab8")
        b(x + w + 4, y + 2, 4, 1, "879aa0")


def forest_light():
    # Canopies close around pockets of open sky. Keep the path edges readable.
    shade = Image.new("L", (W // 4, H // 4))
    brush = ImageDraw.Draw(shade)
    for obj in trees:
        x, y = (obj["x"] + 32) // 4, (obj["y"] + 48) // 4
        brush.ellipse((x - 15, y - 10, x + 16, y + 9), 112)
    shadow = shade.filter(ImageFilter.GaussianBlur(8)).resize(
        (W, H), Image.Resampling.BILINEAR
    )
    im.paste("#102337", (0, 0, W, H), shadow)
    # A little lamplight caught in moisture around the glass.
    for key, sprite in facades.items():
        x, y = locations[key]
        a = x * 32 + 16 - (94 if key == "cafe" else 128)
        f = y * 32 - sprite.height + 3
        colors = np.asarray(sprite)
        panes = (
            (colors[:, :, 0] > 245)
            & (colors[:, :, 1] > 161)
            & (colors[:, :, 2] < 167)
            & (colors[:, :, 3] > 180)
        )
        mask = Image.new("L", (sprite.width + 64, sprite.height + 64))
        mask.paste(Image.fromarray(panes.astype(np.uint8) * 255), (32, 32))
        halo = mask.filter(ImageFilter.GaussianBlur(12)).point(lambda v: min(84, v * 2))
        im.paste(
            "#ffac4e",
            (a - 32, f - 32, a + sprite.width + 32, f + sprite.height + 32),
            halo,
        )


def neighborhood_shade():
    # Low cloud shadow over the ridge and shore.
    rng = np.random.default_rng(938)
    field = Image.fromarray(rng.integers(0, 256, (35, 48), dtype=np.uint8)).resize(
        (W, H), Image.Resampling.BICUBIC
    )
    values = np.asarray(field, dtype=np.int16)
    north = np.arange(H)[:, None]
    shade = np.clip(
        (values // 36 + np.maximum(0, 7 - north // 150) - 2) * 15
        + np.clip((730 - north) // 3, 0, 82)
        * (np.clip(np.arange(W)[None, :] - 800, 0, 580) / 580)
        + np.clip((north - 1720) // 7, 0, 66)
        * np.clip(
            ((np.arange(W)[None, :] - 38 * 32) / 245) ** 2
            + ((north - 66 * 32) / 180) ** 2
            - 0.45,
            0,
            1,
        ),
        0,
        163,
    ).astype(np.uint8)
    im.paste("#103e46", (0, 0, W, H), Image.fromarray(shade))


def cast_shadows():
    # Low western sun. Project the actual roofline across the lot.
    mask = Image.new("L", (W, H))
    brush = ImageDraw.Draw(mask)
    for obj in trees:
        x, y = obj["x"] + 32, obj["y"] + 54
        brush.polygon(
            [
                (x - 5, y),
                (x + 7, y + 4),
                (x + 20, y + 1),
                (x + 32, y + 11),
                (x + 67, y + 12),
                (x + 33, y - 12),
                (x + 21, y - 5),
            ],
            70,
        )
    for key, sprite in facades.items():
        tx, ty = locations[key]
        x, y = center(tx, ty)
        x -= 94 if key == "cafe" else 128
        y -= sprite.height + 13
        alpha = sprite.getchannel("A")
        for v in range(0, sprite.height - 9, 2):
            bounds = alpha.crop((0, v, sprite.width, v + 2)).getbbox()
            if bounds:
                u = sprite.height - v
                a = x + bounds[2] + u // 3
                f = y + sprite.height - 10 - u // 4
                brush.line((x + bounds[0] + u // 3, f, a, f), 86, 3)
    im.paste("#202441", (0, 0, W, H), mask)


def lot_boundary(key, x, y):
    n = 0 if key == "inherited-house" else int(key[-2:])
    for side in (-1, 1):
        span = {
            1: 86,
            3: 112,
            4: 89,
            5: 109,
            7: 80,
            8: 81,
            10: 115,
            12: 84,
            13: 118,
            16: 90,
        }.get(n, 100)
        start, end = sorted((x + side * 30, x + side * span))
        if n in (3, 6, 10, 13):
            for u in range(start, end, 13):
                shrub(u, y + 6, 10)
                for j in range(3):
                    flower(u + R(-6, 6), y + R(-3, 5))
        elif n in (2, 5, 9, 15):
            for row in range(2):
                for u in range(start + row * 4, end - 6, 10):
                    f = y + 8 - row * 6
                    b(u, f, 11, 7, "433d42")
                    b(u + 1, f, 9, 5, C(["86796a", "a29275", "797468"]))
                    b(u + 1, f, 8, 1, "d4bb88")
                    if R(0, 3) == 0:
                        b(u + 1, f, 5, 2, "789344")
        else:
            fence(start, y + 12, end)
        a = x + side * (span - 10)
        shrub(a, y + 4)
        for _ in range(11):
            flower(a + R(-11, 11), y + R(-6, 1))
        if n in (1, 4, 8, 11, 16):
            # Slatted side returns stop at the rear corner of each cottage.
            a = x + side * span
            for f in range(y - 79, y + 10, 9):
                b(a - 3, f, 7, 11, bark)
                b(a - 2, f, 5, 8, "bb7544")
                b(a - 2, f, 5, 2, "f2bb70")
            reserve(a // 32, (y - 79) // 32, 1, 3)


def mill_roof(x, w, top, roof, bright):
    # Tall standing-seam roofs on the creek cottages.
    for j in range(67):
        z = w + 9 - (66 - j) // 7
        f = top - 66 + j
        b(x - z, f, z * 2, 1, ink)
        b(x - z + 2, f, 2 * z - 4, 1, roof)
        for u in range(-w + 6, w, 11):
            a = x + u + u * j // 600
            b(a, f, 2, 1, bright)
            p(a + 2, f, ink)
    b(x - w, top - 66, w * 2, 4, ink)
    b(x - w, top - 65, w * 2, 2, bright)
    for a in (x - 32, x + 32):
        window(a - 9, top - 36, 18, 22)
        b(a - 11, top - 37, 22, 3, cream)


def terrain():
    canvas(W, H, "#97b558")
    for _ in range(7000):
        x, y = R(0, W), R(0, H)
        e(x, y, R(6, 28), R(3, 10), C(["91b052", "91b252", "9eb957"]))
    for i in range(151000):
        x, y = R(0, W), R(0, H)
        b(x, y, R(1, 5), 1, C(["76994a", "b2c85b", "a6bc51", "baca5f", "658f49"]))
        if i % 6 == 0:
            l(x, y, x - 1, y - 2, "729148")
            l(x + 2, y, x + 3, y - 3, "bbce5f")
    neighborhood_shade()
    for y in range(1000, H):
        x = shore(y)
        if x < 0:
            continue
        for dx, c in [
            (13, "b2b960"),
            (8, "f1c675"),
            (5, "955643"),
            (2, "553a40"),
            (0, "ffecaa"),
            (-2, "85d4ac"),
            (-7, "43b6ad"),
            (-13, "258fa2"),
            (-22, "217793"),
            (-33, "235878"),
        ]:
            if x + dx > 0:
                b(0, y, x + dx, 1, c)
        for _ in range(max(0, x // 33)):
            a = R(0, x - 5)
            b(a, y, R(1, 10), 1, C(["378ca0", "529fa8", "1e597b", "63b6bb", "4292a6"]))
            if R(0, 22) == 0:
                b(a, y, 4, 1, cream)
                b(a + 2, y - 1, 1, 3, cream)
    for _ in range(150):
        y = R(1210, H)
        x = shore(y) - R(35, 121)
        e(x, y, 4, 2, "1c5365")
        e(x, y - 1, 3, 2, "569452")
        b(x - 2, y - 2, 4, 1, "9eb752")
        if R(0, 3) == 0:
            b(x - 1, y - 3, 3, 2, "ff9084")
            p(x, y - 4, cream)


# Walks are joined before shading so paths have continuous borders at forks.
def smooth_route(points):
    for _ in range(3):
        rounded = [points[0]]
        for (x, y), (u, v) in itertools.pairwise(points):
            rounded.extend(
                [((3 * x + u) / 4, (3 * y + v) / 4), ((x + 3 * u) / 4, (y + 3 * v) / 4)]
            )
        points = rounded + [points[-1]]
    return [(round(x), round(y)) for x, y in points]


def stroke(mask, points, radius):
    pen = ImageDraw.Draw(mask)
    pts = smooth_route(points)
    pen.line(pts, fill=255, width=radius * 2 + 1, joint="curve")
    for x, y in [pts[0], pts[-1]]:
        pen.ellipse((x - radius, y - radius, x + radius, y + radius), fill=255)


def lanes():
    routes = Image.new("L", (W, H))
    # The wharf walk bends past the cafe gardens. The upper trail follows the bluff.
    for width, points in [
        (11, [(528, 1470), (600, 1474), (695, 1470)]),
        (
            17,
            [
                (688, 1437),
                (688, 1462),
                (717, 1514),
                (730, 1560),
                (784, 1688),
                (843, 1690),
            ],
        ),
        (12, [(718, 1500), (775, 1498), (883, 1506), (910, 1460), (912, 1328)]),
        (
            10,
            [
                (266, 1130),
                (310, 1167),
                (484, 1150),
                (625, 1178),
                (870, 1150),
                (920, 1260),
                (926, 1328),
            ],
        ),
    ]:
        stroke(routes, points, width)
    for size, points in trails:
        stroke(routes, [center(*pt) for pt in points], size)
    # Connect each doorstep to the nearest lane due south, including the market sidewalk.
    for key, (x, y) in locations.items():
        if key not in facades or key == "cafe":
            continue
        a, f = center(x, y)
        if 29 <= x <= 90 and 36 <= y <= 38:
            end = 1294
        else:
            end = next(
                (h for h in range(f, min(f + 225, H)) if routes.getpixel((a, h))), None
            )
        if end is None:
            raise ValueError(f"Missing approach to {key}")
        stroke(
            routes,
            [(a, f - 20), (a, f + 14), (a + 5, end)],
            10 if key.startswith("house") else 13,
        )
    # Displace the edge in whole pixels. Keep its shadow, verge and pebble bands aligned.
    rect = routes.getbbox()
    left, top, right, bottom = rect
    left = max(0, left - 10)
    top = max(0, top - 10)
    right = min(W, right + 10)
    bottom = min(H, bottom + 10)
    rect = (left, top, right, bottom)
    region = routes.crop(rect)
    w, h = region.size
    rng = np.random.default_rng(107)

    def grain(span, amplitude):
        noise = rng.integers(0, 255, (h // span, w // span), dtype=np.uint8)
        field = Image.fromarray(noise).resize((w, h), Image.Resampling.BILINEAR)
        return (np.asarray(field, dtype=np.float32) - 127) * (amplitude / 127)

    def offsets():
        return np.rint(grain(28, 3) + grain(6, 1.6) + grain(2, 1)).astype(np.int16)

    yy, xx = np.ogrid[:h, :w]
    displaced = np.asarray(region)[
        (yy + offsets()).clip(0, h - 1), (xx + offsets()).clip(0, w - 1)
    ]
    mask = Image.fromarray(displaced)
    verge = mask.filter(ImageFilter.MaxFilter(9))
    im.paste("#acac52", rect, verge)
    im.paste("#b68c46", rect, mask.filter(ImageFilter.MaxFilter(5)))
    im.paste("#ae825a", rect, mask.filter(ImageFilter.MaxFilter(3)))
    im.paste("#c2976e", rect, mask)
    centerline = mask.filter(ImageFilter.MinFilter(7))
    im.paste("#d4ad83", rect, centerline)
    im.paste("#daba93", rect, centerline.filter(ImageFilter.MinFilter(7)))
    for surface, count, edge in [
        (displaced, 13, False),
        (np.asarray(verge) - displaced, 6, True),
    ]:
        fy, fx = np.nonzero(surface)
        for idx in rng.integers(0, len(fx), len(fx) // count):
            x = int(fx[idx]) + left
            y = int(fy[idx]) + top
            if edge and R(0, 2) == 0:
                l(x, y, x - 1, y - 2, "799341")
                l(x + 1, y, x + 2, y - 3, "c2cf62")
            elif R(0, 15) == 0:
                z = R(2, 4)
                b(x, y, z, 2, "bf8449")
                b(x, y, z - 1, 1, "e1c49d")
            else:
                b(x, y, R(1, 3), 1, C(["b48e67", "e2c89d", "dfc29b", "c5956b"]))
    routes.paste(verge, rect)
    return routes


def signpost(x, y, reverse=False):
    e(x + 2, y, 12, 3, "747140")
    b(x - 2, y - 34, 5, 35, ink)
    b(x - 1, y - 33, 3, 33, "ad6736")
    for z, delta in enumerate([-1, 1]):
        side = -delta if reverse else delta
        top = y - 32 + z * 10
        for j, color in enumerate([bark, "f5bd64"]):
            poly(
                [
                    (x - 12 * side, top + j),
                    (x + 11 * side, top + j),
                    (x + side * (17 - j * 2), top + 4),
                    (x + 11 * side, top + 8 - j),
                    (x - 12 * side, top + 8 - j),
                ],
                color,
            )
        l(x - 6 * side, top + 4, x + 9 * side, top + 4, bark)
        p(x + 8 * side, top + 3, bark)
        p(x + 8 * side, top + 5, bark)


def field_edge(x, y):
    for a in range(x, x + 204, 17):
        shrub(a, y, 12)
        for _ in range(4):
            flower(a + R(-8, 8), y + R(-9, 3))
    for a in [x, x + 205]:
        b(a, y - 14, 5, 18, bark)
        b(a, y - 16, 6, 3, "d9974d")


def pocket_garden(x, y):
    # A public noticeboard outside the post office.
    for a in [x - 24, x + 20]:
        b(a, y - 38, 6, 40, ink)
        b(a + 1, y - 36, 3, 37, "ae6542")
    b(x - 28, y - 42, 57, 31, ink)
    b(x - 26, y - 40, 53, 26, bark)
    for a in range(4):
        u = x - 23 + a * 12
        f = y - 38 + (a % 2) * 3
        b(u, f, 10, 14, C([cream, "f2ac61", "bdd6c4"]))
        p(u + 5, f, ink)
        for i in range(3):
            b(u + 2, f + 4 + i * 3, R(3, 6), 1, "8e6447")
    poly([(x - 35, y - 40), (x - 25, y - 49), (x + 26, y - 49), (x + 35, y - 40)], ink)
    b(x - 29, y - 45, 58, 4, "b24931")
    for a in [x - 32, x + 28]:
        shrub(a, y, 11)


def roadsides():
    # Crescent verge where the high street becomes the narrow wharf path.
    for rad, c in [
        (49, "94734f"),
        (47, "d2a579"),
        (30, "55424a"),
        (28, "f5ca94"),
        (24, "453f4b"),
        (21, "66606a"),
    ]:
        d.pieslice(
            (931 - rad, 1328 - rad, 931 + rad, 1328 + rad), 90, 270, fill="#" + c
        )
    b(931, 1309, 11, 39, "68616a")
    for x, y in [
        (909, 1260),
        (858, 1480),
        (1344, 1540),
        (1288, 968),
        (1417, 747),
        (541, 731),
        (2809, 984),
        (738, 1850),
        (1426, 2180),
        (2067, 1830),
    ]:
        signpost(x, y, x % 2 == 0)
    pocket_garden(1185, 1567)
    for x, y in [
        (2750, 1720),
        (217, 900),
        (2212, 1680),
        (1133, 881),
        (224, 489),
        (2023, 967),
        (796, 1724),
    ]:
        for j in range(4):
            shrub(x + j * 14, y + R(-5, 5), 10)
    field_edge(1745, 1756)
    for f in (1798, 1853):
        for a in (1765, 2000):
            woodpile(a, f)
    # Two quiet banks with reed beds, small rocks and wild flowers.
    for x in range(26, 2190, 23):
        if any(abs(x - center(i, 0)[0]) < 38 for i in (17, 45, 65)):
            continue
        y = stream_y(x)
        a = y + C([-1, 1]) * (38 + round(6 * math.sin(x / 46) + 7 * math.sin(x / 124)))
        if (x // 32, a // 32) in clear and route_mask.getpixel((x, a)):
            continue
        if R(0, 3) == 0:
            shrub(x, a, 10)
        for i in range(6):
            u = x + R(-12, 12)
            v = a + R(-5, 5)
            if R(0, 2):
                flower(u, v)
            else:
                l(u, v, u - 3, v - 7, "477346")
                l(u + 1, v, u + 2, v - 9, "7d943e")


def park():
    # Schoolyard court beside the depot. The west gate opens on the crosswalk.
    x, y = 2372, 1397
    b(x - 4, y - 4, 202, 130, "655451")
    b(x - 2, y - 2, 198, 126, "dca473")
    b(x, y, 194, 122, "43766b")
    b(x + 7, y + 7, 180, 108, "bd6546")
    for i in range(380):
        a = R(x + 8, x + 182)
        f = R(y + 10, y + 110)
        b(a, f, R(1, 4), 1, C(["c56c4a", "ac5940"]))
    for sign in [-1, 1]:
        cx = x + 97 + sign * 89
        for z in (47, 13):
            d.arc(
                (cx - z, y + 61 - z, cx + z, y + 61 + z),
                -90 if sign < 0 else 90,
                90 if sign < 0 else 270,
                fill="#ffdfab",
                width=2,
            )
        a = min(cx, cx - sign * 30)
        b(a, y + 46, 30, 31, "f4d09c")
        b(a + 2, y + 48, 26, 27, "466e66")
    d.ellipse((x + 79, y + 43, x + 115, y + 79), outline="#ffdfa8", width=2)
    b(x + 96, y + 7, 2, 108, "f4d09c")
    d.rectangle((x + 7, y + 7, x + 186, y + 114), outline="#ffdfa8", width=2)
    for sign in [-1, 1]:
        a = x + 97 + sign * 92
        b(a - 2, y + 42, 5, 26, ink)
        b(a - 1, y + 38, 3, 30, "c9b890")
        b(a - 4, y + 30, 10, 22, ink)
        b(a - 3, y + 31, 8, 19, cream)
        e(a - sign * 7, y + 45, 6, 4, bark)
        e(a - sign * 7, y + 44, 5, 3, "fa6637")
        e(a - sign * 7, y + 44, 3, 2, "704f41")
    e(x + 65, y + 83, 6, 3, "783f38")
    e(x + 65, y + 80, 5, 5, ink)
    e(x + 65, y + 80, 4, 4, "f89442")
    l(x + 63, y + 76, x + 66, y + 84, bark)
    fence(x - 6, y, x + 198)
    for j in [0, 1]:
        fence(x + 115 * j, y + 128, x + 82 + 115 * j)
    for a in range(2610, 2830, 47):
        shrub(a, 1403, 20)
        shrub(a + 18, 1412, 16)
    for a in (2618, 2752):
        table(a, 1470)
    for a in [2330, 2601, 2784]:
        lamp(a, 1513)
    clear.update((a, f) for a in range(73, 89) for f in range(43, 48))


def landing():
    # Moored skiffs and net crates at the end of the wharf.
    for a, f, c in [(340, 1572, "cd5b36"), (400, 1432, "31787c")]:
        e(a, f + 3, 32, 11, "183c5b")
        for inset, color in [(0, ink), (2, c), (4, "ffd987"), (5, "814636")]:
            e(a, f, 32 - inset, 11 - inset, color)
        for dx in [-12, 6]:
            b(a + dx, f - 6, 5, 13, "e69851")
        l(a - 18, f + 6, a + 14, f - 6, "eac583", 2)
        b(a + 13, f - 8, 7, 3, "ebbb74")
    for x, y in [(331, 1465), (348, 1465), (331, 1500)]:
        b(x - 7, y - 16, 16, 17, ink)
        b(x - 6, y - 15, 14, 15, "af653a")
        b(x - 6, y - 15, 14, 3, "f8bd68")
        for sig in [-1, 1]:
            l(x - 5, y - 6 + sig * 5, x + 6, y - 6 - sig * 5, "e19750", 2)
    for a in range(1100, 2180, 53):
        x = shore(a)
        if x < 10 or 1360 < a < 1550:
            continue
        for _ in range(9):
            u = x + R(-18, -6)
            f = a + R(0, 12)
            l(u, f, u - 1, f - 11, "305a40")
            l(u + 1, f, u + 3, f - 7, "89ad50")
            b(u - 2, f - 14, 2, 5, "924934")
            p(u - 2, f - 15, gold)


def plaza():
    x, y = center(45, 41)
    # Curb, apron and circular lane around the raised central island.
    for a, c in [
        (137, "8a684c"),
        (134, "f5cd8d"),
        (129, "b78867"),
        (126, "e4b781"),
        (107, ink),
        (105, "f1c597"),
        (102, "4f4548"),
        (99, "68616a"),
        (64, "453d42"),
        (61, cream),
        (58, "ad7a59"),
        (55, "e7b379"),
    ]:
        e(x, y, a, a - 5, c)
    for side in [-1, 1]:
        u = x + side * 120
        b(u - 24, y - 25, 49, 51, "524956")
        b(u - 24, y - 20, 49, 41, "67606a")
    for j in range(64):
        theta = j * math.pi / 32
        a = round(x + 117 * math.cos(theta))
        f = round(y + 112 * math.sin(theta))
        if abs(f - y) > 31:
            l(
                round(x + 107 * math.cos(theta)),
                round(y + 102 * math.sin(theta)),
                round(x + 126 * math.cos(theta)),
                round(y + 121 * math.sin(theta)),
                "af7c58",
            )
        if j % 3 == 1 and abs(f - y) > 50:
            d.arc(
                (x - 81, y - 76, x + 81, y + 76),
                j * 360 / 64,
                j * 360 / 64 + 7,
                fill="#e9bf77",
                width=2,
            )
    for j in range(600):
        dx = R(-95, 95)
        dy = R(-91, 91)
        if 65 < math.hypot(dx, dy) < 93:
            b(x + dx, y + dy, R(1, 3), 1, C(["716771", "5b555d"]))
    for s in [-1, 1]:
        for i in range(6):
            b(x - 10, y + s * (63 + i * 6), 21, 3, "e8ceab")
    for a in [x - 140, x + 140]:
        for i in range(7):
            b(a - 8, y - 19 + i * 6, 17, 3, "f2d6ab")


CROSSINGS = (29, 37, 61, 71, 81, 89)


def main_street():
    # The bus arrives from the east. Arcaded storefronts face a pedestrian square.
    y = 1328
    for start, end in [(902, 1360), (1550, W)]:
        for f in range(1202, 1280, 10):
            for x in range(start - (f // 10 % 2) * 9, end, 18):
                b(x, f, 18, 10, "ab7757")
                b(x, f, 17, 9, C(["d4a170", "d6a67b", "ce9468", "e2b383"]))
                b(x, f, 17, 1, "eec397")
                for _ in range(3):
                    p(x + R(1, 16), f + R(1, 8), "c6926a")
        for half, color in [
            (51, "95744e"),
            (49, "eac687"),
            (47, "b78a69"),
            (28, "55424a"),
            (26, "f5ca94"),
            (23, "483d48"),
            (20, "67606a"),
        ]:
            b(start, y - half, end - start, 2 * half + 1, color)
        for side in [-1, 1]:
            for x in range(start, end, 19):
                top = y - 47 if side < 0 else y + 30
                b(x, top, 18, 17, C(["dcae80", "d6a77a", "dfb389", "dfb583"]))
                b(x, top, 18, 1, "f5cb96")
                b(x, top, 1, 16, "edbd87")
                for _ in range(4):
                    p(x + R(1, 16), top + R(2, 14), "c48c68")
                b(x, y + side * 26, 1, 2, "875f52")
            b(start, y + side * 18, end - start, 1, "978081")
            for x in range(start + 83, end - 14, 151):
                f = y + side * 21
                b(x, f - 2, 13, 5, "342f40")
                for u in range(x, x + 13, 3):
                    b(u, f - 2, 1, 5, "877776")
        for _ in range((end - start) * 3):
            x = R(start, end - 1)
            f = y + R(-17, 17)
            b(x, f, R(1, 4), 1, C(["7e7075", "5b535f", "756970"]))
        for x in range(start + 21, end - 14, 32):
            b(x, y, 15, 2, "d7a359")
            b(x + 1, y, 10, 1, "f5c473")
        for tx in CROSSINGS:
            x = tx * 32 + 5
            if not start < x < end:
                continue
            b(x, y - 17, 23, 35, "675f69")
            for off in range(-16, 17, 6):
                b(x + 2, y + off, 18, 3, "e6ceaf")
                b(x + 2, y + off, 15, 1, "f3deba")
            for off in [-25, 24]:
                b(x, y + off, 22, 3, "e8b377")
        for x in [start, end - 9]:
            if x >= W - 10:
                continue
            b(x, y - 28, 8, 57, "97735c")
            for f in range(y - 28, y + 27, 7):
                b(x + 1, f, 6, 6, "ecc694")
    # Painted stop outside the depot.
    for a in range(2494, 2620, 16):
        b(a, 1354, 10, 2, "ffd05a")


trails = [
    (9, [(7, 35), (6, 31), (10, 28), (15, 29), (18, 31), (21, 34), (20, 36)]),
    (10, [(10, 15), (17, 15), (23, 16), (28, 16), (35, 18), (41, 17), (45, 16)]),
    (10, [(17, 15), (17, 23), (16, 29)]),
    (7, [(45, 16), (43, 14), (43, 12), (41, 11), (40, 9), (40, 7)]),
    (9, [(65, 13), (65, 22), (69, 24), (71, 32)]),
    (
        12,
        [
            (18, 31),
            (23, 31),
            (30, 29),
            (39, 30),
            (43, 29),
            (48, 30),
            (57, 31),
            (65, 30),
            (71, 32),
            (83, 32),
            (92, 29),
        ],
    ),
    (
        8,
        [
            (40, 38),
            (41, 32),
            (43, 28),
            (45, 24),
            (45, 19),
            (45, 16),
            (48, 11),
            (53, 8),
            (55, 9),
            (58, 9),
            (58, 10),
        ],
    ),
    (
        9,
        [
            (46, 19),
            (53, 19),
            (62, 17),
            (65, 13),
        ],
    ),
    (10, [(65, 19), (68, 17), (70, 14), (70, 12)]),
    (9, [(69, 24), (71, 21), (73, 17), (73, 14)]),
    (
        9,
        [
            (70, 12),
            (73, 14),
            (77, 13),
            (79, 15),
            (83, 15),
            (85, 11),
            (89, 13),
            (91, 11),
            (91, 8),
        ],
    ),
    (11, [(71, 32), (72, 37), (71, 43), (72, 49), (69, 57), (69, 59)]),
    (
        14,
        [
            (24, 53),
            (34, 52),
            (40, 49),
            (43, 49),
            (54, 53),
            (64, 51),
            (71, 50),
            (80, 48),
            (92, 49),
        ],
    ),
    (12, [(42, 42), (42, 50)]),
    (9, [(6, 9), (9, 6), (18, 5), (27, 6), (32, 8), (30, 13), (28, 16)]),
    (9, [(6, 9), (7, 15), (11, 15)]),
    # The road to the lake cottages passes the mouth of a private drive.
    (
        10,
        [
            (27, 46),
            (26, 52),
            (24, 53),
            (24, 60),
            (27, 65),
            (26, 72),
            (26, 78),
            (26, 82),
            (33, 83),
        ],
    ),
    (8, [(27, 65), (30, 67), (33, 69), (38, 69)]),
    (
        10,
        [
            (42, 49),
            (46, 55),
            (49, 60),
            (57, 61),
            (63, 60),
            (69, 59),
            (78, 59),
            (86, 60),
            (92, 57),
        ],
    ),
    (9, [(69, 59), (68, 65), (63, 69), (62, 74), (64, 79), (70, 80), (74, 78)]),
    (8, [(64, 79), (58, 82), (53, 82), (49, 81)]),
    (10, [(90, 41), (91, 49), (93, 56), (91, 65), (92, 71), (89, 76), (84, 76)]),
]
landmarks = {"pier", "town-square", "cemetery", "waterfall", "north-trail"}
facades = {
    key: (cafe() if key == "cafe" else house(key, i))
    for i, key in enumerate(locations)
    if key not in landmarks
}
canvas(80, 136)
pine(40, 126, 1.48, 0)
tree = im
canvas(32, 64)
lamp(16, 59)
lantern = im
terrain()
blocked = set()
clear = set()


def reserve(x, y, w, h):
    for a in range(x, x + w):
        for f in range(y, y + h):
            blocked.add((a, f))


for y in range(ROWS):
    for x in range(96):
        u, v = center(x, y)
        if u < shore(v):
            blocked.add((x, y))
water = blocked.copy()
route_mask = lanes()
for y in range(ROWS):
    for x in range(96):
        if route_mask.crop((x * 32, y * 32, x * 32 + 32, y * 32 + 32)).getbbox() or (
            27 <= x and 39 <= y <= 43
        ):
            clear.add((x, y))
clear.update((x, y) for x in range(9, 20) for y in range(46, 50))
clear.update(
    (x, y)
    for x in range(31, 46)
    for y in range(63, 72)
    if ((x - 38) / 7) ** 2 + ((y - 66) / 5) ** 2 < 1
)
clear.update((x, y) for x in range(49, 59) for y in range(65, 71))
clear.update((x, y) for x in range(38, 43) for y in range(5, 10))
for a in range(1040):
    x, y = R(1, 94), R(2, ROWS - 1)
    if 15 <= x <= 27 and 39 <= y <= 49:
        continue
    if (x, y) in clear or (x, y) in blocked:
        continue
    u, v = center(x, y)
    if a % 2:
        shrub(u, v, 13)
    for j in range(R(5, 17)):
        flower(u + R(-15, 15), v + R(-8, 8))
main_street()
creek()
orchard(874, 320, 3, 3)
vegetable_plot(1990, 1720)
vegetable_plot(1490, 2060)
orchard(2330, 1988, 4, 5)
park()
# Market square and fountain
X, Y = center(45, 41)
plaza()
for i, c in enumerate([bark, "ad765e", "ffe0a1", "5c6270", "258da1", "60c7bd"]):
    e(X, Y - i, 48 - i * 3, 41 - i * 3, c)
e(X, Y, 13, 9, deep)
b(X - 6, Y - 35, 13, 36, "da9767")
e(X, Y - 34, 22, 8, bark)
e(X, Y - 36, 22, 6, "ffda96")
e(X, Y - 37, 18, 4, "62d0ce")
for side in [-1, 1]:
    for i in range(20):
        b(X + side * (i + 4), Y - 42 - i + i * i // 8, 2, 4, "a4e5d1")
reserve(44, 40, 3, 3)
for x in range(10, 17):
    blocked.discard((x, 46))
    if x <= 12:
        blocked.discard((x, 47))
for x in range(320, 540, 6):
    y = 1457 + R(-1, 1)
    # Character feet sit at 92% of the tile. Allow room for the shadow below.
    height = (1543 if x < 417 else 1510) - y
    b(x, y, 6, height + 2, ink)
    b(x, y, 5, height - 1, C(["ac6040", "b87349", "c58351"]))
    b(x, y, 1, height - 1, "e8a564")
    b(x + 1, y, 4, 2, "ffc978")
    b(x + 2, y + 2, 1, R(6, 18), "94513a")
    for h in [y + 3, y + height - 4]:
        p(x + 1, h, ink)
for x in range(324, 535, 31):
    for y in [1458, 1542 if x < 417 else 1509]:
        b(x - 3, y - 7, 7, 12, ink)
        b(x - 2, y - 6, 4, 10, "88503c")
        b(x - 1, y - 6, 1, 10, "d18a4b")
        e(x, y - 7, 3, 2, ink)
        e(x, y - 7, 2, 1, "ffc57a")
landing()
for x, y in [(33, 39), (61, 39)]:
    table(*center(x, y))
for x in range(57, 62, 2):
    for y in range(6, 11, 2):
        a, f = center(x, y)
        e(a, f, 11, 6, "657b46")
        e(a, f - 15, 8, 9, "5b585a")
        b(a - 8, f - 15, 17, 15, "5b585a")
        e(a - 1, f - 16, 7, 8, "a8a593")
        b(a - 8, f - 15, 15, 14, "a8a593")
        b(a - 5, f - 13, 9, 2, "676469")
        b(a - 4, f - 9, 7, 1, "676469")
        blocked.add((x, y))
# Waterfall at the north trail
X, Y = center(70, 12)
for i in range(75):
    x = X + R(-117, 117)
    y = Y - R(66, 181)
    z = R(16, 33)
    for j, c in enumerate([ink, "494755", "667078", "839681"]):
        e(x, y - j * 4, z - j * 4, z - j * 5, c)
for j, c in enumerate(["504244", "c7b56a", "35868c", "41abb3", "58c3c1"]):
    e(X, Y - 56, 92 - j * 4, 46 - j * 4, c)
for i in range(68):
    x = X + i - 34
    b(x, Y - 212, 1, 150, C(["4ba9c0", "7edcd8", "9fe6db"]))
    b(x, Y - R(140, 210), 1, R(5, 56), "d7f2df")
for _ in range(68):
    e(X + R(-45, 45), Y - R(51, 70), R(2, 8), R(1, 4), C(["f6fff2", "c4eee7"]))
# Decorative details must not reshuffle trees elsewhere in town.
state = r.getstate()
falls_detail(X, Y)
r.setstate(state)
reserve(67, 6, 7, 6)
water.update((x, y) for x in range(68, 73) for y in range(9, 12))
# Frame each street from behind the houses. Staggered conifers fill the
# inaccessible back of the lot; walkable foreground trees use Phaser depth.
for key in facades:
    x, y = locations[key]
    if key in (
        "lighthouse",
        "mine",
        "observatory",
        "gatehouse",
        "post-office",
        "sheriff-office",
        "clinic",
    ):
        continue
    cx = x * 32 + 16
    for i in range(-3, 4):
        px = cx + i * 28 + R(-6, 6)
        py = y * 32 - R(105, 121)
        if key.startswith("house") or key == "inherited-house":
            if key == "inherited-house":
                continue
            py = y * 32 - R(88, 114)
        elif abs(px - cx) > 96:
            continue
        if (
            key
            in (
                "market",
                "bakery",
                "radio-station",
                "depot",
                "house-13",
                "house-14",
                "house-10",
                "house-11",
                "house-12",
            )
            and py - 72 < stream_y(min(px, 2220)) + 40
        ):
            continue
        if key != "cafe" and R(0, 5) == 0:
            continue
        pine(px, py, R(78, 114) / 100, C([0, 1, 2]))
    if key == "inherited-house":
        for height in (152, 125, 95):
            for dx in range(-168, 177, 26):
                px = cx + dx + R(-6, 6)
                py = y * 32 - height + R(-6, 5)
                pine(px, py, R(82, 122) / 100, C([0, 1, 2]))
        for side in [-1, 1]:
            for h in (70, 38, 19):
                pine(cx + side * R(112, 155), y * 32 - h, R(87, 121) / 100, C([0, 1]))
        reserve(x - 5, y - 5, 11, 4)
    if key == "cafe":
        for f in [1281, 1307, 1335, 1360]:
            for a in range(556, 911, 26):
                pine(a + R(-6, 6), f + R(-4, 4), R(80, 116) / 100, C([0, 1, 2]))
        for a, f in [
            (550, 1365),
            (583, 1381),
            (837, 1375),
            (881, 1401),
            (552, 1412),
            (596, 1420),
            (857, 1426),
        ]:
            pine(a, f, 1.12, C([0, 1, 2]))
        reserve(17, 39, 11, 5)
        reserve(17, 44, 2, 1)
        reserve(25, 44, 3, 1)
        fence(560, 1434, 621)
        fence(770, 1434, 892)
        for a in range(793, 903, 15):
            shrub(a, 1440)
        for a, f in [
            (568, 1439),
            (583, 1449),
            (798, 1438),
            (814, 1444),
            (640, 1439),
            (654, 1440),
            (772, 1447),
            (532, 1510),
            (552, 1517),
            (570, 1522),
            (669, 1547),
            (812, 1543),
        ]:
            shrub(a, f)
            for _ in range(11):
                flower(a + R(-10, 10), f + R(-6, 4))
        wharf_terrace()
        for a, f in [(764, 1472), (627, 1529)]:
            table(a, f)

    elif key != "inherited-house" and y != 38:
        for sign in [-1, 1]:
            for i in range(3):
                a = cx + sign * R(58, 94)
                f = y * 32 + R(20, 39)
                if (a // 32, f // 32) in blocked:
                    continue
                shrub(a, f, R(8, 14))
                for _ in range(6):
                    flower(a + R(-9, 9), f + R(-7, 1))
for key, sprite in facades.items():
    x, y = locations[key]
    a, f = center(x, y)
    home = key.startswith("house") or key == "inherited-house"
    reserve(
        x - (2 if home else 3),
        y - 4 if home else y - 5,
        5 if home else 7,
        4 if home else 5,
    )
    for ix in range(x - 3, x + 4):
        for iy in range(y - 6, y + 2):
            clear.add((ix, iy))
    if home:
        for offset in [-3, -2, -1, 1, 2, 3]:
            blocked.add((x + offset, y))
        yard(key, a, f)
        lot_boundary(key, a, f)
for a, f in [(604, 1455), (739, 1481), (548, 1545)]:
    lamp(a, f)
street_details()
roadsides()
north_woods()
for x, y in locations.values():
    assert (x, y) not in blocked, (x, y)
    clear.add((x, y))
trees = []
for y in range(ROWS):
    for x in range(96):
        if (x, y) in blocked or (x, y) in clear:
            continue
        forest = x < 3 or x > 93 or y < 6 or y < 22 and x < 39 or y > 67 and x < 32
        ridge = (
            (x >= 72 and 16 <= y <= 22)
            or (37 <= x <= 50 and y <= 14)
            or (85 <= x and y <= 9)
        )
        if r.random() > (
            0.65
            if ridge
            or (
                y >= 55
                and (
                    y >= 83
                    or 42 <= x <= 46
                    or 71 <= y <= 73
                    or 30 <= x <= 34
                    and y <= 64
                    or x >= 81
                    and y >= 79
                )
            )
            else 0.39
            if forest
            else 0.22
        ):
            continue
        if 9 <= x <= 18 and 46 <= y <= 52:
            continue
        if any(
            (x + dx, y - dy) in locations.values()
            for dx in [-1, 0, 1]
            for dy in range(5)
        ):
            continue
        if 27 <= x and 37 <= y <= 46:
            continue
        if any((x, y - dy) in clear for dy in range(2)):
            continue
        if any(
            route_mask.getpixel(center(x, y - dy)) for dy in range(2, min(y + 1, 4))
        ):
            continue
        blocked.add((x, y))
        trees.append(
            {
                "id": 200 + len(trees),
                "name": "pine",
                "type": "tree",
                "x": x * 32 - 16,
                "y": y * 32 - 32,
                "width": 64,
                "height": 64,
                "properties": [{"name": "variant", "type": "int", "value": R(0, 5)}],
            }
        )


# Preserve sightlines across the plaza, waterfront and cemetery.
for obj in trees.copy():
    tx = (obj["x"] + 16) // 32
    ty = (obj["y"] + 32) // 32
    if (
        (40 <= tx <= 50 and 37 <= ty <= 48)
        or (15 <= tx <= 27 and 37 <= ty <= 51)
        or (56 <= tx <= 62 and 6 <= ty <= 12)
        or (32 <= tx <= 43 and 56 <= ty <= 67)
    ):
        trees.remove(obj)
        blocked.remove((tx, ty))


def prop(key, val):
    return {"name": key, "type": "string", "value": str(val)}


def layer(id, name, data):
    return {
        "id": id,
        "name": name,
        "type": "tilelayer",
        "width": 96,
        "height": ROWS,
        "x": 0,
        "y": 0,
        "opacity": 1,
        "visible": name not in ("collision", "footpaths", "water"),
        "data": data,
    }


def objects(id, name, items):
    return {
        "id": id,
        "name": name,
        "type": "objectgroup",
        "opacity": 1,
        "visible": True,
        "objects": items,
    }


cast_shadows()
for key, sprite in facades.items():
    x, y = locations[key]
    im.alpha_composite(
        sprite,
        (x * 32 + 16 - (94 if key == "cafe" else 128), y * 32 - sprite.height + 3),
    )
im = overcast(im)
tree = overcast(tree)
forest_light()
roadside_water()
atlas = Image.new("RGBA", (W, H + 32))
atlas.paste(im)
ground = list(range(1, AREA + 1))
decor = [0] * AREA
overhead = [0] * AREA
collision = [int((i % 96, i // 96) in blocked) for i in range(AREA)]
for x, y in [
    (36, 66),
    (40, 66),
    (42, 38),
    (48, 38),
    (42, 44),
    (48, 44),
    (30, 40),
    (38, 40),
    (57, 40),
    (70, 40),
    (83, 40),
    (34, 52),
    (64, 51),
    (49, 60),
    (58, 61),
    (80, 59),
    (31, 30),
    (58, 31),
]:
    decor[y * 96 + x] = AREA + 3
    overhead[(y - 1) * 96 + x] = AREA + 4
    im.alpha_composite(lantern, (x * 32, y * 32 - 32))
atlas.paste(lantern.crop((0, 32, 32, 64)), (64, H))
atlas.paste(lantern.crop((0, 0, 32, 32)), (96, H))
for n in [0, 1]:
    tile = im.crop((64, 1440, 96, 1472))
    if n:
        tile = ImageOps.mirror(tile)
    atlas.paste(tile, (n * 32, H))
for y in range(39, ROWS):
    for x in range(9):
        if x * 32 < shore(y * 32) - 100 and R(0, 2) == 0:
            ground[y * 96 + x] = AREA + 1 + R(0, 1)
for fx, fy in [
    (545, 1687),
    (575, 1702),
    (614, 1695),
    (836, 1628),
    (964, 1597),
    (869, 1612),
    (1060, 2199),
    (1375, 2218),
]:
    tx, ty = fx // 32, fy // 32
    if (tx, ty) not in blocked and not route_mask.getpixel((fx, fy)):
        trees.append(
            {
                "id": max(o["id"] for o in trees) + 1,
                "name": "pine",
                "type": "tree",
                "x": fx - 32,
                "y": fy - 60,
                "width": 64,
                "height": 64,
                "properties": [{"name": "variant", "type": "int", "value": 1}],
            }
        )
        collision[ty * 96 + tx] = 1


def connected_tiles(layer):
    sx, sy = locations["inherited-house"]
    if not layer[sy * 96 + sx]:
        raise ValueError("Inherited house has no approach")
    frontier = [(sx, sy)]
    seen = [0] * len(layer)
    seen[sy * 96 + sx] = 1
    for x, y in frontier:
        for a, f in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            i = f * 96 + a
            if 0 <= a < 96 and 0 <= f < ROWS and layer[i] and not seen[i]:
                seen[i] = 1
                frontier.append((a, f))
    return seen


# Restored saves and roaming targets must never land in isolated forest pockets.
reachable = connected_tiles([1 - v for v in collision])
collision = [1 - v for v in reachable]
trees.sort(key=lambda obj: obj["y"])
for obj in trees:
    variant = obj["properties"][0]["value"]
    scale = 0.92 + (variant % 3) * 0.06
    t = ImageOps.mirror(tree) if variant % 2 else tree
    t = t.resize((round(80 * scale), round(136 * scale)), Image.Resampling.NEAREST)
    im.alpha_composite(t, (obj["x"] + 32 - t.width // 2, obj["y"] + 64 - t.height))
im.convert("RGB").save(assets / "town-preview.png")
atlas.save(assets / "town-atlas.png")
tree.save(assets / "tree.png")
# Prefer connected paths and crosswalks. Keep rough ground walkable for shortcuts.
preferred = []
coverage = route_mask.resize((96, ROWS), Image.Resampling.BOX)
for y in range(ROWS):
    for x in range(96):
        lane = coverage.getpixel((x, y)) > 26
        if 28 <= x and 38 <= y <= 42:
            lane = y in [38, 39, 40, 42] or x in CROSSINGS
        if 41 <= x <= 49 and 37 <= y <= 45:
            lane = True
        if (x, y) in water:
            lane = True
        preferred.append(int(lane and not collision[y * 96 + x]))
# Slivers of gravel clipped by a fence or a bank are not separate routes.
preferred = connected_tiles(preferred)
tiled = {
    "type": "map",
    "orientation": "orthogonal",
    "renderorder": "right-down",
    "width": 96,
    "height": ROWS,
    "tilewidth": 32,
    "tileheight": 32,
    "infinite": False,
    "version": "1.10",
    "tiledversion": "1.10.2",
    "nextlayerid": 9,
    "nextobjectid": max(obj["id"] for obj in trees) + 1,
    "properties": [
        prop("waterTiles", f"{AREA + 1},{AREA + 2}"),
        prop("lampTile", AREA + 3),
        prop("overheadLayer", "overhead"),
    ],
    "tilesets": [
        {
            "firstgid": 1,
            "name": "town",
            "image": "town-atlas.png",
            "imagewidth": W,
            "imageheight": H + 32,
            "tilewidth": 32,
            "tileheight": 32,
            "tilecount": AREA + 96,
            "columns": 96,
            "margin": 0,
            "spacing": 0,
        }
    ],
    "layers": [
        layer(1, "ground", ground),
        layer(2, "decor", decor),
        layer(3, "collision", collision),
        objects(4, "places", places),
        layer(5, "overhead", overhead),
        objects(6, "trees", trees),
        layer(7, "footpaths", preferred),
        layer(8, "water", [int((i % 96, i // 96) in water) for i in range(AREA)]),
    ],
}


def human(x, y, coat, light, hair, skin, shade, style, direction, stride):

    for a in [-5, 1]:
        step = stride * (1 if a > 0 else -1)
        lift = 2 if step == 1 else 0
        b(x + a + step, y - 9, 5, 10 - lift, ink)
        b(x + a + step + 1, y - 8, 3, 6 - lift, "384359")
        b(x + a + step + 1, y - 1 - lift, 3, 1, "90523a")
    b(x - 7, y - 16, 15, 10, ink)
    b(x - 6, y - 16, 13, 8, coat)
    b(x - 5, y - 16, 8, 6, light)
    for a in [-8, 6]:
        a += stride if a < 0 else -stride
        b(x + a, y - 15, 4, 9, ink)
        b(x + a + 1, y - 14, 2, 5, coat)
        b(x + a + 1, y - 9, 2, 2, skin)
    if style == 1:
        b(x - 4, y - 14, 9, 7, cream)
        b(x - 3, y - 12, 7, 3, "e69659")
    e(x, y - 22, 8, 8, ink)
    e(x, y - 22, 7, 7, hair)
    b(x - 5, y - 24, 11, 9, shade)
    b(x - 5, y - 24, 10, 7, skin)
    if direction in (1, 2):
        b(x - 6, y - 24, 7, 9, hair)
        b(x - 2, y - 20, 3, 3, shade)
        b(x + 6, y - 20, 2, 3, skin)
    if direction == 3:
        e(x, y - 22, 7, 7, hair)
        b(x - 4, y - 16, 9, 5, coat)
        if style == 2:
            b(x - 7, y - 27, 15, 4, "ed8535")
        if style == 3:
            e(x, y - 26, 5, 5, ink)
        return
    for a in [-3, 3] if direction == 0 else [4]:
        b(x + a, y - 21, 1, 3, ink)
    p(x + (4 if direction else 0), y - 17, shade)
    b(x - 6, y - 25, 13, 3, hair)
    b(x - 6, y - 23, 3, 3, hair)
    if style == 1:
        for a, f in [(-6, -26), (-2, -29), (3, -28), (6, -26), (-7, -22), (7, -22)]:
            e(x + a, y + f, 3, 3, hair)
        b(x - 6, y - 27, 13, 2, "ef6340")
        b(x + 4, y - 29, 4, 4, "ff9351")
        p(x - 6, y - 18, gold)
    if style == 2:
        b(x - 8, y - 27, 17, 4, ink)
        b(x - 7, y - 26, 15, 3, "ed8535")
        b(x - 5, y - 31, 11, 5, "dd5928")
        b(x - 4, y - 30, 7, 2, "ffaf35")
        b(x - 4, y - 16, 9, 2, hair)
    if style == 3:
        e(x + (-5 if direction else 5), y - 27, 4, 4, hair)
        b(x - 5, y - 21, 11, 1, ink)
        b(x - 4, y - 19, 3, 1, ink)
        b(x + 2, y - 19, 3, 1, ink)
        b(x - 4, y - 15, 9, 2, "ff9e57")


palettes = [
    ("52426f", "925473", "4c2c34", "ffcb89", "d0724c", 3),
    ("284359", "406579", "714137", "ffc47f", "ce7347", 2),
    ("9d5141", "ef9055", "913b26", "fdc685", "c66953", 0),
    ("9a3531", "e05135", "392431", "b96847", "824232", 1),
    ("44635d", "629875", "332939", "ae6347", "7e382f", 3),
    ("94403b", "c34e46", "bdb699", "edaf7b", "b3714a", 2),
    ("343e64", "4a637a", "262334", "a85a45", "743335", 0),
    ("346461", "499285", "632e2e", "ffba7b", "c56444", 0),
]
preview = Image.new("RGB", (8 * 32, 4 * 40), "#293747")
for index, pal in enumerate(palettes):
    sheet = Image.new("RGBA", (96, 128))
    for direction in range(4):
        for frame, step in enumerate([0, 1, 0, -1]):
            canvas(24, 32)
            human(12, 31, *pal, direction, step)
            if direction == 1:
                im = ImageOps.mirror(im)
            sheet.paste(im, (frame * 24, direction * 32))
            if frame == 0:
                preview.paste(im, (index * 32 + 4, direction * 40 + 4), im)
    sheet.save(assets / "characters" / f"char-{index}.png")
preview.resize((768, 480), Image.Resampling.NEAREST).save(assets / "preview.png")
print(json.dumps(tiled, separators=(",", ":")))
