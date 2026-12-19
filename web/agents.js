(() => {
  const t = AtlasLocale.t;
  const picker = $('language-picker');
  const records = n => t(n.toLocaleString('en-US') + (n === 1 ? ' record' : ' records'), n + ' 份记录');
  const info = {
    codex:['Codex',t('Find Codex sessions and archives on this computer and group usage by day and project.','自动查找这台电脑上的 Codex 会话和归档，按日期和项目统计用量。'),'CODEX_HOME'],
    claude:['Claude',t('Read Claude Code projects and compatible desktop sessions. Cloud chats with no local usage records are excluded.','读取 Claude Code 的本机项目和桌面端的标准代码会话。普通云端聊天没有本机计数时不会计入。'),'TOKEN_ATLAS_CLAUDE_DIR'],
    antigravity:['Antigravity',t('Find Antigravity desktop, IDE and CLI transcripts with token counts. Older binary sessions are not supported.','自动查找 Antigravity 桌面版、IDE 和 CLI 的会话日志。仅支持含用量的文本记录，暂不支持旧版二进制会话。'),'TOKEN_ATLAS_ANTIGRAVITY_DIR'],
    gemini:['Gemini CLI',t('Find project chats saved by Gemini CLI on this computer. Gemini web chats are excluded.','自动查找 Gemini CLI 保存的本地项目会话，不含 Gemini 网页对话。'),'TOKEN_ATLAS_GEMINI_DIR'],
    opencode:['OpenCode',t('Read usage from the local OpenCode database or earlier JSON message files.','从本机 OpenCode 数据库或旧版 JSON 消息中读取用量。'),'TOKEN_ATLAS_OPENCODE_DIR'],
    dsh:['DSH NEXT',t('Find local DSH NEXT sessions, including the folder specified by DSH_HOME.','自动查找 DSH NEXT 会话，包括 DSH_HOME 指向的自定义目录。'),'TOKEN_ATLAS_DSH_DIR'],
    workbuddy:['WorkBuddy',t('Read token counts and project names from the local WorkBuddy session index.','从本机的 WorkBuddy 会话索引读取请求用量和项目名称。'),'TOKEN_ATLAS_WORKBUDDY_DIR'],
    qwen:['Qwen Code',t('Find project conversations with token counts saved locally by Qwen Code.','自动查找千问 Qwen Code 在本机保存的项目会话和用量，不含千问网页对话。'),'TOKEN_ATLAS_QWEN_DIR'],
    kimi:['Kimi Code',t('Read token usage events from Kimi Code CLI sessions on this computer.','从这台电脑的 Kimi Code CLI 会话日志读取用量，不含 Kimi 网页对话。'),'TOKEN_ATLAS_KIMI_DIR']
  };
  const find = id => state.agents.find(a => a.id === id);
  // Draw every mark on the same grid so it stays readable at 26–48 CSS pixels.
  const pictograms = {
    codex: '<g stroke="white" stroke-width="2.15" stroke-linecap="round">' +
      Array.from({length:6},(_,i) =>
        `<path transform="rotate(${i*60} 16 16)" d="M11.4 18.66V10.1a5.9 5.9 0 0 1 11.45-2"/>`
      ).join('') + '</g>',
    // Each tapered ray has its own angle, length and half-width.
    claude: '<g fill="white" transform="translate(16 16)">' +
      [[-25,13,1.7],[6,11.5,1.3],[36,12.5,1.6],[68,11.7,1.2],[95,12.6,1.45],[125,12.1,1.7],
       [154,11.5,1.25],[178,12.8,1.35],[208,11.5,1.7],[237,13,1.3],[270,12.3,1.26],[301,12.2,1.55]]
        .map(([angle,r,w]) => `<path transform="rotate(${angle})"
          d="M-.52 .5 L${-w} ${1.4-r} q0-1.4 ${w}-1.4 t${w} 1.4 L.6 .5Z"/>`).join('') +
      '<circle r="3.6"/></g>',
    antigravity: '<path fill="white" d="M3 23.4C9 21.2 9.1 5.8 16 5.8S23 21.2 29 23.4v2.2c-8.9-.4-9.8-13-13-13s-4.1 12.6-13 13Z"/>',
    gemini: '<path fill="white" d="M16 2.6C17.3 10.9 21.1 14.7 29.4 16 21.1 17.3 17.3 21.1 16 29.4 14.7 21.1 10.9 17.3 2.6 16 10.9 14.7 14.7 10.9 16 2.6Z"/>',
    opencode: '<path fill="white" fill-rule="evenodd" d="M6 5h20v22H6zM11 10h10v12H11z"/><path fill="#92939d" d="M11 15h10v7H11z"/>',
    dsh: `<path stroke="white" stroke-width="2.45" stroke-linecap="round" stroke-linejoin="round"
      d="M7.5 26.5 10 17.6C6.1 13.4 6.4 7.9 8.4 5c.44-.64 1.16-.6 1.78-.12l6.18 6
         C21.7 11.6 25 14.1 27 17c.9 1.2.3 1.9-1 1.9H16.8c-1.93 0-2.6.93-2.16 2.6l1.5 5"/>`,
    workbuddy: '<g transform="rotate(-25 16 16)" fill="white">' +
      '<path d="M5.7 11 7.9 5q.45-1.1 1.5-.6l3.6 1.7a30 30 0 0 1 6 0l3.6-1.7q1.05-.5 1.5.6l2.2 6Q16 9 5.7 11Z"/>' +
      '<path d="M4.3 17c0-2.6 1.5-4.1 4.4-4.4a63 63 0 0 1 14.6 0c2.9.3 4.4 1.8 4.4 4.4v2.2c0 5.1-3.7 7.4-11.7 7.4S4.3 24.3 4.3 19.2Z"/>' +
      '<path d="M11.6 17.4v3.4m8.8-3.4v3.4" stroke="var(--badge)" stroke-width="3.1" stroke-linecap="round"/></g>',
    qwen: '<g fill="white" stroke="white" stroke-width=".55" stroke-linejoin="round">' +
      [0,120,240].map(angle => `<path transform="rotate(${angle} 16 16)" d="M4 9H12L16 2.25 19.35 8H15.5L13 12.4H10L13.5 18.5H9.5Z"/>`).join('') + '</g>',
    kimi: '<path fill="white" d="M6 6h4.8v8.2c4.9 0 8-3.6 9.2-8.2h5c-.7 4.5-3.1 8-6.6 10.2L26 26h-6l-6-7.8-3.2.6V26H6Z"/>' +
      '<circle fill="#51a1ff" cx="24.3" cy="5.8" r="3.6" stroke="var(--badge)" stroke-width="1.7"/>'
  };
  const mark = a => {
    const img = node('span',undefined,'agent-icon ' + a.id);
    img.innerHTML = '<svg viewBox="0 0 32 32" fill="none">' + pictograms[a.id] + '</svg>';
    img.setAttribute('aria-hidden','true');
    return img;
  };
  function button(title,fn,cls='agent-primary') {
    const el = node('button',title,cls);
    el.onclick = fn;
    return el;
  }
  const nav = node('nav',undefined,'agents');
  nav.setAttribute('aria-label',t('Switch apps','切换 Agent'));
  const brand = document.querySelector('.brand');
  brand.replaceWith(nav);
  const manager = button('',() => settings(),'icon');
  manager.title = t('Manage apps','管理接入');
  manager.setAttribute('aria-label',manager.title);
  manager.id = 'manage-agents';
  manager.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h4m5 0h9M3 12h10m5 0h3M3 18h5m5 0h8"/><circle cx="9.5" cy="6" r="2.5"/><circle cx="15.5" cy="12" r="2.5"/><circle cx="10.5" cy="18" r="2.5"/></svg>';
  $('export').after(manager);
  const title = document.querySelector('.heading h1');
  const blank = node('section',undefined,'agent-empty');
  const welcome = node('div',undefined,'card agent-welcome');
  const prompt = node('h2',t('Choose an app to connect','选择要接入的应用'));
  const privacy = node('div',undefined,'agent-private');
  privacy.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>';
  privacy.append(t('Sessions stay on this computer.','仅读取本机记录，不上传会话'));
  welcome.append(brand,prompt,privacy);
  blank.append(welcome);
  document.querySelector('.stats').before(blank);
  const dialog = $('dialog');
  const memory = new Map();
  let pending = '',busy = false;
  const buttons = new Map();
  for (const a of state.agents) {
    const btn = button('',() => {
      const current = find(a.id);
      if (!current.connected) configure(a.id);
      else if (current.id !== state.agent.id) void perform('select',a.id);
      else configure(a.id);
    },'agent-tab');
    btn.dataset.agent = a.id;
    btn.append(mark(a));
    buttons.set(a.id,btn);
    if (a.id === 'dsh') nav.append(node('span',undefined,'agent-divider'));
    nav.append(btn);
  }
  function settings() {
    const body = panel(t('Manage apps','管理接入'));
    const list = node('div',undefined,'agent-list');
    for (const a of state.agents) {
      const entry = button('',() => configure(a.id),'agent-entry' + (a.connected ? ' connected' : ''));
      const label = a.scanning ? t('Reading','读取中') : a.problem ? t('Retry','需重试') : a.connected ? t('Connected','已接入') : t('Not connected','未接入');
      entry.append(mark(a),node('strong',a.name),node('span',label));
      entry.insertAdjacentHTML('beforeend',icon('chevron'));
      list.append(entry);
    }
    body.append(list);
  }
  function configure(id) {
    const a = find(id);
    const [name,description,env] = info[id];
    const body = panel(a.enabled ? name : t('Connect ','接入 ') + name);
    const row = node('div',undefined,'agent-about');
    row.append(mark(a),node('p',description));
    body.append(row);
    if (a.connected) {
      body.append(node('p',t(records(a.files),a.files + ' 份本机记录') + (a.synced ? ' · ' + dateTime(a.synced) : '')));
      if (id === state.agent.id && state.workspaces?.length > 1) {
        const select = node('select',undefined,'agent-space');
        select.setAttribute('aria-label',t('Choose a local Codex workspace','选择本机 Codex 工作区'));
        for (const group of state.workspaces) {
          const option = node('option',t('Workspace ','工作区 ') + (group.index+1) + ' · ' + records(group.files) + ' · ' + (group.latest || t('No usage yet','暂无用量')));
          option.value = group.handle;
          option.selected = group.selected;
          select.append(option);
        }
        select.onchange = () => perform('workspace',id,select.value);
        body.append(select);
      }
      if (id !== state.agent.id) body.append(button(t('View usage','查看用量'),() => perform('select',id)));
    } else {
      body.append(node('p',t('No sign-in or API key required. Token Atlas reads your sessions locally without uploading or modifying them.','无需登录或填写 API Key。会话只在本机读取，不会上传或修改。')));
      if (a.problem) {
        const help = node('details',undefined,'agent-path');
        help.append(node('summary',t('Using a custom folder?','记录保存在其他位置？')),
          node('p',t('If you store sessions elsewhere, set ' + env + ' to that folder and restart Token Atlas.',
            '若记录存放在其他位置，可设置环境变量 ' + env + ' 后重新打开程序。')));
        body.append(node('p',AtlasLocale.message(a.problem),'agent-problem'),help);
      }
      const connect = button(a.scanning ? t('Reading…','正在读取…') : a.problem ? t('Try again','重新检测') : t('Connect automatically','自动接入'),() => {
        connect.disabled = true;
        connect.textContent = t('Reading…','正在读取…');
        pending = id;
        void perform('connect',id);
      });
      connect.disabled = a.scanning;
      body.append(connect);
      if (a.scanning) pending = id;
    }
    if (a.enabled) body.append(button(t('Disconnect','断开接入'),() => {
      const body = panel(t('Disconnect ' + a.name + '?','断开 ' + a.name + '？'));
      body.append(node('p',t('This clears cached usage for this app and keeps the original session files. You can reconnect at any time.','将清除本应用的统计缓存，原始会话文件保持不变。以后可以重新接入。')),
        button(t('Disconnect','确认断开'),() => perform('disconnect',id),'agent-primary remove'));
    },'agent-unlink'));
  }
  dialog.addEventListener('close',() => { if (!dialog.open) pending = ''; });
  async function perform(action,id,handle) {
    if (busy) return;
    busy = true;
    // Invalidate an older periodic read, including one waiting to hide its spinner.
    ++viewGeneration;
    clearTimeout(timer);
    requestPending = manual = false;
    try {
      const res = await fetch('/agents',{method:'POST',headers:{'X-Atlas':'1','Content-Type':'application/json'},
        body:JSON.stringify({action,id,handle}),signal:AbortSignal.timeout(10000)});
      if (!res.ok) throw new Error();
      const next = await res.json();
      if (action !== 'connect') { pending = ''; dialog.close(); }
      window.applyAgentView(next,true,action === 'workspace');
    } catch {
      pending = '';
      panel(t('Could not complete the request','操作未完成')).append(node('p',t('Check that Token Atlas is running and can read the session folder, then try again.','请检查本机服务和目录权限，再试一次。')));
    } finally {
      busy = false;
      renderStatus();
      schedule();
    }
  }

  window.applyAgentView = (next,force,workspace=false) => {
    if (!next.agent || next.revision < state.revision) return;
    const changed = state.revision !== next.revision || state.today !== next.today;
    const switched = state.agent.id !== next.agent.id;
    const rollover = state.today !== next.today && end === weekEnd(state.today);
    if (rollover) end = weekEnd(next.today);
    const latest = latestIn(next);
    if (switched || workspace) {
      if (switched) memory.set(state.agent.id,{selected,end,weeks});
      const previous = workspace ? null : memory.get(next.agent.id);
      if (previous) {
        ({selected,end,weeks} = previous);
        $('weeks').value = weeks;
      } else {
        selected = latest || next.today;
        end = weekEnd(selected);
      }
      if (sheet.open) sheet.close();
      expanded = false;
      hideTip();
    } else if (latest && latest !== latestImported && (selected === latestImported ||
        !latestImported || selected === state.today) && !next.scanning) {
      selected = latest;
      end = weekEnd(selected);
      expanded = false;
    } else if (rollover && (selected === state.today || selected < shift(end,1-weeks*7))) {
      selected = next.today;
      expanded = false;
    }
    latestImported = latest;
    requestError = '';
    state = next;
    if (changed || switched || force || workspace) renderPage();
  };
  window.refreshAgents = () => {
    const active = state.agent;
    if (!active.enabled) $('retry').hidden = true;
    for (const a of state.agents) {
      const btn = buttons.get(a.id);
      const chosen = a.id === active.id && a.connected;
      btn.classList.toggle('connected',a.connected);
      btn.classList.toggle('reading',a.scanning && !a.connected);
      btn.setAttribute('aria-pressed',String(chosen));
      btn.dataset.name = a.name;
      btn.setAttribute('aria-label',(a.connected ? chosen ? t('Manage ','管理 ') : t('Switch to ','切换到 ') : t('Connect ','接入 ')) + a.name);
    }
    const hasCalendar = active.connected || !!active.synced;
    document.body.classList.toggle('no-agent',!hasCalendar);
    blank.hidden = hasCalendar;
    $('export').hidden = $('sync').hidden = !hasCalendar;
    title.textContent = hasCalendar ? active.name + t(' usage',' 用量') : t('Usage overview','用量概览');
    document.title = 'Token Atlas · ' + title.textContent;
    if (hasCalendar && nav.parentElement === welcome) {
      document.querySelector('.header-row').prepend(nav);
      $('status').before(picker);
    } else if (!hasCalendar && nav.parentElement !== welcome) {
      welcome.prepend(picker);
      welcome.insertBefore(nav,privacy);
    }
    if (!hasCalendar) prompt.textContent = state.agents.some(a=>a.scanning) ? t('Reading local sessions…','正在整理本机记录…') : t('Choose an app to connect','选择要接入的应用');
    if (!busy && pending && dialog.open) {
      const a = find(pending);
      if (a && !a.scanning) {
        pending = '';
        if (a.connected) void perform('select',a.id);
        else configure(a.id);
      }
    }
  };
  window.refreshAgents();
})();
