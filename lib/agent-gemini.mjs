import { lstat, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { discoverChats, scanChats, tokenCount } from './agent-chat.mjs';

export function discover() {
  const env = process.env;
  const base = join(env.GEMINI_CLI_HOME || homedir(),'.gemini');
  return discoverChats(env.TOKEN_ATLAS_GEMINI_DIR,base,'tmp');
}

async function project(dir) {
  const marker = join(dir,'.project_root');
  try {
    const stat = await lstat(marker);
    if (stat.isFile() && stat.size <= 8192) return (await readFile(marker,'utf8')).trim();
  } catch { /* Older versions only have a slug or hash. */ }
  return basename(dir);
}

const gemini = {
  id:'gemini-2', folder:'tmp', project,
  subdir:/^[\w-]+$/, subagents:true,
  accept:(name,child) => child ? /^[\w.-]+\.jsonl$/.test(name) : /^session-.+\.jsonl?$/.test(name),
  visit(record,context,add) {
    if (record?.kind === 'subagent') context.internal = true;
    // Old snapshots and $set checkpoints embed an array. In current logs each
    // message revision is appended separately, sometimes after its tool calls.
    const messages = record?.messages ?? record?.$set?.messages;
    for (const msg of Array.isArray(messages) ? messages : [record]) {
      if (msg?.type !== 'gemini' && msg?.type !== 'user') continue;
      const usage = msg.tokens;
      add({
        id:msg.id, timestamp:msg.timestamp, user:msg.type === 'user',
        internal:context.internal, content:msg.content,
        tokens:usage && tokenCount(usage.total,usage.input,usage.output,usage.thoughts,usage.tool)
      });
    }
  }
};

export const scan = (roots,previous) => scanChats(roots,previous,gemini);
