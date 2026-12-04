#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""坐标表自检：检查建筑/场地是否重叠、是否越界。
用法：python3 src/check_layout.py
"""
import csv
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
FLAT = {"田径场", "篮球场", "排球场", "网球场", "广场", "湖"}


def rect(b):
    w, d = b["w"], b["d"]
    if abs(b["rot"]) % 180 == 90:
        w, d = d, w
    return (b["x"] - w / 2, b["z"] - d / 2, b["x"] + w / 2, b["z"] + d / 2)


def overlap(a, b, pad=0.0):
    ax1, az1, ax2, az2 = rect(a)
    bx1, bz1, bx2, bz2 = rect(b)
    ax1 -= pad; az1 -= pad; ax2 += pad; az2 += pad
    return not (ax2 <= bx1 or bx2 <= ax1 or az2 <= bz1 or bz2 <= az1)


def main():
    school = json.loads((ROOT / "data/学校参数.json").read_text(encoding="utf-8"))
    sizes = {c["id"]: c["size"] for c in school["campuses"]}
    cmap = {"西校区": "west", "东校区": "east"}
    rows = []
    with (ROOT / "data/建筑表.csv").open(encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            if (r.get("启用") or "是") not in ("是", "1", "true", "True"):
                continue
            b = dict(id=r["编号"], name=r["名称"], cat=r["类别"], campus=cmap[r["校区"]],
                     x=float(r["中心X"]), z=float(r["中心Z"]), w=float(r["面宽"]), d=float(r["进深"]),
                     rot=float(r["旋转"] or 0))
            rows.append(b)

    problems = 0
    for cid, size in sizes.items():
        bs = [b for b in rows if b["campus"] == cid]
        hw, hd = size[0] / 2, size[1] / 2
        for b in bs:
            x1, z1, x2, z2 = rect(b)
            if x1 < -hw - 0.1 or x2 > hw + 0.1 or z1 < -hd - 0.1 or z2 > hd + 0.1:
                print("[越界] %s %s (%.0f,%.0f) 尺寸 %.0fx%.0f" % (cid, b["name"], b["x"], b["z"], b["w"], b["d"]))
                problems += 1
        for i in range(len(bs)):
            for j in range(i + 1, len(bs)):
                a, b = bs[i], bs[j]
                if a["cat"] in FLAT or b["cat"] in FLAT:
                    continue  # 场地类允许与道路/广场视觉重叠，只查建筑之间
                if overlap(a, b, pad=0.5):
                    print("[重叠] %s: %s  <->  %s" % (cid, a["name"], b["name"]))
                    problems += 1
    print("检查完成：%d 条记录，%d 个问题" % (len(rows), problems))
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
