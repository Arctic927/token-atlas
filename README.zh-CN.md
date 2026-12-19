# Token Atlas

[English](README.md)

Token Atlas 是一款轻量的桌面工具，用日历展示 **Codex、Claude Code、DSH NEXT 和 WorkBuddy** 的 Token 用量。

每个方块代表一天，蓝色越深，用量越高。点开任意一天，就能看到当天用了多少 Token、哪些项目占比最高，以及每个项目主要做了什么。每款应用单独统计，数据留在本机。

[下载 Windows x64 版](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows.zip) · [发布记录与校验值](https://github.com/Arctic927/token-atlas/releases) · [从源码启动](#从源码启动) · [反馈问题](https://github.com/Arctic927/token-atlas/issues)

![Token Atlas 主界面，上方为用量日历，下方为所选日期的项目占比和用途概括](docs/zh-CN/preview.png)

上图使用示例数据。选中 12 月 19 日后，可以看到「星野漫游」占当天 Codex 用量的 62.7%，主要用于调整峡谷的漫游镜头。

## 第一次使用

### 安装 Windows 客户端

1. 在使用这些应用的电脑上安装 [Node.js](https://nodejs.org/en/download)（推荐 24 LTS，22 系列至少需要 22.15）。
2. 下载 [Token-Atlas-windows.zip](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows.zip)，完整解压到个人可写的文件夹。GitHub 的「Code → Download ZIP」只包含源码。
3. 双击 `Token Atlas.exe` 打开独立窗口。请保留同目录下的其他文件。如果提示缺少 WebView2，请安装 [Microsoft Edge WebView2 Evergreen 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。

Windows 客户端目前仅提供 x64 版，程序尚未签名。macOS 和 Linux 用户可以[从源码启动](#从源码启动)，在本机浏览器中使用。

### 接入第一个应用

在欢迎页选择你在这台电脑上用过的应用，例如 **Codex**，然后点击 **自动接入**。Token Atlas 会查找本机会话，读取成功后直接打开日历。无需在 Token Atlas 中登录、填写 API Key 或手动选择文件夹。

| 选择应用 | 确认接入 |
| --- | --- |
| ![首次打开时的应用选择页](docs/zh-CN/first-run.png) | ![点击自动接入，读取本机 Codex 记录](docs/zh-CN/first-connect.png) |

在左上角点击**灰色图标**接入其他应用，点击**彩色图标**切换查看。白色底板标记当前应用，鼠标悬停可查看应用名。

### 切换语言

应用默认使用英文。在欢迎页或日历右上角点击地球图标，选择 **简体中文** 或 **English**。应用会在本机记住你的选择。项目名和来自会话的原文保留原语言。

## 查看用量

| 想做什么 | 怎么操作 |
| --- | --- |
| 查看某段时间的用量 | 点击「每日用量」旁的「近 12 周」，可改选近 8 周、近半年或近一年。用日期两侧的箭头翻页，点击日期范围回到当前时段。 |
| 找到用量最高的一天 | 点击「单日峰值」旁的日期，直接跳到当天。 |
| 查看项目明细 | 悬停方块预览日期和用量，点击后在下方查看当天总量、项目占比和用途概括。默认展示前四个项目，点「查看全部」或「查看精确用量」可展开明细。 |
| 对比相邻日期 | 选中方块后，用键盘左右方向键逐日切换，上下方向键按行移动。 |
| 检查数据是否更新 | 点击当天的 Token 总数查看统计方式和最近读取时间。需要立即刷新时，点右上角「手动更新」。 |
| 导出离线记录 | 点击右上角的下载图标，将当前应用的用量保存为 HTML 快照。可取消勾选「包含项目用途概括」。快照不会自动更新。 |

## 常见问题

**几天没打开，会漏掉这段时间的用量吗？**

只要原应用还保留着会话记录，重新打开 Token Atlas 就会补读。程序会恢复上次查看的应用，先显示缓存，再检查新记录。窗口在前台时约每 30 秒检查一次当前应用。关闭桌面窗口后程序退出。

**为什么提示找不到记录？**

先确认你在这台电脑上用对应应用完成过一次会话，再点「重新检测」。例如，接入 Claude 需要有 Claude Code 格式的本地记录。仅使用网页版聊天可能没有可读取的文件。

<details>
<summary>查看默认记录位置和自定义目录</summary>

记录放在其他目录时，将对应环境变量设为本机绝对路径，然后重启程序。`~` 表示当前用户的主目录。

| 应用 | 默认查找位置 | 自定义目录变量 |
| --- | --- | --- |
| Codex | `~/.codex` 下的 `sessions` 和 `archived_sessions` | `CODEX_HOME`，指向 Codex 数据根目录 |
| Claude Code | `~/.claude/projects` 及 Claude 桌面端的代码会话，也会识别 `CLAUDE_CONFIG_DIR` | `TOKEN_ATLAS_CLAUDE_DIR` |
| DSH NEXT | `~/.dsh/sessions` 及 `DSH_HOME` 下的 `sessions` | `TOKEN_ATLAS_DSH_DIR` |
| WorkBuddy | Windows 上的 `%LOCALAPPDATA%\WorkBuddyExtension\Data` | `TOKEN_ATLAS_WORKBUDDY_DIR` |

</details>

**为什么和账号页面显示的数字不同？**

Token Atlas 按本机时区统计有用量记录的会话。其他设备上的活动、普通网页聊天、已删除的记录和缺少 Token 计数的请求都可能无法计入。不同应用对缓存用量的统计方式也有差异。若 Codex 有多个可识别的工作区，点击当前的 Codex 图标即可切换查看。

**会上传我的对话吗？**

默认模式只在本机读取已接入应用的记录，不上传会话，也不启动跨设备同步。用途概括从本地问答中提取，不额外调用模型，可能不完整。要停止读取某个应用，打开右上角「管理接入」，选择应用并点「断开接入」。这会清除对应的统计缓存，保留原始会话。

`.local` 和离线快照可能含有项目名称、用量和用途概括。分享软件时，请发送 GitHub 下载链接，避免直接分享自己用过的程序目录。

**如何升级？**

先退出旧版，把新版压缩包完整解压到原目录，保留 `.local` 文件夹和原有配置。已接入的应用无需重新配置。

## 从源码启动

安装 [Git](https://git-scm.com/downloads) 和 Node.js 后，在 Windows、macOS 或 Linux 终端执行以下命令。项目无需安装额外的 npm 依赖。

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
- 运行 `.\windows\package.ps1` 从当前 Git 提交生成 Windows 压缩包和校验值，输出到 `dist`。
- 默认使用内置矢量图标。Windows 用户如需改用本机应用的原版图标，可运行 `.\windows\local-icons.ps1` 后重启程序。
- 旧版账号与手机功能可通过 `node server.mjs --classic --open` 启动。旧模式可能恢复之前的共享和上传设置，使用前请查阅 [1.4 版说明](https://github.com/Arctic927/token-atlas/blob/v1.4.0/README.md)。

</details>

## 反馈与许可

欢迎通过 [GitHub Issues](https://github.com/Arctic927/token-atlas/issues) 反馈问题或提出建议。请注明操作系统、Node.js 和相关应用的版本，避免公开真实对话、路径或密钥。

Token Atlas 是独立开源项目，采用 [MIT 许可](LICENSE)。使用和分发时请保留版权与许可声明。WebView2 加载器、qrcode-generator 和 fzstd 的许可见[第三方声明](THIRD-PARTY-NOTICES.txt)。
