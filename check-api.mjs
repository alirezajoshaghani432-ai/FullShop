import { readFileSync, readdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:3000';
const files = ['dist/server.js', ...readdirSync('dist/api').map(f => 'dist/api/' + f)];

const routes = [];
for (const f of files) {
    const src = readFileSync(f, 'utf8');
    const re = /app\.(get|post|put|patch|delete)\(\s*'([^']+)'/g;
    let m;
    while ((m = re.exec(src))) routes.push({ method: m[1].toUpperCase(), path: m[2], file: f });
    // router-style: const x = new Hono(); x.get(...)
    const re2 = /\b(?:r|router|api|app2)\.(get|post|put|patch|delete)\(\s*'([^']+)'/g;
    while ((m = re2.exec(src))) routes.push({ method: m[1].toUpperCase(), path: m[2], file: f });
}

const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@netcorepro.ir', password: 'admin123' }),
});
const token = (await loginRes.json()).data.token;

const uniq = new Map();
for (const r of routes) uniq.set(r.method + ' ' + r.path, r);

const fill = (p) => p.replace(/:ids/g, '1').replace(/:slug/g, 'test-slug').replace(/:id/g, '1').replace(/:key/g, 'site_name').replace(/:k/g, 'site_name').replace(/:token/g, 'x');

const results = [];
for (const [key, r] of uniq) {
    if (r.method !== 'GET') continue;
    const url = BASE + fill(r.path);
    let res, text = '';
    try {
        res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Cookie: `token=${token}`, 'User-Agent': 'Mozilla/5.0' } });
        text = await res.text();
    } catch (e) {
        results.push({ ...r, status: 0, err: e.message }); continue;
    }
    let j = null; try { j = JSON.parse(text); } catch { }
    results.push({ ...r, status: res.status, ok: j ? !!j.success : null, msg: j ? (j.message || '') : text.slice(0, 120) });
}

const bad = results.filter(r => r.status >= 500 || r.status === 404 || r.ok === false);
console.log(`total GET routes: ${results.length}`);
console.log('\n== FAILING (5xx / 404 / success:false) ==');
if (!bad.length) console.log('none');
for (const b of bad) console.log(`${b.status} ok=${b.ok} ${b.path}  [${b.file}] ${b.msg}`);
console.log('\n== ALL ==');
for (const r of results) console.log(`${r.status} ok=${r.ok} ${r.path} ${r.msg}`);
