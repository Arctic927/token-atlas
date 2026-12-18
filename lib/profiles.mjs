import { randomBytes } from 'node:crypto';
import { activeKey, isProfileId, lastAccount, openCodex, readProfile } from './account.mjs';
import { load, save } from './storage.mjs';

const removing = new Set();
function ids() {
  const saved = load('profiles', []);
  return Array.isArray(saved) ? saved.filter(isProfileId) : [];
}

export function selectedProfile() {
  const id = load('selected-profile');
  return ids().includes(id) ? id : 'default';
}

export function selectProfile(id) {
  if (removing.has(id) || (id !== 'default' && !ids().includes(id))) throw new Error('profile');
  save('selected-profile', id);
  return id;
}

export function listProfiles() {
  const profiles = ['default', ...ids()].map(id => {
    const { label, plan } = lastAccount(id);
    return { id, label: label || (id === 'default' ? '本机 Codex' : 'ChatGPT'), plan: plan || null };
  });
  // Distinguish masked addresses and separate workspaces with the same email.
  const labels = profiles.map(p => p.label);
  for (const p of profiles) {
    if (p.id !== 'default' && labels.indexOf(p.label) !== labels.lastIndexOf(p.label)) {
      p.label += ' · ' + p.id.slice(0, 4).toUpperCase();
    }
  }
  return profiles;
}

export async function removeProfile(id) {
  if (!ids().includes(id) || id === selectedProfile() || removing.has(id)) throw new Error('profile');
  removing.add(id);
  try {
    const client = await openCodex(id);
    try { await client.rpc('account/logout'); }
    finally { client.close(); }
    save('profiles', ids().filter(item => item !== id));
    save(activeKey(id), null);
    if (state.id === id) state = { status: 'idle' };
  } finally {
    removing.delete(id);
  }
}

let current, state = { status: 'idle' };

export function loginState() {
  return { ...state };
}

function failed(error) {
  const message = error?.message === 'timeout' ? '授权已超时，请重试'
    : error?.message === 'cli' ? '未找到 Codex CLI'
    : '授权未完成，请检查网络和 ChatGPT 设备代码登录设置';
  return { status: 'error', message };
}

async function finishLogin(attempt) {
  const { client, loginId, id } = attempt;
  try {
    if (!await client.waitForLogin(loginId)) throw new Error('denied');
    if (current !== attempt) return;
    attempt.authorized = true;
    const account = await readProfile(id, client.rpc);
    if (current !== attempt) return;
    if (!account.key) throw new Error('profile');
    save('profiles', [...ids(), id]);
    state = { status: 'success', id };
  } catch (error) {
    if (current === attempt) {
      // Roll back an incomplete registration in this isolated Codex home.
      if (attempt.authorized) await client.rpc('account/logout', undefined, 3000).catch(() => {});
      if (current === attempt) state = failed(error);
    }
  } finally {
    if (current === attempt) {
      current = null;
      client.close();
    }
  }
}

export async function startLogin() {
  if (current) return loginState();
  const attempt = current = { id: randomBytes(16).toString('hex') };
  state = { status: 'pending' };
  try {
    const client = attempt.client = await openCodex(attempt.id);
    if (current !== attempt) { client.close(); return loginState(); }
    const response = await client.rpc('account/login/start', { type: 'chatgptDeviceCode' });
    if (current !== attempt) return loginState();
    const { type, verificationUrl, userCode, loginId } = response;
    if (type !== 'chatgptDeviceCode' || !userCode || !loginId ||
        new URL(verificationUrl).origin !== 'https://auth.openai.com') throw new Error('rpc');
    attempt.loginId = loginId;
    state = { status: 'pending', verificationUrl, userCode };
    void finishLogin(attempt);
  } catch (error) {
    if (current === attempt) {
      current = null;
      state = failed(error);
    }
    attempt.client?.close();
  }
  return loginState();
}

export async function cancelLogin() {
  const attempt = current;
  current = null;
  state = { status: 'idle' };
  if (attempt?.client) {
    const { client, loginId } = attempt;
    try {
      if (attempt.authorized) await client.rpc('account/logout', undefined, 3000).catch(() => {});
      else if (loginId) await client.rpc('account/login/cancel', { loginId }, 3000).catch(() => {});
    } finally {
      client.close();
    }
  }
  return loginState();
}
