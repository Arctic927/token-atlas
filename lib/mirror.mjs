import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const asset = (file, encoding = 'utf8') => readFileSync(new URL('../web/' + file, import.meta.url), encoding);
const day = /^\d{4}-\d\d-\d\d$/;
const count = n => Number.isSafeInteger(n) && n >= 0;
const text = s => typeof s === 'string' ? s : '';

// Call only with the same filtered project summaries as a paired phone.
// Keep the allow-list here independent of new fields in the desktop API.
function publicView(view) {
  if (!day.test(view.today)) throw new Error('invalid date');
  const published = Date.now();
  const state = {
    today: view.today, timezone: text(view.timezone),
    remote: true, mirror: true, snapshot: false, published, revision: published,
    synced: count(view.synced) ? view.synced : null,
    status: view.status === 'online' ? 'online' : 'offline',
    devices: count(view.devices) ? view.devices : 1,
    errors: count(view.errors) ? view.errors : 0, cloud: {}, local: {}
  };
  for (const [date, tokens] of Object.entries(view.cloud || {})) {
    if (day.test(date) && count(tokens)) state.cloud[date] = tokens;
  }
  for (const [date, projects] of Object.entries(view.local || {})) {
    if (!day.test(date) || !Array.isArray(projects)) continue;
    state.local[date] = projects.filter(p => count(p.tokens)).map(p => ({
      name: text(p.name), tokens: p.tokens, summary: text(p.summary), preview: text(p.preview)
    }));
  }
  return state;
}

// usage.bin = 12-byte IV || ciphertext || 16-byte authentication tag.
export function seal(view, key) {
  if (typeof key !== 'string' || key.length !== 43) throw new Error('invalid key');
  const raw = Buffer.from(key, 'base64url');
  if (raw.length !== 32 || raw.toString('base64url') !== key) throw new Error('invalid key');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', raw, iv);
  return Buffer.concat([iv, cipher.update(JSON.stringify(publicView(view)), 'utf8'),
    cipher.final(), cipher.getAuthTag()]);
}

const lock = `
<section id="mirror-lock" aria-labelledby="mirror-title">
  <div class="card">
    <h1 id="mirror-title"><img src="./icon.png" width="52" height="52" alt="">Token Atlas</h1>
    <div class="welcome-switch" role="group" aria-label="Calendar source" data-zh-aria-label="打开方式">
      <button id="guest-tab" aria-pressed="true" aria-controls="guest-pane" data-zh="本地查看">Local files</button>
      <button id="mirror-tab" aria-pressed="false" aria-controls="mirror-pane" data-zh="个人日历">My calendar</button>
    </div>
    <div id="guest-pane">
      <div id="desktop-entry">
        <a id="desktop-open" href="http://127.0.0.1:43721/open" target="_blank" rel="noopener noreferrer">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M7 21h10m-5-4v4"/></svg>
          <span data-zh="通过电脑版自动读取">Open desktop calendar</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19 19 5M6 5h13v13"/></svg>
        </a>
        <p data-zh="请先在本机启动 Token Atlas 电脑版">Start Token Atlas on this computer first.</p>
      </div>
      <input id="guest-files" type="file" multiple accept=".jsonl,.html,.htm" hidden>
      <input id="guest-directory" type="file" multiple webkitdirectory hidden>
      <div id="guest-drop">
        <svg width="32" height="32" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21V7a2 2 0 0 1 2-2h6l3 3h9a2 2 0 0 1 2 2v2"/><path d="M3 21a2 2 0 0 0 2 2h17a2 2 0 0 0 2-1.6L26 13H7L5 21a1 1 0 0 1-2 0Z"/></svg>
        <p id="guest-intro" data-zh="拖入 sessions 文件夹">Drop the sessions folder here</p>
        <button id="guest-open" data-zh="获取本地权限">Allow local access</button>
      </div>
      <button id="guest-stop" hidden data-zh="取消读取">Cancel import</button>
      <p id="guest-message" role="status" hidden></p>
      <button id="guest-reset" hidden data-zh="忘记文件夹">Forget folder</button>
      <div class="local-privacy"><svg width="17" height="17" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5L12 2Z"/><path d="m8 11 3 3 5-5"/></svg><span data-zh="仅在此浏览器处理，文件不会上传">Files stay in your browser.</span></div>
      <button id="guest-import" data-zh="导入单独的会话或离线快照">Import sessions or a snapshot</button>
    </div>
    <dialog id="folder-consent" aria-labelledby="folder-title" aria-describedby="folder-detail">
      <div class="section-top">
        <h2 id="folder-title" data-zh="导入本机会话">Import local sessions</h2>
        <button id="folder-cancel" class="icon" aria-label="Cancel" data-zh-aria-label="取消"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 6 12 12M6 18 18 6"/></svg></button>
      </div>
      <p id="folder-detail"><span data-zh="只需选中">Select the</span> <b>sessions</b> <span data-zh="文件夹，所有日期会一起读取。请勿选择上一级">folder to read all dates. Avoid selecting its parent folder</span> <b>.codex</b><span data-zh="。">.</span></p>
      <div class="folder-guide">
        <div class="folder-systems" role="group" aria-label="Operating system" data-zh-aria-label="操作系统">
          <button data-os="win" aria-pressed="true">Windows</button>
          <button data-os="mac" aria-pressed="false">macOS</button>
          <button data-os="linux" aria-pressed="false">Linux</button>
        </div>
        <p id="folder-tip"></p>
        <details id="folder-shortcut"><summary data-zh="复制完整路径">Copy full path</summary>
          <div class="folder-path"><code id="folder-path"></code><button id="copy-path" data-zh="复制">Copy</button></div>
          <p id="folder-keys"></p>
        </details>
      </div>
      <label id="folder-option"><input id="folder-remember" type="checkbox"><span data-zh="记住自定义目录（仅限非受保护位置）">Remember a custom folder (unprotected locations only)</span></label>
      <p id="folder-note"></p>
      <button id="folder-allow" data-zh="本次读取文件夹">Read folder once</button>
      <button id="folder-back" data-zh="取消">Cancel</button>
    </dialog>
    <div id="mirror-pane" hidden>
      <p id="mirror-message" role="status" data-zh="使用电脑版生成的个人链接或密钥解锁。">Use the private link or key from the desktop app.</p>
      <input id="mirror-key" type="password" autocomplete="off" spellcheck="false"
        aria-label="Private link or key" data-zh-aria-label="个人链接或密钥" placeholder="Paste the private link or key" data-zh-placeholder="粘贴个人链接或密钥" maxlength="4096">
      <label><input id="mirror-remember" type="checkbox"><span data-zh="在这台私人设备上记住密钥">Remember the key on this personal device</span></label>
      <button id="mirror-open" data-zh="打开日历">Open calendar</button>
    </div>
    <noscript>Enable JavaScript and reopen this page.</noscript>
  </div>
</section>`;

const lockStyles = `
body.mirror-locked>:not(#mirror-lock){display:none!important}
#mirror-lock{display:grid;place-items:center;min-height:94vh;min-height:94svh;padding:20px}
#mirror-lock .card{width:min(408px,100%);min-width:0;padding:28px clamp(18px,6vw,30px);text-align:center;box-shadow:0 12px 60px #1a3b7010}
#mirror-lock #language-picker{width:fit-content;margin:0 0 8px auto}
#mirror-title{display:flex;align-items:center;justify-content:center;gap:4px;font-size:27px;letter-spacing:-.9px}
#mirror-lock p{font-size:15px;line-height:1.65;margin:22px 0;text-wrap:pretty}
.welcome-switch{display:grid;grid-template-columns:1fr 1fr;border-radius:14px;background:#f0f3f9;padding:4px;margin-top:20px}
.welcome-switch button{min-height:37px;font-weight:550;border-radius:11px;font-size:15px}
.welcome-switch button[aria-pressed=true]{background:white;color:var(--blue);box-shadow:0 2px 5px #112e6212}
#mirror-key,#mirror-open,#guest-open{display:block;width:100%;padding:14px;border-radius:14px;font:inherit}
#mirror-key{background:#f4f6fa;border:1px solid var(--line);font-size:16px}
#mirror-lock label{display:flex;align-items:center;gap:8px;font-size:15px;margin:15px 0}
#mirror-remember{accent-color:var(--blue);width:18px;height:18px}
#mirror-open,#guest-open{background:var(--blue);color:white;font-weight:600}
#mirror-open:disabled,#guest-open:disabled{opacity:.65}
#desktop-open{display:flex;align-items:center;justify-content:center;gap:9px;background:var(--blue);color:white;text-decoration:none;min-height:49px;border-radius:14px;margin-top:22px;font-size:16px;font-weight:600}
#mirror-lock #desktop-entry p{font-size:14px;margin:10px 0 0}
#guest-drop{margin-top:20px;border:1.5px dashed #bccfed;background:#f7faff;border-radius:17px;padding:18px 12px 16px;transition:background .15s,border-color .15s}
#guest-drop>svg{display:block;color:var(--blue);margin:auto;pointer-events:none}
#guest-drop.dragging{background:#e1edff;border-color:var(--blue)}
#mirror-lock #guest-intro{margin:6px 0 11px;font-size:15px;font-weight:550}
#guest-drop #guest-open{background:#e4efff;color:#1055c9;width:auto;padding:10px 24px;margin:auto;font-size:15px}
#guest-drop #guest-open:disabled::before{border-color:#adcafc;border-top-color:currentColor}
#desktop-entry[hidden]+input+input+#guest-drop #guest-open{background:var(--blue);color:white}
#folder-shortcut{margin-top:12px;font-size:14px}
#folder-shortcut summary{cursor:pointer;color:var(--blue)}
#mirror-lock #folder-consent #folder-keys{font-size:14px;margin:6px 0 0}
.local-privacy{display:flex;align-items:center;justify-content:center;gap:5px;margin-top:19px;color:#11664c;font-size:14px;line-height:1.55}
#guest-import,#guest-stop,#guest-reset,#folder-back{display:block;color:var(--blue);margin:12px auto 0;font-size:15px;min-height:36px}
#guest-import{border-top:1px solid var(--line);margin-top:20px;padding-top:19px;width:100%}
#guest-message{color:#a23920}
#guest-open:disabled::before{content:"";display:inline-block;width:13px;height:13px;border-radius:50%;border:2px solid #ffffff60;border-top-color:white;animation:spin 1s linear infinite;margin-right:8px;vertical-align:-2px}
#folder-consent{width:min(456px,94%);padding:22px clamp(17px,4vw,26px) 12px;text-align:left}
#folder-consent::backdrop{background:#14224055;backdrop-filter:blur(5px)}
#folder-cancel{margin-right:-8px;background:#f2f5f9;color:#44526c;width:32px;height:32px}
#mirror-lock #folder-consent p{margin:14px 0 18px;text-wrap:wrap;overflow-wrap:anywhere}
#folder-consent label{cursor:pointer;font-weight:550;line-height:1.5;margin-top:20px}
#folder-remember{accent-color:var(--blue);width:18px;height:18px;margin:0;flex-shrink:0}
.folder-guide{background:#f3f6fb;border-radius:16px;padding:14px}
.folder-systems{display:flex;gap:4px}
.folder-systems button{border-radius:9px;font-size:14px;font-weight:600;flex:1;min-height:34px}
.folder-systems button[aria-pressed=true]{background:white;color:var(--blue);box-shadow:0 1px 4px #10224a17}
.folder-path{display:flex;align-items:center;gap:6px;justify-content:space-between;margin-top:11px}
#folder-path{font:600 clamp(11px,3.5vw,14px)/1.5 ui-monospace,Consolas,monospace;overflow-wrap:anywhere;user-select:all}
#copy-path{color:var(--blue);font-size:14px;min-width:46px;min-height:36px;font-weight:550}
#mirror-lock #folder-consent #folder-tip{margin:13px 0 0;font-size:15px;line-height:1.7;white-space:pre-line}
#mirror-lock #folder-consent #folder-note{font-size:14px;line-height:1.55}
#folder-allow{background:var(--blue);border-radius:14px;min-height:48px;font-size:16px;color:white;width:100%;font-weight:600}
#folder-back{margin-top:7px}
.folder-account{display:block;width:100%;padding:12px;margin-top:12px;border:0;border-radius:12px;color:var(--blue);background:var(--tint);font:inherit}
.folder-remove{color:#be351c;font-weight:500}
.tools:has(#close-file.folder-live) #status span{display:none}
@media(max-width:415px){
 #copy-path{min-width:33px;font-size:13px}
 #folder-consent .folder-guide{padding:12px}
 .tools:has(#close-file.folder-live) #sync{min-width:68px}
 .tools:has(#close-file.folder-live) #sync-label{display:none}
 .tools:has(#close-file.folder-live) #sync-short{display:inline}
 #close-file.folder-live{font-size:13px;margin:0 4px}
}
`;

// Site assets never contain the decryption key or a subscriber's data.
export function buildSite() {
  const worker = ['fzstd.js','zstd.js','guest.js','folder-worker.js'].map(name => asset(name)).join('\n;\n');
  const script = ['project-locale.js','locale.js','unlock.js'].map(name=>asset(name)).join('\n;\n')
    .replace('/* GUEST */', () => asset('drop.js') + '\n' + asset('folder.js'))
    .replace('null /* WORKER */', () => JSON.stringify(worker).replaceAll('<','\\u003c'))
    .replace('/* APP */', () => asset('app.js')).replace(/\r\n?/g, '\n');
  const hash = createHash('sha256').update(script).digest('base64');
  const csp = "default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'; " +
    "manifest-src 'self'; img-src 'self' data:; worker-src blob:; style-src 'unsafe-inline'; script-src 'sha256-" + hash + "'";
  const html = asset('index.html')
    .replace('<!-- MOBILE -->', '<meta http-equiv="Content-Security-Policy" content="' + csp + '">' +
      '<link rel="apple-touch-icon" href="./icon.png"><link rel="manifest" href="./app.webmanifest">')
    .replace('/* SHEET */', () => asset('style.css') + lockStyles)
    .replace('<body>', () => '<body class="mirror-locked">' + lock)
    .replace('/* STATE */', '{}')
    .replace('/* SCRIPT */', () => script);
  const manifest = JSON.parse(asset('app.webmanifest'));
  manifest.start_url = manifest.scope = './';
  manifest.icons[0].src = './icon.png';
  return {'index.html': html, 'app.webmanifest': JSON.stringify(manifest), 'icon.png': asset('icon.png', null)};
}
