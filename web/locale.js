// The UI language is a per-browser preference, independent of account data.
// An exported calendar also carries the language chosen at export time.
window.AtlasLocale = (() => {
  'use strict';
  const root = document.documentElement;
  const preference = 'token-atlas:language';
  const picker = document.getElementById('language');
  const previous = history.state?.atlasView;
  let language = previous?.language || root.dataset.exportLanguage;
  if (!language) {
    try { language = localStorage.getItem(preference); } catch {}
  }
  const zh = language === 'zh-CN';
  const t = (en,cn) => zh ? cn : en;
  root.lang = picker.value = t('en','zh-CN');
  picker.previousElementSibling.textContent = t('EN','中文');
  if (zh) {
    for (const el of document.querySelectorAll('[data-zh]')) el.textContent = el.dataset.zh;
    for (const attr of ['aria-label','title','placeholder']) {
      for (const el of document.querySelectorAll('[data-zh-' + attr + ']')) {
        el.setAttribute(attr,el.getAttribute('data-zh-' + attr));
      }
    }
  }

  // Only transient display state crosses the reload. Never store conversations
  // or workspace names in navigation history.
  let currentView;
  picker.onchange = () => {
    const next = picker.value;
    if (next === root.lang) return;
    if (!root.dataset.exportLanguage) {
      try { localStorage.setItem(preference,next); } catch {}
    }
    history.replaceState({...history.state,atlasView:{language:next,...currentView?.()}},'');
    location.reload();
  };
  function bindCalendar(read,restore) {
    currentView = read;
    if (!previous) return;
    const {selected,end,weeks,expanded,memory} = previous;
    // Leave only the language for pages where storage is unavailable.
    history.replaceState({...history.state,atlasView:{language:root.lang}},'');
    const valid = value => /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value));
    const range = entry => entry && valid(entry.selected) && valid(entry.end) &&
      [8,12,26,52].includes(entry.weeks) && entry.selected <= entry.end &&
      Date.parse(entry.end)-Date.parse(entry.selected) < entry.weeks*7*86400000;
    if (range(previous)) {
      const next = {selected,end,weeks,expanded:expanded === true};
      if (memory) next.memory = Object.fromEntries(Object.entries(memory).filter(([,item]) => range(item))
        .map(([id,{selected,end,weeks}]) => [id,{selected,end,weeks}]));
      restore(next);
    }
  }

  // Translate only known status strings from the local service, never user data.
  const messages = new Map([
    ['未找到本机会话。请确认已安装该应用，在这台电脑上完成一次对话后再试。','No local sessions found. Check that the app is installed and complete a conversation on this computer, then try again.'],
    ['找到了本机会话，但记录中没有 Token 用量。请完成一次有用量记录的对话后再试。','Local sessions found, but they contain no token counts. Try again after completing a conversation that records usage.'],
    ['找到了本地记录，但暂不支持读取这种格式的用量。','Local records found. Token Atlas cannot read usage from this format yet.'],
    ['没有找到支持的会话记录，使用该应用后再试。','No supported sessions found. Complete a session in the app, then try again.'],
    ['没有读取权限，请检查本机会话目录的权限。','Access denied. Check the permissions on the session folder.'],
    ['磁盘空间不足，无法更新缓存。','Not enough disk space to update the cache.'],
    ['无法读取用量记录，请检查文件权限和应用版本。','Could not read usage data. Check the file permissions and app version.'],
    ['读取记录超时，请重试。','Reading the session files timed out. Try again.'],
    ['读取 Codex 用量超时，请检查网络后重试。','Reading Codex usage timed out. Check your connection and try again.'],
    ['无法连接 Codex，请检查网络后重试。','Could not reach Codex. Check your connection and try again.'],
    ['Codex 登录已失效，请在电脑上重新登录。','Your Codex session expired. Sign in again on your computer.'],
    ['Codex 未能返回用量，请检查登录状态和 CLI 版本。','No usage data from Codex. Check your sign-in status and CLI version.'],
    ['账号和工作区信息不匹配，请检查 Codex 登录。','Account and workspace do not match. Check your Codex sign-in.'],
    ['无法保存网站更新，请检查本机文件权限。','Could not save the site update. Check local file permissions.'],
    ['电脑未找到 OpenSSH 的 SFTP 客户端，请检查安装。','OpenSSH SFTP client not found. Check your installation.'],
    ['服务器指纹未确认或已变更，请核对 SSH 主机密钥。','Unrecognized server fingerprint. Check the SSH host key.'],
    ['服务器登录失败，请检查 SSH 账号和密钥授权。','Server sign-in failed. Check the SSH account and key authorization.'],
    ['网站目录不存在，请检查 SFTP 目标路径。','Site folder not found. Check the SFTP destination.'],
    ['找不到站点标记文件，请确认上传了对应账号的完整网页。','Site marker missing. Upload the complete site for this account.'],
    ['服务器拒绝读写，请检查站点目录权限。','Server access denied. Check the site folder permissions.'],
    ['上传超时，请检查网络后重试。','Upload timed out. Check your connection and try again.'],
    ['无法连接服务器，请检查网络和服务器地址。','Could not connect. Check the server address and your network.'],
    ['服务器存储空间不足，请清理后重试。','Free up space on the server and try again.'],
    ['无法更新电脑上的加密文件，请检查磁盘空间和文件权限。','Could not update the encrypted file. Check disk space and permissions.'],
    ['本机网站文件不完整，请重新生成网页。','Local site files are incomplete. Generate the site again.'],
    ['数据上传失败，请检查服务器的 SFTP 配置后重试。','Upload failed. Check the SFTP settings and try again.'],
    ['本机 Codex','Local Codex'], ['授权已超时，请重试','Authorization timed out. Try again.'],
    ['未找到 Codex CLI','Codex CLI not found'],
    ['授权未完成，请检查网络和 ChatGPT 设备代码登录设置','Check your network and the ChatGPT device code sign-in settings.']
  ]);
  return {zh,t,locale:t('en-US','zh-CN'),bindCalendar,
    message: value => zh ? value : messages.get(value) ?? value,
    project: project => localizeProject(project,zh)};
})();
