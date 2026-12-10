# 安徽财经大学校园 3D 导览

面向安徽财经大学龙湖东、西校区的非官方校园导览。可以浏览 3D 校园、按楼名查找地点，并从手动选择的起点规划校内步行路线。

**在线访问**：<https://mayflower0829-afk.github.io/aufe-campus-3d/> —— 无需下载，浏览器直接打开（首次加载约 1 MB）。

| 版本 | 快速开始 |
| --- | --- |
| 在线网页 | 直接打开上方链接即可，电脑与手机浏览器均可使用。 |
| 离线网页 | [下载 校园3D.html](web/校园3D.html?raw=true)，用浏览器打开。手机和电脑均可使用，运行时无需网络。 |
| 微信小程序 | 克隆或下载此仓库，用微信开发者工具导入 [wechat/](wechat/)。详细步骤见[小程序说明](wechat/README.md)。 |

## 构建离线网页

需要 Python 3。源文件、校园数据和依赖都已随仓库提供。

```sh
cd web
python3 src/check_layout.py
python3 src/build.py
```

构建会生成 `web/校园3D.html`。建筑清单、细部参数以及校内道路分别维护在 [web/data/](web/data/)，浏览器源代码在 [web/src/](web/src/)。

## 同步小程序

从仓库根目录同步地图数据，重新打包小程序里提供下载的离线网页。

```sh
python3 wechat/tools/sync.py web --data-only
python3 wechat/tools/pack_web.py web/校园3D.html wechat/miniprogram/pages/web-download/web-archive.js
```

小程序的渲染、交互和路线实现维护在 `wechat/miniprogram/`。

## 数据与许可

建筑轮廓、景观、部分小路和入口是根据现有参考资料重建的近似位置。路线仅供校内步行参考，现场开放情况以学校为准。

项目原创代码和建模数据采用 [MIT 许可](LICENSE)。Three.js 及 OrbitControls 保留[第三方 MIT 许可](web/vendor/THREE-LICENSE.txt)。当前公开构建使用通用 3D 图标。
