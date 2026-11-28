# Hexo / Hugo 编辑兼容说明

核查日期：2026-10-20。软件仅保存文章和推送 Blog-Posts，不运行或管理博客构建。

## 本轮新增

- 标题菜单提供 H1–H4；已有 H5/H6 内容仍保留，不因菜单精简而改写。
- 块菜单“内容”与顶部“更多插入”可添加摘要分隔线。
- 顶部增加删除线；更多插入提供脚注、定义列表和 HTML 折叠内容，保持当前编辑模式，在光标处插入。
- 侧栏右键支持重命名、置顶、源文件目录、复制/打开已发布链接、导出、删除与恢复。
- 属性栏显示文章链接和置顶开关。

## 摘要标记

默认插入独占一行的 `<!--more-->`，两边保留空行。Hugo 官方手动摘要使用这一写法；Hexo 的解析正则允许 more 前后有或没有一个空格，因此紧凑写法兼容两者。[Hugo 摘要](https://gohugo.io/content-management/summaries/)、[Hexo 摘要解析源码](https://github.com/hexojs/hexo/blob/master/lib/plugins/filter/after_post_render/excerpt.ts)。

已有 `<!-- more -->` 不会被批量替换。Hugo 当前解析源码匹配紧凑分隔符；需要同时生效时，请在相应位置使用新增菜单的写法。编辑器把摘要标记显示为保留块，存盘仍写回真实 HTML 注释。[Hugo 解析源码](https://github.com/gohugoio/hugo/blob/master/parser/pageparser/pagelexer.go)。

Hexo 还允许 Front Matter 的 `excerpt`；Hugo 支持 `summary`。两者都可以与正文分离，但优先级不同：Hexo 的 excerpt 覆盖正文分隔，Hugo 手动分隔优先于 summary。软件不会静默同步这两个字段。[Hexo 属性](https://hexo.io/docs/front-matter)、[Hexo 摘要文档](https://hexo.io/docs/tag-plugins#Post-Excerpt)。

## 可用语法与条件

| 功能                                           | Hexo                                               | Hugo                                     | Winotypo 本轮处理                        |
| ---------------------------------------------- | -------------------------------------------------- | ---------------------------------------- | ---------------------------------------- |
| 标题、粗斜体、链接、图片、引用、代码块、分隔线 | 通常支持                                           | 支持                                     | 可视化与源码编辑                         |
| 表格、任务列表、删除线                         | 官方 marked 渲染器支持 GFM                         | Goldmark 默认提供相应扩展                | 可视化编辑，增加删除线入口               |
| 摘要分隔                                       | 支持有/无空格的 more 标记                          | 使用紧凑的 more 标记                     | 提供兼容写法的插入入口                   |
| 脚注                                           | 取决于渲染器及扩展；不能将默认 marked 当作全部支持 | Goldmark 默认支持                        | 可视化脚注引用与正文编辑                       |
| 定义列表                                       | 官方 marked 提供扩展                               | Goldmark 默认支持                        | 列表排版预览及片段编辑                       |
| HTML 折叠 details/summary                      | 依渲染器 HTML 设置                                 | 需要允许不安全 HTML 渲染；当前站点已开启 | 可交互折叠预览及片段编辑                       |
| 数学公式                                       | 通常需要对应渲染器与主题脚本                       | 需要 passthrough 和页面/主题数学渲染     | 暂不新增统一可视化按钮                   |
| 站点短代码、视频嵌入、资源标签                 | Hexo Tag Plugins                                   | Hugo shortcodes                          | 图片模板可预览，其他保留为可编辑模板卡片，不锁定整篇 |
| 下划线、高亮、文字 / 背景颜色                   | 依赖 HTML 渲染设置                                 | Goldmark 需允许 HTML                    | 内联 HTML 标记，可视化往返编辑           |
| 上下标、特殊提示块                             | 依赖扩展或主题                                     | 依赖扩展、render hook 或主题             | 保留扩展片段                             |

语法依据：[Hexo 官方 Markdown 渲染器](https://github.com/hexojs/hexo-renderer-marked)、[Hugo Goldmark 扩展](https://gohugo.io/configuration/markup/)、[Hexo Tag Plugins](https://hexo.io/docs/tag-plugins/)、[Hugo Shortcodes](https://gohugo.io/content-management/shortcodes/)。

只读检查了当前 Hugo 的 `hugo.yaml`：主题为 Stack，Goldmark 开启 unsafe HTML、数学 passthrough；目录层级到 H4。数学透传并不等于每篇文章已经启用数学渲染。Hexo 源仓库目前无法公开读取，因此不把其具体插件版本与全部扩展支持视为已验证。[当前 Hugo 配置](https://github.com/winotmk/Hugo-Blog/blob/main/hugo.yaml)。

## 可视化与扩展片段（v0.5.0）

WinNote 原来被锁到源码，是因为检测规则把 HTML 注释中的 `{% asset_img … %}` 当成了活动模板。现在注释、代码块和行内代码中的示例不再误判，文章可直接可视化编辑。打开、切换模式不会改写原文；编辑普通正文后仍保留这些注释和模板片段。

HTML 片段和定义列表在正文中以可预览卡片显示，点击“编辑片段”可修改原文、应用或取消。完整的 details / summary 可直接折叠展开。Hugo figure、Hexo asset_img 识别图片参数；其他站点短代码提供原文卡片编辑。模板最终输出依赖站点环境，客户端不会运行 Hugo / Hexo 模板引擎。

HTML 预览经过 DOMPurify 过滤，文章中的脚本不会在编辑器运行，原始 HTML 存盘保留。代码围栏内的 HTML 示例仍然是代码，不会转为活动预览。脚注沿用 Milkdown GFM 的可视化节点；新插入的脚注、定义列表和折叠内容无需强制切换到源码。YAML 格式出错仍需先修复头部。

## 置顶与排序

已有 WinNote 同时包含：

```yaml
top: 1
sticky: 100
weight: 1
```

置顶操作沿用这套约定；已有有效优先级保留。取消置顶移除这三个字段，正文和其他元数据不动。操作先保存到本地，仍需确认推送才会影响网站。[WinNote 原文](https://github.com/winotmk/Blog-Posts/blob/main/posts/WinNote.md)。

Hugo 的 weight 用于排序；Hexo 官方首页生成器使用 sticky，值越大越靠前。top 作为这套文章库已有的兼容字段继续维护。[Hugo Front Matter](https://gohugo.io/content-management/front-matter/)、[Hexo 首页生成器](https://github.com/hexojs/hexo-generator-index)。

左侧所有排序模式先显示置顶文章；置顶之间先按 Hugo weight 从小到大，再按 Hexo sticky 从大到小，最后应用选定的日期、修改时间、标题或手动顺序。普通文章的原排序不变。

## 文章链接与重命名

文章链接根据当前主站生成：`https://md.winotmk.com/posts/<slug>/`。优先使用 Hugo 的 url、slug，否则根据 Markdown 文件名生成小写路径；中文会进行 URL 编码。已在仓库中的文章显示基准版本地址，本地草稿显示“预计发布链接”，不承诺链接此刻可访问。

重命名支持标题与文件名。已有文章没有自定义 slug/url 时，改文件名会补上原文件名的 slug，保留访问地址。目标文件名冲突会被拒绝；推送差异明确显示旧路径 → 新路径。只修改标题不改访问地址。文件改名和删除都不会跳过推送确认。[Hugo URL 管理](https://gohugo.io/content-management/urls/)。

“打开源文件目录”定位到当前工作区的 document.md，方便查看或用其他编辑器处理，不引导用户直接改动仓库缓存。

## 便携路径

Windows 和开发模式使用程序旁的 `data/`。macOS 发行版会优先使用 `.app` 同级的 `data/`，首次启动时默认使用 `~/Library/Application Support/Winotypo/data`。`WINOTYPO_DATA_DIR` 可覆盖默认位置，支持固定绝对路径和相对于程序的路径。

## 选区格式与段落菜单（v0.8.0）

下划线保存为 `<u>文字</u>`，高亮和背景颜色保存为 `<mark style="background-color: #fff1b8">文字</mark>`，文字颜色保存为 `<span style="color: #096dd9">文字</span>`。标记可嵌套，也能与 Markdown 粗体、链接等组合。文字与背景色各自重置；清除样式移除选区的所有行内格式，保留文字和段落结构。

已有的 u / mark，以及仅包含六位十六进制 color / background-color 的 span 可作为格式直接编辑。其他 HTML 保留原始片段，不自动丢弃属性或脚本内容；安全预览继续过滤脚本。最终网站输出取决于博客渲染器是否允许 HTML，客户端不修改站点配置。颜色预设取自 [Ant Design 色彩系统](https://ant.design/docs/spec/colors)，自定义色按明确的六位十六进制值保存。

段落和 H1–H4 是互斥的文本块类型，引用是外层结构，因此 H1 可以同时带引用。列表受 Markdown 列表结构约束。当前块转换保留文字，输入 `/` 仍用于插入新内容。编辑器内部的独立 `<br />` 空段落占位在往返时恢复为空段落，不显示为 HTML 卡片。
