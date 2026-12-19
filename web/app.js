'use strict';
const $ = id => document.getElementById(id);
let state = JSON.parse($('state').textContent);
const fmt = new Intl.NumberFormat('zh-CN');
const weekdays = '日一二三四五六';
const dayMS = 86400000;
const narrow = matchMedia('(max-width: 740px)');
const icon = name => '<svg aria-hidden="true"><use href="#' + name + '"/></svg>';
const text = (id, value) => { $(id).textContent = value; };
const utc = key => new Date(key + 'T00:00:00Z');
const shift = (key, n) => new Date(+utc(key) + n * dayMS).toISOString().slice(0, 10);
const monthDay = key => +key.slice(5,7) + '月' + +key.slice(8) + '日';
const dayName = key => '周' + weekdays[utc(key).getUTCDay()];
const weekEnd = key => shift(key, (7 - utc(key).getUTCDay()) % 7);
const add = (a, b) => a + b;
function node(tag, content, cls) {
  const el = document.createElement(tag);
  if (content !== undefined) el.textContent = content;
  if (cls) el.className = cls;
  return el;
}
function metric(id, count, suffix = '') {
  let value = '—';
  if (count != null) {
    let factor = 1;
    if (!suffix && count >= 1e8) { factor = 1e8; suffix = '亿'; }
    if (!suffix && count >= 1e4) { factor = 1e4; suffix = '万'; }
    value = factor === 1 ? fmt.format(count) : (count/factor).toFixed(2).replace(/\.?0+$/,'');
  }
  $(id).replaceChildren(value, node('small', suffix));
  $(id).title = count != null ? fmt.format(count) + (suffix === '天' ? ' 天' : ' Tokens') : '暂无数据';
}

// Imported logs may be months old. Open the last populated day straight away.
const latestIn = view => (view.guest || view.agent) && [...Object.keys(view.local),...Object.keys(view.cloud)]
  .filter(day => day <= view.today).sort().at(-1);
let latestImported = latestIn(state);
let selected = latestImported || state.today;
let weeks = Number($('weeks').value);
let end = weekEnd(selected), start, last, entries, cuts, peakTokens;
let expanded = false, requestPending = false, timer;
const palette = ['#1764ef','#5991fa','#8bb6fd','#5666e1','#7a88fa','#82a4e6'];
const deviceSource = () => state.guest ? '文件记录' : state.remote ? '电脑记录' : '本机记录';
function record(date) {
  const projects = state.local[date] || [];
  const local = projects.reduce((sum, item) => sum + item.tokens, 0);
  const official = state.cloud[date];
  const tokens = official ?? (local || null);
  return { date, projects, tokens, local, official: official != null };
}
function level(n) {
  if (!n) return 0;
  if (state.agent && n === peakTokens) return 6;
  const index = cuts.findIndex(c => n <= c);
  return index < 0 ? 6 : index + 1;
}
function sourceOf(row) {
  if (state.agent) return state.agent.name + ' · 本机';
  if (state.guest) return row.tokens == null ? '无用量记录' : '本地文件';
  if (row.official) return 'Codex 账号';
  if (row.local) return deviceSource();
  return row.date === state.today ? '等待用量更新' : '无用量记录';
}

function renderStats() {
  const active = entries.filter(x => x.tokens > 0);
  const peak = active.reduce((best,x) => x.tokens > (best?.tokens || 0) ? x : best, null);
  const totals = entries.map(x => x.tokens ?? 0);
  const hasData = entries.some(x => x.tokens != null);
  metric('sum', hasData ? totals.reduce(add,0) : state.agent?.connected && !state.errors ? 0 : null);
  metric('days', active.length, '天');
  metric('max', peak?.tokens);
  $('peak-day').hidden = !peak;
  if (peak) {
    $('peak-day').querySelector('span').textContent = monthDay(peak.date);
    $('peak-day').setAttribute('aria-label', '查看峰值当天 ' + peak.date);
    $('peak-day').onclick = () => inspectDay(peak.date);
  }
  // Use consecutive groups for longer periods, keeping both miniature charts legible.
  const series = [];
  const stride = Math.ceil(totals.length / 32);
  for (let i = 0; i < totals.length; i += stride) series.push(totals.slice(i,i + stride).reduce(add,0));
  const high = Math.max(1, ...series);
  const d = series.map((x,i) => (i ? 'L' : 'M') + (i * 124 / Math.max(series.length - 1, 1)).toFixed(2) + ' ' + (40 - 37*x/high).toFixed(2)).join(' ');
  $('trend').innerHTML = '<svg viewBox="0 0 124 42" aria-hidden="true" preserveAspectRatio="none"><defs><linearGradient id="fade" x2="0" y2="1"><stop stop-color="#6489ff" stop-opacity=".32"/><stop offset="1" stop-color="#6489ff" stop-opacity=".01"/></linearGradient></defs><path fill="url(#fade)" d="' + d + ' L124 42 H0Z"/><path fill="none" stroke="#5279fa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="' + d + '"/></svg>';
  const groups = weeks > 26 ? 4 : weeks > 12 ? 2 : 1;
  const width = 124 / (weeks/groups);
  let rects = '';
  for (let i = 0; i < weeks; i += groups) {
    const value = totals.slice(i*7, (i+groups)*7).filter(x => x > 0).length;
    const ratio = value/(7*groups);
    const h = 3 + ratio * 36;
    rects += '<rect x="' + (i/groups*width+1) + '" y="' + (42-h) + '" width="' + (width-3) + '" height="' + h + '" rx="2.5" fill="#527bff" opacity="' + (.16 + ratio*.76) + '"/>';
  }
  $('bars').innerHTML = '<svg viewBox="0 0 124 42" aria-hidden="true" preserveAspectRatio="none">' + rects + '</svg>';
  $('trend').title = '区间用量走势';
  $('bars').title = '每' + (groups === 1 ? '' : groups) + '周活跃天数';
  const values = active.map(x => x.tokens).sort((a,b) => a-b);
  peakTokens = values.at(-1);
  cuts = [1,2,3,4,5].map(k => values[Math.max(0,Math.ceil(values.length*k/6)-1)]);
  const swatches = [];
  for (let i = 0; i <= 6; i++) {
    const swatch = node('span');
    swatch.dataset.level = i;
    swatch.title = i === 0 ? '无用量记录' : i === 6 ? '最高一档' : '不超过 ' + shortTokens(cuts[i-1] || 0) + ' Tokens';
    swatches.push(swatch);
  }
  $('swatches').replaceChildren(...swatches);
}


function makeCell(date, day) {
  const row = record(date);
  const future = date > state.today;
  const changeMonth = narrow.matches && day > 0 && date.endsWith('-01');
  const dayText = changeMonth ? +date.slice(5,7) + '/1' : +date.slice(8);
  const cell = node(future ? 'span' : 'button', dayText, future ? 'cell future' : 'cell');
  if (!narrow.matches) {
    const number = node('span',dayText,'cell-number');
    number.setAttribute('aria-hidden','true');
    cell.replaceChildren(number);
  }
  if (changeMonth) cell.classList.add('first-day');
  if (!future) {
    cell.id = 'day-' + date;
    cell.dataset.date = date;
    cell.dataset.level = level(row.tokens);
    const count = row.tokens == null ? '无用量记录' : shortTokens(row.tokens) + ' Tokens';
    cell.setAttribute('aria-label', date + ' ' + dayName(date) + ' ' + count);
    cell.setAttribute('aria-pressed', String(date === selected));
    cell.tabIndex = date === selected ? 0 : -1;
    cell.addEventListener('click', () => inspectDay(date));
    cell.addEventListener('pointerenter', ev => {
      if (!narrow.matches && (ev.pointerType === 'mouse' || ev.pointerType === 'pen')) showTip(cell);
    });
    cell.addEventListener('pointerleave', () => { if (pointed === cell) hideTip(); });
    cell.addEventListener('focus', () => { if (cell.matches(':focus-visible')) showTip(cell); });
    cell.addEventListener('blur', () => { if (pointed === cell) hideTip(); });
  } else cell.setAttribute('aria-hidden','true');
  return cell;
}

// Fit full weeks into a broad strip. Half a year fits exactly seven rows of 26 days.
const desktopColumns = () => weeks === 26 ? 26 : 28;
function desktopGrid(grid) {
  grid.className = 'strips';
  const count = desktopColumns();
  grid.style.setProperty('--columns',count);
  for (let offset=0;offset<weeks*7;offset+=count) {
    const strip = node('div',undefined,'strip');
    const month = node('span',undefined,'edge edge-month');
    const weekday = node('span',undefined,'edge edge-weekday');
    month.setAttribute('aria-hidden','true');
    weekday.setAttribute('aria-hidden','true');
    strip.append(month);
    for (let i=0;i<count;i++) strip.append(makeCell(shift(start,offset+i),i));
    strip.append(weekday);
    grid.append(strip);
  }
}

function calendarBlock(first, rows) {
  const grid = node('div', undefined, 'matrix');
  grid.append(node('span'));
  for (let i=0;i<7;i++) {
    const heading = node('span', dayName(shift(first,i)), 'wd');
    heading.dataset.day = heading.textContent.slice(-1);
    grid.append(heading);
  }
  let month = '';
  for (let week = 0; week < rows; week++) {
    const monday = shift(first,week*7);
    const sunday = shift(monday,6);
    const label = monday.slice(0,7);
    const dateTag = node('span', label === month ? '' : +label.slice(5) + '月','month-label');
    dateTag.title = monday + ' – ' + sunday;
    grid.append(dateTag);
    month = label;
    for (let day=0;day<7;day++) {
      grid.append(makeCell(shift(monday,day),day));
    }
  }
  return grid;
}
function renderCalendar() {
  const grid = $('calendar-grid');
  const focused = grid.contains(document.activeElement) && document.activeElement.matches(':focus-visible');
  const hovered = pointed?.dataset.date;
  hideTip();
  grid.replaceChildren();
  if (narrow.matches) {
    const rows = Math.min(weeks,13);
    grid.className = weeks > 12 ? 'compact' : weeks === 8 ? 'short' : '';
    for (let i = 0; i < weeks; i += rows) grid.append(calendarBlock(shift(start,i*7),rows));
  } else desktopGrid(grid);
  if (focused) $('day-' + selected)?.focus({ preventScroll:true });
  else if (hovered && $('day-' + hovered)?.matches(':hover')) showTip($('day-' + hovered));
}

function shortTokens(amount) {
  const suffixes = ['', 'K', 'M', 'B'];
  let i = 0;
  while (i < 3 && amount >= 999.95) {
    amount /= 1000;
    i++;
  }
  return Number(amount.toFixed(i ? 1 : 0)) + suffixes[i];
}

let pointed;
function showTip(cell) {
  if (pointed !== cell) hideTip();
  pointed = cell;
  const strip = cell.closest('.strip');
  if (strip) {
    strip.firstElementChild.textContent = +cell.dataset.date.slice(5,7) + '月';
    strip.lastElementChild.textContent = dayName(cell.dataset.date);
    strip.classList.add('revealed');
    cell.classList.add('revealed');
  }
  const r = record(cell.dataset.date);
  const tip = $('tip');
  const title = node('span', monthDay(r.date) + '  ' + dayName(r.date) + ' · ' + sourceOf(r));
  tip.replaceChildren(title);
  if (r.tokens != null) {
    tip.append(node('strong', shortTokens(r.tokens) + ' Tokens'));
    const summary = r.projects.slice(0,2).map(p => p.preview ? p.name + ' · ' + p.preview : p.name);
    if (summary.length) tip.append(...summary.map(s => node('p', s)));
  }
  tip.hidden = false;
  const box = cell.getBoundingClientRect();
  const x = box.left + (box.width - tip.offsetWidth)/2;
  tip.style.left = Math.max(8, Math.min(x, innerWidth - tip.offsetWidth - 8)) + 'px';
  tip.style.top = (box.top < tip.offsetHeight + 18 ? box.bottom + 10 : box.top - tip.offsetHeight - 10) + 'px';
}
function hideTip() {
  $('tip').hidden = true;
  pointed?.classList.remove('revealed');
  pointed?.closest('.strip')?.classList.remove('revealed');
  pointed = null;
}

function renderDetail() {
  const row = record(selected);
  text('date', (selected.slice(0,4) !== state.today.slice(0,4) ? selected.slice(0,4) + '年' : '') + monthDay(selected));
  text('weekday', dayName(selected) + (selected === state.today && !state.snapshot && !oldMirror() ? ' · 今天' : ''));
  $('prev').disabled = selected <= earliest();
  $('next').disabled = selected >= state.today;
  $('count').replaceChildren(row.tokens == null ? '—' : fmt.format(row.tokens), node('small','Tokens'));
  $('count').title = sourceOf(row) + ' · 查看统计说明';
  const n = row.projects.length;
  const projects = $('projects');
  projects.replaceChildren();
  if (!n) {
    const empty = node('div', undefined, 'empty');
    empty.innerHTML = icon('device');
    empty.append(node('p', state.scanning ? '正在整理项目…' :
      state.agent && !Object.keys(state.local).length ? state.agent.name + ' 暂无可统计的 Token 记录' :
      row.tokens ? '当天暂无项目明细' : '当天暂无使用记录'));
    projects.append(empty);
  }
  const visible = 4;
  for (const [i, project] of row.projects.slice(0, expanded ? n : visible).entries()) {
    const ratio = row.local ? project.tokens / row.local : 0;
    const label = (ratio < .001 ? '<0.1' : (ratio*100).toFixed(1).replace(/\.0$/,'')) + '%';
    const item = node('div',undefined,'project');
    const line = node('div',undefined,'project-row');
    const amount = expanded ? fmt.format(project.tokens) : shortTokens(project.tokens);
    const name = node('strong',project.name);
    name.title = project.name;
    const share = node('b',label);
    share.title = '占当日' + deviceSource() + '的比例';
    line.append(name,node('span',amount + ' Tokens'),share);
    const track = node('div',undefined,'track');
    const fill = node('i');
    fill.style.width = ratio*100 + '%';
    fill.style.backgroundColor = palette[i%palette.length];
    track.append(fill);
    item.append(line, track);
    if (project.summary) item.append(node('p',project.summary,'usage-summary'));
    projects.append(item);
  }
  $('all-projects').hidden = !n;
  $('all-projects').setAttribute('aria-expanded', expanded);
  $('all-projects').replaceChildren(expanded ? '收起明细' : n > visible ? '查看全部 ' + n + ' 个项目' : '查看精确用量');
  $('all-projects').insertAdjacentHTML('beforeend',icon('chevron'));
}

function earliest() {
  return Object.keys(state.cloud).concat(Object.keys(state.local), state.today).sort()[0];
}
function renderPage() {
  start = shift(end, 1-weeks*7);
  last = end > state.today ? state.today : end;
  const left = start.replaceAll('-', '/');
  const right = (start.slice(0,4) === last.slice(0,4) ? last.slice(5) : last).replaceAll('-', '/');
  text('dates', left + ' – ' + right);
  $('older').disabled = start <= earliest();
  $('newer').disabled = end >= weekEnd(state.today);
  entries = [];
  for (let d = start; d <= last; d = shift(d,1)) entries.push(record(d));
  renderStats();
  renderCalendar();
  renderDetail();
}
function selectDay(date, focus = false) {
  if (date > state.today) return;
  const old = $('day-' + selected);
  if (old) { old.setAttribute('aria-pressed','false'); old.tabIndex = -1; }
  selected = date;
  expanded = false;
  if (date < start || date > last) {
    end = date < start ? shift(end,-weeks*7) : shift(end,weeks*7);
    if (end > weekEnd(state.today)) end = weekEnd(state.today);
    renderPage();
  } else renderDetail();
  const cell = $('day-' + date);
  cell.setAttribute('aria-pressed','true');
  cell.tabIndex = 0;
  if (focus) cell.focus();
}

// On phones, reuse the inline detail view in a sheet without losing the calendar position.
const sheet = $('detail-sheet');
function inspectDay(date) {
  if (narrow.matches || pointed?.dataset.date !== date) hideTip();
  else $('tip').hidden = true;
  selectDay(date);
  if (!narrow.matches) {
    const detail = $('detail');
    const y = detail.getBoundingClientRect().top;
    if (y > innerHeight - 200) detail.scrollIntoView({block:'start',
      behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
    return;
  }
  if (sheet.open) return;
  $('detail-slot').style.height = $('detail').offsetHeight + 'px';
  sheet.append($('detail'));
  sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('close', () => {
  $('detail-slot').append($('detail'));
  $('detail-slot').style.height = '';
});
$('close-sheet').onclick = () => sheet.close();
let dragStart;
sheet.addEventListener('touchstart', e => {
  dragStart = sheet.scrollTop <= 0 && e.touches.length === 1 && e.target.closest('.grabber, .section-top')
    ? e.touches[0].clientY : null;
}, {passive:true});
sheet.addEventListener('touchend', e => {
  if (dragStart != null && e.changedTouches[0].clientY - dragStart > 50) sheet.close();
  dragStart = null;
}, {passive:true});
function pageTo(newEnd) {
  end = newEnd > weekEnd(state.today) ? weekEnd(state.today) : newEnd;
  selected = end > state.today ? state.today : end;
  expanded = false;
  renderPage();
}
$('older').onclick = () => pageTo(shift(end,-weeks*7));
$('newer').onclick = () => pageTo(shift(end,weeks*7));
$('dates').onclick = () => pageTo(weekEnd(state.today));
$('weeks').onchange = () => {
  weeks = +$('weeks').value;
  if (latestImported) {
    selected = latestImported;
    end = weekEnd(selected);
    expanded = false;
    renderPage();
  } else pageTo(weekEnd(state.today));
};
$('prev').onclick = () => selectDay(shift(selected,-1));
$('next').onclick = () => selectDay(shift(selected,1));
$('all-projects').onclick = () => { expanded = !expanded; renderDetail(); };
$('calendar-grid').onkeydown = e => {
  const step = narrow.matches ? 7 : desktopColumns();
  const delta = { ArrowUp:-step, ArrowDown:step, ArrowLeft:-1, ArrowRight:1 }[e.key];
  if (!delta) return;
  const dest = shift(selected,delta);
  e.preventDefault();
  if (dest < start && $('older').disabled || dest > state.today) return;
  selectDay(dest, true);
};
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(); });
window.addEventListener('scroll', hideTip, { passive:true });
narrow.addEventListener('change', () => {
  if (!narrow.matches && sheet.open) sheet.close();
  renderCalendar();
});


const plans = { prolite:'Pro Lite', pro:'Pro', plus:'Plus', free:'Free', team:'Team', business:'Business', enterprise:'Enterprise', edu:'Edu' };
const planName = () => plans[String(state.plan).toLowerCase()] || 'Codex';
const dateTime = at => new Date(at).toLocaleString('zh-CN', {hour12:false});
const updating = () => !!(state.syncing || state.scanning || state.publishing);
function oldMirror() {
  if (!state.mirror) return false;
  const date = new Intl.DateTimeFormat('en-US',{ timeZone:state.timezone || undefined,
    year:'numeric',month:'2-digit',day:'2-digit' });
  return date.format(state.published) !== date.format(Date.now());
}
let revoked = false, requestError = '', manual = false, feedbackTimer;
const syncReasons = {
  signedOut: 'Codex 登录已失效，请在电脑上重新登录。',
  noBuckets: 'Codex 暂未提供每日记录，请稍后重试。',
  unavailable: '未能读取账号用量，请检查电脑网络和 Codex 版本。',
  cli: '电脑未找到 Codex CLI，请检查安装和环境变量。',
  offline: '电脑暂时无法连接 Codex，请检查网络。'
};
function issue() {
  if (state.directory) return requestError || state.folderWarning ||
    (state.compressionErrors ? '部分压缩会话无法读取，用量可能不完整。' : '');
  if (state.snapshot) return '';
  if (requestError) return requestError;
  const account = state.syncError || (!state.syncing && syncReasons[state.status]);
  const local = state.errors && '部分本机会话读取失败，请检查文件权限。';
  return [account,local,state.publishError].filter(Boolean).join(' ');
}
function failedRequest(error) {
  if (error.displayReason) return error.displayReason;
  if (!navigator.onLine) return '网络已断开，恢复连接后会自动重试。';
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return '连接超时，请稍后重试。';
  if (error.status === 403) return '访问被拒绝，请重新打开 Token Atlas。';
  if (error.status === 404) return '未找到用量接口，请更新电脑版并重新打开。';
  if (error.status >= 500) return '电脑端服务暂时不可用，请稍后重试。';
  if (error instanceof SyntaxError) return '用量数据格式异常，请重试。';
  return state.remote ? '连接不到电脑，请检查当前网络和电脑的共享状态。' :
    '连接不到本机服务，请重新打开 Token Atlas。';
}
function confirmUpdate() {
  clearTimeout(feedbackTimer);
  const time = new Date().toLocaleTimeString('zh-CN',{hour12:false});
  text('sync-result',state.mirror ? '已读取电脑数据 · ' + dateTime(state.published) : '更新完成 · ' + time);
  $('sync-feedback').classList.add('visible');
  feedbackTimer = setTimeout(() => {
    $('sync-feedback').classList.remove('visible');
    text('sync-result','');
  },3200);
}
function renderStatus() {
  const busy = updating() || requestPending;
  const {snapshot, remote, canSwitch} = state;
  const status = $('status');
  const problem = issue();
  const phase = state.publishing ? '正在上传' : manual ? '正在更新' : '自动更新中';
  const last = state.mirror ? state.published : state.synced;
  const label = state.directory ? '本地文件夹 · ' + dateTime(state.synced) :
    state.guest ? '本地文件' : snapshot ? '离线快照' : busy ? phase : problem || (last ?
    (state.mirror ? '电脑数据截至 ' : state.agent ? '本机读取于 ' : '账号更新于 ') + dateTime(last) : '暂无同步记录');
  status.dataset.state = snapshot ? 'snapshot' : busy ? 'pending' : problem ? 'stale' : 'ok';
  status.querySelector('span').textContent = snapshot && !state.directory ? label : '';
  status.title = label + ' · 统计说明';
  status.setAttribute('aria-label', status.title);
  const sync = $('sync');
  $('close-file').hidden = !state.guest;
  $('close-file').classList.toggle('folder-live',!!state.directory);
  text('close-file',state.directory ? '文件夹' : '关闭文件');
  sync.hidden = !!snapshot;
  sync.disabled = busy || !!(state.agents && !state.agent.enabled);
  sync.classList.toggle('working',busy);
  sync.setAttribute('aria-busy',String(busy));
  const action = busy ? phase : '手动更新';
  text('sync-label',action);
  text('sync-short',busy ? (state.publishing ? '上传中' : '更新中') : '更新');
  sync.setAttribute('aria-label',action);
  sync.title = busy ? phase : state.mirror ? '读取电脑最近上传的用量' : '手动更新用量';
  $('retry').disabled = busy;
  const notice = problem || (oldMirror() ? '电脑数据截至 ' + dateTime(state.published) + '，请打开电脑版同步最新记录。' : '');
  $('sync-error').hidden = !notice;
  $('retry').hidden = !problem || snapshot || !!state.folderWarning && !requestError;
  if ($('sync-reason').textContent !== notice) text('sync-reason',notice);
  if (busy || problem) $('sync-feedback').classList.remove('visible');
  $('export').hidden = !!(snapshot || remote);
  $('profile').hidden = $('profile-separator').hidden = !!(state.agent || snapshot || (remote && !canSwitch));
  text('avatar', state.label?.[0] || 'C');
  text('plan', planName());
  $('profile').title = state.label || '账号与设备';
  if (state.agents) window.refreshAgents?.();
}
function panel(title) {
  hideTip();
  text('dialog-title', title);
  const body = $('dialog-body');
  body.replaceChildren();
  $('dialog').showModal();
  return body;
}
function explain() {
  const body = panel('统计说明');
  const latest = Object.keys(state.cloud).sort().at(-1);
  const row = record(selected);
  body.append(node('h3', monthDay(selected) + ' · ' + sourceOf(row)));
  if (row.local) {
    body.append(node('p',deviceSource() + '共计 ' + fmt.format(row.local) + ' Tokens。项目占比按这部分用量计算。'));
  }
  if (state.agent) {
    const notes = {
      codex:'按本机 Codex 会话的累计用量计算增量，包含缓存输入。其他设备和普通 ChatGPT 网页对话不在统计范围内。',
      claude:'按 Claude Code 记录的输入、输出、缓存读取和写入统计。普通聊天和没有用量字段的记录无法计入。',
      dsh:'按 DSH NEXT 的本地请求用量统计，包含缓存用量。重复的请求记录只计算一次。',
      workbuddy:'按 WorkBuddy 本地会话索引的请求总量统计。已清理或未写入索引的记录无法计入。'
    };
    body.append(node('p',notes[state.agent.id]),node('p','日期按 ' + state.timezone + ' 划分。用途从本地对话中提取，仅供参考。'));
    if (state.synced) body.append(node('p','最近读取于 ' + dateTime(state.synced)));
    if (issue()) body.append(node('p',issue()));
    return;
  }
  if (!state.guest && !row.official && row.local) body.append(node('p','账号暂未返回当日用量，先显示电脑上的本地记录。'));
  if (state.directory) {
    const info = state.accounts.find(a => a.id === state.account);
    body.append(node('h3','本地文件夹 · ' + info.count + ' 个会话'),
      node('p',state.liveFolder ? '只读访问 sessions，每分钟检查新记录。上次读取于 ' + dateTime(state.synced) + '。' :
        '本次读取了 sessions 中的会话。若有新记录，请关闭后重新选择文件夹。'));
    if (state.errors) body.append(node('p','部分会话有缺失或无法解析的记录。'));
    if (state.accounts.length > 1) {
      body.append(node('h3','切换本地账号'));
      const select = node('select',undefined,'folder-account');
      select.setAttribute('aria-label','切换本地账号');
      for (const [i,a] of state.accounts.entries()) {
        const title = a.id === 'legacy' ? '未标明账号' : '账号 ' + (i+1);
        const option = node('option',title + ' · ' + a.latest + ' · ' + a.count + ' 个会话');
        option.value = a.id;
        option.selected = a.id === state.account;
        select.append(option);
      }
      select.disabled = requestPending;
      select.onchange = () => { $('dialog').close(); update(true, select.value); };
      body.append(select);
    }
    if (state.account === 'legacy') body.append(node('p','旧记录缺少账号信息，只能按文件汇总。'));
    if (state.folderSaved) body.append(node('p','忘记后会清除本站保存的文件夹和统计缓存。可在浏览器的站点设置里撤销读取权限。'));
    const forget = node('button',state.folderSaved ? '忘记文件夹并清除缓存' : '关闭文件夹','lock-mirror folder-remove');
    forget.onclick = async () => {
      try { await window.atlasFolder.disconnect(); }
      catch (e) { forget.textContent = e.message; }
    };
    body.append(forget);
    return;
  }
  if (state.guest) {
    body.append(node('h3','本地文件'),node('p','这份日历仅在本机浏览器中读取文件。关闭文件后，可重新选择要查看的数据。'));
    if (state.errors) body.append(node('p','部分文件中的记录无法读取，统计可能不完整。'));
    return;
  }
  if (!state.snapshot) {
    body.append(node('h3',state.label ? state.label + ' · ' + planName() : '同步状态'),
      node('p',state.synced ? '账号更新于 ' + dateTime(state.synced) : '暂无账号同步记录。'));
    if (issue()) body.append(node('p',issue()));
    if (latest) body.append(node('p','账号用量已更新至 ' + latest + '。'));
    if (state.mirror) {
      body.append(node('p','电脑数据截至 ' + dateTime(state.published) + '。网页每分钟自动检查更新。手动更新会读取电脑最近上传的数据，电脑关机时仍可查看上次记录。'));
      const lock = node('button','锁定并忘记密钥','lock-mirror');
      lock.onclick = window.lockMirror;
      body.append(lock);
    } else if (state.published) body.append(node('p','最近上传于 ' + dateTime(state.published) + '。'));
    if (!state.remote && !state.bound) body.append(node('p','此账号尚未关联本机会话。'));
  } else body.append(node('p','离线快照 · 数据截至 ' + state.today + '。请在电脑端重新下载以获取更新。'));
  body.append(
    node('h3','每日用量'),
    node('p','优先使用 Codex 账号的每日总量。缺失时使用电脑上的本地记录，两者不会相加。颜色越深，用量越高。'),
    node('h3','项目与用途'),
    node('p','项目明细只统计生成这份日历的电脑上的会话，手机和电脑读取同一份概括。项目用量含缓存输入，按 ' + state.timezone + ' 划分日期，合计可能与账号总量不同。')
  );
}
window.showAccountInfo = explain;
$('profile').onclick = () => typeof window.openConnections === 'function' ? window.openConnections() : explain();
$('status').onclick = $('count').onclick = explain;
$('export').onclick = () => {
  const body = panel('导出离线快照');
  body.append(node('p',state.agent ? '将当前 ' + state.agent.name + ' 的本机用量保存为独立 HTML 文件。' :
      'HTML 快照可离线查看，数据停留在导出时。要在手机上自动更新，请点击头像配对设备。'),
    node('p','文件包含项目名称和用量，请妥善保管。'));
  const option = node('label',undefined,'export-option');
  const checkbox = node('input');
  checkbox.type = 'checkbox';
  checkbox.checked = true;
  option.append(checkbox,'包含项目用途概括');
  body.append(option);
  const link = node('a','下载离线快照');
  const route = state.exportId ? '/snapshot?source=' + state.exportId : '/snapshot';
  link.href = route;
  checkbox.onchange = () => { link.href = checkbox.checked ? route : route + (state.exportId ? '&' : '?') + 'brief=1'; };
  link.download = 'Token-Atlas-' + (state.agent ? state.agent.id + '-' : '') + state.today + '.html';
  link.onclick = () => $('dialog').close();
  body.append(link);
};
$('dismiss').onclick = () => $('dialog').close();
for (const dialog of [$('dialog'),sheet]) dialog.addEventListener('click', e => {
  if (e.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
});

function schedule() {
  clearTimeout(timer);
  if (state.snapshot || document.hidden) return;
  timer = setTimeout(() => update(false), state.mirror || state.directory ? 60000 :
    (updating() || state.agents?.some(a=>a.scanning)) && !requestError ? 750 : 30000);
}
async function fetchView(force,account) {
  if (state.directory) return window.atlasFolder.refresh(account);
  if (state.mirror) return window.readMirror();
  const res = await fetch('/api', {method:force && !state.remote ? 'POST' : 'GET',
    headers:{'X-Atlas':'1','X-Atlas-Refresh':force ? '1' : '0'}, cache:'no-store', signal:AbortSignal.timeout(6000)});
  if (state.remote && (res.status === 401 || res.status === 403)) {
    revoked = true;
    clearTimeout(timer);
    document.body.replaceChildren();
    location.reload();
    return;
  }
  if (!res.ok) throw Object.assign(new Error('http'),{status:res.status});
  return res.json();
}
let viewGeneration = 0;
async function update(force,account) {
  if ((state.snapshot && !(state.directory && account)) || requestPending || revoked) return;
  clearTimeout(timer);
  if (force) manual = true;
  const recovering = !!issue();
  const started = performance.now();
  const generation = viewGeneration;
  requestPending = true;
  renderStatus();
  try {
    const next = await fetchView(force,account);
    if (revoked || generation !== viewGeneration) return;
    if (state.agents) {
      window.applyAgentView(next,force || !!requestError);
      return;
    }
    const switched = next.profileId !== state.profileId;
    const rollover = next.today !== state.today && end === weekEnd(state.today);
    const changed = next.revision !== state.revision || next.today !== state.today || force || requestError ||
      (oldMirror() && $('weekday').textContent.includes('今天'));
    const scanChanged = next.scanning !== state.scanning;
    const latest = latestIn(next);
    const followFile = next.directory && (state.account !== next.account ||
      (latest !== latestImported && (selected === latestImported || selected === state.today)));
    latestImported = latest;
    requestError = '';
    state = next;
    if (switched) {
      if (sheet.open) sheet.close();
      if ($('dialog').open) $('dialog').close();
    }
    if (followFile) {
      if (sheet.open) sheet.close();
      selected = latest || next.today;
      end = weekEnd(selected);
      expanded = false;
      renderPage();
    } else if (switched || rollover) {
      const nextEnd = weekEnd(next.today);
      // Follow the live interval, preserving a manually selected date while it is still in range.
      if (switched || selected === last || selected > next.today || selected <= shift(nextEnd, -weeks * 7)) {
        pageTo(nextEnd);
      } else {
        end = nextEnd;
        renderPage();
      }
    } else if (changed) renderPage();
    else if (scanChanged && !state.local[selected]?.length) renderDetail();
  } catch (e) {
    if (generation !== viewGeneration) return;
    requestError = failedRequest(e);
    state = { ...state, syncing:false, scanning:false, publishing:false };
  } finally {
    // Keep the visual feedback perceptible even when local reads finish instantly.
    const delay = (manual ? 480 : 320) - (performance.now() - started);
    if (!updating() && !revoked && delay > 0) await new Promise(resolve => setTimeout(resolve,delay));
    if (generation !== viewGeneration) return;
    requestPending = false;
    if (!revoked && $('status')) {
      if (!updating()) {
        if ((manual || recovering) && !issue()) confirmUpdate();
        manual = false;
      }
      renderStatus();
      schedule();
    }
  }
}
$('sync').onclick = $('retry').onclick = () => update(true);
$('close-file').onclick = () => state.directory ? explain() : location.reload();
document.addEventListener('visibilitychange', () => document.hidden ? clearTimeout(timer) : update(false));
window.addEventListener('pageshow', event => { if (event.persisted) update(false); });
window.addEventListener('online', () => { if (!document.hidden) update(false); });
if (state.agent && state.snapshot) {
  document.querySelector('h1').textContent = state.agent.name + ' 用量';
  document.title = 'Token Atlas · ' + state.agent.name;
}
renderStatus();
renderPage();
schedule();
