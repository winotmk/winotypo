import { app, Menu, type MenuItemConstructorOptions } from 'electron'

export function installMacMenu(run: (name: string) => void, openData: () => void) {
  const item = (label: string, name: string, accelerator?: string): MenuItemConstructorOptions => ({
    id: name,
    label,
    accelerator,
    click: () => run(name),
  })
  const separator = { type: 'separator' } as const
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: 'about', label: '关于 Winotypo' },
          separator,
          item('设置…', 'settings', 'Command+,'),
          separator,
          { role: 'services', label: '服务' },
          separator,
          { role: 'hide', label: '隐藏 Winotypo' },
          { role: 'hideOthers', label: '隐藏其他应用' },
          { role: 'unhide', label: '显示所有应用' },
          separator,
          { role: 'quit', label: '退出 Winotypo' },
        ],
      },
      {
        label: '文件',
        submenu: [
          item('新建文章', 'new', 'Command+N'),
          item('导入 Markdown…', 'import', 'Command+O'),
          item('导出 Markdown…', 'export'),
          separator,
          item('保存', 'save', 'Command+S'),
          item('推送…', 'push'),
          separator,
          { role: 'close', label: '关闭窗口' },
        ],
      },
      {
        label: '编辑',
        submenu: [
          item('撤销', 'undo', 'Command+Z'),
          item('重做', 'redo', 'Command+Shift+Z'),
          separator,
          { role: 'cut', label: '剪切' },
          { role: 'copy', label: '复制' },
          { role: 'paste', label: '粘贴' },
          item('复制为纯文本', 'copy-plain'),
          item('复制为 HTML', 'copy-html'),
          item('粘贴为纯文本', 'paste-plain', 'Command+Shift+V'),
          { role: 'selectAll', label: '全选' },
          separator,
          item('创建当前段落副本', 'duplicate-block'),
          item('在前面插入段落', 'paragraph-before'),
          item('在后面插入段落', 'paragraph-after'),
          item('删除当前段落', 'delete-block'),
          separator,
          item('查找', 'find', 'Command+F'),
          item('查找下一个', 'find-next', 'Command+G'),
          item('查找上一个', 'find-previous', 'Command+Shift+G'),
          item('替换', 'replace', 'Command+Alt+F'),
          item('搜索所有文章', 'search', 'Command+Shift+F'),
        ],
      },
      {
        label: '视图',
        submenu: [
          item('切换左侧栏', 'left', 'Command+B'),
          item('切换右侧栏', 'right', 'Command+Shift+B'),
          item('切换 Markdown 源码', 'source', 'Command+/'),
          separator,
          { role: 'resetZoom', label: '重置缩放' },
          { role: 'zoomIn', label: '放大' },
          { role: 'zoomOut', label: '缩小' },
          { role: 'togglefullscreen', label: '切换全屏' },
          ...(!app.isPackaged ? [{ role: 'toggleDevTools' as const, label: '开发者工具' }] : []),
        ],
      },
      {
        label: '文章',
        submenu: [
          item('刷新文章仓库', 'sync'),
          item('本地历史', 'history'),
          item('回退到仓库版本…', 'revert'),
          item('删除当前文章…', 'delete'),
        ],
      },
      { role: 'windowMenu', label: '窗口' },
      { role: 'help', label: '帮助', submenu: [{ label: '打开数据目录', click: openData }] },
    ]),
  )
}
