import { homedir } from 'node:os';
import { join } from 'node:path';
import { discoverChats, scanChats, tokenCount } from './agent-chat.mjs';

export function discover() {
  const env = process.env;
  const base = env.QWEN_RUNTIME_DIR || env.QWEN_HOME || join(homedir(),'.qwen');
  return discoverChats(env.TOKEN_ATLAS_QWEN_DIR,base,'projects');
}

// Qwen Code writes one ChatRecord per line. Ignore tool/system records and
// session-level usage rollups: only an assistant turn describes an API call.
const qwen = {
  id:'qwen-2', folder:'projects',
  project:() => '', // The sanitized folder name can contain the entire path. Use cwd instead.
  subdir:/^archive$/,
  accept:name => /^[a-zA-Z0-9._-]+\.jsonl$/.test(name),
  visit(record,context,add) {
    if (record?.type !== 'user' && record?.type !== 'assistant') return;
    const usage = record.usageMetadata;
    add({
      id:record.uuid, timestamp:record.timestamp, cwd:record.cwd,
      user:record.type === 'user', internal:record.isSidechain || record.agentId,
      content:record.message?.parts,
      // Qwen includes reasoning in the completion count. Its separate thoughts
      // breakdown can even be estimated, so never add it a second time.
      tokens:usage && tokenCount(usage.totalTokenCount,usage.promptTokenCount,usage.candidatesTokenCount)
    });
  }
};

export const scan = (roots,previous) => scanChats(roots,previous,qwen);
