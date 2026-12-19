// Keep the folder reader exclusively in the static website. Nothing here
// contacts a server, including progress, cancellation, and account changes.
function localFolder(openView) {
  const t = window.AtlasLocale?.t || ((en,zh) => zh);
  const found = count => t('Sessions found · ' + count, '已找到 ' + count + ' 份会话');
  const el = id => document.getElementById(id);
  const native = window.isSecureContext && typeof window.showDirectoryPicker === 'function';
  const folderInput = el('guest-directory');
  const once = 'webkitdirectory' in folderInput;
  const picker = native || once;
  const drop = el('guest-drop');
  const entry = el('desktop-entry');
  const mobile = navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const drag = !mobile && typeof window.DataTransferItem?.prototype?.webkitGetAsEntry === 'function';
  entry.hidden = mobile;
  const options = el('folder-consent');
  const remember = el('folder-remember');
  const reset = el('guest-reset');
  const stop = el('guest-stop');
  const intro = el('guest-intro');
  const importButton = el('guest-import');
  const defaultIntro = drag ? intro.textContent : t('Select the sessions folder to view usage locally.','选择 sessions 文件夹，在本机查看用量。');
  const code = null /* WORKER */;
  const dbName = 'token-atlas-folder:' + site.pathname;
  const access = {mode:'read'};
  let record, files, pathsForFiles, cache = new Map(), persist = false;
  let pending, restoring = false, retryPermission = false;
  let account, previous, revision = 0;
  let channel;
  try { channel = new BroadcastChannel(dbName); } catch {}

  // Check the record ID inside the same transaction as the write. A stale
  // tab must never restore a folder another tab has forgotten or replaced.
  async function store(action, value) {
    const db = await new Promise((resolve,reject) => {
      const req = indexedDB.open(dbName,1);
      req.onupgradeneeded = () => req.result.createObjectStore('local');
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => reject(new Error('storage'));
    });
    try {
      return await new Promise((resolve,reject) => {
        const tx = db.transaction('local',action === 'get' ? 'readonly' : 'readwrite');
        const table = tx.objectStore('local');
        const req = table.get('sessions');
        let result;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(new Error('storage'));
        req.onsuccess = () => {
          const old = req.result;
          if (action === 'get') { result = old; return; }
          if (action !== 'replace' && old?.id !== value.id) { result = false; return; }
          if (action === 'delete') table.delete('sessions');
          else table.put(value,'sessions');
          result = true;
        };
      });
    } finally { db.close(); }
  }
  const paths = {
    win:['%USERPROFILE%\\.codex\\sessions',t('Go to This PC → C drive → Users → your username.\nOpen .codex and select sessions.','打开「此电脑」→ C 盘 → 用户 → 你的用户名。\n打开 .codex，选中 sessions。'),t('Press Ctrl + L, paste the path and press Enter. Then click Select Folder.','按 Ctrl + L，将路径粘贴到地址栏并回车，再点「选择文件夹」。')],
    mac:['~/.codex/sessions',t('Press ⇧ ⌘ H to go home, then ⇧ ⌘ . to show hidden files.\nOpen .codex and select sessions.','按 ⇧ ⌘ H 进入个人文件夹，按 ⇧ ⌘ . 显示隐藏文件。\n打开 .codex，选中 sessions。'),t('Press ⇧ ⌘ G, paste the path and press Return. Then click Open.','按 ⇧ ⌘ G，粘贴路径并回车，再点「打开」。')],
    linux:['~/.codex/sessions',t('Open your home folder and press Ctrl + H to show hidden files.\nOpen .codex and select sessions.','打开主目录，按 Ctrl + H 显示隐藏文件。\n打开 .codex，选中 sessions。'),t('Press Ctrl + L, paste the path and press Enter.','按 Ctrl + L，粘贴路径并回车。')]
  };
  const systems = [...options.querySelectorAll('[data-os]')];
  function showSystem(os) {
    for (const tab of systems) tab.setAttribute('aria-pressed',String(tab.dataset.os === os));
    el('folder-path').textContent = paths[os][0];
    el('folder-tip').textContent = paths[os][1];
    el('folder-keys').textContent = paths[os][2];
    el('copy-path').textContent = t('Copy','复制');
  }
  systems.forEach(tab => tab.onclick = () => showSystem(tab.dataset.os));
  const platform = navigator.userAgentData?.platform || navigator.platform || '';
  showSystem(/mac|ipad|iphone/i.test(platform) ? 'mac' : /linux/i.test(platform) ? 'linux' : 'win');
  el('copy-path').onclick = async () => {
    const path = el('folder-path');
    try {
      await navigator.clipboard.writeText(path.textContent);
      el('copy-path').textContent = t('Copied','已复制');
    } catch {
      getSelection().selectAllChildren(path);
      el('copy-path').textContent = t('Copy manually','请复制');
    }
  };
  el('folder-cancel').onclick = el('folder-back').onclick = () => options.close();
  el('folder-option').hidden = !native || !once;
  const useHandle = () => native && (remember.checked || !once);
  function explainPicker() {
    el('folder-allow').textContent = useHandle() ? t('Allow access to a custom folder','授权自定义文件夹') : t('Read folder once','本次读取文件夹');
    el('folder-note').textContent = useHandle()
      ? t('Your browser may block persistent access to .codex. It will store the custom folder permission and usage cache. Only use this option if you trust every page on this site.','默认的 .codex 可能受浏览器保护，无法持续授权。自定义目录及统计缓存会保存在浏览器中，仅在信任同一站点的所有页面时使用。')
      : t('Your browser may ask you to confirm an upload. Token Atlas reads these files locally without uploading them. You will need to select them again next time.','系统可能显示「上传」确认。网页只在本机读取文件，不会上传。下次查看需重新选择。');
  }
  remember.onchange = explainPicker;
  explainPicker();
  openFile.hidden = !picker;
  intro.textContent = defaultIntro;
  if (!picker) intro.textContent = t('This browser cannot select folders. Use Chrome or Edge on a computer, or import sessions or a snapshot.','此浏览器不支持选择文件夹。请在电脑 Chrome 或 Edge 中打开，或导入会话和离线快照。');
  else if (!native) intro.textContent = t('Select a Codex sessions folder for one-time access in this browser.','选择 Codex 会话文件夹，本次在浏览器中读取。');
  const say = text => {
    fileStatus.hidden = !text;
    fileStatus.textContent = text || '';
  };
  function busy(active) {
    openFile.disabled = active || !picker;
    importButton.disabled = privateTab.disabled = active;
    reset.hidden = active || !record;
    stop.hidden = !active || !pending;
    if (!active) {
      openFile.textContent = retryPermission ? t('Restore access','重新授权读取') : t('Allow local access','获取本地权限');
      intro.textContent = record ? t('Your sessions folder is saved. Restore access or forget this folder.','已记住 sessions 文件夹，可重新授权或忘记此文件夹。') :
        native ? defaultIntro : intro.textContent;
    }
  }
  function friendly(error) {
    if (error.name === 'NotAllowedError') return t('Read access expired or was denied. Grant access again.','读取权限已失效或被拒绝，请重新授权。');
    if (error.name === 'SecurityError') return t('Folder access is blocked. Open this site directly in your browser and try again.','浏览器阻止了文件夹访问。请直接在浏览器中打开本站后重试。');
    if (error.name === 'NotFoundError') return t('Your saved folder is missing. Forget it and select a new sessions folder.','找不到上次的文件夹。请忘记它，再选择新的 sessions 文件夹。');
    if (error.name === 'NotReadableError') return t('Some sessions are being written or cannot be read right now. Try again shortly.','部分会话正在写入或暂时无法读取，请稍后重试。');
    if (error.name === 'AbortError') return t('Canceled. You can select a folder again at any time.','已取消，随时可以重新选择。');
    if (error.code === 'accountMissing') return t('Previous account not found. Forget the folder, select it again and confirm the account.','未找到此前使用的账号。请忘记文件夹，重新选择后确认账号。');
    if (error.name === 'Error' && error.message && error.message !== 'storage') return error.message;
    return t('Could not read sessions. Check the folder, browser permissions and storage settings.','无法读取会话，请确认文件夹、浏览器权限和存储设置。');
  }

  function run(payload) {
    return new Promise((resolve,reject) => {
      const url = URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
      let worker;
      try { worker = new Worker(url); } finally { URL.revokeObjectURL(url); }
      function finish(action,result) {
        worker.terminate();
        pending = null;
        action(result);
      }
      pending = () => finish(reject,new DOMException('cancel','AbortError'));
      worker.onerror = () => finish(reject,new Error(t('Could not start the local reader. Update your browser and try again.','无法启动本地读取，请更新浏览器后重试。')));
      worker.onmessageerror = () => finish(reject,new Error(t('Your browser cannot read this folder.','浏览器无法读取此文件夹。')));
      worker.onmessage = ({data}) => {
        if (data.failure) return finish(reject,data.failure);
        if (data.view) return finish(resolve,data);
        if (openFile.isConnected) openFile.textContent = data.found ? found(data.found) : t('Reading ','正在读取 ') + data.progress + '%';
      };
      try { worker.postMessage({...payload,zh:window.AtlasLocale?.zh ?? true}); }
      catch (e) { finish(reject,e); }
    });
  }
  stop.onclick = () => pending?.();
  function invalidate() {
    pending?.();
    cache.clear();
    record = files = pathsForFiles = null;
    closing = true;
    document.body.replaceChildren();
    location.reload();
  }
  if (channel) channel.onmessage = event => {
    if (persist && record && event.data !== record.id) invalidate();
  };
  async function disconnect() {
    if (persist && record) {
      try { await store('delete',record); }
      catch {
        const problem = t('Could not remove access. Clear site data in your browser settings.','无法清除授权，请在浏览器的站点设置中清除网站数据。');
        if (openFile.isConnected) say(problem);
        else throw new Error(problem);
        return;
      }
      channel?.postMessage(null);
    }
    invalidate();
  }
  reset.onclick = disconnect;

  async function scan(chosenAccount, replace = false) {
    const folder = record?.handle;
    if (folder && await folder.queryPermission(access) !== 'granted') {
      throw new DOMException('permission','NotAllowedError');
    }
    const task = run({handle:folder,files,paths:pathsForFiles,directory:true,cache,account:chosenAccount});
    if (openFile.isConnected) stop.hidden = false;
    const result = await task;
    if (closing) throw new DOMException('cancel','AbortError');
    const {view} = result;
    cache = result.cache;
    account = view.account;
    const stamp = JSON.stringify([view.today,view.account,view.accounts,view.local,view.errors]);
    if (previous !== stamp) revision++;
    const modified = previous !== stamp;
    previous = stamp;
    if (folder && persist && (modified || replace || record.account !== account)) {
      try {
        const ok = await store(replace ? 'replace' : 'update',{...record,account,cache,version:1});
        if (!ok) { invalidate(); throw new DOMException('cancel','AbortError'); }
        record.account = account;
        if (replace) channel?.postMessage(record.id);
      } catch (error) {
        if (closing) throw error;
        if (replace) persist = false;
        view.folderWarning = t('Your browser could not remember this folder. Select it again next time.','浏览器未能记住文件夹，下次打开时请重新选择。');
      }
    }
    return {...view,snapshot:!folder,liveFolder:!!folder,folderSaved:persist,
      revision,synced:Date.now()};
  }

  async function readFirst(action) {
    say('');
    busy(true);
    openFile.textContent = t('Looking for sessions…','正在查找会话');
    try {
      const task = action();
      stop.hidden = !pending;
      const view = await task;
      if (!closing) openView(view);
    } catch (error) {
      if (closing) return;
      if (record && !persist) { record = null; cache.clear(); }
      if (error.name === 'NotAllowedError') retryPermission = !!record;
      say(friendly(error));
      busy(false);
    }
  }

  async function connect(handle) {
    if (handle.kind !== 'directory' || handle.name !== 'sessions') {
      say(t('Select only the sessions folder inside .codex. Keep the rest of .codex private.','请选择 .codex 下的 sessions 文件夹，切勿选择整个 .codex 目录。'));
      return;
    }
    const old = {record,persist,cache,retryPermission};
    // An unsuccessful first scan must not leave a phantom saved connection.
    files = pathsForFiles = null;
    record = {handle,id:crypto.randomUUID()};
    cache = new Map();
    persist = useHandle();
    retryPermission = false;
    await readFirst(() => scan(undefined,true));
    if (!unlocked && !closing) {
      ({record,persist,cache,retryPermission} = old);
      busy(false);
    }
  }
  openFile.onclick = () => {
    if (retryPermission && record) {
      readFirst(async () => {
        if (await record.handle.requestPermission(access) !== 'granted') {
          throw new DOMException('permission','NotAllowedError');
        }
        retryPermission = false;
        return scan(record.account);
      });
    } else {
      remember.checked = false;
      explainPicker();
      options.showModal();
    }
  };
  el('folder-allow').onclick = async () => {
    options.close();
    say('');
    if (!useHandle()) { folderInput.click(); return; }
    try {
      const handle = await window.showDirectoryPicker({id:'codex-sessions',mode:'read'});
      await connect(handle);
    } catch (e) {
      remember.checked = false;
      explainPicker();
      say(e.name === 'AbortError' || e.name === 'NotAllowedError'
        ? t('Access was not granted. If the browser warns about system files, cancel and choose Read folder once or use the desktop app.','未完成授权。若提示包含系统文件，请取消并使用「本次读取文件夹」，或通过电脑版自动读取。')
        : friendly(e));
    }
  };
  // An explicit one-time import must not open the previously remembered
  // handle, carry over its account, or replace its cache in IndexedDB.
  async function importOnce(source) {
    if (closing || unlocked || privateTab.disabled) return;
    const old = {record,cache,persist,retryPermission,account};
    await readFirst(async () => {
      const incoming = await source();
      record = null;
      account = undefined;
      persist = retryPermission = false;
      cache = new Map();
      files = incoming.files;
      pathsForFiles = incoming.paths;
      return scan();
    });
    if (!closing && !unlocked) {
      ({record,cache,persist,retryPermission,account} = old);
      files = pathsForFiles = null;
      busy(false);
    }
  }
  folderInput.onchange = () => {
    if (!folderInput.files.length) return;
    const chosen = Array.from(folderInput.files);
    folderInput.value = '';
    importOnce(() => ({files:chosen,paths:chosen.map(f => f.webkitRelativePath)}));
  };
  if (drag) {
    const canDrop = () => !closing && !unlocked && !privateTab.disabled && !options.open && !el('guest-pane').hidden;
    window.addEventListener('dragover', e => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = canDrop() ? 'copy' : 'none';
      drop.classList.toggle('dragging',canDrop());
    });
    window.addEventListener('dragleave',e => {
      if (!e.relatedTarget) drop.classList.remove('dragging');
    });
    window.addEventListener('drop',e => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      drop.classList.remove('dragging');
      if (canDrop()) importOnce(() => droppedSessions(e.dataTransfer,
        count => { openFile.textContent = found(count); }));
    });
  }
  importButton.onclick = () => fileInput.click();
  fileInput.onchange = () => {
    if (!fileInput.files.length || closing || unlocked) return;
    const chosen = Array.from(fileInput.files);
    fileInput.value = '';
    readFirst(async () => (await run({files:chosen,directory:false})).view);
  };
  folderInput.oncancel = fileInput.oncancel = () => say(t('Selection canceled.','已取消选择。'));

  async function restore() {
    if (!native || restoring) return;
    restoring = true;
    busy(true);
    openFile.textContent = t('Checking local access…','正在检查本地权限');
    try {
      const saved = await store('get');
      if (!saved || saved.handle?.name !== 'sessions' || saved.handle.kind !== 'directory') return;
      const status = await saved.handle.queryPermission(access);
      persist = true;
      record = {id:saved.id,handle:saved.handle,account:saved.account};
      if (saved.version === 1 && saved.cache instanceof Map) cache = saved.cache;
      if (status !== 'granted') {
        retryPermission = status === 'prompt';
        say(t('Folder access expired. Grant access again.','文件夹读取权限已失效，请重新授权。'));
        return;
      }
      await readFirst(() => scan(record.account));
    } catch { /* Browser storage may be disabled. Manual selection still works. */ }
    finally { restoring = false; if (!unlocked && !closing) busy(false); }
  }
  busy(false);
  return {restore,disconnect,refresh:async chosen => {
    try { return await scan(chosen || account); }
    catch (error) {
      if (error.name === 'NotAllowedError' && persist) invalidate();
      throw Object.assign(new Error('folder'),{displayReason:friendly(error)});
    }
  }};
}
