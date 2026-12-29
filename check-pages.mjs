import { readFileSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:3000';
const serverSrc = readFileSync(new URL('./dist/server.js', import.meta.url), 'utf8');

// ---- routes ----
const routes = [];
const publicRoutes = [];
{
    const re = /app\.get\(\s*'([^']+)'/g;
    let m;
    while ((m = re.exec(serverSrc))) {
        const p = m[1];
        if (p.startsWith('/admin')) routes.push(p);
        else publicRoutes.push(p);
    }
}

// ---- login ----
const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@netcorepro.ir', password: 'admin123' }),
});
const loginJson = await loginRes.json();
if (!loginJson.success) { console.error('LOGIN FAILED', loginJson); process.exit(1); }
const token = loginJson.data.token;
console.log(`# login ok, ${routes.length} admin routes, ${publicRoutes.length} public routes\n`);

const bad = [];
const warn = [];

function fill(p) {
    // fill params with sample values
    return p.replace(/:ids/g, '1').replace(/:slug/g, 'test-slug').replace(/:id/g, '1');
}

async function check(path, label) {
    let url = BASE + fill(path);
    let res;
    try {
        res = await fetch(url, {
            headers: {
                Cookie: `token=${token}`,
                Authorization: `Bearer ${token}`,
                'User-Agent': 'Mozilla/5.0',
            },
            redirect: 'manual',
        });
    } catch (e) {
        bad.push([label, path, 'FETCH ERROR: ' + e.message]);
        return null;
    }
    const body = await res.text();
    const problems = [];
    if (res.status >= 400) problems.push(`status ${res.status}`);
    if (res.status >= 300 && res.status < 400) problems.push(`redirect ${res.status} -> ${res.headers.get('location')}`);
    if (/Internal Server Error|<pre>.*Error:/.test(body)) problems.push('500 body marker');
    if (body.length < 200) problems.push(`tiny body (${body.length})`);
    if (problems.length) bad.push([label, path, problems.join('; ')]);
    return { status: res.status, body, len: body.length };
}

console.log('== ADMIN PAGES ==');
for (const r of [...new Set(routes)]) {
    const out = await check(r, 'admin');
    if (out) console.log(`${out.status} ${r} (${out.len})`);
}

console.log('\n== PUBLIC PAGES ==');
for (const r of [...new Set(publicRoutes)]) {
    const out = await check(r, 'public');
    if (out) console.log(`${out.status} ${r} (${out.len})`);
}

console.log('\n== PROBLEMS ==');
if (!bad.length) console.log('none');
for (const b of bad) console.log(b.join(' | '));
