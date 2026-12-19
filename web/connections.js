(() => {
  if (state.snapshot) return;
  const locale = window.AtlasLocale;
  const t = locale?.t || ((en,zh) => zh);
  const build = (tag, content, cls) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (content) el.textContent = content;
    return el;
  };
  const dialog = build('dialog');
  dialog.id = 'connections';
  dialog.setAttribute('aria-labelledby','connections-title');
  document.body.append(dialog);
  const paths = {
    plus:'M12 5v14M5 12h14', check:'m5 12 4 4 10-10', next:'m9 6 6 6-6 6',
    close:'m6 6 12 12M6 18 18 6', user:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 20c0-7 16-7 16 0',
    phone:'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2M11 18h2',
    pc:'M4 4h16a2 2 0 0 1 2 2v10H2V6a2 2 0 0 1 2-2M12 16v4M7 20h10',
    info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 11v5M12 8v.2',
    link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
    wifi:'M3 9q9-8 18 0M6 13q6-6 12 0M9 16q3-3 6 0M12 20v.2'
  };
  const symbol = name => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',paths[name]);
    svg.append(path);
    return svg;
  };
  const errors = {
    changed:t('The account changed. Close this window and try again.','当前账号已切换，请关闭后重试。'), busy:t('This account is syncing. Try again in a moment.','账号正在同步，稍后再试。'),
    account:t('Use the same account and workspace on both computers.','两台电脑登录的账号或工作区不同，请先切换账号。'),
    revoked:t('Pairing expired. Create a new link on the host computer.','配对已失效，请在主机上重新生成链接。'), cli:t('Codex CLI was not found.','未找到 Codex CLI。'),
    self:t('Paste the link on the other computer.','请把链接粘贴到另一台电脑上。'), address:t('This network disconnected. Select another network.','该网络已断开，请重新选择。'),
    binding:t('Link local sessions to this account first.','请先关联这个账号的本机会话。'), certificate:t('The sharing certificate expired. Restart sharing.','共享证书已失效，请重新开启共享。'),
    invite:t('Paste the full computer pairing link from the host.','请粘贴主机生成的完整电脑配对链接。'), offline:t('Could not reach the local service. Reopen Token Atlas.','无法连接本机服务，请重新打开 Token Atlas。'),
    thread:t('Could not identify this session. Use a recent Codex session ID from this computer.','未找到这条会话的归属，请使用本机最近的 Codex 会话 ID。'),
    conflict:t('This session belongs to another account. Check the account and workspace.','这条会话已归属于另一个账号，请检查账号和工作区。'),
    sync:t('Try again after account and project syncing finishes.','请等账号和项目同步完成后重试。'),
    webAddress:t('Enter your HTTPS site directory without a query string or fragment.','请输入你自己的 HTTPS 站点目录地址，去掉参数和片段。'),
    invalid:t('Could not complete the request. Check the host, network and pairing details.','未能完成操作，请检查主机、网络和配对信息。')
  };
  let profile, epoch = 0, timer, cleanup;
  const post = async (action,data = {}) => {
    const get = state.remote && action === 'list';
    const url = state.remote ? get ? '/accounts' : '/switch' : '/manage';
    const headers = {'X-Atlas':'1','Content-Type':'application/json'};
    const res = await fetch(url,{method:get ? 'GET' : 'POST',headers,cache:'no-store',
      body:get ? undefined : JSON.stringify({action,profileId:profile,...data}),
      signal:AbortSignal.timeout(35000)});
    const obj = await res.json();
    if (!res.ok) throw new Error(obj.error || 'invalid');
    return obj;
  };
  function notice(error) {
    const p = dialog.querySelector('.notice') || build('p',null,'notice');
    p.setAttribute('role','alert');
    p.textContent = errors[error.message] || (error instanceof TypeError ? errors.offline : errors.invalid);
    dialog.append(p);
  }
  function end() {
    epoch++;
    clearTimeout(timer);
    if (cleanup) { cleanup(); cleanup = null; }
  }
  // The close event is queued. A new dialog may already have opened by then.
  dialog.onclose = () => { if (!dialog.open) end(); };
  dialog.onclick = e => {
    const r = dialog.getBoundingClientRect();
    if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dialog.close();
  };
  const button = (title,fn,cls = 'action') => {
    const b = build('button',title,cls);
    b.onclick = async () => {
      const version = epoch;
      b.disabled = true;
      try { await fn(); }
      catch (e) { if (version === epoch && dialog.open) notice(e); }
      finally { b.disabled = false; }
    };
    return b;
  };
  function screen(title,back) {
    end();
    const top = build('div',null,'section-top');
    const heading = build('h2',title);
    heading.id = 'connections-title';
    const close = button('',() => dialog.close(),'icon');
    close.append(symbol('close'));
    close.setAttribute('aria-label',t('Close','关闭'));
    top.append(heading,close);
    if (back) top.prepend(button(t('Back','返回'),back,'accent'));
    dialog.replaceChildren(top);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    return epoch;
  }
  function group() {
    const g = build('div',null,'group');
    dialog.append(g);
    return g;
  }
  function row(g,name,title,action,tail = 'next',cls = '') {
    const item = build('div');
    const b = button('',action,'row ' + cls);
    b.append(symbol(name),build('span',title));
    if (tail) {
      const icon = symbol(tail);
      icon.classList.add('tail');
      b.append(icon);
      if (tail === 'check') b.setAttribute('aria-current','true');
    }
    item.append(b);
    g.append(item);
    return item;
  }
  const say = text => dialog.append(build('p',text));
  const confirmAction = (title,msg,fn,back) => {
    screen(title,back);
    say(msg);
    dialog.append(button(title,fn,'action danger'));
  };
  const choose = async id => { await post('select',{id}); location.reload(); };
  const display = p => locale?.message(p.label) || p.label || 'Codex';
  async function menu() {
    const version = screen(state.remote ? t('Switch account','切换账号') : t('Accounts and devices','账号与设备'));
    try {
      const {profiles,id,sharing:s} = await post('list');
      if (version !== epoch || !dialog.open) return;
      const accounts = group();
      for (const p of profiles) {
        const current = id === p.id;
        const item = row(accounts,'user',display(p),() => current ? dialog.close() : choose(p.id),current ? 'check' : null);
        if (!state.remote && !current && p.id !== 'default') {
          item.append(button(t('Remove','移除'),() => confirmAction(t('Remove account','移除账号'),t(
            'Sign out of ' + display(p) + ' and cancel its pairings on this computer?',
            '将退出 ' + display(p) + '，并取消它在这台电脑上的设备配对。'),async () => {
            await post('remove',{id:p.id});
            await menu();
          },menu),'warn remove'));
        }
      }
      if (state.remote) return;
      const sharing = group();
      if (!s.bound && s.available) row(sharing,'link',t('Link local sessions','关联本机会话'),bind);
      row(sharing,'phone',t('Open on phone','手机扫码访问'),() => sitePanel(true));
      row(sharing,'link',t('Self-hosted site','自托管网页'),sitePanel);
      row(sharing,'wifi',t('Local pairing','局域网配对'),() => prepare(s));
      if (s.enabled || s.failed || s.connected || s.devices.length || s.manual) row(sharing,'wifi',t('Manage devices','管理设备'),devices);
      row(group(),'info',t('Sync and usage details','同步与统计说明'),() => { dialog.close(); window.showAccountInfo(); });
    } catch (e) { if (version === epoch) notice(e); }
  }
  async function sitePanel(openQR = false) {
    const version = screen(openQR ? t('Open on phone','手机扫码访问') : t('Self-hosted site','自托管网页'),menu);
    let site;
    try { ({site} = await post('site')); }
    catch (e) { if (epoch === version && dialog.open) notice(e); return; }
    if (epoch !== version || !dialog.open) return;
    if (!site) {
      say(t('Create a static site with encrypted usage and project summaries for this account. Host it on your own HTTPS server to view the latest upload on your phone, even when your computer is off.','将当前账号的用量和项目概况加密，生成手机可读的静态网页。上传到自己的 HTTPS 站点后，电脑关机也能查看最近一次数据。'));
      dialog.append(button(t('Create site files','在本机生成网页'),async () => {
        await post('exportSite');
        if (epoch === version) await sitePanel();
      }));
      return;
    }
    if (!site.address) say(t(
      'Upload the files in “' + site.folder + '” from the application folder to a dedicated HTTPS site. Keep the key on this computer.',
      '将应用目录中「' + site.folder + '」内的文件上传到专用 HTTPS 站点。密钥单独保留在这台电脑。'));
    const field = build('input');
    field.type = 'url';
    field.value = site.address || '';
    field.autocomplete = 'off';
    field.placeholder = t('https://example.com/atlas/','https://你的域名/atlas/');
    field.setAttribute('aria-label',t('Site address','网页地址'));
    field.spellcheck = false;
    const makeLink = async () => {
      if (!field.value.trim()) throw new Error('webAddress');
      const result = await post('access',{link:field.value.trim()});
      if (epoch !== version || !dialog.open) return;
      screen(t('Scan with your phone','用手机扫码'),sitePanel);
      const qr = build('img',null,'qr');
      qr.src = result.qr;
      qr.alt = t('QR code for your private calendar','个人网页访问二维码');
      dialog.append(qr);
      say(t('The QR code and link contain your decryption key. Keep both private and avoid sharing screenshots.','二维码和个人链接含有解密密钥，请勿转发或截图分享。'));
      say(t('Scan the code and tap Open calendar. Only save the key on your own devices.','手机扫码后点「打开日历」。仅在自己的设备上勾选记住密钥。'));
      dialog.append(copy(result.link,t('Copy private link','复制个人链接')));
    };
    if (openQR && site.address) {
      try { await makeLink(); }
      catch (e) { if (epoch === version && dialog.open) notice(e); }
      return;
    }
    dialog.append(field,button(t('Create private QR code','生成个人二维码'),makeLink));
    const actions = group();
    row(actions,'link',t('Copy unlock key','复制解锁密钥'),async () => {
      const result = await post('access');
      if (epoch !== version) return;
      try {
        await navigator.clipboard.writeText(result.key);
        actions.querySelector('.row span').textContent = t('Key copied. Keep it private.','已复制，请勿分享');
      } catch {
        const key = build('textarea');
        key.readOnly = true;
        key.value = result.key;
        actions.after(key);
        key.select();
      }
    },null);
    row(actions,'pc',t('Update local site files','更新本机网页文件'),async () => {
      await post('exportSite');
      if (epoch === version) say(site.auto ? t('Local files updated. Waiting for automatic sync.','已更新本机文件，等待自动同步。') : t('Local files updated. Replace usage.bin on your server.','已更新本机文件。请将 usage.bin 替换到服务器。'));
    },null);
    if (site.auto) {
      say((site.message && (locale?.message(site.message) || site.message)) || (site.updated ?
        t('Last upload · ','最近上传于 ') + new Date(site.updated).toLocaleString(locale?.locale || 'zh-CN') : t('Waiting for the first upload.','等待首次上传。')));
      dialog.append(button(t('Stop automatic uploads','停止自动上传'),async () => {
        await post('stopSite');
        await sitePanel();
      },'action secondary'));
    } else {
      const help = build('details');
      help.append(build('summary',t('How do I enable automatic updates?','如何自动更新？')),build('p',t('Upload all site files and set up key-based SFTP access on this computer. Replace the host and directory below, then run the command from the application folder.','请先上传所有站点文件，并在电脑上配置 SFTP 密钥登录。将命令中的主机和目录改成自己的，再从应用目录运行。')),
        build('code','node server.mjs --web-sync ' + site.id + ' user@host:/var/www/atlas'));
      dialog.append(help);
    }
  }
  function bind() {
    screen(t('Link local sessions','关联本机会话'),menu);
    say(t(
      'Open a recent Codex session for ' + (state.label || 'this account') + ' on this computer. Paste the session ID or link below.',
      '在本机 Codex 中打开属于 ' + (state.label || '当前账号') + ' 的近期会话，粘贴会话 ID 或链接。'));
    const field = build('textarea');
    field.placeholder = t('Paste a session ID or link','粘贴会话 ID 或链接');
    field.setAttribute('aria-label',field.placeholder);
    field.spellcheck = false;
    dialog.append(field);
    say(t('Older versions of Codex cannot verify account ownership. Check that the session belongs to this account and workspace. Linking combines all local projects by the same creator in that workspace and resets device pairings for this account.','旧版 Codex 无法核对账号。请确认会话属于当前账号和工作区。关联后将汇总同一创建者在该工作区的全部本机项目，并重置该账号的设备配对。'));
    dialog.append(button(t('Link sessions','确认关联'),async () => {
      const ids = field.value.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/ig);
      if (ids?.length !== 1) throw new Error('thread');
      await post('bind',{id:ids[0].toLowerCase()});
      location.reload();
    }));
  }
  async function prepare(s) {
    if (s.enabled && s.available) return pairing();
    screen(t('Local pairing','局域网配对'),menu);
    if (!s.available) { say(t('Sign in to Codex and sync your account first.','请先登录 Codex 并完成账号同步。')); return; }
    if (!s.interfaces.length) { say(t('Connect to a trusted home network or private VPN and try again.','请连接可信的家庭网络或私人虚拟网络，然后重试。')); return; }
    say(t('Choose a private network both devices can reach. Paired devices will update automatically while Token Atlas runs on this computer.','请选择两台设备都能访问的私人网络。开启后，已配对设备可在这台电脑运行时自动更新。'));
    const select = build('select');
    select.setAttribute('aria-label',t('Network for sharing','共享网络'));
    for (const {name,ip} of s.interfaces) {
      const option = build('option',name + ' · ' + ip);
      option.value = ip;
      option.selected = s.ip === ip;
      select.append(option);
    }
    dialog.append(select);
    say(t('Your phone can only view usage, project names and summaries for the paired account.','手机只能查看所配对账号的用量、项目名和用途概况。'));
    dialog.append(button(t('Enable sharing and pair','开启共享并配对'),async () => {
      const version = epoch;
      await post('enable',{ip:select.value});
      if (version === epoch) await pairing();
    }));
  }
  function copy(value,title) {
    const b = button(title,async () => {
      try { await navigator.clipboard.writeText(value); b.textContent = t('Copied','已复制'); }
      catch {
        const field = build('textarea');
        field.value = value;
        field.readOnly = true;
        b.replaceWith(field);
        field.select();
      }
    },'action secondary');
    return b;
  }
  async function pairing() {
    const version = screen(t('Local pairing','局域网配对'),menu);
    try {
      const invite = await post('invite',{role:'phone'});
      if (version !== epoch || !dialog.open) return;
      cleanup = () => { void post('cancelInvite').catch(() => {}); };
      const qr = build('img',null,'qr');
      qr.alt = t('QR code for pairing your phone','手机配对二维码');
      qr.src = invite.qr;
      dialog.append(qr);
      say(t('Connect your phone to the same network and scan the code. Bookmark the calendar after pairing. It will refresh each time you open it.','请在同一网络用手机扫码。配对后收藏日历页面，今后打开会自动更新。'));
      const details = build('details');
      details.append(build('summary',t('How do I verify the certificate?','首次连接时如何核对证书？')),
        build('p',t('This host uses a self-signed HTTPS certificate. If prompted, check the address and SHA-256 fingerprint. Stop if you cannot verify both.','此主机使用自签名 HTTPS 证书。若浏览器提示，请核对地址与 SHA-256 指纹。无法确认时请停止连接。')),
        build('code',new URL(invite.link).origin + ' · ' + invite.fingerprint));
      dialog.append(details);
      say(t('This single-use link expires in 5 minutes.','链接仅限一次，5 分钟内有效。'));
      dialog.append(copy(invite.link,t('Copy pairing link','复制配对链接')));
      const check = async () => {
        try {
          const {sharing} = await post('list');
          if (version !== epoch || !dialog.open) return;
          if (!sharing.pending) {
            cleanup = null;
            if (Date.now() >= invite.expires) {
              screen(t('Link expired','链接已过期'),menu);
              dialog.append(button(t('Pair again','重新配对'),() => pairing()));
            } else await devices();
          } else timer = setTimeout(check,2200);
        } catch (e) { if (version === epoch) notice(e); }
      };
      timer = setTimeout(check,2200);
    } catch (e) { if (version === epoch) notice(e); }
  }
  async function devices() {
    const version = screen(t('Manage devices','管理设备'),menu);
    try {
      const {sharing:s} = await post('list');
      if (version !== epoch || !dialog.open) return;
      if (s.failed) say(t('Your previous network is unavailable. Choose another network.','上次使用的网络不可用，请重新选择网络。'));
      else if (s.enabled) say(t('Sharing · ','正在共享 · ') + s.ip);
      if (s.error) say(s.error === 'revoked' ? t('The host revoked access. Disconnect and pair again.','主机已撤销授权，请断开并重新配对。') : t('The host is offline. Token Atlas will retry when the connection returns.','主机暂时离线，连接恢复后自动重试。'));
      const list = [...s.devices];
      if (s.connected) list.unshift({role:'host',id:'host',last:s.last});
      if (list.length) {
        const g = group();
        for (const d of list) {
          const label = {host:t('Host','主机'),phone:t('Phone','手机'),pc:t('Computer','电脑')}[d.role];
          const stamp = d.last || d.created;
          const title = label + (stamp ? ' · ' + new Date(stamp).toLocaleString(locale?.locale || 'zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}) : '');
          const item = row(g,d.role === 'phone' ? 'phone' : 'pc',title,()=>{},null);
          const action = d.role === 'host' ? t('Disconnect','断开') : t('Revoke','撤销');
          item.firstChild.tabIndex = -1;
          item.append(button(action,() => confirmAction(t(d.role === 'host' ? 'Disconnect host' : 'Revoke access',action + label),
            d.role === 'host' ? t('This stops sending project summaries. Remove any previously shared summaries on the host.','将停止发送项目简报。主机已有的简报需在主机上撤销。') : t('This revokes access for this device and removes the summaries it sent to this computer.','将取消该设备的访问权限，并移除它同步到本机的简报。'),
            async () => { await post('revoke',{id:d.id}); location.reload(); }, devices),'warn remove'));
        }
      } else say(t('No devices are paired with this account.','这个账号还没有已配对的设备。'));
      if (s.enabled || s.failed) dialog.append(button(t('Stop sharing','关闭共享'),() => confirmAction(t('Stop sharing','关闭共享'),t('This pauses access from other devices for all accounts. Existing pairings are kept.','所有账号将暂停向其他设备提供访问，已配对的设备会保留。'),async () => {
        await post('disable'); await menu();
      },devices),'action secondary'));
      else if (s.devices.length) dialog.append(button(t('Resume sharing','恢复共享'),() => prepare(s)));
      if (s.manual) dialog.append(button(t('Unlink local sessions','解除本机会话关联'),() => confirmAction(t('Unlink','解除关联'),t('This resets device pairings for this account. Original sessions and daily account totals are kept.','将重置此账号的设备配对。原始会话和官方日用量会保留。'),async () => {
        await post('unbind'); location.reload();
      },devices),'action secondary'));
    } catch (e) { if (version === epoch) notice(e); }
  }
  // The Windows title bar already shows the product name.
  const desktop = !state.remote && ['#desktop','#desktop-phone'].includes(location.hash);
  if (desktop) {
    const header = document.querySelector('.header-row');
    header.classList.add('desktop');
    header.querySelector('.brand').replaceWith(document.querySelector('.heading'));
    const phone = build('button',null,'desktop-phone');
    phone.append(symbol('phone'),build('span',t('Phone','手机扫码')));
    phone.title = t('Open on phone','手机扫码访问');
    phone.setAttribute('aria-label',phone.title);
    phone.onclick = showPhone;
    document.getElementById('export').before(phone);
  }
  function showPhone() {
    profile = state.profileId;
    void sitePanel(true).catch(notice);
  }
  function openPhone() {
    if (state.remote || !['#phone','#desktop-phone'].includes(location.hash)) return;
    history.replaceState(null,'',location.pathname + (desktop ? '#desktop' : ''));
    showPhone();
  }
  window.addEventListener('hashchange',openPhone);
  openPhone();
  window.openConnections = () => { profile = state.profileId; return menu(); };
})();
