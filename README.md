# Token Atlas

**看懂每天的 Codex Token 花在了哪里。** 用颜色看用量变化，点一天就能看到精确数字、各项目占比和一句话用途概括。

[下载 Windows 版](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows.zip) · [发布记录与校验值](https://github.com/Arctic927/token-atlas/releases) · [从源码启动](#从源码启动) · [手机查看](Web.md)

![Token Atlas 电脑端示例。上方是每日用量热力图，下方是选中日期的项目分布和用途概括。](docs/preview.png)

<details>
<summary>查看手机界面 · 截图中的用量和项目均为虚构示例</summary>

<img src="docs/mobile.png" width="340" alt="手机上的用量日历和当天项目详情">

</details>

## 开始使用

在使用 Codex 的电脑上安装 [Node.js](https://nodejs.org/en/download)（推荐 24 LTS，22 系列至少 22.15）和 [Codex CLI](https://developers.openai.com/codex/cli/)，并在 CLI 里用 ChatGPT 账号登录。已完成这两步可以直接启动。若还没有 CLI，请在终端执行

```sh
npm install -g @openai/codex
codex login
```

**Windows x64** 完整解压到个人可写的文件夹，双击 `Token Atlas.exe`。1.4 版使用独立窗口，重复启动会回到同一个窗口。1.3.1 及更早版本仍在默认浏览器打开。请保留程序旁的 `server.mjs`、`lib`、`web` 和其他文件。

桌面版使用本机 Node.js 和 [Microsoft Edge WebView2 Evergreen 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。如果启动时提示缺少 WebView2，可从微软安装。程序未签名。GitHub 的「Code → Download ZIP」只包含源码。

**升级** 先退出旧版，再把新版完整解压到原文件夹，保留原有的 `.local` 和 `Token Atlas Web`。更换目录会让应用找不到之前的缓存和手机同步配置。

### 从源码启动

Windows、macOS 和 Linux 均可使用。Token Atlas 本身无需安装 npm 依赖。

```sh
git clone https://github.com/Arctic927/token-atlas.git
cd token-atlas
node server.mjs --open
```

这条命令启动浏览器模式。若没有自动打开，请在这台电脑上打开 [127.0.0.1:43721](http://127.0.0.1:43721/)。第一次读取大量会话需要一点时间，后续会复用缓存。日常使用无需选择文件夹或部署服务器。浏览器模式与桌面端使用同一个本机端口，切换前请先退出当前程序。

**数据边界**  默认只在本机提供页面。账号用量通过本机 Codex CLI 向 OpenAI 查询。项目详情来自这台电脑上的会话文件，概括在本地生成。局域网共享和自托管上传均需自行开启。Token Atlas 是独立开源项目。

## 看日历

电脑上按从左到右的顺序排列日期。停在蓝色方块上，日期、月份与星期会渐显，用量按 K、M、B 缩写。选中后，下方显示当天精确总量和简短的项目概况。手机上点方块展开底部详情。点「每日用量」旁的按钮可改变时间范围。

## 手机访问与访客

- 如果已配置个人站点，点击窗口顶部的「手机扫码」或点头像 →「手机扫码访问」。手机扫码后点「打开日历」。只有在自己信任的设备上才勾选记住密钥。请勿公开个人链接、二维码或密钥。
- 如需在外出时查看，可以按[自托管指南](Web.md)将加密日历放在自己的 HTTPS 静态站点上。只在家庭网络使用时，可以直接选择[局域网配对](#可选的局域网配对)。
- 顶部下载键可导出离线 HTML 快照，支持关闭用途概括。快照含有项目名称和用量，按生成时的数据展示。请保存在私人目录，切勿把它放进公开网站。

## 更新方式

- 打开电脑客户端时先展示缓存，再补读本机记录并同步账号。正常运行时约每 30 秒检查本机会话，约每 10 分钟同步账号。打开页面、切回前台或重新联网时也会检查。点击「手动更新」可立即尝试读取账号与本机记录，若已开启网站上传，会推送最新的加密数据。
- 更新图标旋转时正在检查或上传。手动更新成功会显示完成时间。失败时显示具体原因及「重试」。点击顶部信息图标或当天的 Token 数可查看用量来源、同步时间与最近上传时间。
- Windows 桌面版开启网站自动上传或局域网共享后，关闭窗口会释放界面并保留托盘服务。单击托盘图标重新打开，右键选择「退出并停止同步」可完全退出。未启用共享时直接关窗即可退出。电脑关机或休眠期间停止上传。系统重启后请再打开一次 Token Atlas。应用不会自行添加登录启动项。
- 私人网页在打开、回到前台、恢复网络和前台每分钟检查最新文件。手机「手动更新」会重新读取电脑已上传的版本。没有新上传时仍显示上一次的数据，跨天会提示最后上传时间。
- 浏览器一般不允许长期授权用户主目录中受保护的 `.codex`。需要自动更新时请用电脑版。一次性导入的文件、快照和文件夹需要重新选择。

## 统计口径

使用本机 Codex App Server 的 `account/read` 和 `account/usage/read` 读取当前 Codex 账号。账号用量依赖实验性接口，部分 CLI 版本或账号可能无法提供。每日优先使用账号值，包含明确的零。若当天的官方记录尚未返回，暂用已关联的本机用量。两种数字不会相加。官方记录可能延后或缺失。

项目详情只统计这台电脑对应账号的 `sessions` 和 `archived_sessions`，支持 JSONL 与 Zstandard。按本机时区拆分日期，从累计用量求差，过滤重复事件及继承用量，按目录末级名称合并。项目占比按本机项目用量计算，含缓存输入。账号每天的总量可能还包括其他设备的使用，统计口径也可能不同。

电脑在本地从提问和公开答复生成简短概括，不额外调用模型。概括可能不完整。私人网页沿用这份概括，疑似敏感的项目名与文字会被隐藏。启用上传前仍请检查项目和概括。原始对话、账号凭据和解密密钥均不写入公开文件。只上传与站点绑定的账号和工作区的数据。

## 关联当前账号

支持用户和工作区标识的 Codex CLI 会自动关联。如果旧版缺少标识，请先同步账号，再点头像 →「关联本机会话」，输入该账号和工作区的近期会话 ID 或链接。也可让 Codex 在对应会话的此目录执行 `node server.mjs --bind`。若无法区分同一邮箱下的不同工作区，请先升级 Codex。手动关联可在「管理设备」解除，变更关联会重置配对和停用网站上传。

## 可选的局域网配对

只想在家查看时，电脑点头像 →「局域网配对」，选择和手机互通的可信私人网络，开启共享。仅在专用网络允许访问。手机扫码配对，链接一次有效，5 分钟后过期。主机使用自签名 HTTPS 证书。如遇证书提示，请核对电脑上显示的主机地址和 SHA-256 指纹，无法确认时请停止连接。手机需要能连接到运行中的电脑。

可在「管理设备」撤销手机或关闭共享。请勿向公网映射电脑端口。局域网授权与云端个人链接相互独立，取消局域网配对不会让云端链接失效。

## 数据保护和运行设置

妥善保护应用目录中的 `.local`，其中含有统计缓存、摘句、个人网页密钥、上传设置和设备授权。额外登录的账号使用用户主目录中的 `.token-atlas`。分享时请发送本仓库或发布页链接。不要把个人工作目录打包给其他人。

Windows、macOS 和 Linux 可从命令行运行。局域网共享在 Windows 用内置 PowerShell 生成本地证书，其他平台需要支持 `-addext` 的 OpenSSL。

通过 `TOKEN_ATLAS_PORT`、`TOKEN_ATLAS_SHARE_PORT` 自定义电脑本机端口和局域网端口，默认分别为 43721、43723。`TOKEN_ATLAS_CODEX` 指定 Codex 可执行文件。`CODEX_HOME` 指向自定义的 Codex 数据目录。

## 开发与反馈

- 运行 `node --test` 检查会话解析、账号隔离、项目概括、配对和网页导出。
- 编译 Windows x64 桌面版需 Visual Studio 2022 或 Build Tools 的 C++ 桌面开发组件和 Windows SDK。在 Windows PowerShell 运行 `.\windows\build.ps1`，再双击 `Token Atlas.exe`。构建脚本会从 NuGet 下载固定版本的 WebView2 SDK 并校验 SHA-256。也可以设置 `TOKEN_ATLAS_WEBVIEW2_PACKAGE` 指向已下载的 nupkg。
- 运行 `.\windows\package.ps1` 可从当前 Git 提交构建 Windows 压缩包和校验值，输出到 `dist`。包内包含静态链接的 WebView2 加载器，运行时由系统提供。
- [提交问题](https://github.com/Arctic927/token-atlas/issues)时请注明系统、Node.js 与 Codex CLI 版本。请用虚构示例复现，避免公开真实对话、会话文件、项目路径、账号、密钥和二维码。

## 许可

[MIT](LICENSE) · 使用和分发时请保留版权与许可声明。WebView2 加载器、qrcode-generator 和 fzstd 的许可见[第三方声明](THIRD-PARTY-NOTICES.txt)。
