// Cloudflare Pages Function: a sign-in that survives closing the page, with no long-lived token that page scripts can read.
// The refresh token lives in an HttpOnly, Secure, SameSite=Strict cookie that only this function sees. The page gets a
// short-lived access token and keeps it in memory. What a person may do is still decided by row level security.

// Both values are public by design; no secret is needed here.
export const SUPABASE_URL = 'https://vlotgrvmwstfwgpgtkvp.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_l1nvIWZGWabe2VcUFBLy3w_cAJWvDmP';
const COOKIE = '__Host-rd_rt';
const KEEP_SECONDS = 30 * 24 * 3600; // counted from the last use

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer', 'Strict-Transport-Security': 'max-age=31536000' };
const reply = (body, status = 200, cookie = '') => new Response(JSON.stringify(body), { status, headers: cookie ? { ...HEADERS, 'Set-Cookie': cookie } : HEADERS });
const cookieFor = (value, age) => `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;

// Only this site's own pages may call these routes.
const ownPage = request => request.headers.get('Origin') === new URL(request.url).origin;

function readCookie(request) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE) { const value = rest.join('='); return /^[A-Za-z0-9._-]{8,1024}$/.test(value) ? value : ''; }
  }
  return '';
}

async function grant(request, type, body, what) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${type}`,
    { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    // for the security log: no name, address or token
    console.log(JSON.stringify({ event: what + '_failed', status: res.status, id: request.headers.get('cf-ray') || '', at: new Date().toISOString() }));
    if (res.status === 429) return reply({ error: 'too_many' }, 429);
    if (res.status >= 500) return reply({ error: 'unavailable' }, 502); // the server's trouble: keep the cookie
    return reply({ error: 'refused' }, 401, cookieFor('', 0));
  }
  const out = await res.json();
  return reply({ access_token: out.access_token, expires_in: out.expires_in }, 200, cookieFor(out.refresh_token, KEEP_SECONDS));
}

// Employee number and password. The database hands back the address only when the password is right, and locks the
// number after five wrong tries; the answer is the same whether or not the number exists.
async function byPassword(request, body) {
  const id = typeof body.staff_id === 'string' && /^(?:rd)?0*([1-9]\d{0,5})$/i.exec(body.staff_id);
  if (!id || typeof body.password !== 'string' || !body.password || new TextEncoder().encode(body.password).length > 72) return reply({ error: 'bad_request' }, 400);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/staff_login`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_no: Number(id[1]), p_password: body.password }) });
  if (!res.ok) return reply({ error: 'unavailable' }, 502);
  const email = await res.json();
  if (!email) {
    console.log(JSON.stringify({ event: 'password_failed', id: request.headers.get('cf-ray') || '', at: new Date().toISOString() }));
    return reply({ error: 'refused' }, 401);
  }
  return grant(request, 'password', { email, password: body.password }, 'password');
}

// sign in with Google's ID token, or with employee number and password
export async function onRequestPost({ request }) {
  if (!ownPage(request)) return reply({ error: 'origin' }, 403);
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return reply({ error: 'type' }, 415);
  const text = await request.text();
  if (text.length > 8192) return reply({ error: 'too_large' }, 413);
  let body;
  try { body = JSON.parse(text); } catch (e) { return reply({ error: 'bad_request' }, 400); }
  const keys = body && typeof body === 'object' ? Object.keys(body).sort().join() : '';
  if (keys === 'password,staff_id') return byPassword(request, body);
  const valid = keys === 'id_token,nonce'
    && typeof body.id_token === 'string' && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(body.id_token)
    && typeof body.nonce === 'string' && /^[0-9a-f]{32}$/.test(body.nonce);
  if (!valid) return reply({ error: 'bad_request' }, 400);
  return grant(request, 'id_token', { provider: 'google', id_token: body.id_token, nonce: body.nonce }, 'login');
}

// a fresh access token from the cookie; the refresh token is replaced every time
export async function onRequestPut({ request }) {
  if (!ownPage(request)) return reply({ error: 'origin' }, 403);
  const token = readCookie(request);
  if (!token) return reply({ error: 'none' }, 401);
  return grant(request, 'refresh_token', { refresh_token: token }, 'refresh');
}

// sign out
export async function onRequestDelete({ request }) {
  if (!ownPage(request)) return reply({ error: 'origin' }, 403);
  const auth = request.headers.get('Authorization') || '';
  if (/^Bearer [\w.-]{20,4096}$/.test(auth)) {
    await fetch(`${SUPABASE_URL}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: auth } }).catch(() => {});
  }
  return reply({}, 200, cookieFor('', 0));
}
