import { lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, parse, resolve } from 'node:path';
import { dayOf, topicOf } from './sessions.mjs';
import { previewOf, requestNote, resultNotes, usageSummary } from './report.mjs';
import { hash } from './storage.mjs';

export async function localDir(path) {
  return typeof path === 'string' && isAbsolute(path) && !/^[\\/]{2}/.test(path) &&
    resolve(path) !== parse(path).root && resolve(path) !== homedir() &&
    lstat(path).then(stat => stat.isDirectory(), () => false);
}

export function projectName(path) {
  const last = typeof path === 'string' && path.split(/[\\/]/).filter(Boolean).pop()?.trim();
  if (!last || last === basename(homedir()) ||
      /[<>:@\x00-\x1f\u202a-\u202e\u2066-\u2069]|[\w=-]{32,}|^(?:\.{1,2}|Desktop|Documents|Downloads|Users)$/i.test(last) ||
      /(?:^|[\\/])(?:Users|home)[\\/][^\\/]+[\\/]*$/i.test(path)) return '日常对话';
  return last.slice(0,48);
}

export function total(parts) {
  if (!parts.every(n => n == null || (Number.isSafeInteger(n) && n >= 0))) return null;
  const sum = parts.reduce((a,n) => a + (n ?? 0), 0);
  return Number.isSafeInteger(sum) ? sum : null;
}

// Keep only short descriptions, opaque event keys and counts in the disk index.
export function addUsage(record, id, time, name, tokens, prompt = '', response = '') {
  const day = time > 0 && dayOf(time);
  if (!day || tokens === null) { record.bad = true; return; }
  if (!tokens) return;
  const group = record.groups[day + '/' + name] ||= {day,name,events:[],summary:'',rank:0};
  group.events.push([hash(id),tokens]);
  if (!prompt && !response) return;
  const request = requestNote(prompt);
  const notes = resultNotes(response,request?.kind === '提问');
  if (request) notes.push(request);
  const topic = topicOf(prompt) || topicOf(response);
  const summary = usageSummary(notes, topic ? [topic] : []);
  const rank = !summary ? 0 : summary.startsWith('主要用于') ? 1 : summary.startsWith('讨论了如何') ? 2 : 3;
  if (rank >= group.rank) Object.assign(group,{summary,rank});
}

export function calendar(cache, previous, errors, problem) {
  let files = 0, changed = Object.keys(cache).length !== Object.keys(previous).length;
  const seen = new Set(), totals = new Map(), days = {};
  for (const [key,file] of Object.entries(cache)) {
    changed ||= file !== previous[key];
    if (file.bad) errors++;
    if (Object.keys(file.groups).length) files++;
    for (const [groupKey,group] of Object.entries(file.groups)) {
      const { day,name,summary,rank } = group;
      const row = totals.get(groupKey) || {day,name,summary,rank,tokens:0};
      for (const [id,count] of group.events) {
        if (seen.has(id)) continue;
        seen.add(id);
        if (Number.isSafeInteger(row.tokens+count)) row.tokens += count;
        else errors++;
      }
      if (rank >= row.rank) Object.assign(row,{summary,rank});
      if (row.tokens) totals.set(groupKey,row);
    }
  }
  for (const {day,name,summary,tokens} of totals.values()) {
    (days[day] ||= []).push({name,tokens,summary,preview:previewOf(summary)});
  }
  for (const list of Object.values(days)) list.sort((a,b) => b.tokens-a.tokens);
  if (!files && !errors && problem) return {files,errors,problem};
  return {files,errors,days,cache,changed};
}
