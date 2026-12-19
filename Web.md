# View Token Atlas on your phone

This guide covers the optional **legacy classic mode** for Codex. The default [desktop app](README.md) keeps usage on your computer and leaves phone sync off.

Close the desktop app before starting classic mode. Run this command in the Token Atlas folder.

```sh
node server.mjs --classic --open
```

Classic mode can resume previously configured sharing and uploads. If you already have a site, you can open your calendar right away. For a new installation, start with [Set up a personal site](#set-up-a-personal-site).

## Open your personal calendar

1. On your computer, click your profile picture and choose **Open on phone**. In the classic Windows client, you can also click **Phone** in the toolbar.
2. Scan the QR code with your phone. Check that the address belongs to your own HTTPS site, then tap **Open calendar**.
3. On a private device, you can select **Remember the key on this personal device**. The same browser will unlock the calendar automatically on future visits.

**Keep your private link, QR code and key to yourself.** The link includes the decryption key. The page removes the key fragment from the address bar after opening the link. To remove a saved key from the current browser, tap the information icon and choose **Lock and forget key**.

After you clear site data, switch browsers or add the site to your home screen, you may need to unlock it again. Choose **My calendar** and paste the private link or key from your computer.

## Share the site with others

Share only the public site address. Remove the `#` and everything after it. First-time visitors start on **Local files** and can view their own usage on the computer where they use Codex. Desktop Chrome or Edge is recommended.

### Open the desktop calendar

Start Token Atlas on the computer, then select **Open desktop calendar** on the site. The local calendar opens in a new tab and the desktop app locates the session folder. This shortcut uses local port `43721`. It gives the public site no access to the desktop data API.

If the connection fails, check that Token Atlas is running. If you changed the port, open the local address shown by the app directly.

### Read a folder once

Drag the `sessions` folder into the dashed area or select **Allow local access** → **Read folder once**. Select only `sessions` inside `.codex`.

- **Windows** — Open **This PC** → **C:** → **Users** → your username → `.codex` → `sessions`. The default path is `%USERPROFILE%\.codex\sessions`.
- **macOS and Linux** — Select the corresponding tab in the dialog for instructions. The default path is `~/.codex/sessions`.
- **Custom location** — If you set `CODEX_HOME`, choose the `sessions` folder inside that directory.

The browser may ask you to confirm an upload. Token Atlas processes the files in the browser and keeps them on the device. You will need to select the folder again next time.

If the browser reports that the folder contains system files, cancel the selection. Chromium’s [sensitive directory protections](https://chromium.googlesource.com/chromium/src.git/+/HEAD/chrome/browser/file_system_access/blocklist_policy.md) can prevent persistent access to `.codex` in your home directory. The [browser directory picker](https://developer.mozilla.org/en-US/docs/Web/API/Window/showDirectoryPicker) also cannot start at an arbitrary absolute path on the first visit. If one-time access is blocked too, use the desktop app or an offline snapshot. Leave your system permissions unchanged.

### Remember a custom folder

Select **Remember a custom folder** only if your sessions are already in a location the browser allows. While permission remains valid, the page checks for changes when it opens, when you return to the tab and once a minute while the tab is visible. Use **Folder** in the upper right to switch accounts or forget the folder and clear its cache. You can also revoke access in your browser’s site settings.

The page scans subfolders for `.jsonl` and `.jsonl.zst` files. The first scan of a large folder may take time. Later scans reuse totals for unchanged files. The local cache stores project names, dates, token counts and usage categories. It excludes conversation text, raw account identifiers and file path strings.

Only remember a folder on a private device and a site you trust. Other pages on the same origin (the same protocol, host and port) may have access to the browser’s stored data.

### Import individual sessions or a snapshot

Select **Import sessions or a snapshot** and choose one of the following options.

- **Codex sessions** — Select one or more uncompressed `.jsonl` files from the same account and workspace. Only the selected sessions count toward usage. Token Atlas infers categories from keywords in prompts. Older files may need to be opened individually.
- **Offline snapshot** — Select one HTML snapshot exported from Token Atlas. The page reads the saved usage and summaries without running scripts from the imported file.

Click **Close file** to clear the current view. Guest files stay in the browser. Token Atlas stores no guest profiles on the server and requires no account, password, cookies, API key or `auth.json`. The web server may still keep standard HTTP access logs.

The [official website sign-in flow](https://developers.openai.com/siwc/website) requires a backend to exchange the authorization code. Website sign-in does not grant access to your complete Codex usage history or project details. To retrieve account usage automatically, use a clean installation of Token Atlas on your own computer, sign in to Codex locally and run classic mode.

## How updates work

Classic mode reads account usage and project activity on your computer. Daily project details and summaries come from local sessions. Token Atlas filters potentially sensitive content, encrypts the calendar with AES-256-GCM and uploads it over SFTP using the system’s OpenSSH client. The browser decrypts the file locally with your key. The server only serves static files, so no application backend, database or Codex installation is required there.

- **Computer** — While classic mode runs, it checks local sessions about every 30 seconds and syncs account usage about every 10 minutes. Restart classic mode after rebooting. Select **Refresh** to check for changes and upload sooner.
- **Phone** — The page retrieves the latest upload when you open it, return to it, reconnect to the internet or tap **Refresh**. While visible, it also checks every minute. If the computer is off, the last successful upload remains available. The page shows the data timestamp if the last upload was on a previous day.
- **Errors** — Read the error at the top of the calendar on your computer, then select **Retry**. Your phone cannot wake the computer or force an account sync.
- **Stop uploads** — Open **Self-hosted site** and choose **Stop automatic uploads**. Existing files remain on the server.

## Set up a personal site

Each site is tied to one account. Skip this section if your site is already configured.

### 1. Choose a trusted HTTPS host

Use a static site or subdirectory under your control. A dedicated origin isolates browser storage. Scripts running on other pages with the same protocol, host and port could read a remembered key. Leave **Remember the key on this personal device** off on a shared site. Restrict who can modify the files and server configuration.

### 2. Generate and upload the site files

In classic mode, click your profile picture and choose **Self-hosted site** → **Create site files**. Alternatively, after signing in to Codex, run `node server.mjs --web` from the Token Atlas folder.

Upload only these five files from the folder shown by Token Atlas. Keep `.local`, the desktop application, private HTML snapshots and credentials off the server.

| File | Purpose |
| --- | --- |
| `index.html` | Read-only calendar and unlock screen |
| `icon.png` | Home screen icon |
| `app.webmanifest` | Web app settings |
| `usage.bin` | Encrypted daily totals, project names and summaries |
| `atlas-<site-id>.txt` | Site marker checked before automatic uploads. Keep the original filename. |

### 3. Configure the web server

Disable directory listings and prevent script injection. Set `Cache-Control: no-store` for `usage.bin` and serve the manifest as `application/manifest+json`. Only the SFTP client needs read access to the marker file. Keep your computer’s local ports off the public internet.

### 4. Enable automatic uploads

Verify the server’s SSH host key fingerprint and confirm that key-based OpenSSH authentication works from your computer. Use an SFTP account limited to reading and writing the target directory.

Run the following commands from the Token Atlas folder. Replace `0123456789ab` with the 12-character site ID shown in the app. Substitute your own HTTPS address, SSH user and host, and target directory.

```powershell
node server.mjs --web-address 0123456789ab https://atlas.example.com/token-atlas/
node server.mjs --web-sync 0123456789ab user@host:/var/www/token-atlas
```

Token Atlas checks the site marker, uploads the encrypted data under a temporary filename and renames it to `usage.bin`. To stop uploads, run `node server.mjs --web-sync 0123456789ab off` with your own site ID.

Automatic uploads update only the data. To upgrade the site itself, regenerate the site files and replace the static assets on the server. A ZIP archive contains only the version available when it was created.

**If your key leaks**, stop uploads and remove the encrypted file from the server. Locking the page cannot revoke previously shared links or downloaded copies. Keep a private backup of the `.local` folder on your computer.

## Add the calendar to your home screen

- **iPhone** — In Safari, tap **Share** → **Add to Home Screen** → **Open as Web App** → **Add**. See the [iPhone User Guide](https://support.apple.com/guide/iphone/iphea86e5236/ios).
- **Android** — In Chrome, tap **More** → **Add to Home screen** → **Install**. See [Chrome Help](https://support.google.com/chrome/answer/9658361?hl=en&co=GENIE.Platform%3DAndroid).
