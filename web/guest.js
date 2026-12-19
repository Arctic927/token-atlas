// File objects come from a picker or an authorized directory. Never evaluate
// imported markup or retain paths, author IDs or messages in the stats cache.
async function readGuestFiles(files, onProgress = () => {}, {directory=false, cache, account, zh=true} = {}) {
  const t = (en,cn) => zh ? cn : en;
  const inputs = Array.from(files || []).filter(f => !directory || /\.jsonl(?:\.zst)?$/i.test(f.name));
  const fail = message => { throw new Error(message); };
  const encoder = new TextEncoder();
  async function opaque(kind,value) {
    if (!globalThis.crypto?.subtle) fail(t('Open the calendar over HTTPS in a secure browser.','请在支持安全连接的浏览器中使用 HTTPS 打开日历。'));
    const bytes = encoder.encode('token-atlas:guest:' + kind + ':' + value);
    const digest = await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(digest,0,16),b => b.toString(16).padStart(2,'0')).join('');
  }
  const paths = new Map();
  if (directory && cache) {
    await Promise.all(inputs.map(async f => paths.set(f,await opaque('file',f.webkitRelativePath || f.name))));
    const live = new Set(paths.values());
    for (const key of cache.keys()) if (!live.has(key)) cache.delete(key);
  }
  if (!inputs.length) fail(directory ? t('No session files found. Select the sessions folder inside .codex.','此目录没有会话文件，请选择 .codex 下的 sessions 文件夹。') : t('Choose a Codex session or offline snapshot.','请选择 Codex 会话或离线快照。'));
  const dayOf = date => [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'),
    String(date.getDate()).padStart(2,'0')].join('-');
  const view = {today:dayOf(new Date()),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
    cloud:{},local:{},devices:1,remote:true,snapshot:true,guest:true,status:'offline',synced:null,errors:0};
  const validCount = n => Number.isSafeInteger(n) && n >= 0;
  function sum(a,b) {
    if (!validCount(a + b)) fail(t('Invalid usage data. Check the file.','用量数据不正确，请检查文件。'));
    return a + b;
  }
  const validDay = s => typeof s === 'string' && /^20\d\d-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
  const clean = (s,n) => typeof s === 'string' && s.length <= n &&
    !/[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s) ? s.trim() : '';
  function project(path) {
    if (typeof path !== 'string' || /^(?:[a-z]:)?[\\/](?:Users|home)[\\/][^\\/]+[\\/]?$/i.test(path)) return '日常对话';
    const name = typeof path === 'string' && path.split(/[\\/]/).filter(Boolean).pop();
    if (/^https?-chatgpt-com-/i.test(name)) return '共享会话';
    if (!clean(name,48) || /@|^(?:[a-z]:|[0-9a-f-]{32,}|Desktop|Users|Downloads|Documents)$/i.test(name)) return '日常对话';
    return name.trim();
  }
  async function read(blob) {
    try { return await blob.arrayBuffer(); }
    catch (error) {
      throw Object.assign(new Error(t('Could not read the file. Check permissions and select it again.','无法读取文件，请检查文件权限并重新选择。')),{name:error?.name || 'Error'});
    }
  }
  onProgress(0);
  if (inputs.some(f => /\.html?$/i.test(f.name))) {
    if (inputs.length !== 1) fail(t('Open one snapshot at a time.','每次只能打开一份离线快照。'));
    const invalid = () => fail(t('Select a snapshot exported by Token Atlas.','请选择由 Token Atlas 导出的离线快照。'));
    const file = inputs[0];
    if (file.size > 8 * 1024 * 1024) fail(t('This snapshot is over 8 MB. Choose a smaller file.','快照超过 8 MB，请选择较小的文件。'));
    const html = new TextDecoder().decode(await read(file));
    const marker = '<script type="application/json" id="state">';
    const start = html.indexOf(marker);
    if (start < 0) invalid();
    let data;
    try { data = JSON.parse(html.slice(start + marker.length,html.indexOf('<',start + marker.length))); }
    catch { invalid(); }
    const dict = v => v && typeof v === 'object' && !Array.isArray(v);
    if (data?.snapshot !== true || !validDay(data.today) || !dict(data.cloud) || !dict(data.local)) invalid();
    view.today = data.today;
    if (clean(data.timezone,64)) {
      try { view.timezone = new Intl.DateTimeFormat('en',{timeZone:data.timezone}).resolvedOptions().timeZone; }
      catch { invalid(); }
    }
    let total = 0;
    for (const [day,n] of Object.entries(data.cloud)) {
      if (!validDay(day) || !validCount(n)) invalid();
      total = sum(total,n);
      view.cloud[day] = n;
    }
    for (const [day,rows] of Object.entries(data.local)) {
      if (!validDay(day) || !Array.isArray(rows)) invalid();
      view.local[day] = rows.map(p => {
        if (!validCount(p?.tokens)) invalid();
        total = sum(total,p.tokens);
        return {name:project(p.name),tokens:p.tokens,summary:clean(p.summary,128),
          preview:clean(p.preview,96),topics:[]};
      });
    }
    onProgress(100);
    return view;
  }

  if (!directory && inputs.some(f => !/\.jsonl$/i.test(f.name))) fail(t('Choose an uncompressed .jsonl session or an .html snapshot.','请选择未压缩的 .jsonl 会话或 .html 快照。'));
  const tags = [
    ['视频制作',/视频|剪辑|字幕|video|ffmpeg/i],['三维渲染',/三维|建模|渲染|blender|unreal/i],
    ['游戏开发',/游戏|关卡|unity|godot/i],['图片制作',/图片|海报|绘图|插画/],
    ['界面设计',/界面|前端|样式|布局|css/i],['问题排查',/修复|错误|调试|bug|debug/i],
    ['环境配置',/部署|安装|配置|环境/],['测试验证',/验证|测试|test/i],
    ['数据分析',/分析|可视化|统计|表格/],['文档写作',/文案|文档|翻译|写作|ppt/i],
    ['资料调研',/如何|查询|搜索|学习|请教|了解/],['功能开发',/开发|实现|添加|程序|代码/]
  ];
  // Scope includes both the account and the workspace. Hash it once per
  // scan so neither the view nor the reusable cache exposes these identifiers.
  const accountIds = new Map();
  async function accountId(scope) {
    if (!scope) return 'legacy';
    if (!accountIds.has(scope)) accountIds.set(scope,await opaque('owner',scope));
    return accountIds.get(scope);
  }
  const groups = new Map();
  let owner, complete = 0, progress = 0;
  const size = inputs.reduce((n,f) => n + f.size,0);
  function advance(n) {
    complete += n;
    const percent = size ? Math.min(99,Math.floor(complete / size * 100)) : 0;
    if (percent > progress) onProgress(progress = percent);
  }
  async function parse(file) {
    const record = {days:new Map(),total:0,latest:0};
    let previous, topic, scope, bad = false, invalid = false;
    function consume(line) {
      if (invalid || !line.trim()) return;
      // Most of the bytes in a rollout can be large unrelated tool outputs.
      if (directory && line.length > 2048 && !/"(?:session_meta|token_count|user_message|user)"/.test(line)) return;
      let event;
      try { event = JSON.parse(line); } catch { bad = true; return; }
      const p = event?.payload;
      if (!p) return;
      if (event.type === 'session_meta') {
        if (typeof p.id !== 'string' || !p.id || p.id.length > 128) {
          if (directory) invalid = true;
          return;
        }
        const ids = [p.creator_account_id,p.creator_user_id];
        const nextScope = ids.every(id => typeof id === 'string' && id) ? JSON.stringify(ids) : null;
        if (!directory) {
          if (!nextScope && inputs.length > 1) fail(t('A session has no account ID. Open that file separately.','有会话缺少账号标识，请单独打开。'));
          if (owner !== undefined && owner !== nextScope) fail(t('Select sessions from the same account and workspace.','请选择同一个账号和工作区的会话。'));
          owner = nextScope;
        } else if (record.id && (scope !== nextScope || record.thread !== p.id)) {
          // A corrupted or concatenated file cannot be attributed safely.
          invalid = true;
          return;
        }
        if (record.id) return;
        scope = nextScope;
        record.thread = p.id;
        record.id = (file.name.match(/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.jsonl(?:\.zst)?$/i)?.[1] || p.id).toLowerCase();
        record.name = project(p.cwd);
        record.fork = !!(p.forked_from_id || p.history_base);
        record.review = p.thread_source === 'guardian_review';
        if (record.review) topic = '操作审核';
        return;
      }
      if (!record.id) return;
      const user = event.type === 'response_item' && p.role === 'user' && Array.isArray(p.content)
        ? p.content.find(c => c?.type === 'input_text')?.text : p.type === 'user_message' ? p.message : null;
      if (!record.review && typeof user === 'string' && !/^\s*(<|# AGENTS\.md|You are )/.test(user)) {
        const excerpt = user.slice(0,1200);
        topic = tags.find(([,re]) => re.test(excerpt))?.[0];
      }
      if (event.type !== 'event_msg' || p.type !== 'token_count') return;
      const total = p.info?.total_token_usage?.total_tokens;
      if (!validCount(total) || previous === total || typeof event.timestamp !== 'string') return;
      const stamp = new Date(event.timestamp);
      const day = dayOf(stamp);
      if (!validDay(day)) return;
      const n = (previous == null && record.fork) || total < previous
        ? p.info.last_token_usage?.total_tokens : total - (previous || 0);
      previous = total;
      if (!validCount(n) || !n) return;
      if (directory && !validCount(record.total + n)) { invalid = true; return; }
      record.total = sum(record.total,n);
      record.latest = Math.max(record.latest,+stamp);
      if (!record.days.has(day)) record.days.set(day,new Map());
      const counts = record.days.get(day);
      counts.set(topic,sum(counts.get(topic) || 0,n));
    }
    // A single log can contain huge inline images. Drop oversized lines up to
    // the next newline without accumulating them in memory.
    const chunk = 512 * 1024, cap = 2 * 1024 * 1024;
    const decoder = new TextDecoder();
    let pending = '', skip = false;
    function consumeText(text) {
      let from = 0;
      while (from < text.length) {
        const nl = text.indexOf('\n',from);
        const end = nl === -1 ? text.length : nl;
        if (pending.length + end - from > cap) { skip = true; pending = ''; }
        if (!skip) pending += text.slice(from,end);
        if (nl === -1) break;
        if (!skip) consume(pending);
        pending = '';
        skip = false;
        from = nl + 1;
      }
    }
    if (/\.zst$/i.test(file.name)) {
      let remaining = file.size;
      const consumed = n => { advance(n); remaining -= n; };
      try {
        if (typeof decodeZstd !== 'function') return {bad:true,compressedError:true};
        for await (const bytes of decodeZstd(file,consumed)) consumeText(decoder.decode(bytes,{stream:true}));
      } catch (error) {
        if (error.name !== 'DataError') {
          throw Object.assign(new Error(t('Could not read the file. Check permissions and select it again.','无法读取文件，请检查文件权限并重新选择。')),{name:error.name});
        }
        return {bad:true,compressedError:true};
      } finally { advance(remaining); }
    } else {
      for (let offset = 0; offset < file.size; offset += chunk) {
        const bytes = await read(file.slice(offset,offset+chunk));
        consumeText(decoder.decode(bytes,{stream:true}));
        advance(bytes.byteLength);
      }
    }
    consumeText(decoder.decode());
    if (pending) consume(pending);
    if (invalid || !record.id) return {bad:true};
    if (directory) {
      const id = await opaque('session',record.id);
      record.thread = record.thread.toLowerCase() === record.id ? id : await opaque('session',record.thread.toLowerCase());
      record.id = id;
    }
    record.bad = bad;
    record.account = directory ? await accountId(scope) : 'manual';
    return record;
  }
  for (const file of inputs) {
    const path = paths.get(file);
    const cached = directory && cache?.get(path);
    let record;
    if (cached && cached.size === file.size && cached.lastModified === file.lastModified &&
        cached.timezone === view.timezone) {
      record = cached.record;
      advance(file.size);
    } else {
      if (directory) cache?.delete(path);
      record = await parse(file);
      if (directory && !record.compressedError) cache?.set(path,{size:file.size,lastModified:file.lastModified,timezone:view.timezone,record});
    }
    if (record.bad) view.errors++;
    if (record.compressedError) view.compressionErrors = (view.compressionErrors || 0) + 1;
    if (!record.total) continue;
    if (!groups.has(record.account)) groups.set(record.account,new Map());
    const segments = groups.get(record.account);
    if (record.total > (segments.get(record.id)?.total || 0)) segments.set(record.id,record);
  }
  if (!groups.size && view.compressionErrors) fail(t('Could not decompress these Codex sessions. Check the files or update your browser.','无法解压 Codex 会话，请检查压缩文件或更新浏览器。'));
  if (!groups.size) fail(t('No Codex usage records found.','未找到可统计的 Codex 用量记录。'));
  if (directory) {
    view.directory = true;
    // Prefer the most recently active identified account. Older logs with no
    // verified identity are available separately and never added to it.
    view.accounts = Array.from(groups,([id,records]) => {
      let last = 0;
      const threads = new Set();
      for (const row of records.values()) {
        last = Math.max(last,row.latest);
        threads.add(row.thread);
      }
      return {id,last,count:threads.size};
    }).sort((a,b) => Number(a.id === 'legacy') - Number(b.id === 'legacy') ||
      b.last - a.last || a.id.localeCompare(b.id))
      .map(({id,last,count}) => ({id,latest:dayOf(new Date(last)),count}));
    view.account = account || view.accounts[0].id;
    if (!groups.has(view.account)) throw Object.assign(new Error(t('The previous account was not found in this folder. Choose another account.','此目录中未找到上次选择的账号，请重新选择。')),
      {code:'accountMissing',accounts:view.accounts});
  }
  const segments = groups.get(view.account || 'manual');
  const days = new Map();
  let total = 0;
  for (const record of segments.values()) {
    total = sum(total,record.total);
    for (const [day,counts] of record.days) {
      if (!days.has(day)) days.set(day,new Map());
      const projects = days.get(day);
      if (!projects.has(record.name)) projects.set(record.name,new Map());
      const weights = projects.get(record.name);
      for (const [tag,n] of counts) weights.set(tag,(weights.get(tag) || 0) + n);
    }
  }
  for (const [day,projects] of days) {
    view.local[day] = Array.from(projects,([name,weights]) => {
      const topics = [...weights.keys()].filter(Boolean).sort((a,b) => weights.get(b)-weights.get(a)).slice(0,2);
      const preview = topics.join('与');
      return {name,tokens:[...weights.values()].reduce((a,b) => a+b,0),topics,preview,
        summary:preview ? '主要用于' + preview + '。' : ''};
    }).sort((a,b) => b.tokens-a.tokens);
  }
  onProgress(100);
  return view;
}
