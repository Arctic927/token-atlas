import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, delimiter, isAbsolute } from 'node:path';
import { createInterface } from 'node:readline';
import { hash, home, load, save } from './storage.mjs';

// Use Codex's own sign-in and stdio RPC. Never read the auth file or log RPC payloads.
function codexCommand() {
  const custom = process.env.TOKEN_ATLAS_CODEX;
  if (custom) return /\.[cm]?js$/i.test(custom) ? [process.execPath, custom] : [custom];
  if (process.platform !== 'win32') return ['codex'];
  for (const folder of process.env.PATH.split(delimiter).filter(isAbsolute)) {
    const exe = join(folder, 'codex.exe');
    if (existsSync(exe)) return [exe];
    const script = join(folder, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (existsSync(script)) return [process.execPath, script];
  }
  throw new Error('cli');
}

export function mergeUsage(previous, buckets) {
  const days = { ...previous };
  for (const row of buckets || []) {
    if (/^\d{4}-\d\d-\d\d$/.test(row.startDate) &&
        Number.isSafeInteger(row.tokens) && row.tokens >= 0) days[row.startDate] = row.tokens;
  }
  return days;
}

// Additional sign-ins live outside the distributable app, in one Codex home per login.
export const isProfileId = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
export function activeKey(id) {
  if (id === 'default') return 'active';
  if (!isProfileId(id)) throw new Error('profile');
  return 'active-' + id;
}

// The Windows CLI can report a namespaced path for a conventional CODEX_HOME.
function sameDirectory(a, b) {
  const left = statSync(a, { bigint: true });
  const right = statSync(b, { bigint: true });
  return left.dev === right.dev && left.ino === right.ino;
}

export async function openCodex(id) {
  activeKey(id);
  const [program, ...args] = codexCommand();
  const env = { ...process.env };
  let cwd = home;
  if (id !== 'default') {
    cwd = join(homedir(), '.token-atlas', hash(home), id);
    mkdirSync(cwd, { recursive: true, mode: 0o700 });
    if (existsSync(home) && sameDirectory(cwd, home)) throw new Error('profile');
    for (const key of Object.keys(env)) {
      if (/^(?:OPENAI_API_KEY|CODEX_API_KEY|CODEX_THREAD_ID|CODEX_HOME)$/i.test(key)) delete env[key];
    }
    env.CODEX_HOME = cwd;
  }
  const child = spawn(program, [...args, 'app-server', '--stdio'], {
    env, cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const pending = new Map(), completed = new Map();
  let seq = 0, stopped = false;
  function close() {
    if (stopped) return;
    stopped = true;
    for (const item of pending.values()) item.reject(new Error('offline'));
    lines.close();
    child.stdin.end();
    const stop = setTimeout(() => child.kill(), 4000);
    stop.unref();
    child.once('exit', () => clearTimeout(stop));
  }
  child.on('error', close);
  child.stdin.on('error', close);
  child.on('exit', close);
  lines.on('line', line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.method === 'account/login/completed') {
      const key = 'login-' + msg.params?.loginId;
      const success = msg.params?.success === true;
      // A fast authorization and the initial response can arrive in one chunk.
      if (pending.has(key)) pending.get(key).resolve(success);
      else completed.set(key, success);
    } else if (!msg.method && pending.has(msg.id)) {
      const item = pending.get(msg.id);
      if (msg.error) {
        const message = String(msg.error.message || '');
        const code = /time.?out|timed out/i.test(message) ? 'timeout' :
          /network|error sending request|dns|failed to connect|connection refused/i.test(message) ? 'network' :
          /invalid_grant|unauthorized|401\b|login required|session expired/i.test(message) ? 'expired' : 'rpc';
        item.reject(new Error(code));
      }
      else item.resolve(msg.result);
    }
  });

  const send = data => child.stdin.write(JSON.stringify(data) + '\n');
  function wait(key, ms) {
    if (stopped) return Promise.reject(new Error('offline'));
    const item = Promise.withResolvers();
    pending.set(key, item);
    const timeout = setTimeout(() => item.reject(new Error('timeout')), ms);
    return item.promise.finally(() => { clearTimeout(timeout); pending.delete(key); });
  }
  function rpc(method, params, ms = 25000) {
    const promise = wait(++seq, ms);
    if (!stopped) send({ method, id: seq, params });
    return promise;
  }
  function waitForLogin(loginId) {
    const key = 'login-' + loginId;
    return completed.has(key) ? Promise.resolve(completed.get(key)) : wait(key, 15 * 60000);
  }
  try {
    const init = await rpc('initialize', {
      clientInfo: { name: 'token_atlas', version: '1.4.0' },
      capabilities: { experimentalApi: true }
    });
    if (id !== 'default' && (!init?.codexHome || !sameDirectory(init.codexHome, cwd))) {
      throw new Error('profile');
    }
    send({ method: 'initialized' });
    return { rpc, waitForLogin, close };
  } catch (error) {
    close();
    throw error;
  }
}

async function accountScope(rpc, result) {
  let { userId } = result;
  let accountId = result.workspaceRouting?.chatgptAccountId;
  if (!userId || !accountId) {
    // Older app servers may have no workspace metadata. Never pick a login by email.
    const list = await rpc('accountSession/list', { refreshWorkspaceMetadata: false }, 3500).catch(() => null);
    const active = list?.sessions?.filter(s => s.isActive &&
      (!list.activeSessionId || list.activeSessionId === s.sessionId));
    if (active?.length === 1) {
      const session = active[0];
      if ((userId && session.userId && userId !== session.userId) ||
          (accountId && session.selectedWorkspaceAccountId && accountId !== session.selectedWorkspaceAccountId)) {
        throw new Error('profile');
      }
      accountId ||= session.selectedWorkspaceAccountId;
      userId ||= session.userId;
    }
  }
  return accountId && userId ? hash(accountId + '/' + userId) : null;
}

export async function readProfile(id, rpc) {
  const result = await rpc('account/read', { refreshToken: false });
  const { account } = result;
  if (account?.type !== 'chatgpt') {
    save(activeKey(id), null);
    return { status: 'signedOut' };
  }
  const scope = await accountScope(rpc, result);
  const email = account.email?.trim();
  const legacy = email && hash('codex:' + email.toLowerCase());
  // Retain old manual bindings on older CLIs. Additional profiles without a
  // verifiable workspace get an independent cache and no inferred binding.
  const key = scope ? hash('codex:scope:' + scope)
    : id === 'default' ? legacy || null : hash('codex:profile:' + id);
  let cached = key ? load('usage-' + key) : null;
  if (scope) {
    if (!cached && legacy && load('binding-' + legacy) === scope) cached = load('usage-' + legacy);
    save('binding-' + key, scope);
  }
  const profile = {
    key, label: email?.includes('@') ? email[0].toUpperCase() + '•••@' + email.split('@').pop() : 'ChatGPT',
    plan: account.planType, days: cached?.days || {}, synced: cached?.synced || null
  };
  if (key) save('usage-' + key, profile);
  save(activeKey(id), key);
  return profile;
}

export async function syncAccount(id = 'default') {
  const client = await openCodex(id);
  try {
    const profile = await readProfile(id, client.rpc);
    if (profile.status === 'signedOut') return profile;
    let usage;
    try { usage = await client.rpc('account/usage/read'); }
    catch (e) { return { ...profile, status: 'unavailable', reason:e.message }; }
    if (!Array.isArray(usage.dailyUsageBuckets)) return { ...profile, status: 'noBuckets' };
    profile.days = mergeUsage(profile.days, usage.dailyUsageBuckets);
    profile.synced = Date.now();
    if (profile.key) save('usage-' + profile.key, profile);
    return { ...profile, status: 'online' };
  } finally {
    client.close();
  }
}

export function lastAccount(id = 'default') {
  const key = load(activeKey(id));
  return { ...(key ? load('usage-' + key) : {}), status: 'offline' };
}
