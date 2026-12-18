import https from 'node:https';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { randomBytes, createHash, createHmac, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { root, load, save } from './storage.mjs';
import { respond, json, deny, readJSON, mobileAsset } from './http.mjs';
import { issueCertificate, credentials } from './certificate.mjs';
import { validateDigest, mergeDays } from './merge.mjs';

const secret = () => randomBytes(32).toString('base64url');
const checksum = value => createHash('sha256').update(value).digest('base64url');
const proof = (token, scope) => createHmac('sha256', token).update('atlas:' + scope).digest('base64url');
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const lifetime = 180 * 86400;
const limit = 8 * 1024 * 1024;
const linkOf = p => p.account.key && (p.scope || p.account.key);
const belongs = (d,p) => !!p && d.profile === p.id && !!d.link && d.link === linkOf(p);
const cookie = (key,value) => '__Host-atlas-' + key + '=' + value +
  '; Max-Age=' + lifetime + '; Path=/; Secure; HttpOnly; SameSite=Lax';

export const privateAddress = ip => isIPv4(ip) &&
  /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip);

function interfaces() {
  return Object.entries(networkInterfaces()).flatMap(([name, ips]) =>
    ips.filter(i => !i.internal && privateAddress(i.address)).map(i => ({name, ip:i.address})))
    .sort((a,b) => Number(/virtual|vmware|hyper-v|vethernet/i.test(a.name)) -
      Number(/virtual|vmware|hyper-v|vethernet/i.test(b.name)));
}

// Only connect to a private, literal address and the exact server certificate
// in the user-pasted invitation. Never follow redirects or use a public CA.
export function parseInvitation(raw, allow = privateAddress) {
  if (typeof raw !== 'string' || raw.length > 5000) throw new Error('invite');
  const url = new URL(raw);
  const [,code,der,extra] = url.hash.split('.');
  if (!allow(url.hostname) || url.protocol !== 'https:' || !url.port || url.username ||
      url.password || url.search || url.pathname !== '/join' || !url.hash.startsWith('#pc.') ||
      !tokenFormat.test(code) || !der || extra !== undefined) throw new Error('invite');
  const cert = new X509Certificate(Buffer.from(der,'base64url'));
  if (cert.ca || !cert.checkIP(url.hostname) || Date.parse(cert.validTo) < Date.now()) throw new Error('identity');
  return {origin:url.origin, cert:cert.toString(), code};
}

async function contact(target, path, body) {
  const data = JSON.stringify(body);
  if (Buffer.byteLength(data) > limit) throw new Error('size');
  const res = await new Promise((resolve,reject) => {
    const req = https.request(target.origin + path, {
      ca:target.cert, agent:false, minVersion:'TLSv1.2', method:'POST',
      headers:{'Content-Type':'application/json','X-Atlas':'1'},
      signal:AbortSignal.timeout(12000)
    },resolve);
    req.on('error',reject);
    req.end(data);
  });
  if (res.statusCode !== 200) {
    res.destroy();
    throw new Error(res.statusCode === 409 ? 'account' : res.statusCode === 403 ? 'revoked' : 'peer');
  }
  return readJSON(res,limit);
}

export function createDevices({lookup, refresh, view, html, addresses = interfaces, localOnly = false,
  port = Number(process.env.TOKEN_ATLAS_SHARE_PORT || 43723), read = load, write = save}) {
  let config = read('sharing', {ip:null, devices:[], peers:[]});
  const persist = () => write('sharing',config);
  let server, starting, invite, fingerprint, origin, failed = false;
  const inflight = new Set();
  const errors = new Map();
  const changed = p => { if (p) p.revision++; };
  const upstream = p => config.peers.find(d => belongs(d,p));
  const devices = p => config.devices.filter(d => belongs(d,p));
  const digests = (p, except) => {
    if (localOnly) return [];
    const owner = upstream(p);
    return owner ? owner.digests || [] :
      devices(p).filter(d => d.digest && d !== except).map(d => d.digest);
  };
  const identity = p => ({profile:p.id,link:linkOf(p)});
  const used = new Map();
  const versions = new WeakMap();

  function info(p) {
    const peer = upstream(p);
    return {
      enabled:!!server?.listening, ip:config.ip, failed, interfaces:addresses(),
      fingerprint, connected:!!peer, host:peer?.origin, last:peer?.last,
      error:peer && errors.get(peer), bound:!!p.scope, available:!!linkOf(p),
      devices:devices(p).map(d => ({id:d.id,role:d.role,created:d.created,last:d.last})),
      pending:!!(invite && belongs(invite,p) && invite.expires > Date.now())
    };
  }

  async function enable(ip) {
    if (!addresses().some(i => i.ip === ip)) throw new Error('address');
    if (server?.listening) {
      if (config.ip !== ip) throw new Error('running');
      return;
    }
    if (starting) return starting;
    starting = (async () => {
      let identity = read('https-' + ip);
      if (!identity || Date.parse(new X509Certificate(Buffer.from(identity.cert,'base64')).validTo) <= Date.now()) {
        identity = await issueCertificate(ip);
        credentials(identity,ip);
        write('https-' + ip, identity);
      }
      const tls = credentials(identity,ip);
      const listener = https.createServer({...tls.options,minVersion:'TLSv1.2',requestTimeout:16000,
        headersTimeout:10000,handshakeTimeout:8000}, (req,res) => {
        serve(req,res).catch(() => { if (!res.headersSent) json(res,{},400); else res.destroy(); });
      });
      listener.maxConnections = 32;
      await new Promise((resolve,reject) => {
        listener.once('error',reject);
        listener.listen(port,ip,resolve);
      });
      server = listener;
      config.ip = ip;
      origin = 'https://' + ip + ':' + server.address().port;
      fingerprint = tls.fingerprint;
      failed = false;
      persist();
    })();
    try { await starting; }
    catch (e) { failed = true; throw e; }
    finally { starting = null; }
  }

  function disable() {
    server?.close();
    server?.closeAllConnections();
    server = null;
    invite = null;
    fingerprint = null;
    failed = false;
    config.ip = null;
    persist();
  }

  async function invitation(p,role) {
    if (localOnly && role !== 'phone') throw new Error('role');
    if (!server?.listening || !linkOf(p) || !['phone','pc'].includes(role)) throw new Error('sharing');
    if (role === 'pc' && (!p.scope || upstream(p))) throw new Error('binding');
    const code = secret();
    const expires = Date.now() + 300000;
    const url = origin + '/join#' + role + '.' + code;
    let qr, link = url;
    if (role === 'phone') {
      const {default:qrcode} = await import('./qrcode.mjs');
      const image = qrcode(0,'M');
      image.addData(url);
      image.make();
      qr = image.createDataURL(6,24);
    } else link += '.' + Buffer.from(read('https-' + config.ip).cert,'base64').toString('base64url');
    invite = {...identity(p),role,expires,code};
    return {link,qr,expires,fingerprint};
  }

  function authenticate(req) {
    const values = new Map((req.headers.cookie || '').split(/;\s*/).map(pair => pair.split('=')));
    const allowed = [];
    for (const d of config.devices) {
      const token = values.get('__Host-atlas-' + d.id);
      if (d.role !== 'phone' || !token || d.hash !== checksum(token) ||
          d.created + lifetime * 1000 < Date.now()) continue;
      const p = lookup(d.profile);
      if (!belongs(d,p) || allowed.some(x => x.p === p)) continue;
      allowed.push({d,p});
    }
    const pick = values.get('__Host-atlas-pick');
    return {allowed, selected:allowed.find(x => x.d.id === pick) || allowed[0]};
  }

  async function serve(req,res) {
    if (!server?.listening || 'https://' + req.headers.host !== origin ||
        (req.headers.origin && req.headers.origin !== origin)) return deny(res);
    const get = req.method === 'GET';
    if (mobileAsset(req,res)) return;
    if (get && req.url === '/join') {
      return respond(res,200,'text/html',readFileSync(pathJoin(root,'web/join.html'),'utf8'));
    }
    if (req.headers['sec-fetch-site'] === 'cross-site' ||
        (!(get && req.url === '/') && req.headers['x-atlas'] !== '1')) return deny(res);
    if (req.method === 'POST' && req.url === '/pair') {
      const {role,code,match} = await readJSON(req);
      const ticket = invite;
      if (!ticket || ticket.role !== role || ticket.code !== code || ticket.expires < Date.now()) return deny(res);
      const p = lookup(ticket.profile);
      if (!belongs(ticket,p)) return deny(res);
      if (role === 'pc' && (!p.scope || upstream(p) || proof(code,p.scope) !== match)) return json(res,{},409);
      invite = null;
      const token = secret();
      const d = {...identity(p),id:randomBytes(10).toString('hex'),role,hash:checksum(token),created:Date.now()};
      if (role === 'phone') {
        const old = authenticate(req).allowed.find(x => x.p === p);
        if (old) config.devices = config.devices.filter(x => x !== old.d);
        res.setHeader('Set-Cookie',[cookie(d.id,token),cookie('pick',d.id)]);
      }
      config.devices.push(d);
      persist();
      return json(res,role === 'pc' ? {token} : {ok:true});
    }
    if (!localOnly && req.method === 'POST' && req.url === '/exchange') {
      const {token,digest,known,seen} = await readJSON(req,limit);
      if (!tokenFormat.test(token)) return deny(res);
      const id = checksum(token);
      const d = config.devices.find(x => x.hash === id && x.role === 'pc');
      if (!d) return deny(res);
      const p = lookup(d.profile);
      if (!belongs(d,p) || !p.scope) return deny(res);
      // Once both sides have matching summaries a poll carries only hashes.
      // The receiver can request the full data after a cold restart.
      if (digest === undefined && (!d.digest || !known || d.version !== known)) {
        return json(res,{resend:true});
      }
      const checked = digest === undefined ? d.digest : validateDigest(digest);
      const version = digest === undefined ? d.version : checksum(JSON.stringify(checked));
      const modified = d.version !== version;
      if (modified) {
        d.digest = checked;
        d.version = version;
        changed(p);
      }
      if (modified || Date.now() - (d.last || 0) > 300000) {
        d.last = Date.now();
        persist();
      }
      refresh(p);
      const others = [p.local.digest,...digests(p,d)].filter(Boolean);
      const remote = checksum(JSON.stringify(others));
      return json(res,{remote,digests:seen === remote ? undefined : others});
    }
    const {allowed,selected} = authenticate(req);
    if (!selected) {
      if (get && req.url === '/') return respond(res,401,'text/html',readFileSync(pathJoin(root,'web/join.html'),'utf8'));
      return json(res,{},401);
    }
    const {p,d} = selected;
    if (req.method === 'POST' && req.url === '/switch') {
      const body = await readJSON(req);
      if (!allowed.some(x => x.d.id === body.id)) return deny(res);
      res.setHeader('Set-Cookie',cookie('pick',body.id));
      return json(res,{ok:true});
    }
    if (get && req.url === '/accounts') {
      return json(res,{id:d.id,profiles:allowed.map(x => ({
        id:x.d.id, label:x.p.account.label, plan:x.p.account.plan
      }))});
    }
    if (!get || !['/','/api'].includes(req.url)) return deny(res);
    if (!d.last || Date.now() - d.last > 60000) { d.last = Date.now(); persist(); }
    refresh(p,req.headers['x-atlas-refresh'] === '1');
    const state = view(p,true);
    state.canSwitch = allowed.length > 1;
    state.profileId = d.id;
    if (!state.canSwitch) { state.label = null; state.plan = null; }
    if (req.url === '/') return respond(res,200,'text/html',html(state));
    return json(res,state);
  }

  async function join(p,link) {
    if (localOnly) throw new Error('role');
    if (!p.scope || !linkOf(p) || upstream(p) || devices(p).some(d => d.role === 'pc')) throw new Error('binding');
    const {origin:host,cert,code} = parseInvitation(link,ip =>
      privateAddress(ip) || addresses().some(i => i.ip === ip));
    if (host === origin) throw new Error('self');
    const peer = {...identity(p),origin:host,cert};
    const {token} = await contact(peer,'/pair',{role:'pc',code,match:proof(code,p.scope)});
    if (!tokenFormat.test(token) || !belongs(peer,p) || upstream(p)) throw new Error('invite');
    peer.token = token;
    config.peers.push(peer);
    persist();
    await exchange(p,true);
  }

  async function exchange(p,force = false) {
    if (localOnly) return;
    const peer = upstream(p);
    if (!peer || !p.local.digest || inflight.has(peer) ||
        (!force && Date.now() - (used.get(peer) || 0) < 25000)) return;
    used.set(peer,Date.now());
    inflight.add(peer);
    try {
      const previous = versions.get(peer);
      const digest = p.local.digest;
      const known = checksum(JSON.stringify(digest));
      const request = {token:peer.token,known,seen:previous?.remote};
      if (previous?.known !== known) request.digest = digest;
      let result = await contact(peer,'/exchange',request);
      if (result.resend) result = await contact(peer,'/exchange',{...request,digest});
      if (!belongs(peer,p) || !config.peers.includes(peer)) return;
      const modified = !previous || result.remote !== previous.remote;
      if (modified) {
        const taken = result.digests.map(validateDigest);
        if (result.remote !== checksum(JSON.stringify(taken))) throw new Error('invalid');
        peer.digests = taken;
        changed(p);
      }
      versions.set(peer,{known,remote:result.remote});
      errors.delete(peer);
      if (modified || Date.now() - (peer.last || 0) > 300000) {
        peer.last = Date.now();
        persist();
      }
    } catch (err) {
      errors.set(peer,err.message === 'revoked' ? 'revoked' : 'offline');
      if (err.message === 'revoked' && peer.digests) {
        versions.delete(peer);
        delete peer.digests;
        changed(p);
        persist();
      }
    } finally { inflight.delete(peer); }
  }

  function revoke(p,id) {
    config.devices = config.devices.filter(d => !(belongs(d,p) && d.id === id));
    if (id === 'host') config.peers = config.peers.filter(d => !belongs(d,p));
    persist();
    changed(p);
  }
  function forget(profile) {
    if (invite?.profile === profile) invite = null;
    for (const list of ['peers','devices']) config[list] = config[list].filter(d => d.profile !== profile);
    persist();
  }
  function projects(p, remote) {
    const others = digests(p);
    return {
      devices:1 + others.length,
      local:remote ? mergeDays({}, null, [p.local.digest,...others].filter(Boolean)) :
        mergeDays(p.local.days || {},p.local.digest,others)
    };
  }
  return {
    enable,disable,info,invitation,join,exchange,revoke,forget,projects,
    cancel:() => {invite = null;},
    resume:async () => { if (config.ip) await enable(config.ip).catch(() => { failed = true; }); },
    background:() => localOnly ? [] : [...new Set(config.peers.map(peer => peer.profile))],
    stayOpen:() => !!(config.ip || starting || config.peers.length)
  };
}
