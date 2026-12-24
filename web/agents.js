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
  let pending = '',busy = false;
  const buttons = new Map();
  // The overview is a calendar, never a source the user has to connect.
  const overview = button('',() => {
    if (!isOverview()) void perform('select','overview');
  },'agent-tab connected');
  overview.dataset.agent = 'overview';
  overview.dataset.name = t('Overview','总览');
  overview.setAttribute('aria-label',overview.dataset.name);
  overview.append(agentMark({id:'overview'}));
  const divider = node('span',undefined,'agent-divider');
  window.openAgentDay = id => {
    if (isOverview() && find(id)?.connected) void perform('select',id,undefined,{selected,end,weeks});
  };
  for (const a of state.agents) {
    const btn = button('',() => {
      const current = find(a.id);
      if (!current.connected) configure(a.id);
      else if (current.id !== state.agent.id) void perform('select',a.id);
      else configure(a.id);
    },'agent-tab');
    btn.dataset.agent = a.id;
    btn.append(agentMark(a));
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
      entry.append(agentMark(a),node('strong',a.name),node('span',label));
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
    row.append(agentMark(a),node('p',description));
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
  async function perform(action,id,handle,calendar) {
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
      if (action === 'disconnect') calendarMemory.delete(id);
      if (action !== 'connect') { pending = ''; dialog.close(); }
      window.applyAgentView(next,true,action === 'workspace',calendar);
    } catch {
      pending = '';
      panel(t('Could not complete the request','操作未完成')).append(node('p',t('Check that Token Atlas is running and can read the session folder, then try again.','请检查本机服务和目录权限，再试一次。')));
    } finally {
      busy = false;
      renderStatus();
      schedule();
    }
  }

  window.applyAgentView = (next,force,workspace=false,calendar) => {
    if (!next.agent || next.revision < state.revision) return;
    const changed = state.revision !== next.revision || state.today !== next.today;
    const switched = state.agent.id !== next.agent.id;
    const rollover = state.today !== next.today && end === weekEnd(state.today);
    if (rollover) end = weekEnd(next.today);
    const latest = latestIn(next);
    if (switched || workspace) {
      if (switched && (isOverview() ? next.overview.enabled : next.agents.some(a=>a.id === state.agent.id && a.enabled)))
        calendarMemory.set(state.agent.id,{selected,end,weeks});
      const previous = workspace ? null : calendar || calendarMemory.get(next.agent.id);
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
    overview.setAttribute('aria-pressed',String(isOverview()));
    if (hasCalendar && !overview.parentElement) nav.prepend(overview,divider);
    if (!hasCalendar && overview.parentElement) { overview.remove(); divider.remove(); }
    document.body.classList.toggle('no-agent',!hasCalendar);
    blank.hidden = hasCalendar;
    $('export').hidden = $('sync').hidden = !hasCalendar;
    title.textContent = hasCalendar ? calendarTitle(active) : t('Usage overview','用量概览');
    document.title = 'Token Atlas · ' + title.textContent;
    const updater = $('software-update');
    if (hasCalendar && nav.parentElement === welcome) {
      document.querySelector('.header-row').prepend(nav);
      $('status').before(picker);
      if (updater) manager.before(updater);
    } else if (!hasCalendar && nav.parentElement !== welcome) {
      welcome.prepend(picker);
      if (updater) welcome.prepend(updater);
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
