<h1><img src="assets/icon.svg" width="36" height="36" alt="TubeCue icon" align="absmiddle"> TubeCue</h1>

**简体中文** · [English](README.en.md) · [日本語](README.ja.md)

[![GitHub 版本](https://img.shields.io/github/v/release/Serendipity404/TubeCue)](https://github.com/Serendipity404/TubeCue/releases/latest) [![CI](https://github.com/Serendipity404/TubeCue/actions/workflows/ci.yml/badge.svg)](https://github.com/Serendipity404/TubeCue/actions/workflows/ci.yml) [![许可证](https://img.shields.io/badge/license-ISC-blue)](LICENSE)

一款适用于 YouTube 桌面站和移动站的用户脚本。看外语视频时可以对照双语字幕，听不清的地方可以搜索原文、点击跳转，再用区间循环反复听。

**[从 Greasy Fork 安装](https://greasyfork.org/zh-CN/scripts/609294)** · [从 GitHub 下载脚本](https://github.com/Serendipity404/TubeCue/releases/latest/download/enhancer-for-youtube.user.js) · [更新记录](https://github.com/Serendipity404/TubeCue/releases)

## 快速开始

**已安装旧版？** 在脚本管理器中对原有脚本检查更新。改名后直接重新安装可能产生两个条目。

1. 在浏览器中安装 [Violentmonkey](https://violentmonkey.github.io/get-it/)。已有用户脚本管理器可直接进入下一步。
2. 打开 [Greasy Fork 脚本页](https://greasyfork.org/zh-CN/scripts/609294)，点击「安装此脚本」，在管理器中确认安装。
3. 刷新 YouTube 视频页，点击播放器工具栏的齿轮。隐藏工具栏后，也能从脚本管理器菜单打开「TubeCue 设置」。

界面默认跟随 YouTube 的显示语言，未匹配时使用简体中文。可在设置面板顶部切换 **English、简体中文、繁體中文、日本語**，或选择「跟随 YouTube」恢复自动识别。界面语言不影响字幕首选语言和翻译目标。

**字幕增强和评论弹幕默认关闭**，可在「个性化」中分别开启。已在桌面 Chrome 和 Firefox Android 上测试，详见 [Android 测试记录](FIREFOX-ANDROID.md)。

## 用双语字幕看视频

进入 **设置 → 个性化 → 字幕**，打开「启用字幕增强」。例如，观看英语演讲时，将首选语言设为英语、翻译目标设为简体中文，再打开「双语字幕」。

<p align="center"><img src=".github/assets/subtitles.png" width="720" alt="字幕设置面板，展示英中双行预览、四种预设、边距、对齐和最大宽度"></p>

| 想做什么 | 操作 |
| --- | --- |
| 调整字幕外观 | 展开「原文样式」和「译文样式」，分别设置字体、颜色、背景、描边、阴影和间距。可实时预览，或从四种预设开始。 |
| 移动字幕 | 选择「自定义」显示，调整顶部或底部位置、边距、对齐和最大宽度。双语、自动翻译、外挂字幕或非零偏移会自动使用自定义显示。 |
| 找到某句话 | 点击「读取字幕」，搜索后点击对应行跳转。可以单独使用列表和下载功能，无需开启字幕增强。 |
| 修正不同步 | 每次提前或延后 0.1 秒，也可以输入毫秒数。正值表示延后，点击「归零」恢复。 |
| 加载本地字幕 | 将 UTF-8 编码的 SRT 或 WebVTT 文件作为原文或译文。每个文件最多 5 MB、30,000 条，仅在本地处理，切换视频后清除文件和偏移。 |
| 下载字幕 | 选择原文、译文或双语，导出 SRT 或 TXT。搜索不会裁剪导出内容。SRT 默认保留原时间，可选择应用偏移。 |

**加载字幕**　点播视频开启双语或自动翻译后，TubeCue 会在加载时隐藏原生逐字字幕。第一段就绪前可能短暂空白。原文先到就先整段显示，译文到达后，双语模式会补上译文，仅译文模式会换成译文。译文先到时会直接显示。

**字幕来源与限制**　优先使用视频已有的字幕轨道，其次尝试 YouTube 自动翻译。读取空响应时，脚本会临时让播放器加载对应轨道。没有译文时保留原文，均不可用时恢复原生 CC。直播可用即时 CC 或本地字幕。系统全屏无法叠加时回退到原生 CC。

## 更多功能

| 功能 | 用法 |
| --- | --- |
| 播放与音量 | 设置默认倍速、音量和步长，循环整段视频或指定起止点。手动调整音量后，当前视频沿用你的选择。 |
| 画质与格式 | 分别为普通视频、播放列表、嵌入、弹出和全屏设置画质。选择 1080p 时优先使用当前账号可播放的 1080p Premium（增强码率），否则使用普通 1080p 或视频支持的较低画质。编码和帧率限制需刷新生效，可能减少可选分辨率。 |
| 评论弹幕 | 普通视频循环显示最多 100 条主评论，直播显示新聊天。可调字号、透明度、速度、密度和区域。普通评论与播放时间无关。 |
| 小窗与导航 | 滚动时自动浮出可拖动的小窗，或在独立窗口继续播放。可让视频链接在新标签页打开并切换过去。 |
| 外观与工具栏 | 调整按钮顺序和位置，选择深色或自定义主题，添加 CSS，隐藏不需要的页面元素。 |
| 设置与备份 | 自定义快捷键，跨标签同步偏好，导入或导出 JSON。字幕正文、本地字幕文件、搜索内容和时间偏移不写入备份。 |

### 默认快捷键

| 操作 | 快捷键 |
| --- | --- |
| 加速 / 减速 | `Alt + ↑` / `Alt + ↓`，或 `Ctrl + 滚轮`，默认步长 0.02× |
| 恢复设定的默认倍速 | `Ctrl + 点击视频` |
| 恢复 1× | `Alt + 0` 或 `Ctrl + Shift + 点击视频` |
| 截图 / 切换影院模式 | `Alt + S` / `Alt + C` |

## 常见问题

- **字幕列表为空？** 确认视频有 CC，等广告结束后点击「重新读取」。仍无可读时间轴时可加载本地字幕。
- **想恢复原生字幕？** 关闭双语和自动翻译、移除本地文件、归零偏移并选择「原生」，或直接关闭字幕增强。
- **播放器出现重复操作？** 暂停修改同一功能的其他脚本或扩展，刷新后重试。可在「备份与诊断」中刷新诊断信息。

## 本地开发

使用 Node.js 24 LTS（24.15.0 或更新的 24.x 版本）。普通安装可直接使用上方链接。

```sh
npm ci
npm test
npm run build
```

`npm run dev` 启动开发服务。构建会先执行类型检查，生成 `dist/enhancer-for-youtube.user.js`。运行 `npm exec vite preview -- --host 127.0.0.1 --port 4173 --strictPort` 后，可在本机浏览器[安装本地构建](http://127.0.0.1:4173/enhancer-for-youtube.user.js)。

[测试说明](TESTING.md) · [配置定义](src/config.ts) · [播放器生命周期](src/runtime.ts) · [字幕实现](src/subtitles.ts) · [反馈问题](https://github.com/Serendipity404/TubeCue/issues)

基于 Vue 3、TypeScript、Vite 和 vite-plugin-monkey 开发，使用 Shadow DOM 隔离界面样式。功能参考 Enhancer for YouTube™ 3.0.19，代码和界面独立实现，未使用原扩展的代码、图标或第三方主题文件。采用 [ISC 许可证](LICENSE)。
