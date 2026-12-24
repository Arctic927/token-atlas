// Loaded only by the standalone desktop host. Only a button click can request
// an install. Polling, opening this panel and switching languages are read-only.
(() => {
  const t = AtlasLocale.t;
  const title = t('Software update','软件更新');
  const trigger = node('button',undefined,'icon');
  trigger.id = 'software-update';
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 17V7m-4 4 4-4 4 4"/></svg>';
  if (document.body.classList.contains('no-agent')) document.querySelector('.agent-welcome').prepend(trigger);
  else $('manage-agents').before(trigger);

  const section = node('div',undefined,'update-panel');
  const app = node('div',undefined,'update-app');
  const version = node('span');
  app.append(document.querySelector('.brand svg').cloneNode(true),node('strong','Token Atlas'),version);
  const status = node('p');
  status.id = 'update-status';
  status.setAttribute('role','status');
  const progress = node('progress');
  progress.id = 'update-progress';
  progress.setAttribute('aria-labelledby',status.id);
  progress.max = 100;
  const check = node('button',undefined,'agent-primary');
  check.id = 'update-check';
  const install = node('button',t('Update and restart','更新并重启'), 'agent-primary');
  install.id = 'update-install';
  section.append(app,status,progress,check,install);

  const errors = {
    network:t('Could not reach GitHub. Check your connection and try again.','无法连接 GitHub，请检查网络后重试。'),
    timeout:t('GitHub took too long to respond. Try again later.','连接 GitHub 超时，请稍后重试。'),
    limit:t('GitHub is limiting update checks. Try again later.','GitHub 已限制检查频率，请稍后重试。'),
    invalid:t('The update could not be verified. Your current version is unchanged.','更新未通过验证，已保留当前版本。'),
    permission:t('Cannot replace the app here. Move the EXE to a writable folder and reopen it.','无法在此处替换程序。请将 EXE 移至可写文件夹后重新打开。'),
    space:t('Not enough disk space. Free up space and try again.','磁盘空间不足，请清理后重试。'),
    busy:t('The app file is in use. Close other copies and try again.','程序文件正被占用，请关闭其他实例后重试。'),
    install:t('Could not install the update. Please try again.','更新安装失败，请重试。'),
    rollback:t('The update failed. Your previous version was restored.','更新失败，已恢复到之前的版本。'),
    local:t('Could not reach Token Atlas. Reopen the app and try again.','无法连接本机服务，请重新打开应用后重试。')
  };
  let info = {phase:'checking'}, requestNumber = 0, poll, lastRead = 0;
  const working = phase => ['checking','downloading','verifying','restarting'].includes(phase);
  function render() {
    const {phase,current,latest,received,size,error} = info;
    const available = phase === 'available' && !!latest;
    const percent = size > 0 ? Math.min(100,Math.floor((received || 0)*100/size)) : 0;
    trigger.dataset.phase = phase;
    trigger.classList.toggle('available',available);
    trigger.classList.toggle('installing',working(phase) && phase !== 'checking');
    trigger.title = available ? t('Software update available','有可用的软件更新') + ' · ' + latest : title;
    trigger.setAttribute('aria-label',trigger.title);
    version.textContent = current ? 'v'+current : '';
    const label = {
      idle:t('Waiting to check for updates…','等待检查更新…'),
      checking:t('Checking for updates…','正在检查更新…'),
      current:t('Token Atlas is up to date.','已是最新版本。'),
      available:t('Version '+latest+' is available','发现新版本 '+latest) + (size ? ' · '+(size/1e6).toFixed(1)+' MB' : ''),
      downloading:t('Downloading','正在下载') + (size ? ' · '+percent+'%' : '…'),
      verifying:t('Verifying download…','正在验证下载文件…'),
      restarting:t('Installing and restarting Token Atlas…','正在安装并重启 Token Atlas…'),
      installed:t('Updated to version '+current+'.','已更新到 '+current+' 版本。'),
      error:errors[error] || errors.install
    };
    if (status.textContent !== label[phase]) status.textContent = label[phase];
    status.classList.toggle('agent-problem',phase === 'error');
    progress.hidden = !working(phase);
    if (phase === 'downloading' && size) progress.value = percent;
    else progress.removeAttribute('value');
    check.hidden = available || working(phase);
    check.textContent = phase === 'error' ? t('Try again','重试') : t('Check for updates','检查更新');
    install.hidden = !available;
  }

  function notice() {
    const key = 'token-atlas:update:' + info.current + ':' + (info.error || info.phase);
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key,'1');
    } catch {}
    const toast = node('div',status.textContent);
    toast.id = 'update-notice';
    toast.setAttribute('role','status');
    document.body.append(toast);
    setTimeout(() => toast.remove(),5000);
  }
  async function request(action) {
    if (action && working(info.phase)) return;
    const id = ++requestNumber;
    clearTimeout(poll);
    const first = !lastRead;
    const message = action === 'install' ? {action,version:info.latest} : {action};
    if (action) {
      info = {...info,phase:action === 'install' ? 'downloading' : 'checking',received:0};
      render();
    }
    try {
      const response = await fetch('/updates',{
        method:action ? 'POST' : 'GET',cache:'no-store',signal:AbortSignal.timeout(8000),
        headers:{'X-Atlas':'1','Content-Type':'application/json'},
        body:action ? JSON.stringify(message) : undefined
      });
      if (!response.ok) throw new Error();
      const next = await response.json();
      if (requestNumber !== id) return;
      info = next;
    } catch {
      if (requestNumber !== id) return;
      if (info.phase !== 'restarting') info = {...info,phase:'error',error:'local'};
    }
    lastRead = Date.now();
    render();
    if (first && (info.phase === 'installed' || info.error === 'rollback')) notice();
    // Poll the local download only while it's running. The host rate-limits
    // its own GitHub checks independently of this local status request.
    const delay = info.phase === 'downloading' ? 300 :
      working(info.phase) || info.phase === 'idle' ? 650 : 30*60*1000;
    poll = setTimeout(() => request(),delay);
  }
  function refreshIfStale() {
    if (Date.now() - lastRead > 60000 && !working(info.phase)) void request();
  }
  trigger.onclick = () => {
    panel(title).append(section);
    refreshIfStale();
  };
  check.onclick = () => request('check');
  install.onclick = () => request('install');
  window.addEventListener('focus',refreshIfStale);
  render();
  void request();
})();
