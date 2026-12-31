import { readFileSync, readdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:3000';
const serverSrc = readFileSync('dist/server.js', 'utf8');

// ---- identifier -> mount prefixes (covers default and named imports) ----
const prefixById = new Map();
const defaultIdOf = new Map(); // file -> default import identifier
{
    const imp = /import\s+(\w+)(?:\s*,\s*\{([^}]*)\})?\s+from\s+'\.\/api\/([\w-]+)\.js'/g;
    let m;
    while ((m = imp.exec(serverSrc))) {
        defaultIdOf.set(m[3], m[1]);
        const ids = [m[1], ...(m[2] || '').split(',').map(s => s.trim()).filter(Boolean)];
        for (const id of ids) prefixById.set(id, { file: m[3], prefixes: [] });
    }
    const rt = /app\.route\('([^']+)',\s*(\w+)\)/g;
    while ((m = rt.exec(serverSrc))) {
        const [, pfx, id] = m;
        if (prefixById.has(id)) prefixById.get(id).prefixes.push(pfx);
    }
}

const routes = [];
const add = (method, path, file) => routes.push({ method: method.toUpperCase(), path, file });
{
    const re = /app\.(get|post|put|patch|delete)\(\s*'([^']+)'/g;
    let m;
    while ((m = re.exec(serverSrc))) add(m[1], m[2], 'server.js');
}

const mountedFiles = new Set();
for (const [file, defId] of defaultIdOf) {
    const info = { file, prefixes: prefixById.get(defId)?.prefixes || [] };
    const src = readFileSync(`dist/api/${info.file}.js`, 'utf8');
    const honoVars = [];
    const hv = /\b(\w+)\s*=\s*new Hono\(\)/g;
    let h;
    while ((h = hv.exec(src))) honoVars.push(h[1]);
    for (const vn of honoVars) {
        const own = prefixById.get(vn)?.prefixes || [];
        const pfxList = own.length ? own : info.prefixes;
        const prefixes = pfxList.length ? pfxList : [''];
        const re = new RegExp(`\\b${vn}\\.(get|post|put|patch|delete)\\(\\s*'([^']+)'`, 'g');
        let m2;
        while ((m2 = re.exec(src))) {
            for (const p of prefixes) add(m2[1], (p + m2[2]).replace(/\/{2,}/g, '/'), `api/${info.file}.js`);
        }
    }
    mountedFiles.add(info.file);
}
const unmounted = readdirSync('dist/api').map(f => f.replace(/\.js$/, '')).filter(f => !mountedFiles.has(f));

// ---- login ----
const token = (await (await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@netcorepro.ir', password: 'admin123' }),
})).json()).data.token;

const fill = (p) => p
    .replace(/:ids/g, '1').replace(/:slug/g, 'test-slug').replace(/:id/g, '1')
    .replace(/:key/g, 'site_name').replace(/:k/g, 'site_name').replace(/:token/g, 'x')
    .replace(/:name/g, 'x.zip').replace(/:entity/g, 'products').replace(/:phone/g, '09120000000')
    .replace(/:productId/g, '1').replace(/:categoryId/g, '1').replace(/:orderNumber/g, 'NCP-1')
    .replace(/:file/g, 'x.csv').replace(/:slug2/g, 'x');

const uniq = new Map();
for (const r of routes) uniq.set(r.method + ' ' + r.path, r);

const bad = [], all = [];
for (const r of uniq.values()) {
    if (r.method !== 'GET') continue;
    const url = BASE + fill(r.path);
    let res, text = '';
    try {
        res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Cookie: `token=${token}` } });
        text = await res.text();
    } catch (e) { bad.push({ ...r, status: 0, msg: e.message }); continue; }
    let j = null; try { j = JSON.parse(text); } catch { }
    const row = { ...r, status: res.status, ok: j ? !!j.success : null, msg: j ? (j.message || '') : text.slice(0, 90) };
    all.push(row);
    if (res.status >= 500 || res.status === 404 || row.ok === false) bad.push(row);
}

console.log('UNMOUNTED API FILES:', unmounted.length ? unmounted.join(', ') : 'none');
console.log('total routes:', uniq.size, '| GET tested:', all.length);
console.log('\n== FAILING GET ROUTES ==');
if (!bad.length) console.log('none');
for (const b of bad) console.log(`${b.status} ok=${b.ok} ${b.method} ${b.path} [${b.file}] ${b.msg}`);
