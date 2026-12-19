(() => {
  'use strict';
  const t = window.AtlasLocale?.t || ((en,zh) => zh);
  // Only the lock card is visible until a source has been opened.
  const picker = document.getElementById('language-picker');
  if (picker) document.getElementById('mirror-title').before(picker);
  const site = new URL('./', location.href);
  const storageID = 'token-atlas:' + site.pathname;
  let initial = location.hash;
  if (initial) history.replaceState(null, '', location.pathname);
  const input = document.getElementById('mirror-key');
  const button = document.getElementById('mirror-open');
  const remember = document.getElementById('mirror-remember');
  const message = document.getElementById('mirror-message');
  const fileInput = document.getElementById('guest-files');
  const openFile = document.getElementById('guest-open');
  const fileStatus = document.getElementById('guest-message');
  const guestTab = document.getElementById('guest-tab');
  const privateTab = document.getElementById('mirror-tab');
  let key, unlocked = false, saved = '', closing = false;

  /* GUEST */

  function showPrivate(personal) {
    document.getElementById('guest-pane').hidden = personal;
    document.getElementById('mirror-pane').hidden = !personal;
    guestTab.setAttribute('aria-pressed',String(!personal));
    privateTab.setAttribute('aria-pressed',String(personal));
  }
  guestTab.onclick = () => { if (!button.disabled) showPrivate(false); };
  privateTab.onclick = () => { if (!privateTab.disabled) showPrivate(true); };
  const directory = localFolder(data => {
    if (closing || unlocked) return;
    unlocked = true;
    input.value = '';
    key = null;
    saved = '';
    enter(data);
  });
  window.atlasFolder = directory;

  function enter(view) {
    if (picker) document.getElementById('status').before(picker);
    document.getElementById('mirror-lock').remove();
    document.body.classList.remove('mirror-locked');
    document.getElementById('state').textContent = JSON.stringify(view);
    start();
  }

  const format = /^[\w-]{43}$/;
  function extract(value) {
    if (format.test(value)) return value;
    let url;
    try { url = new URL(value, site); } catch { return ''; }
    if (url.origin !== site.origin || (url.pathname !== site.pathname &&
        url.pathname !== site.pathname + 'index.html')) return '';
    return url.hash.match(/^#key=([\w-]{43})$/)?.[1] || '';
  }

  async function read() {
    const res = await fetch('./usage.bin', {cache:'no-store', mode:'same-origin',
      redirect:'error', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(12000)});
    if (!res.ok) throw Object.assign(new Error('http'),{status:res.status});
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length < 29) throw new Error('payload');
    const json = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12)},key,bytes.subarray(12));
    const view = JSON.parse(new TextDecoder().decode(json));
    if (!view.mirror || !view.remote || view.snapshot || !view.local || !view.cloud) throw new Error('payload');
    return view;
  }

  function describeMirrorFailure(error) {
    if (!navigator.onLine) return t('You are offline. Reconnect and try again.','网络已断开，请联网后重试。');
    if (error.name === 'TimeoutError' || error.name === 'AbortError') return t('Connection timed out. Check your network and try again.','连接超时，请检查网络后重试。');
    if (error.status === 401 || error.status === 403) return t('Access denied. Check read permissions for the usage file.','网站拒绝访问，请检查数据文件的读取权限。');
    if (error.status === 404) return t('The usage file is missing. Upload it again from your computer.','网站缺少用量文件，请从电脑重新上传。');
    if (error.status === 429) return t('Too many requests. Try again later.','请求过于频繁，请稍后重试。');
    if (error.status >= 500) return t('The site is temporarily unavailable. Try again later.','网站暂时不可用，请稍后重试。');
    if (error.message === 'payload' || error instanceof SyntaxError) return t('The usage file is incomplete. Upload it again from your computer.','用量文件不完整，请从电脑重新上传。');
    if (error.name === 'OperationError') return t('Could not unlock this calendar. Use the latest private link or key.','无法解锁，请使用最新的个人链接或密钥。');
    return t('Could not reach the site. Check the address and your connection.','暂时无法连接网站，请检查网络和网站地址。');
  }

  function forget() {
    try { localStorage.removeItem(storageID); } catch {}
  }
  function remembered() {
    try { return localStorage.getItem(storageID) || ''; } catch { return ''; }
  }
  function lock() {
    if (closing) return;
    closing = true;
    key = null;
    saved = '';
    document.body.replaceChildren();
    location.reload();
  }
  window.lockMirror = () => { forget(); lock(); };
  window.readMirror = async () => {
    try { return await read(); }
    catch (e) {
      // A rotated key must not leave the previous account on screen.
      if (!closing && e.name === 'OperationError') {
        if (saved && saved === remembered()) forget();
        lock();
      }
      throw Object.assign(new Error('mirror'),{displayReason:describeMirrorFailure(e)});
    }
  };
  // A second tab may have forgotten the key while this one was suspended.
  function recheck() {
    if (saved && saved !== remembered()) lock();
  }
  window.addEventListener('storage', recheck);
  window.addEventListener('pageshow', recheck);
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#key=')) location.reload();
  });

  async function unlock() {
    if (closing || unlocked || button.disabled) return;
    const value = extract(input.value.trim());
    if (!value) {
      message.textContent = t('Paste the full private link or key for this calendar.','请粘贴这个日历的完整个人链接或密钥。');
      input.focus();
      return;
    }
    button.disabled = true;
    button.textContent = t('Reading…','正在读取');
    message.textContent = t('Opening calendar…','正在打开日历…');
    let view;
    try {
      const encoded = value.replaceAll('-','+').replaceAll('_','/');
      const raw = atob(encoded);
      if (btoa(raw) !== encoded + '=') throw new Error('format');
      key = await crypto.subtle.importKey('raw', Uint8Array.from(raw,c => c.charCodeAt(0)),
        'AES-GCM', false, ['decrypt']);
      view = await read();
    } catch (e) {
      key = null;
      if (closing) return;
      button.disabled = false;
      button.textContent = t('Try again','重新打开');
      if (e.name === 'OperationError' || e.message === 'format') {
        if (saved && saved === remembered()) forget();
        saved = '';
        message.textContent = t('Could not unlock this calendar. Use the latest private link or key.','无法解锁，请使用最新的个人链接或密钥。');
        input.value = '';
      } else {
        message.textContent = describeMirrorFailure(e);
      }
      return;
    }
    recheck();
    if (closing) return;
    unlocked = true;
    saved = '';
    if (remember.checked) {
      try { localStorage.setItem(storageID, value); saved = value; } catch {}
    } else forget();
    input.value = '';
    enter(view);
  }

  if (!window.isSecureContext || !crypto.subtle || !['http:','https:'].includes(location.protocol)) {
    message.textContent = t('Open this calendar over HTTPS in a secure browser.','请使用支持安全连接的浏览器打开日历的 HTTPS 地址。');
    input.disabled = button.disabled = remember.disabled = true;
    return;
  }
  input.onkeydown = event => { if (event.key === 'Enter') unlock(); };
  button.onclick = unlock;
  saved = remembered();
  if (initial || saved) {
    showPrivate(true);
    input.value = initial || saved;
    initial = '';
    if (saved && extract(input.value) === saved) {
      remember.checked = true;
      unlock();
    } else {
      saved = '';
      message.textContent = t('Private link received. Confirm to open the calendar on this device.','已收到个人链接，确认在此设备上打开日历。');
    }
  } else void directory.restore();

  function start() {
    /* APP */
  }
})();
