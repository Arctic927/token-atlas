# Token Atlas

[English](README.md) · [下载 Windows x64 版](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows-x64.exe) · [发布记录与校验值](https://github.com/Arctic927/token-atlas/releases) · [从源码启动](#从源码启动)

Token Atlas 是一款轻量的桌面工具，用日历展示九款 AI 应用的 Token 用量。总览把已接入应用的用量加在一起，每个方块代表一天，蓝色越深，用量越高。点开一天就能看到当天的总量和各应用占比，再点应用可查看当天的项目和工作概括。

**支持的应用**包括 Codex、Claude、Antigravity、Gemini CLI、OpenCode、DSH NEXT、WorkBuddy、Qwen Code 和 Kimi Code。

Token Atlas 读取本机会话记录，无需额外注册账号、填写 API Key 或部署服务器。

![用量总览和所选日期的各应用占比](docs/zh-CN/overview.png)

所有截图均使用示例数据。

## 第一次使用

### 在 Windows 上打开

**下载 [Token-Atlas-windows-x64.exe](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows-x64.exe)，双击即可运行。** 单文件版自带 Node.js 24.24.0，无需单独安装。首次启动时，程序会离线解压到 `%LOCALAPPDATA%\Token Atlas`，后续直接复用。请为解包预留约 92 MB 空间。自 v1.8.0 起，支持压缩的 NTFS 磁盘上，内置运行时的实际占用可降至约 43 MB。EXE、WebView2 配置和用量缓存另占空间。

电脑已安装 [Node.js](https://nodejs.org/en/download) 时，也可下载体积更小的 [Windows ZIP 版](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows.zip)。推荐 Node.js 24 LTS，22 系列至少需要 22.15。完整解压到可写的文件夹，双击 `Token Atlas.exe`，请保留同目录下的其他文件。GitHub 的「Code → Download ZIP」只包含源码。

两个 Windows x64 版本均未签名，都使用系统的 [Microsoft Edge WebView2 Evergreen 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。如有缺失，请按提示安装。macOS 和 Linux 用户可以[从源码启动](#从源码启动)，在本机浏览器中使用。

### 接入第一个应用

在欢迎页选择你在这台电脑上用过的应用，例如 **Codex**，然后点击 **自动接入**。Token Atlas 会查找本机会话，读取成功后直接打开日历。如果没有找到记录，先在对应应用中完成一次会话，再点「重新检测」。

| 选择应用 | 确认接入 |
| --- | --- |
| ![首次打开时的应用选择页](docs/zh-CN/first-run.png) | ![点击自动接入，读取本机 Codex 记录](docs/zh-CN/first-connect.png) |

点击**灰色图标**接入其他应用，点击**彩色图标**切换查看。鼠标悬停可查看应用名。没用过的应用可以跳过。

### 查看总览

点击 Codex 左侧的蓝色方格图标，进入**用量总览**。点击日历上的方块，下方会按用量从高到低列出各应用的准确用量和当天占比。点击某个应用可以直接查看这一天的项目明细，再点总览图标即可返回。

![单个应用的项目明细与用途概括](docs/zh-CN/preview.png)

总览使用各应用记录的 Token 数，Codex 只计入当前选中的工作区。读取失败时，界面会提示哪些应用使用了上次的缓存，哪些没有计入。总览导出的快照按天列出各应用用量，不含项目名称和用途概括。

### 切换语言

应用默认使用英文。点击右上角的地球图标，选择 **Simplified Chinese** 切换至简体中文，选择 **English** 切回英文。应用会在本机记住语言偏好，切换时保留选中的日期。

英文界面通过本机规则转换中文项目名、用途概括和悬浮提示。无法识别的项目名会使用固定的英文别名，无法判断具体工作时会显示较宽泛的用途分类。切回中文即可查看原始项目名。语言切换不会改动文件或 Token 统计。

## 查看用量

| 想做什么 | 怎么操作 |
| --- | --- |
| 查看某段时间的用量 | 点击「每日用量」旁的「近 12 周」，可改选近 8 周、近半年或近一年。用日期两侧的箭头翻页，点击日期范围回到当前时段。 |
| 找到用量最高的一天 | 点击「单日峰值」旁的日期，直接跳到当天。 |
| 查看项目明细 | 悬停方块预览日期和用量，点击后在下方查看当天总量、项目占比和用途概括。默认展示前四个项目，点「查看全部」或「查看精确用量」可展开明细。 |
| 对比相邻日期 | 选中方块后，用键盘左右方向键逐日切换，上下方向键按行移动。 |
| 检查数据是否更新 | 点击当天的 Token 总数查看统计方式和最近读取时间。需要立即刷新时，点右上角「手动更新」。 |
| 导出离线记录 | 点击右上角的下载图标，将当前应用的用量保存为 HTML 快照。可取消勾选「包含项目用途概括」。快照支持中英文切换，不会自动更新。 |

## 常见问题

**几天没打开，会漏掉这段时间的用量吗？**

只要原应用还保留着会话记录，重新打开 Token Atlas 就会补读。程序会恢复上次查看的日历，先显示缓存，再检查新记录。窗口在前台时约每 30 秒检查一次当前应用。总览会分批检查所有已接入的应用。关闭桌面窗口后程序退出。

**为什么提示找不到记录？**

应用需要在本机保存含有 Token 计数的会话。例如，接入 Claude 需要兼容 Claude Code 格式的本地记录。仅使用网页版聊天不会生成这些文件。如果记录放在其他目录，请参考下表。

<details>
<summary>查看默认记录位置和自定义目录</summary>

将对应环境变量设为本机绝对路径，然后重启程序。`~` 表示当前用户的主目录，`*` 表示项目或会话文件夹。

| 应用 | 本机记录 | 自定义目录变量 |
| --- | --- | --- |
| Codex | `~/.codex` 下的 `sessions` 和 `archived_sessions` | `CODEX_HOME`，指向 Codex 数据根目录 |
| Claude | `~/.claude/projects` 或 `CLAUDE_CONFIG_DIR` 下的 Claude Code JSONL 记录，以及兼容的 Claude 桌面端会话 | `TOKEN_ATLAS_CLAUDE_DIR` |
| Antigravity | `~/.gemini` 下 `antigravity`、`antigravity-ide` 或 `antigravity-cli` 目录内的 `brain/*/.system_generated/logs/transcript.jsonl` 或 `transcript_full.jsonl`。仅有二进制记录时无法统计。 | `TOKEN_ATLAS_ANTIGRAVITY_DIR`，指向应用目录或 `brain` |
| Gemini CLI | `~/.gemini/tmp/*/chats` 下的 JSON 快照或 JSONL 日志。`GEMINI_CLI_HOME` 可更改 `.gemini` 的上级目录。 | `TOKEN_ATLAS_GEMINI_DIR` |
| OpenCode | 优先读取 `~/.local/share/opencode/opencode.db`，没有数据库时读取旧版 `storage/message`。也识别 `XDG_DATA_HOME` 和 `OPENCODE_DB`。 | `TOKEN_ATLAS_OPENCODE_DIR`，指向数据目录 |
| DSH NEXT | `~/.dsh/sessions` 和 `DSH_HOME` 下 `sessions` 目录中的 JSONL 或 Zstandard 压缩记录 | `TOKEN_ATLAS_DSH_DIR` |
| WorkBuddy | Windows 上 `%LOCALAPPDATA%\WorkBuddyExtension\Data` 下的请求历史 | `TOKEN_ATLAS_WORKBUDDY_DIR` |
| Qwen Code | `~/.qwen/projects/*/chats` 及其 `archive` 目录中的 JSONL 记录。也识别 `QWEN_RUNTIME_DIR` 或 `QWEN_HOME`。 | `TOKEN_ATLAS_QWEN_DIR` |
| Kimi Code | `~/.kimi/sessions` 或 `KIMI_SHARE_DIR/sessions` 下的 `wire.jsonl`。仅有上下文文件时无法统计每一步的用量。 | `TOKEN_ATLAS_KIMI_DIR` |

</details>

**为什么和账号页面显示的数字不同？**

Token Atlas 按本机时区统计有用量记录的会话。其他设备上的活动、普通网页聊天、已删除的记录和缺少 Token 计数的请求都可能无法计入。不同应用对缓存用量的统计方式也有差异。若 Codex 有多个可识别的工作区，点击当前的 Codex 图标即可切换查看。

**会上传我的对话吗？**

默认模式只在本机读取已接入应用的记录，不上传会话，也不启动跨设备同步。用途概括从本地问答中提取，不额外调用模型，可能不完整。要停止读取某个应用，打开右上角「管理接入」，选择应用并点「断开接入」。这会清除对应的统计缓存，保留原始会话。

`.local` 和离线快照可能含有项目名称、用量和用途概括。分享软件时，请发送 GitHub 下载链接，避免直接分享自己用过的程序目录。

**如何升级？**

- **单文件版 v1.9.0 及以上** — 点击右上角圆圈中的向上箭头。红点表示有新版，点「更新并重启」即可下载、验证发布签名和 SHA-256 校验值、替换原文件并重新打开。请把 EXE 放在可写的文件夹中。下载或验证失败时会保留原版本。
- **较早的单文件版** — 退出应用，[下载新版 EXE](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows-x64.exe) 并手动替换一次。使用快捷方式时请保留原文件名。接入配置和用量保留在 `%LOCALAPPDATA%\Token Atlas`。
- **ZIP 版** — 退出程序，把新版压缩包完整解压到原目录并保留 `.local`。首次改用单文件版时，需要重新点一次「自动接入」。

单文件版会在启动后和保持打开期间定期向 GitHub 查询最新公开版本，也可点击「检查更新」。请求不包含项目、会话或用量数据。离线时仍可查看日历。只有点击「更新并重启」才会下载新版 EXE。

## 从源码启动

安装 [Git](https://git-scm.com/downloads) 和 [Node.js](https://nodejs.org/en/download)（推荐 24 LTS，22 系列至少需要 22.15）后，在 Windows、macOS 或 Linux 终端执行以下命令。项目无需安装额外的 npm 依赖。

```sh
git clone https://github.com/Arctic927/token-atlas.git
cd token-atlas
node server.mjs --open
```

程序会打开本机浏览器。若浏览器未自动打开，请访问 [127.0.0.1:43721](http://127.0.0.1:43721/)。按 `Ctrl+C` 停止服务。桌面版和浏览器模式默认使用同一端口，切换前请先退出当前程序，也可通过 `TOKEN_ATLAS_PORT` 更改端口。

<details>
<summary>开发、打包和旧版功能</summary>

- 运行 `node --test` 执行测试。
- 编译 Windows x64 客户端需要 Visual Studio 2022 或 Build Tools 的 C++ 桌面开发组件和 Windows SDK。在 Windows PowerShell 中运行 `.\windows\build.ps1`。脚本会下载固定版本的 WebView2 SDK 并校验 SHA-256，也可设置 `TOKEN_ATLAS_WEBVIEW2_PACKAGE` 指向本地 nupkg 文件。
- 运行 `.\windows\package.ps1 -Standalone` 从当前 Git 提交生成单文件 EXE、ZIP 和 `SHA256SUMS.txt`，输出到 `dist`。脚本会校验 Node.js 压缩包，也可设置 `TOKEN_ATLAS_NODE_PACKAGE` 指向本地的 `node-v24.24.0-win-x64.zip`。只打包 ZIP 时可去掉 `-Standalone`。
- 运行 `.\windows\test-standalone.ps1`，使用 WebView2 和模拟会话测试打包后的单文件 EXE。
- 正式版还需要将 `Token-Atlas-windows-x64.exe.sig` 与对应的 EXE、ZIP、校验文件一起发布到同一 `vX.Y.Z` 标签下。签名密钥保存在发布者 Windows 用户的 CNG 密钥存储中。未使用此密钥的构建不能作为应用内更新分发。这里的独立签名与 Windows Authenticode 签名相互独立。
- 默认使用内置矢量图标。ZIP 版和源码版可运行 `.\windows\local-icons.ps1`，为部分应用使用本机图标，然后重启程序。
- 旧版账号与手机功能可通过 `node server.mjs --classic --open` 启动。旧模式可能恢复之前的共享和上传设置，使用前请查阅[旧版网页说明](Web.md)。

</details>

## 反馈与许可

欢迎通过 [GitHub Issues](https://github.com/Arctic927/token-atlas/issues) 反馈问题或提出建议。请注明操作系统、Token Atlas 版本和涉及的应用。使用 ZIP 版或源码版时，请附上 Node.js 版本。请用示例数据，避免公开真实对话、路径或密钥。

Token Atlas 是独立开源项目，采用 [MIT 许可](LICENSE)。使用和分发时请保留版权与许可声明。WebView2 加载器、qrcode-generator 和 fzstd 的许可见[第三方声明](THIRD-PARTY-NOTICES.txt)。单文件版内置的 Node.js 许可随运行时一并解压。
