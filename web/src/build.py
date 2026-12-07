#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 data/*.csv + data/学校参数.json + src/* + vendor/three.js 打包成单个 HTML。
用法：  python3 src/build.py
输出：  校园3D.html（双击即可打开，无需联网、无需服务器）
"""
import base64
import csv
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
SRC = ROOT / "src"
VENDOR = ROOT / "vendor"
EMBLEM = ROOT / "assets" / "aufe-emblem.png"
OUT = ROOT / "校园3D.html"

CAMPUS_MAP = {"西校区": "west", "东校区": "east"}


def read_buildings():
    path = DATA / "建筑表.csv"
    if not path.exists():
        sys.exit("缺少文件：%s" % path)
    rows = []
    with path.open(encoding="utf-8-sig", newline="") as f:
        for i, r in enumerate(csv.DictReader(f), start=2):
            enabled = (r.get("启用") or "是").strip()
            if enabled not in ("是", "1", "true", "True", "Y", "y"):
                continue
            campus_cn = (r.get("校区") or "").strip()
            campus = CAMPUS_MAP.get(campus_cn)
            if campus is None:
                print("  [跳过] 第 %d 行校区无法识别: %r" % (i, campus_cn))
                continue
            tags = [t.strip() for t in (r.get("标签") or "").split(";") if t.strip()]
            rows.append({
                "campus": campus,
                "id": (r.get("编号") or "B%03d" % i).strip(),
                "name": (r.get("名称") or "未命名").strip(),
                "cat": (r.get("类别") or "其他").strip(),
                "x": float(r.get("中心X") or 0),
                "z": float(r.get("中心Z") or 0),
                "w": float(r.get("面宽") or 10),
                "d": float(r.get("进深") or 10),
                "floors": int(float(r.get("层数") or 0)),
                "h": float(r.get("高度") or 0),
                "rot": float(r.get("旋转") or 0),
                "color": (r.get("主色") or "#e8e2d5").strip(),
                "accent": (r.get("点缀色") or "#b6503c").strip(),
                "desc": (r.get("简介") or "").strip(),
                "tags": tags,
            })
    return rows


def build_data_js():
    school = json.loads((DATA / "学校参数.json").read_text(encoding="utf-8"))
    buildings = read_buildings()
    detail_path = DATA / "建筑细部.json"
    if detail_path.exists():
        detail = json.loads(detail_path.read_text(encoding="utf-8"))
        for b in buildings:
            if b["id"] in detail:
                b["detail"] = detail[b["id"]]
    payload = {"school": school, "buildings": buildings}
    return "window.CAMPUS_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"


def js_safe(text):
    # 内联进 <script> 时，避免提前闭合标签
    return text.replace("</script", "<\\/script")


def main():
    template = (SRC / "template.html").read_text(encoding="utf-8")
    css = (SRC / "style.css").read_text(encoding="utf-8")
    parts = sorted(SRC.glob("app.*.js"))
    if not parts:
        sys.exit("缺少 src/app.*.js")
    app = "\n".join(p.read_text(encoding="utf-8") for p in parts)
    three = (VENDOR / "three.min.js").read_text(encoding="utf-8")
    orbit = (VENDOR / "OrbitControls.js").read_text(encoding="utf-8")
    data_js = build_data_js()
    emblem = "data:image/png;base64," + base64.b64encode(EMBLEM.read_bytes()).decode("ascii")

    html = template
    html = html.replace("/*__CSS__*/", css)
    html = html.replace("/*__EMBLEM__*/", emblem)
    html = html.replace("/*__VENDOR_THREE__*/", js_safe(three))
    html = html.replace("/*__VENDOR_ORBIT__*/", js_safe(orbit))
    html = html.replace("/*__DATA__*/", js_safe(data_js))
    html = html.replace("/*__APP__*/", js_safe(app))
    OUT.write_text(html, encoding="utf-8")

    payload = json.loads(data_js.split("=", 1)[1].rstrip(";\n"))
    nb = len(payload["buildings"])
    by = {}
    for b in payload["buildings"]:
        by[b["campus"]] = by.get(b["campus"], 0) + 1
    print("已生成：%s" % OUT)
    print("  文件大小：%.2f MB" % (OUT.stat().st_size / 1024 / 1024))
    print("  建筑/场地共 %d 条：%s" % (nb, by))


if __name__ == "__main__":
    main()
