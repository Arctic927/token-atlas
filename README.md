# Token Atlas

[简体中文](README.zh-CN.md) · [Download for Windows x64](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows-x64.exe) · [Releases and checksums](https://github.com/Arctic927/token-atlas/releases) · [Run from source](#run-from-source)

Token Atlas is a lightweight desktop app that shows how you spend tokens across nine AI tools. The overview combines your connected apps into a single calendar. Pick a day to see the total and each app's share. Click an app to see its projects and a short summary of the work.

**Supported apps** include Codex, Claude, Antigravity, Gemini CLI, OpenCode, DSH NEXT, WorkBuddy, Qwen Code, and Kimi Code.

Token Atlas reads session records on your computer. You don't need a separate account, an API key, or a server.

![Daily token totals with a breakdown by app](docs/overview.png)

All screenshots use sample data.

## Getting started

### Open on Windows

**Download [Token-Atlas-windows-x64.exe](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows-x64.exe) and double-click it.** The EXE includes Node.js 24.24.0. On first launch it unpacks the app and runtime offline into `%LOCALAPPDATA%\Token Atlas` and reuses them on later launches. Allow about 92 MB for unpacking. On supported NTFS drives, v1.8.0 uses Windows compression to reduce the runtime to around 43 MB on disk. The EXE, WebView2 profile and usage cache take additional space.

Already have [Node.js](https://nodejs.org/en/download)? You can use the smaller [Windows ZIP](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows.zip). We recommend Node.js 24 LTS. For 22.x, use 22.15 or later. Extract the entire archive to a writable folder and open `Token Atlas.exe`. Keep the other files next to it. GitHub's **Code → Download ZIP** contains source code only.

Both Windows x64 builds are unsigned and use the system's [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Install it if prompted. On macOS and Linux, [run from source](#run-from-source) in a local browser.

### Connect your first app

Choose an app you've used on this computer and click **Connect automatically**. Token Atlas finds its local records and opens the calendar. If no records are found, complete a session in that app and click **Try again**.

| Choose an app | Connect to local sessions |
| --- | --- |
| ![First launch with nine supported apps](docs/first-run.png) | ![Codex connection dialog](docs/first-connect.png) |

Click a gray icon to connect another app. Click a colored icon to switch calendars. Hover over an icon to see its name. You can leave unused apps gray.

### Compare apps

Select **Overview**, the blue grid to the left of Codex. Each square shows combined usage for one day. The breakdown lists the exact counts and percentages, highest first. Click a row to open that app's projects for the same day. Click **Overview** again to return.

![A single app's daily breakdown by project](docs/preview.png)

Overview uses the selected Codex workspace and each app's own token counts. If an app cannot refresh, a notice identifies any cached or missing usage. Overview snapshots include daily totals by app and exclude project names and summaries.

### Change the language

English is the default. Select the globe in the upper right and choose **Simplified Chinese** or **English**. Token Atlas remembers your choice and keeps the selected day open.

The English view uses local rules to render Chinese project labels, descriptions and hover previews in English. Unrecognized names get a stable alias. If the specific task is unclear, you may see a broader topic. Switch back to Chinese to see the original project names. Neither view changes your files or token counts.

## Using the calendar

| To | How |
| --- | --- |
| Change the date range | Open **Last 12 weeks** next to **Daily usage**. Choose 8 weeks, 12 weeks, 6 months, or a year. Use the arrows to browse earlier periods. Click the date range to return to the current period. |
| Find your busiest day | Click the date on the **Peak day** card. |
| Explore a day | Hover over a square for a preview. Click it for exact usage and the top four projects. Expand the breakdown for all projects and exact counts. |
| Compare dates | Select a square, then use the left and right arrow keys to move by day or the up and down keys to move by row. |
| Refresh usage | Click the day's token total for the counting method and last read time. Click **Refresh** to check for new sessions immediately. |
| Update the standalone app | Click the circled up arrow in the upper right. A red dot means a new release is available. Select **Update and restart** to install it. |
| Save a copy | Click the download icon to export an offline HTML snapshot. You can leave out project summaries. A snapshot shows usage at the time of export and works in both languages. |

## Common questions

**What happens if I don't open Token Atlas for a few days?**

Token Atlas restores the last calendar, displays cached results and picks up new records still on disk. It checks the current app about every 30 seconds while the calendar is visible. Overview checks all connected apps in small batches. Closing the desktop window stops the app.

**Why can't I connect an app?**

The app needs to save local sessions with token counts. For example, Claude needs compatible Claude Code records. A web chat alone won't create those files. If the app stores records elsewhere, check the paths below.

<details>
<summary>Where Token Atlas looks for records</summary>

To use a custom folder, set the corresponding environment variable to an absolute local path and restart Token Atlas. The tilde (`~`) stands for your home directory. An asterisk (`*`) stands for a project or session folder.

| App | Local records | Custom directory |
| --- | --- | --- |
| Codex | `sessions` and `archived_sessions` under `~/.codex` | `CODEX_HOME` points to the data root |
| Claude | Claude Code JSONL in `~/.claude/projects` or under `CLAUDE_CONFIG_DIR`, plus compatible Claude desktop sessions | `TOKEN_ATLAS_CLAUDE_DIR` |
| Antigravity | Under `~/.gemini`, checks `antigravity`, `antigravity-ide`, and `antigravity-cli` for `brain/*/.system_generated/logs/transcript.jsonl` or `transcript_full.jsonl`. Binary-only sessions are unsupported. | `TOKEN_ATLAS_ANTIGRAVITY_DIR` points to the app folder or `brain` |
| Gemini CLI | `~/.gemini/tmp/*/chats`, including JSON snapshots and JSONL logs. `GEMINI_CLI_HOME` changes the parent of `.gemini`. | `TOKEN_ATLAS_GEMINI_DIR` |
| OpenCode | `~/.local/share/opencode/opencode.db` or legacy `storage/message` if the database is absent. Also checks `XDG_DATA_HOME` and `OPENCODE_DB`. | `TOKEN_ATLAS_OPENCODE_DIR` points to the data folder |
| DSH NEXT | JSONL or Zstandard-compressed logs in the `sessions` folder under `~/.dsh` and `DSH_HOME` | `TOKEN_ATLAS_DSH_DIR` |
| WorkBuddy | Request history under `%LOCALAPPDATA%\WorkBuddyExtension\Data` on Windows | `TOKEN_ATLAS_WORKBUDDY_DIR` |
| Qwen Code | JSONL in `~/.qwen/projects/*/chats` and its `archive` folder. Also checks `QWEN_RUNTIME_DIR` or `QWEN_HOME`. | `TOKEN_ATLAS_QWEN_DIR` |
| Kimi Code | `wire.jsonl` under `~/.kimi/sessions` or `KIMI_SHARE_DIR/sessions`. A context file alone has no usable step counts. | `TOKEN_ATLAS_KIMI_DIR` |

</details>

**Why might these counts differ from my account dashboard?**

The calendar groups recorded usage by your computer's time zone. Sessions from other devices, ordinary web chats, deleted files, and requests without token counts may be missing. Apps also count cached tokens differently. If Codex has multiple identifiable workspaces, click the active Codex icon to select one.

**What stays private?**

By default, Token Atlas reads only the apps you connect and keeps sessions on your computer. It extracts summaries locally without calling a model or translation service. Summaries may be incomplete. To stop reading an app, open **Manage apps**, choose the app, and select **Disconnect**. This clears its usage cache and keeps the original sessions.

The `.local` folder and exported snapshots can contain private project names and usage. Share the GitHub download link instead of your installation folder.

**How do I upgrade?**

- **Standalone v1.9.0 or later** — Click the circled up arrow and choose **Update and restart**. The app downloads the EXE, verifies the release signature and SHA-256 digest, replaces the current file and reopens. Keep the EXE in a writable folder. A failed download or verification leaves the old version in place.
- **Earlier standalone versions** — Quit Token Atlas and replace your EXE with the [latest standalone download](https://github.com/Arctic927/token-atlas/releases/latest/download/Token-Atlas-windows-x64.exe) once. Keep your original filename if you use a shortcut. Connections and usage stay in `%LOCALAPPDATA%\Token Atlas`.
- **ZIP** — Quit the app, extract the new ZIP into the original folder and keep `.local`. When switching from ZIP to the single EXE, choose **Connect automatically** again for each app.

The standalone app checks the public GitHub release at startup and periodically while open. You can also select **Check for updates**. These requests send no project, session or usage data. The calendar works offline. Downloading a new EXE requires a click.

## Run from source

Install [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org/en/download) (24 LTS recommended, 22.15+ for 22.x), then run the following commands on Windows, macOS, or Linux. No additional npm packages are required.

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
- Run `.\windows\package.ps1 -Standalone` to build the EXE, ZIP, and `SHA256SUMS.txt` from the current Git commit in `dist`. The build verifies the Node.js archive. Set `TOKEN_ATLAS_NODE_PACKAGE` to use a local copy of `node-v24.24.0-win-x64.zip`. Omit `-Standalone` for the ZIP alone.
- Run `.\windows\test-standalone.ps1` to test the packaged EXE with WebView2 and synthetic sessions.
- Official releases also include `Token-Atlas-windows-x64.exe.sig`. Publish the detached signature with the matching EXE, ZIP and checksums under the exact `vX.Y.Z` tag. The Windows publisher key stays in the signing user's CNG key store. Builds without it cannot be distributed as trusted in-app updates. The detached signature is separate from Windows Authenticode.
- The app includes vector icons. In the ZIP and source builds, `.\windows\local-icons.ps1` can use installed Windows icons for some apps. Restart Token Atlas after running it.
- For legacy Codex account and phone features, run `node server.mjs --classic --open`. Classic mode may resume previously configured sharing or uploads. Read the [classic web guide](Web.md) first.

</details>

## Feedback and license

[Open an issue](https://github.com/Arctic927/token-atlas/issues) with your operating system, Token Atlas version, and affected app. For ZIP and source builds, include your Node.js version. Use sample data and leave out personal conversations, file paths, and credentials.

Token Atlas is an independent project released under the [MIT License](LICENSE). Keep the copyright and license notices when redistributing it. See [third-party notices](THIRD-PARTY-NOTICES.txt) for WebView2 Loader, qrcode-generator, and fzstd. The single EXE includes the Node.js license alongside its runtime.
