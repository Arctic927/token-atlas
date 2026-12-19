# Token Atlas

[简体中文](README.zh-CN.md) · [Download for Windows x64](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows.zip) · [Releases and checksums](https://github.com/Arctic927/token-atlas/releases) · [Run from source](#run-from-source)

Token Atlas is a lightweight desktop app that shows how you spend tokens in **Codex, Claude Code, DSH NEXT, and WorkBuddy**. Each app has its own calendar. Darker squares mean higher usage. Pick a day to see the exact count, each project's share, and a short summary of the work.

Token Atlas reads session records on your computer. You don't need a separate account, an API key, or a server.

![A Codex calendar with a daily breakdown by project](docs/preview.png)

In this example, Starlight accounted for 62.7% of Codex usage on December 19. The project summary explains that the work involved adjusting a camera path through a canyon. All screenshots use sample data.

## Getting started

### Install on Windows

1. Install [Node.js](https://nodejs.org/en/download). We recommend Node.js 24 LTS. If you use the 22.x series, you'll need 22.15 or later.
2. Download [Token-Atlas-windows.zip](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows.zip) and extract the entire archive to a folder you can write to. GitHub's **Code → Download ZIP** contains source code only.
3. Open **Token Atlas.exe**. Keep the other files next to it. If the app reports a missing runtime, install the [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

The Windows x64 executable is unsigned. On macOS and Linux, [run from source](#run-from-source) in a local browser.

### Connect your first app

Choose an app you've used on this computer and click **Connect automatically**. Token Atlas finds its local records and opens the calendar. If no records are found, complete a session in that app and click **Try again**.

| Choose an app | Connect to local sessions |
| --- | --- |
| ![First launch with four supported apps](docs/first-run.png) | ![Codex connection dialog](docs/first-connect.png) |

Click a gray icon to connect another app. Click a colored icon to switch calendars. The white background marks the current app. Hover over an icon to see its name.

### Change the language

English is the default. Select the globe in the upper right of the welcome screen or calendar and choose **English** or **简体中文**. Token Atlas remembers your choice on this device. Project names and text from your sessions stay in their original language.

## Using the calendar

| To | How |
| --- | --- |
| Change the date range | Open **Last 12 weeks** next to **Daily usage**. Choose 8 weeks, 12 weeks, 6 months, or a year. Use the arrows to browse earlier periods. Click the date range to return to the current period. |
| Find your busiest day | Click the date on the **Peak day** card. |
| Explore a day | Hover over a square for a preview. Click it for exact usage and the top four projects. Expand the breakdown for all projects and exact counts. |
| Compare dates | Select a square, then use the left and right arrow keys to move by day or the up and down keys to move by row. |
| Check for updates | Click the day's token total for the counting method and last read time. Click **Refresh** to check for new sessions immediately. |
| Save a copy | Click the download icon to export an offline HTML snapshot. You can leave out project summaries. A snapshot shows usage at the time of export and works in both languages. |

## Common questions

**What happens if I don't open Token Atlas for a few days?**

The next time you open it, Token Atlas restores your last app, displays cached results, and picks up new records that are still on disk. It checks the current app about every 30 seconds while the calendar is visible. Closing the desktop window stops the app.

**Why might these counts differ from my account dashboard?**

The calendar groups recorded usage by your computer's time zone. Sessions from other devices, ordinary web chats, deleted files, and requests without token counts may be missing. Apps also count cached tokens differently. If Codex has multiple identifiable workspaces, click the active Codex icon to select one.

<details>
<summary>Where Token Atlas looks for records</summary>

To use a custom folder, set the corresponding environment variable to an absolute local path and restart Token Atlas. The tilde (`~`) stands for your home directory.

| App | Default locations | Custom directory |
| --- | --- | --- |
| Codex | `sessions` and `archived_sessions` inside `~/.codex` | Set `CODEX_HOME` to the Codex data root |
| Claude Code | `~/.claude/projects`, `CLAUDE_CONFIG_DIR` and compatible desktop code sessions | `TOKEN_ATLAS_CLAUDE_DIR` |
| DSH NEXT | `~/.dsh/sessions` and the `sessions` folder under `DSH_HOME` | `TOKEN_ATLAS_DSH_DIR` |
| WorkBuddy | `%LOCALAPPDATA%\WorkBuddyExtension\Data` on Windows | `TOKEN_ATLAS_WORKBUDDY_DIR` |

</details>

**What stays private?**

By default, Token Atlas reads only the apps you connect and keeps sessions on your computer. It extracts summaries locally without calling a model or translation service. Summaries may be incomplete. To stop reading an app, open **Manage apps**, choose the app, and select **Disconnect**. This clears its usage cache and keeps the original sessions.

The `.local` folder and exported snapshots can contain private project names and usage. Share the GitHub download link instead of your installation folder.

**How do I upgrade?**

Quit Token Atlas, then extract the new ZIP into the original folder. Keep `.local` and your existing settings to retain your connected apps.

## Run from source

Install [Git](https://git-scm.com/downloads) and Node.js, then run the following commands on Windows, macOS, or Linux. No additional npm packages are required.

```sh
git clone https://github.com/Arctic927/token-atlas.git
cd token-atlas
node server.mjs --open
```

If your browser doesn't open, visit [127.0.0.1:43721](http://127.0.0.1:43721/). Press `Ctrl+C` in the terminal to stop the service. The desktop app and browser mode use the same port by default. Close one before starting the other, or set `TOKEN_ATLAS_PORT` to another port.

<details>
<summary>Tests, Windows builds, and classic mode</summary>

- Run `node --test` to run the test suite.
- To build the Windows x64 client, install Visual Studio 2022 or Build Tools with the C++ desktop workload and Windows SDK. Run `.\windows\build.ps1` in Windows PowerShell. The script downloads a pinned WebView2 SDK and verifies its SHA-256 checksum. Set `TOKEN_ATLAS_WEBVIEW2_PACKAGE` to use a local nupkg file.
- Run `.\windows\package.ps1` to build a ZIP and checksum from the current Git commit in `dist`.
- The app includes vector icons. To use icons from your installed Windows apps, run `.\windows\local-icons.ps1` and restart Token Atlas.
- For legacy Codex account and phone features, run `node server.mjs --classic --open`. Classic mode may resume previously configured sharing or uploads. Read the [classic web guide](Web.md) first.

</details>

## Feedback and license

[Open an issue](https://github.com/Arctic927/token-atlas/issues) with your operating system, Node.js version, and app version. Use sample data and leave out personal conversations, file paths, and credentials.

Token Atlas is an independent project released under the [MIT License](LICENSE). Keep the copyright and license notices when redistributing it. See [third-party notices](THIRD-PARTY-NOTICES.txt) for WebView2 Loader, qrcode-generator, and fzstd.
