// Cloudflare Pages Function: the stock Sheets, opened with the shop's own Google account for signed-in staff, so that
// Google sign-in and password sign-in give the same result. The account's key is the secret GOOGLE_SA_KEY.
// Deny by default: every request is checked against the person's RentDesk rights, only the shop's stock Sheets can be
// named, and only the operations the site itself uses are passed on.
import { SUPABASE_URL, SUPABASE_KEY } from '../session.js';

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer', 'Strict-Transport-Security': 'max-age=31536000' };
const reply = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: HEADERS });
const note = (event, request, extra) => console.log(JSON.stringify({ event, id: request.headers.get('cf-ray') || '', at: new Date().toISOString(), ...extra }));

const ID = '([A-Za-z0-9_-]{25,80})';
const ROUTES = [ // method, path after /api/sheets/, query names passed on
  ['GET', new RegExp(`^${ID}$`), ['ranges', 'fields']],
  ['GET', new RegExp(`^${ID}/values:batchGet$`), ['ranges', 'valueRenderOption', 'majorDimension']],
  ['GET', new RegExp(`^${ID}/values/[^/]{1,300}$`), ['valueRenderOption']],
  ['PUT', new RegExp(`^${ID}/values/[^/]{1,300}$`), ['valueInputOption']],
  ['POST', new RegExp(`^${ID}:batchUpdate$`), []]
];
const WRITES = ['addSheet', 'appendDimension', 'copyPaste', 'deleteDimension', 'insertDimension', 'unmergeCells', 'updateCells', 'updateDimensionProperties'];
// formulas that reach outside the Sheet
const OUTSIDE = /\b(IMPORT[A-Z]*|IMAGE|HYPERLINK|GOOGLEFINANCE|GOOGLETRANSLATE)\s*\(/i;

const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const text64 = value => b64url(new TextEncoder().encode(JSON.stringify(value)));
let cached = { token: '', until: 0, key: '' };

async function googleToken(env) {
  if (cached.token && cached.key === env.GOOGLE_SA_KEY && Date.now() < cached.until) return cached.token;
  const key = JSON.parse(env.GOOGLE_SA_KEY);
  const der = Uint8Array.from(atob(key.private_key.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
  const signer = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const claim = text64({ alg: 'RS256', typ: 'JWT' }) + '.' + text64({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signer, new TextEncoder().encode(claim));
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: claim + '.' + b64url(signature) }).toString() });
  if (!res.ok) throw new Error('google token ' + res.status);
  const out = await res.json();
  cached = { token: out.access_token, until: Date.now() + (out.expires_in - 120) * 1000, key: env.GOOGLE_SA_KEY };
  return cached.token;
}

// The database says who this is and which Sheets they may see; a forged or expired token is refused there.
async function person(request) {
  const auth = request.headers.get('Authorization') || '';
  if (auth.length > 4103 || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) return null;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/whoami`, { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}' });
  if (!res.ok) return null;
  const who = await res.json();
  const admin = who.member && who.member.role === 'admin', apps = who.apps || [];
  if (!who.member || !who.member.active) return { read: false, write: false, sheets: [] };
  return { auth, email: who.email, sheets: (who.sheets || []).filter(s => s.app_id === 'renting' || s.app_id === 'invoicemaker'),
    read: admin || apps.includes('renting') || apps.includes('invoicemaker'), write: admin || apps.includes('renting') };
}

const seen = new Map(); // a simple limit for each server instance, on top of Google's own quota
function tooMany(email) {
  const minute = Math.floor(Date.now() / 60000), key = email + ' ' + minute;
  if (seen.size > 1000) seen.clear();
  seen.set(key, (seen.get(key) || 0) + 1);
  return seen.get(key) > 120;
}

function checkBody(method, text) {
  let body;
  try { body = JSON.parse(text); } catch (e) { return null; }
  if (!body || typeof body !== 'object') return null;
  if (method === 'PUT') {
    const ok = Object.keys(body).join() === 'values' && Array.isArray(body.values) && body.values.length === 1 && Array.isArray(body.values[0])
      && body.values[0].length === 1 && typeof body.values[0][0] === 'string' && body.values[0][0].length <= 100;
    return ok ? { what: 'เขียน 1 ช่อง' } : null;
  }
  const list = body.requests;
  if (Object.keys(body).join() !== 'requests' || !Array.isArray(list) || !list.length || list.length > 500) return null;
  if (!list.every(r => r && typeof r === 'object' && Object.keys(r).length === 1 && WRITES.includes(Object.keys(r)[0]))) return null;
  let outside = false;
  JSON.stringify(list, (k, v) => { if (k === 'formulaValue' && OUTSIDE.test(String(v))) outside = true; return v; });
  return outside ? null : { what: `${list.length} คำสั่ง (${[...new Set(list.map(r => Object.keys(r)[0]))].join(', ')})` };
}

const cellName = path => { try { return decodeURIComponent(path.slice(path.lastIndexOf('/') + 1)).slice(0, 80); } catch (e) { return ''; } };

export async function onRequest({ request, env, waitUntil }) {
  const url = new URL(request.url), rest = url.pathname.slice('/api/sheets/'.length), method = request.method;
  if (!env.GOOGLE_SA_KEY) return reply(rest === 'ready' ? { ready: false } : { error: 'not_set_up' }, rest === 'ready' ? 200 : 503);
  if (rest === 'ready' && method === 'GET') { // says only whether the key and the Sheets API work; no name, key or token
    try {
      const token = await googleToken(env);
      // a Sheet that does not exist: "not found" means the API answers, "forbidden" means it is off in that project
      const probe = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${'0'.repeat(44)}`, { headers: { Authorization: 'Bearer ' + token } });
      return reply(probe.status === 404 ? { ready: true } : { ready: false, why: probe.status === 403 ? 'api_off' : 'sheets' });
    } catch (e) { note('google_key_failed', request); return reply({ ready: false, why: 'key' }); }
  }
  const route = ROUTES.find(r => r[0] === method && r[1].test(rest));
  if (!route) return reply({ error: 'not_found' }, 404);
  const who = await person(request);
  if (!who) return reply({ error: 'signed_out' }, 401);
  const id = route[1].exec(rest)[1], sheet = who.sheets.find(s => s.spreadsheet_id === id), writing = method !== 'GET';
  if (!sheet || !who.read || (writing && !who.write)) { note('sheet_refused', request, { write: writing }); return reply({ error: 'forbidden' }, 403); }
  if (tooMany(who.email)) return reply({ error: 'too_many' }, 429);

  const query = new URLSearchParams();
  for (const [k, v] of url.searchParams) {
    if (!route[2].includes(k) || v.length > 2000) return reply({ error: 'bad_request' }, 400);
    query.append(k, v);
  }
  let body, change;
  if (writing) {
    if (method === 'PUT' && query.get('valueInputOption') !== 'RAW') return reply({ error: 'bad_request' }, 400);
    if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return reply({ error: 'type' }, 415);
    body = await request.text();
    if (body.length > 1048576) return reply({ error: 'too_large' }, 413);
    change = checkBody(method, body);
    if (!change) { note('sheet_write_refused', request); return reply({ error: 'bad_request' }, 400); }
  }

  let token;
  try { token = await googleToken(env); }
  catch (e) { note('google_key_failed', request); return reply({ error: 'not_set_up' }, 503); }
  const search = query.toString();
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${rest}${search ? '?' + search : ''}`,
    { method, body, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) } });
  if (!res.ok) { // Google's own wording stays in the log's status, not in the answer
    note('google_sheet_failed', request, { status: res.status });
    return reply({ error: res.status === 403 || res.status === 404 ? 'not_shared' : 'sheet' }, res.status === 401 ? 502 : res.status);
  }
  if (writing) { // who changed the Sheet: its own history shows only the shop account
    const log = fetch(`${SUPABASE_URL}/rest/v1/activity`, { method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: who.auth, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ email: who.email, app_id: 'renting', action: 'web:sheet_write', detail: `${String(sheet.name).slice(0, 100)}: ${change.what} ${method === 'PUT' ? cellName(rest) : ''}`.trim().slice(0, 500) }) })
      .catch(() => note('audit_failed', request));
    if (waitUntil) waitUntil(log); else await log;
  }
  return reply(await res.text());
}
