# WEIGUANG

![WEIGUANG 灰色绒毛猫图标](win/icons/icon.png)

WEIGUANG 是一个 Windows 桌宠。猫猫会跟着键盘敲字，也会看向鼠标并用爪子操作桌上的小鼠标。

- 键盘包含独立的数字小键盘。键盘和鼠标同时使用时，猫优先看鼠标，并在需要跨得较远时用右后脚按键。
- 左键按住猫的脖子或尾巴可以把它提起来。松开后，猫会跑回桌前。
- 右键长按猫猫会打开换肤轮盘。指向喜欢的皮肤并松开右键即可切换。皮肤也可以从右键菜单的「外观 → 皮肤」选择。
- 把文件拖到猫猫身上时会显示文件缩略图。松开后猫会把文件吃掉并送进回收站，拖到键盘或按 Esc 取消则会保留文件。

## 下载 Windows 安装包

在发布页的 Assets 中下载以 `_x64-setup.exe` 结尾的安装包，双击运行即可安装。安装包已预编译，安装时按 Windows 提示确认管理员权限。[下载最新 Windows x64 安装包](https://github.com/lllllllllyx/WEIGUANG/releases/latest)

## 在 Windows 上构建

需要 Node.js 和 npm、Rust MSVC 工具链、Visual Studio 的 C++ 桌面开发工具及 Windows SDK。运行时使用 Microsoft Edge WebView2。

```powershell
cd win
npm ci
npm run dist -- --ci -- --locked
```

应用程序位于 `win/target/release/WEIGUANG.exe`，NSIS 安装包位于 `win/target/release/bundle/nsis/`。

## 来源和许可

WEIGUANG 是基于 [ElloboDK/KeyCat v1.1.3](https://github.com/ElloboDK/KeyCat)（提交 `c4cebc5c14577636add81f5871833ae9c3d19070`）的 Windows 修改版。原项目版权归 ElloboDK（Copyright © 2026 ElloboDK）。

本修改版在 2026-11-26 至 2026-11-30 增加和调整了数字小键盘、猫的键鼠联动、提起与回桌互动、灰色绒毛皮肤、换肤轮盘、文件拖放喂食，以及名称、应用图标和 Windows 应用标识。

本项目按 [GNU GPL v3.0](LICENSE) 发布。随源码提供的 three.js 按 [MIT 许可证](web/THREE_LICENSE) 使用。
