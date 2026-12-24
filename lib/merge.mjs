import { hash, load } from './storage.mjs';
import { usageSummary, previewOf } from './report.mjs';

export function journalKey(scope) {
  return 'journal-' + hash(Intl.DateTimeFormat().resolvedOptions().timeZone + '/' + scope);
}

export function summarize(records, scope, journal = load(journalKey(scope), {})) {
  const totals = new Map();
  // Different rollout segments can share a thread id after compaction.
  // Inventory already deduplicates the compressed and plain copies by file id.
  for (const r of records) {
    if (!scope || !r?.project || r.scope !== scope || r.skip) continue;
    for (const [date, topics] of Object.entries(r.days)) {
      if (!totals.has(date)) totals.set(date, new Map());
      const projects = totals.get(date);
      if (!projects.has(r.project)) projects.set(r.project, { name: r.project, tokens: 0, labels: {}, notes: [] });
      const project = projects.get(r.project);
      project.notes.push(...(r.reports?.[date] || []));
      for (const [topic, count] of Object.entries(topics)) {
        project.tokens += count;
        project.labels[topic] = (project.labels[topic] || 0) + count;
      }
    }
  }
  const days = {};
  for (const [date, projects] of totals) {
    days[date] = [...projects.values()].sort((a, b) => b.tokens - a.tokens)
      .map(({ name, tokens, labels, notes }) => {
        const topics = Object.keys(labels).sort((a, b) => labels[b] - labels[a]);
        const useful = topics.filter(t => t !== '项目协作' && t !== '操作审核');
        // Keep detailed notes private. Only one short description goes to the client.
        const entry = journal[hash(date + '/' + name)];
        const hasEntry = entry && notes.some(n => n.at <= entry.through);
        const subjects = (useful.length ? useful : topics).slice(0,2);
        const summary = hasEntry && entry.summary || usageSummary(notes, subjects);
        const preview = (hasEntry && entry.preview) || previewOf(summary);
        const row = { name, tokens, topics: subjects, summary, preview };
        // Reviewed translations belong to this exact workspace, day and project.
        // Keep them out of the device digest and exports without descriptions.
        if (hasEntry && entry.summary && safe(entry.summaryEn, 140) && entry.summaryEn.trim()) {
          row.summaryEn = entry.summaryEn.trim();
          if (safe(entry.previewEn, 80) && entry.previewEn.trim()) row.previewEn = entry.previewEn.trim();
        }
        return row;
      });
  }
  return days;
}

// The project directory name and reviewed journal can bypass the extractor in
// report.mjs. Apply a separate outbound filter, including to the hover phrase.
const privateText = /[<>@\\/\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]|password|passwd|private[_ -]?key|secret|bearer\s|authorization|api[_ -]?key|(?:access|refresh)[_ -]?token|(?:sk|ghp|gho|github_pat|xox[bp])[-_][\w-]{8,}|[\w+=-]{32,}|\d{10,}|(?:\d{1,3}\.){3}\d{1,3}|手机号|身份证|密码|口令|密钥|验证码|凭据|私钥|令牌|cookie|(?:密文|暗号|token|key)\s*[=：:]/i;
const safe = (s, limit) => typeof s === 'string' && s.length <= limit && !privateText.test(s);

// Digests contain one public description per project and a pseudonymous counter
// per rollout file per day. Never serialize notes, prompts, paths or thread IDs.
export function makeDigest(records, scope, days = summarize(records, scope)) {
  const digest = { version: 1, days: {} };
  if (!scope) return digest;
  const counters = new Map();
  for (const r of records) {
    if (!r?.project || r.scope !== scope || r.skip || !r.id) continue;
    const id = hash('atlas/segment/' + scope + '/' + r.id.toLowerCase());
    for (const [date, topics] of Object.entries(r.days)) {
      const key = date + '/' + r.project;
      const tokens = Object.values(topics).reduce((n, count) => n + count, 0);
      if (!Number.isSafeInteger(tokens) || tokens <= 0) continue;
      if (!counters.has(key)) counters.set(key, new Map());
      const parts = counters.get(key);
      parts.set(id, Math.max(parts.get(id) || 0, tokens));
    }
  }
  for (const [date, projects] of Object.entries(days)) {
    const rows = [];
    for (const { name, summary, preview } of projects) {
      const parts = counters.get(date + '/' + name);
      if (!parts) continue;
      const visible = safe(name, 48) && name.trim();
      rows.push({
        name: visible || '未命名项目',
        summary: visible && safe(summary, 96) ? summary : '',
        preview: visible && safe(preview, 80) ? preview : '',
        parts: [...parts]
      });
    }
    if (rows.length) digest.days[date] = rows;
  }
  return digest;
}

function check(ok) {
  if (!ok) throw new Error('无效的设备用量摘要');
}

function exact(value, keys) {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype);
  if (keys) check(Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)));
}

// Validate parsed JSON at the boundary and build a fresh, schema-only object
// for persistence. The transport also limits the body size before parsing.
export function validateDigest(obj) {
  exact(obj, ['version', 'days']);
  check(obj.version === 1);
  exact(obj.days);
  check(Object.keys(obj.days).length <= 8000);
  const days = {};
  let projects = 0, parts = 0, total = 0;
  for (const [date, rows] of Object.entries(obj.days)) {
    check(/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().startsWith(date));
    check(Array.isArray(rows) && rows.length > 0 && (projects += rows.length) <= 50000);
    const seen = new Set();
    days[date] = rows.map(row => {
      exact(row, ['name', 'summary', 'preview', 'parts']);
      const { name, summary, preview } = row;
      check(safe(name, 48) && name.trim() && safe(summary, 96) && safe(preview, 80));
      check(Array.isArray(row.parts) && row.parts.length > 0 && (parts += row.parts.length) <= 100000);
      const counters = row.parts.map(pair => {
        check(Array.isArray(pair) && pair.length === 2);
        const [id, tokens] = pair;
        check(typeof id === 'string' && /^[0-9a-f]{24}$/.test(id) && !seen.has(id));
        seen.add(id);
        check(Number.isSafeInteger(tokens) && tokens > 0 && (total += tokens) <= 1e14);
        return [id, tokens];
      });
      return { name, summary, preview, parts: counters };
    });
  }
  return { version: 1, days };
}

// A copied log may continue growing, and another time zone may split it across
// different days. Pick the fullest entire segment once, preferring local ties.
// Account-wide bucket totals never enter this project-level calculation.
export function mergeDays(localDays, localDigest, peerDigests = []) {
  if (!peerDigests.length) return localDays;
  const sources = [localDigest, ...peerDigests].filter(Boolean);
  const winners = new Map();
  for (const [index, source] of sources.entries()) {
    const counts = new Map();
    for (const rows of Object.values(source.days)) {
      for (const { parts } of rows) {
        for (const [id, tokens] of parts) counts.set(id, (counts.get(id) || 0) + tokens);
      }
    }
    for (const [id, tokens] of counts) {
      if (!winners.has(id) || winners.get(id).tokens < tokens) winners.set(id, { index, tokens });
    }
  }

  const days = {};
  const dates = new Set([...Object.keys(localDays), ...sources.flatMap(d => Object.keys(d.days))]);
  for (const date of dates) {
    const original = new Map((localDays[date] || []).map(p => [p.name, p]));
    const projects = new Map();
    if (!localDigest?.days[date]) {
      for (const [name, p] of original) projects.set(name, { ...p });
    }
    for (const [index, source] of sources.entries()) {
      for (const [i, row] of (source.days[date] || []).entries()) {
        let tokens = 0;
        for (const [id, n] of row.parts) {
          if (winners.get(id).index === index) tokens += n;
        }
        if (!tokens) continue;
        // Local digest rows follow the display order, even for masked names.
        const local = source === localDigest ? localDays[date]?.[i] : original.get(row.name);
        const name = local?.name || row.name;
        if (!projects.has(name)) projects.set(name, {
          name, tokens: 0, topics: local?.topics || [],
          summary: local?.summary || row.summary, preview: local?.preview || row.preview
        });
        projects.get(name).tokens += tokens;
      }
    }
    if (projects.size) days[date] = [...projects.values()].sort((a,b) => b.tokens - a.tokens);
  }
  return days;
}
