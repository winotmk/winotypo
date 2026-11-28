# Winotypo

Winotypo 是为个人博客定制的 Markdown 写作工作台。可以在一个窗口里浏览文章、编辑正文和 Front Matter、管理标题图与标签、查看差异并确认 Git 推送。草稿保存在本地。

我的文章统一写入 `Blog-Posts`，然后由 GitHub Actions 分发给 Hugo 和 Hexo 分别构建和部署。完整流程见[《我的双构建博客管线》](https://md.winotmk.com/posts/261123_%E6%88%91%E7%9A%84%E5%8F%8C%E6%9E%84%E5%BB%BA%E5%8D%9A%E5%AE%A2%E7%AE%A1%E7%BA%BF/)。

Winotypo 的编辑器已单独拆出为 [mugdown](https://github.com/winotmk/mugdown)。

![Winotypo 写作界面，左侧是文章列表，中间是 Markdown 与 HTML 混排，右侧是文章属性](docs/winotypo.png)

## 下载与使用

从 [Releases](https://github.com/winotmk/winotypo/releases) 下载 Windows x64 或 macOS ZIP。Mac 请按处理器选择 Apple Silicon（arm64）或 Intel（x64）。macOS 构建采用临时签名，未经 Apple 公证。

Windows 解压后运行 `Winotypo.exe`。macOS 解压后可将 `Winotypo.app` 移到「应用程序」。在设置中填写文章仓库和 Git 提交身份，生成 SSH 公钥并添加到 GitHub。需要随推送上传本地图片时，可配置自己的阿里云 OSS 图床。

在可视化编辑器里，从段落旁的块菜单、`/` 菜单或顶部「更多插入」选择「插入 HTML 块」。粘贴源码并点击「应用」，正文就会显示安全预览，Markdown 中会保存 HTML 原文。

## 从源码运行

使用 Node.js 24。在 Windows 或 macOS 上运行以下命令。

```sh
npm ci
npm run dev
```

在对应平台用 `npm run package:win` 或 `npm run package:mac` 生成 ZIP。项目以 [MIT](LICENSE) 许可发布，第三方授权随源码和发行包附带。
