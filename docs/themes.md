# Winotypo 外观预设

v0.5.0 提供 12 种内置 UI 配色及可编辑的个人预设。界面配色与 Markdown 正文排版分开选择，顶部调色板按钮可快速切换；“更多外观设置…”提供完整预设与实时预览。保存后随便携数据保留，取消会恢复原设置。切换不会改写 Markdown，也不会改变网站发布后的主题。

## 界面配色

| 预设 | 上游方案 | 许可 |
| --- | --- | --- |
| GitHub Light | [GitHub VS Code Theme](https://github.com/primer/github-vscode-theme)，官方 classic light | MIT |
| GitHub Dark | [GitHub VS Code Theme](https://github.com/primer/github-vscode-theme)，官方 classic dark | MIT |
| Catppuccin Latte | [Catppuccin Palette](https://github.com/catppuccin/palette)，Latte 色板 | MIT |
| Catppuccin Mocha | [Catppuccin Palette](https://github.com/catppuccin/palette)，Mocha 色板 | MIT |
| Nord | [Nord for Visual Studio Code](https://github.com/nordtheme/visual-studio-code) | MIT |
| Dracula | [Dracula for Visual Studio Code](https://github.com/dracula/visual-studio-code) | MIT |
| Solarized Light / Dark | [Solarized 原始通用色板](https://github.com/altercation/solarized)，适用于终端、GUI 与设计工具 | MIT |
| Radix Indigo Light / Dark | [Radix Colors](https://github.com/radix-ui/colors)，网页组件设计体系的 gray / indigo 色阶 | MIT |
| Winotypo 最初版浅色 / 深色 | 从 v0.1.0 程序的原始 CSS 提取，暖白与深灰绿色 | Winotypo 自有 |

外部预设的色值均直接来自上游。界面背景、文字、选择项、按钮、强调色等按用途映射至原主题对应字段；映射记录在 `src/shared/generated/ui-themes.json`。Catppuccin、Solarized、Radix 使用各自原色板，来源不限于 VS Code。标签栏和激活标签分别选用原色板中较深、较浅的背景，保证激活页更明亮。最初版提取记录保存在 `assets/themes/legacy.json`，原始 CSS SHA256 同时写入来源清单。

“跟随系统”使用 GitHub Light / Dark，系统外观变化时自动切换。旧版的浅色、深色、跟随系统设置会迁移至对应选项，旧版自定义强调色不再覆盖开源配色。

## 创建自己的预设

1. 选中任意内置或个人预设，点“另存为我的预设”。
2. 修改名称、基础配色和颜色。可调整 17 个项目，包括标签栏、激活页、侧栏、主要/次要文字、强调色、边框及按钮；取色器和十六进制色值均可用。
3. 可勾选“正文配色也使用此预设”，让正文保留 GitHub / Sakura / Modest 的排版并使用自己的背景与文字颜色。最初版配色默认同步用于正文，以还原原有暖色效果。
4. 保存设置后保留个人预设；取消会撤销本次新建和修改。可随时恢复基础颜色、复制或删除自己的预设，内置原版保持可用。

正文字号、左侧栏字号、右侧栏字号可分别设置，实时预览；侧栏字号范围为 11–22px。名称、颜色和字号均随便携数据迁移。个人预设的明暗属性沿用基础配色。

## Markdown 正文样式

| 样式 | 上游方案 | 显示方式 | 许可 |
| --- | --- | --- | --- |
| GitHub | [github-markdown-css](https://github.com/sindresorhus/github-markdown-css) | 熟悉的 GitHub 排版；随 UI 明暗选择原项目 light / dark CSS | MIT |
| Sakura | [sakura.css](https://github.com/oxalorg/sakura) | 简洁的无类样式排版、宽松间距；随 UI 明暗选择原项目默认 / dark CSS | MIT |
| Modest | [Markdown.css / Modest](https://github.com/markdowncss/modest) | 浅色纸张、较大的居中标题；原项目只有浅色，本软件保留此方式 | MIT |

原始 CSS 已随源码保存，并限定在正文编辑器与设置预览内，避免影响菜单和侧栏。为适应编辑器，去掉了原网页根容器的固定宽度、外边距等布局约束；将 rem 尺度关联至编辑字号，并适配 Milkdown 的任务列表、代码块和摘要分隔组件。正文标题输入框沿用该样式的 H1 排版。上游的排版与配色规则保留。

这里只切换本地可视化编辑器的显示样式，不增加 Markdown 语法解析能力，也不改变源码模式的排版。网站最终效果仍由 Hugo / Hexo 的渲染器、主题和配置决定。可选的自定义 CSS 可能覆盖预设规则。

## 离线使用和许可证

预设 CSS、色板和 Modest 所需字体均随程序打包，没有 Google Fonts 等远程字体请求。

- Open Sans Condensed：通过 Fontsource 4.5.5 分发，字体许可为 Apache License 2.0；[原始字体及许可](https://github.com/google/fonts/tree/09fe88e80988f324709ccf93cf3e29bc3dd90652/apache/opensanscondensed)。
- Arimo：通过 Fontsource 5.3.0 分发，字体许可为 SIL Open Font License 1.1；包内保留字体许可证。

Windows 便携包的 `licenses/themes/` 保留各方案完整版权和许可证；`sources.json` 记录上游仓库、固定 commit、原文件 SHA256 与字体来源。开发源码中对应路径为 `assets/themes/licenses/` 和 `assets/themes/sources.json`。

正常开发和打包只读取本地保存的来源文件。`npm run themes:vendor` 是显式重新获取固定上游来源的命令；`node scripts/vendor-themes.mjs --offline` 可离线重新生成色板数据，`npm run themes:build` 生成已限定范围的 CSS。
