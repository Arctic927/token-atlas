(() => {
  const info = {
    codex:['Codex','自动查找这台电脑上的 Codex 会话和归档，按日期和项目统计用量。','CODEX_HOME'],
    claude:['Claude','读取 Claude Code 的本机项目和桌面端的标准代码会话。普通云端聊天没有本机计数时不会计入。','TOKEN_ATLAS_CLAUDE_DIR'],
    dsh:['DSH NEXT','自动查找 DSH NEXT 会话，包括 DSH_HOME 指向的自定义目录。','TOKEN_ATLAS_DSH_DIR'],
    workbuddy:['WorkBuddy','从本机的 WorkBuddy 会话索引读取请求用量和项目名称。','TOKEN_ATLAS_WORKBUDDY_DIR']
  };
  const find = id => state.agents.find(a => a.id === id);
  // Built-in pictograms keep the switcher usable on a clean installation,
  // including computers that only have command-line clients installed.
  const pictograms = {
    codex:'<path d="M15.7 3 26 8.9v13.3L16 28.5 5.4 22.4V9z" stroke="white" stroke-width="2.1" stroke-linejoin="round"/><path d="m10.5 12.3 3.8 3.7-3.8 3.6m6.5 0h4" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>',
    claude:Array.from({length:13},(_,i) =>
      '<path fill="white" d="M14.8 17 14.7 ' + [3.1,4.4,3.5,4.9][i%4] +
      'l2.55-.48L17 17Z" transform="rotate(' + (i*360/13-8) + ' 16 16)"/>').join(''),
    dsh:'<path d="M5 6c1-2 6.7 2 11.2 5.9 4.3-1 8 .1 11.1 3.3l-9.2 1.5-5.5 9.2-2.9-.5 1.7-10C7 12.1 4.5 8.2 5 6Z" stroke="#154ace" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 21h7" stroke="#698cff" stroke-width="2.3" stroke-linecap="round"/>',
    workbuddy:'<g transform="rotate(-16 16 16)" fill="white"><path d="M8 13h16a3 3 0 0 1 3 3v4a6 6 0 0 1-6 6h-9a7 7 0 0 1-7-7v-3a3 3 0 0 1 3-3M6 10a11 11 0 0 1 20 0Z"/><path d="M12 18v3m8-3v3" stroke="#08a88c" stroke-width="2.6" stroke-linecap="round"/></g>'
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
  nav.setAttribute('aria-label','切换 Agent');
  const brand = document.querySelector('.brand');
  brand.replaceWith(nav);
  const manager = button('',() => settings(),'icon');
  manager.title = '管理接入';
  manager.setAttribute('aria-label',manager.title);
  manager.id = 'manage-agents';
  manager.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h4m5 0h9M3 12h10m5 0h3M3 18h5m5 0h8"/><circle cx="9.5" cy="6" r="2.5"/><circle cx="15.5" cy="12" r="2.5"/><circle cx="10.5" cy="18" r="2.5"/></svg>';
  $('export').after(manager);
  const title = document.querySelector('.heading h1');
  const blank = node('section',undefined,'agent-empty');
  const welcome = node('div',undefined,'card agent-welcome');
  const prompt = node('h2','选择要接入的应用');
  const privacy = node('div',undefined,'agent-private');
  privacy.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>';
  privacy.append('仅读取本机记录，不上传会话');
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
    nav.append(btn);
  }
  function settings() {
    const body = panel('管理接入');
    const list = node('div',undefined,'agent-list');
    for (const a of state.agents) {
      const entry = button('',() => configure(a.id),'agent-entry');
      const label = a.scanning ? '读取中' : a.problem ? '需重试' : a.connected ? '已接入' : '未接入';
      entry.append(mark(a),node('strong',a.name),node('span',label));
      entry.insertAdjacentHTML('beforeend',icon('chevron'));
      list.append(entry);
    }
    body.append(list);
  }
  function configure(id) {
    const a = find(id);
    const [name,description,env] = info[id];
    const body = panel(a.enabled ? name : '接入 ' + name);
    const row = node('div',undefined,'agent-about');
    row.append(mark(a),node('p',description));
    body.append(row);
    if (a.connected) {
      body.append(node('p',a.files + ' 份本机记录' + (a.synced ? ' · ' + dateTime(a.synced) : '')));
      if (id === state.agent.id && state.workspaces?.length > 1) {
        const select = node('select',undefined,'agent-space');
        select.setAttribute('aria-label','选择本机 Codex 工作区');
        for (const group of state.workspaces) {
          const option = node('option','工作区 ' + (group.index+1) + ' · ' + group.files + ' 份记录 · ' + (group.latest || '暂无用量'));
          option.value = group.handle;
          option.selected = group.selected;
          select.append(option);
        }
        select.onchange = () => perform('workspace',id,select.value);
        body.append(select);
      }
      if (id !== state.agent.id) body.append(button('查看用量',() => perform('select',id)));
    } else {
      body.append(node('p','无需登录或填写 API Key。会话只在本机读取，不会上传或修改。'));
      if (a.problem) {
        body.append(node('p',a.problem,'agent-problem'),
          node('p','若记录存放在其他位置，可设置环境变量 ' + env + ' 后重新打开程序。'));
      }
      const connect = button(a.scanning ? '正在读取…' : a.problem ? '重新检测' : '自动接入',() => {
        connect.disabled = true;
        connect.textContent = '正在读取…';
        pending = id;
        void perform('connect',id);
      });
      connect.disabled = a.scanning;
      body.append(connect);
      if (a.scanning) pending = id;
    }
    if (a.enabled) body.append(button('断开接入',() => {
      const body = panel('断开 ' + a.name + '？');
      body.append(node('p','将清除本应用的统计缓存，原始会话文件保持不变。以后可以重新接入。'),
        button('确认断开',() => perform('disconnect',id),'agent-primary remove'));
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
      panel('操作未完成').append(node('p','请检查本机服务和目录权限，再试一次。'));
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
      btn.setAttribute('aria-label',(a.connected ? chosen ? '管理 ' : '切换到 ' : '接入 ') + a.name);
    }
    const hasCalendar = active.connected || !!active.synced;
    document.body.classList.toggle('no-agent',!hasCalendar);
    blank.hidden = hasCalendar;
    $('export').hidden = $('sync').hidden = !hasCalendar;
    title.textContent = hasCalendar ? active.name + ' 用量' : '用量概览';
    document.title = 'Token Atlas · ' + title.textContent;
    if (hasCalendar && nav.parentElement === welcome) {
      document.querySelector('.header-row').prepend(nav);
    } else if (!hasCalendar && nav.parentElement !== welcome) {
      welcome.insertBefore(nav,privacy);
    }
    if (!hasCalendar) prompt.textContent = state.agents.some(a=>a.scanning) ? '正在整理本机记录…' : '选择要接入的应用';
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
