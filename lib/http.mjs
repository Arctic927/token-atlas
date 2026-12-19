import { readFileSync } from 'node:fs';

// The public site can open a new tab on loopback. Only a top-level,
// user-activated navigation gets this fixed local page. It has no parameters,
// account data or API access and makes no requests to the referring site.
export function desktopEntry(req,res) {
  if (req.url !== '/open') return false;
  const h = req.headers;
  if (req.method !== 'GET' || h['sec-fetch-mode'] !== 'navigate' ||
      h['sec-fetch-dest'] !== 'document' || h['sec-fetch-user'] !== '?1') {
    deny(res);
    return true;
  }
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  respond(res,200,'text/html','<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<title>Token Atlas</title><a href="/">Open the local calendar</a><script>location.replace("/")</script></html>');
  return true;
}

export function mobileAsset(req,res) {
  if (req.method !== 'GET' || !['/icon.png','/app.webmanifest'].includes(req.url)) return false;
  const file = new URL('../web' + req.url, import.meta.url);
  res.writeHead(200,{
    'Content-Type':req.url === '/icon.png' ? 'image/png' : 'application/manifest+json',
    'Cache-Control':'public,max-age=86400',
    'X-Content-Type-Options':'nosniff'
  });
  res.end(readFileSync(file));
  return true;
}

export function respond(res, code, type, value) {
  res.writeHead(code, {
    'Content-Type': type + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; manifest-src 'self'",
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer'
  });
  res.end(type === 'application/json' ? JSON.stringify(value) : value);
}

export const json = (res, value, code = 200) => respond(res, code, 'application/json', value);
export const deny = res => respond(res, 403, 'text/plain', 'Forbidden');

export async function readJSON(req, limit = 8192) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json' ||
      Number(req.headers['content-length']) > limit) throw new Error('body');
  let size = 0;
  const chunks = [];
  for await (const part of req) {
    size += part.length;
    if (size > limit) throw new Error('body');
    chunks.push(part);
  }
  const obj = JSON.parse(Buffer.concat(chunks).toString());
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('body');
  return obj;
}
