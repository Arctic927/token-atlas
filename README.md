# Token Atlas

用一张日历查看 **Codex、Claude Code、DSH NEXT 和 WorkBuddy** 的本机 Token 用量。选中一天，查看精确用量、各项目占比和简短的用途概括。

[下载 Windows x64 版](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows.zip) · [发布记录与校验值](https://github.com/Arctic927/token-atlas/releases) · [从源码启动](#从源码启动)

![Token Atlas 用量日历，使用虚构的项目和用量演示](docs/preview.png)

## 第一次使用

1. 在使用这些应用的电脑上安装 [Node.js](https://nodejs.org/en/download)（推荐 24 LTS，22 系列至少 22.15）。如果缺少 [Microsoft Edge WebView2 Evergreen 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)，请从微软安装。
2. 将 **Windows x64 下载包** 完整解压到个人可写的文件夹，双击 `Token Atlas.exe`。请保留旁边的所有文件。程序使用独立窗口，尚未签名。GitHub 的「Code → Download ZIP」仅含源码。
3. 选择用过的应用，点击「自动接入」。Token Atlas 会查找本机记录，无需另行登录、填写 API Key 或选择文件夹。若未找到记录，先用相应应用完成一次本机会话，再点「重新检测」。

<table>
<tr><td><img src="docs/first-run.png" alt="首次打开时选择应用"></td><td><img src="docs/first-connect.png" alt="确认自动接入 Codex"></td></tr>
</table>

## 日常使用

- **切换应用**　悬停或用键盘聚焦顶部图标可查看名称。点亮的图标用于切换，白色底板标记当前应用，灰色图标可接入其他应用。右上角「管理接入」可断开应用并清除其统计缓存，原始会话保留。
- **查看用量**　点「每日用量」旁的日期筛选切换范围。悬停方块查看日期和简略用量，点击后在下方查看当天的项目分布。可通过顶部下载键导出当前应用的离线 HTML 快照。
- **刷新数据**　再次启动会恢复上次查看的应用、显示缓存并检查新记录。前台约每 30 秒检查当前应用，也可点「手动更新」。关闭桌面窗口即退出。
- **升级**　退出旧版，将新版完整解压到原文件夹，保留 `.local` 和原有配置。升级用户如果已关联本机 Codex 记录，可以直接进入日历。

## 数据来源

| 应用 | 默认查找位置 | 统计方式 |
| --- | --- | --- |
| Codex | `CODEX_HOME` 或 `~/.codex` 下的会话和归档 | 按累计用量的增量统计。优先沿用旧版关联，多个可区分的本机工作区可分开查看 |
| Claude | `~/.claude/projects`、`CLAUDE_CONFIG_DIR` 和桌面端标准代码会话 | 统计输入、输出、缓存写入和读取，按消息去重 |
| DSH NEXT | `DSH_HOME/sessions` 和 `~/.dsh/sessions` | 按请求用量统计，支持分帧压缩会话 |
| WorkBuddy | Windows 的 `%LOCALAPPDATA%\WorkBuddyExtension\Data` | 按请求开始日期和会话索引总量统计，按请求去重 |

使用其他目录时可设置 `CODEX_HOME`、`TOKEN_ATLAS_CLAUDE_DIR`、`TOKEN_ATLAS_DSH_DIR` 或 `TOKEN_ATLAS_WORKBUDDY_DIR`，然后重启程序。

用量按本机时区划分。其他设备、未保存在本机的网页聊天、已删除或缺少计数的会话无法计入。项目概括从本机记录提取，无需额外调用模型，信息可能不完整。各应用统计口径不同，结果可能与账号账单有差异。

默认模式仅读取已接入的本机会话，不上传对话，不启动账号同步、局域网共享或手机同步。`.local`、离线快照和使用过的程序目录可能含有个人信息。分享软件请使用 GitHub 下载链接。

## 从源码启动

安装 Node.js 后，在 Windows、macOS 或 Linux 终端运行以下命令。项目无需安装额外 npm 依赖。

```sh
git clone https://github.com/Arctic927/token-atlas.git
cd token-atlas
node server.mjs --open
```

命令会打开本机浏览器。若没有自动打开，请访问 [127.0.0.1:43721](http://127.0.0.1:43721/)，可用环境变量 `TOKEN_ATLAS_PORT` 更改端口。切换桌面版和浏览器模式前请先退出当前程序。

如需使用旧版的账号或手机功能，可运行 `node server.mjs --classic --open`。原有共享和上传设置可能随旧模式恢复，详见 [1.4 版使用说明](https://github.com/Arctic927/token-atlas/blob/v1.4.0/README.md)。

## 开发与反馈

- 运行 `node --test` 检查会话解析、应用切换、数据隔离和导出等功能。
- 编译 Windows x64 桌面版需要 Visual Studio 2022 或 Build Tools 的 C++ 桌面开发组件和 Windows SDK。在 Windows PowerShell 运行 `.\windows\build.ps1`。脚本从 NuGet 下载固定版本的 WebView2 SDK 并校验 SHA-256，也可设置 `TOKEN_ATLAS_WEBVIEW2_PACKAGE` 指向已下载的 nupkg。
- 运行 `.\windows\package.ps1` 从当前 Git 提交生成 Windows 下载包和校验值，输出到 `dist`。
- 首次安装和从 1.5.0 升级时，默认显示四个内置矢量图标。若希望改用已安装应用的原版图标，可在 Windows 上运行新版 `.\windows\local-icons.ps1`，然后重启程序。
- [反馈问题](https://github.com/Arctic927/token-atlas/issues)时请注明操作系统、Node.js 和相关应用的版本。请用虚构数据复现，避免公开对话、真实路径、账号和密钥。

## 许可

Token Atlas 是独立开源项目，采用 [MIT 许可](LICENSE)。使用和分发时请保留版权与许可声明。WebView2 加载器、qrcode-generator 和 fzstd 的许可见[第三方声明](THIRD-PARTY-NOTICES.txt)。
