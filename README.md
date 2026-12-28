# capy-zh-cn

[Capy](https://capy.ai) 桌面版（macOS）的简体中文补丁。非官方项目。仓库里只有工具和词库，不含 Capy 的代码。许可证见[文末](#许可证与版权)。

不修改 Capy 的任何文件：官方签名、登录和自动更新都保持原样。

## 效果

设置页：

![汉化后的设置页](docs/images/settings.png)

登录页：

![汉化后的登录页](docs/images/sign-in.png)

探索页（插件和技能的简介由 Capy 服务器返回，保持原文）：

![汉化后的探索页](docs/images/explore.png)

## 使用

需要 Node.js 23.6 以上。先 `npm install`，然后：

| 命令 | 作用 |
|---|---|
| `npm run launch` | 打开中文版 Capy，命令会运行到 Capy 退出 |
| `npm run shortcut` | 在 `~/Applications` 生成“Capy 中文.app”，以后双击它打开 |
| `npm run status` | 查看正在运行的是中文版还是英文版 |
| `npm run check` | 检查漏翻和译文错误 |

- **要从“Capy 中文”打开才是中文**。点官方图标、登录时自动启动、更新后自动重启，打开的都是英文原版；退出后再从“Capy 中文”打开即可。
- 已经开着英文版时，不会强制关闭它，会提示你先退出。
- 启动程序会在后台运行到 Capy 退出。它如果被强制结束，Capy 也会一起退出。
- 移动本项目的文件夹或更换 Node 后，要重新运行 `npm run shortcut`。
- 日志在 `~/Library/Logs/capy-zh-cn.log`。不想用了，删掉“Capy 中文.app”和 `~/Library/Application Support/capy-zh-cn` 就行。

## 改译文

编辑 `dict/zh-CN.json`（英文 → 中文），再运行 `npm run launch`。

- `{0}`、`{1}` 是变量，必须保留，顺序可以调整；英文复数后缀对应的变量可以省略。
- 中文留空，表示故意保留英文。
- 以 `#n` 结尾的词条（如 `file#n` → `个文件`）用在数字后面，译文要带量词。
- 同一个词在某个页面意思不同（如设备页的 `Memory` 是“内存”），写进 `dict/by-page.json`。
- 用词参照 [术语表](docs/术语表.md)。
- 补新版本的漏翻：`npm run check -- --out missing.json`，填好后合并进词库。

## 原理

Capy 是 Electron 应用，没有多语言功能，英文直接写在 `Contents/Resources/renderer/assets/*.js` 里。

1. 用 acorn 解析这些文件，生成一份汉化后的内容，放在缓存里。只替换界面位置上的文案，内部状态值、发给 AI 的说明和参与程序判断的文本都不动，并检查每个文件的语法。Capy 更新后会自动重新生成。
2. 用 Chrome 调试协议打开官方 Capy，在它加载界面文件时换成汉化后的内容。
3. 调试协议走管道（`--remote-debugging-pipe`），**不开网络端口**，其他程序连不上。

不能直接改 Capy 里的文件：签名会对不上，macOS 会提示“已损坏”并拒绝打开（2026-12-28 在 macOS 27.0.1 上实测）。

## 已知限制

- 菜单栏和系统通知的文案在主程序包里，还没翻译。
- 少数文案（如 `Update needs you`、颜色名 `Sapphire Blue`）参与程序判断，保持英文。翻译它们会让页面报错，名单在 `src/scan.ts` 的 `GUARDED` 和 `NEVER`。
- 服务器返回的内容（部分报错、AI 回复、插件简介）仍是原文。
- Capy 更新后新增的文案会先显示英文。

## 许可证与版权

- 本项目的工具代码、文档和中文译文采用 [MIT 许可证](LICENSE)，可以自由使用、修改和再发布，需保留版权和许可声明。
- `dict/` 里的英文原文来自 Capy 的界面，仅用于对照和匹配，版权归 Capy 的权利人所有，**不在 MIT 授权范围内**。
- Capy 的名称、图标和软件本身归其权利人所有。仓库不包含 Capy 的程序或图标文件；`docs/images/` 里的界面截图仅用于展示汉化效果，其中的 Capy 界面和第三方标志归各自权利人所有，也不在 MIT 授权范围内。`npm run shortcut` 只在你自己的电脑上，从已安装的 Capy 复制图标。
- 本项目是非官方的社区项目，与 Capy 官方没有关联，也未获其认可或赞助。使用 Capy 仍须遵守它自己的条款。
